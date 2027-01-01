//! File operations with progress, the Recycle Bin, search, sizes and other heavier work.
use crate::{is_hidden, to_string, Entry};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

/* ---------------- cancellable operations ---------------- */

#[derive(Default)]
pub struct Ops(pub Mutex<HashMap<u64, Arc<AtomicBool>>>);

impl Ops {
    fn start(&self, id: u64) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        self.0.lock().unwrap().insert(id, flag.clone());
        flag
    }
    fn end(&self, id: u64) {
        self.0.lock().unwrap().remove(&id);
    }
}

#[tauri::command]
pub fn cancel_op(ops: State<'_, Ops>, op: u64) {
    if let Some(f) = ops.0.lock().unwrap().get(&op) {
        f.store(true, Ordering::SeqCst);
    }
}

pub fn ms(t: io::Result<SystemTime>) -> u64 {
    t.ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0)
}

pub fn entry_for(path: &Path) -> Option<Entry> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| to_string(path));
    let meta = fs::metadata(path).or_else(|_| fs::symlink_metadata(path)).ok()?;
    Some(Entry {
        hidden: is_hidden(&name, &meta),
        path: to_string(path),
        is_dir: meta.is_dir(),
        size: if meta.is_dir() { 0 } else { meta.len() },
        modified: ms(meta.modified()),
        name,
    })
}

/// Picks a free name in `dir`: "photo.png" -> "photo (2).png" if taken. Never overwrites.
pub fn unique_target(dir: &Path, name: &std::ffi::OsStr) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let p = Path::new(name);
    let stem = p.file_stem().unwrap_or(name).to_string_lossy().into_owned();
    let ext = p.extension().map(|e| e.to_string_lossy().into_owned());
    (2..)
        .map(|n| match &ext {
            Some(e) => dir.join(format!("{stem} ({n}).{e}")),
            None => dir.join(format!("{stem} ({n})")),
        })
        .find(|t| !t.exists())
        .unwrap()
}

pub fn remove_any(p: &Path) -> io::Result<()> {
    if fs::symlink_metadata(p)?.is_dir() { fs::remove_dir_all(p) } else { fs::remove_file(p) }
}

/// (bytes, files, folders) under a path, not following links
fn tree_size(p: &Path, cancel: Option<&AtomicBool>) -> (u64, u64, u64) {
    let mut stack = vec![p.to_path_buf()];
    let (mut bytes, mut files, mut dirs) = (0, 0, 0);
    let mut first = true;
    while let Some(cur) = stack.pop() {
        if cancel.map(|c| c.load(Ordering::Relaxed)).unwrap_or(false) {
            break;
        }
        let Ok(m) = fs::symlink_metadata(&cur) else { continue };
        if m.is_dir() {
            if !first { dirs += 1; }
            if let Ok(rd) = fs::read_dir(&cur) {
                stack.extend(rd.flatten().map(|e| e.path()));
            }
        } else {
            bytes += m.len();
            files += 1;
        }
        first = false;
    }
    (bytes, files, dirs)
}

/* ---------------- transfers with progress ---------------- */

#[derive(Serialize, Clone, Default)]
pub struct Progress {
    pub op: u64,
    pub done_bytes: u64,
    pub total_bytes: u64,
    pub done_items: u32,
    pub total_items: u32,
    pub current: String,
}

struct Ctx<'a> {
    cancel: &'a AtomicBool,
    prog: Progress,
    last: Instant,
    emit: &'a mut dyn FnMut(&Progress),
}

impl Ctx<'_> {
    fn tick(&mut self, force: bool) {
        if force || self.last.elapsed() > Duration::from_millis(80) {
            (self.emit)(&self.prog);
            self.last = Instant::now();
        }
    }
    fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }
}

fn cancelled_err() -> io::Error {
    io::Error::new(io::ErrorKind::Interrupted, "Cancelled")
}

fn copy_file(src: &Path, dst: &Path, ctx: &mut Ctx) -> io::Result<()> {
    let mut r = fs::File::open(src)?;
    let meta = r.metadata()?;
    let mut w = fs::File::create(dst)?;
    let mut buf = vec![0u8; 1 << 20];
    loop {
        if ctx.cancelled() {
            drop(w);
            let _ = fs::remove_file(dst);
            return Err(cancelled_err());
        }
        let n = r.read(&mut buf)?;
        if n == 0 {
            break;
        }
        w.write_all(&buf[..n])?;
        ctx.prog.done_bytes += n as u64;
        ctx.tick(false);
    }
    if let Ok(m) = meta.modified() {
        let _ = w.set_modified(m);
    }
    drop(w);
    let _ = fs::set_permissions(dst, meta.permissions());
    Ok(())
}

fn copy_rec(src: &Path, dst: &Path, ctx: &mut Ctx) -> io::Result<()> {
    if ctx.cancelled() {
        return Err(cancelled_err());
    }
    if fs::symlink_metadata(src)?.is_dir() {
        fs::create_dir(dst)?;
        for item in fs::read_dir(src)? {
            let item = item?;
            copy_rec(&item.path(), &dst.join(item.file_name()), ctx)?;
        }
        Ok(())
    } else {
        ctx.prog.current = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        copy_file(src, dst, ctx)
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Conflict {
    Both,
    Replace,
    Skip,
}

#[derive(Serialize, Default, Debug)]
pub struct TransferResult {
    pub done: u32,
    pub skipped: u32,
    pub cancelled: bool,
    pub pairs: Vec<(String, String)>,
    pub errors: Vec<String>,
}

pub fn do_transfer(
    op: u64,
    paths: Vec<String>,
    dest: String,
    copy: bool,
    conflict: Conflict,
    cancel: &AtomicBool,
    emit: &mut dyn FnMut(&Progress),
) -> Result<TransferResult, String> {
    let dest = PathBuf::from(dest);
    if !dest.is_dir() {
        return Err("The destination folder doesn't exist".into());
    }
    let mut ctx = Ctx { cancel, prog: Progress { op, total_items: paths.len() as u32, ..Default::default() }, last: Instant::now(), emit };
    if copy {
        ctx.prog.total_bytes = paths.iter().map(|p| tree_size(Path::new(p), Some(cancel)).0).sum();
    }
    ctx.tick(true);
    let mut res = TransferResult::default();
    for p in paths {
        if ctx.cancelled() {
            res.cancelled = true;
            break;
        }
        let src = PathBuf::from(&p);
        let Some(name) = src.file_name().map(|n| n.to_owned()) else { continue };
        let label = name.to_string_lossy().into_owned();
        ctx.prog.current = label.clone();
        if dest.starts_with(&src) {
            res.errors.push(format!("{label} can't go inside itself"));
            continue;
        }
        if !copy && src.parent() == Some(dest.as_path()) {
            continue; // already there
        }
        let mut target = dest.join(&name);
        if target.exists() {
            match conflict {
                Conflict::Skip => {
                    res.skipped += 1;
                    ctx.prog.done_items += 1;
                    continue;
                }
                Conflict::Replace if target != src => {
                    // the item being replaced goes to the Recycle Bin, not into the void
                    if trash::delete(&target).is_err() {
                        if let Err(e) = remove_any(&target) {
                            res.errors.push(format!("{label}: {e}"));
                            continue;
                        }
                    }
                }
                _ => target = unique_target(&dest, &name),
            }
        }
        let result = if copy {
            copy_rec(&src, &target, &mut ctx)
        } else {
            match fs::rename(&src, &target) {
                Ok(()) => Ok(()),
                Err(_) => {
                    // across drives: copy everything, delete the original only after success
                    ctx.prog.total_bytes += tree_size(&src, Some(cancel)).0;
                    copy_rec(&src, &target, &mut ctx).and_then(|_| remove_any(&src))
                }
            }
        };
        match result {
            Ok(()) => {
                res.done += 1;
                res.pairs.push((p, to_string(&target)));
            }
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {
                let _ = remove_any(&target);
                res.cancelled = true;
                break;
            }
            Err(e) => res.errors.push(format!("{label}: {e}")),
        }
        ctx.prog.done_items += 1;
        ctx.tick(false);
    }
    ctx.tick(true);
    if res.done == 0 && !res.cancelled && !res.errors.is_empty() {
        return Err(res.errors.join("\n"));
    }
    Ok(res)
}

fn parse_conflict(c: Option<String>) -> Conflict {
    match c.as_deref() {
        Some("replace") => Conflict::Replace,
        Some("skip") => Conflict::Skip,
        _ => Conflict::Both,
    }
}

#[tauri::command]
pub async fn transfer(
    app: AppHandle,
    ops: State<'_, Ops>,
    op: u64,
    paths: Vec<String>,
    dest: String,
    copy: bool,
    conflict: Option<String>,
) -> Result<TransferResult, String> {
    let flag = ops.start(op);
    let conflict = parse_conflict(conflict);
    let r = tauri::async_runtime::spawn_blocking(move || {
        let mut emit = |p: &Progress| {
            let _ = app.emit("op-progress", p.clone());
        };
        do_transfer(op, paths, dest, copy, conflict, &flag, &mut emit)
    })
    .await
    .map_err(|e| e.to_string())?;
    ops.end(op);
    r
}

/// Names that already exist in `dest` (so the UI can ask replace / skip / keep both)
#[tauri::command]
pub fn conflicts(paths: Vec<String>, dest: String, copy: bool) -> Vec<String> {
    let dest = Path::new(&dest);
    paths
        .iter()
        .map(Path::new)
        .filter(|src| copy || src.parent() != Some(dest))
        .filter_map(|src| src.file_name())
        .filter(|n| dest.join(n).exists())
        .map(|n| n.to_string_lossy().into_owned())
        .collect()
}

/// Puts moved items back: each (original, current) pair is moved to its original path,
/// or a free name next to it if something took its place. Used by undo/redo.
pub fn do_move_back(pairs: Vec<(String, String)>) -> Result<Vec<(String, String)>, String> {
    let mut moved = Vec::new();
    let mut errors = Vec::new();
    let never = AtomicBool::new(false);
    for (orig, cur) in pairs {
        let (o, c) = (PathBuf::from(&orig), PathBuf::from(&cur));
        if !c.exists() {
            errors.push(format!("{} no longer exists", c.display()));
            continue;
        }
        let parent = o.parent().unwrap_or(Path::new("")).to_path_buf();
        if !parent.is_dir() && fs::create_dir_all(&parent).is_err() {
            errors.push(format!("Couldn't recreate {}", parent.display()));
            continue;
        }
        let target = if o.exists() { unique_target(&parent, o.file_name().unwrap_or_default()) } else { o };
        let mut emit = |_: &Progress| {};
        let mut ctx = Ctx { cancel: &never, prog: Progress::default(), last: Instant::now(), emit: &mut emit };
        let r = fs::rename(&c, &target).or_else(|_| copy_rec(&c, &target, &mut ctx).and_then(|_| remove_any(&c)));
        match r {
            Ok(()) => moved.push((cur, to_string(&target))),
            Err(e) => errors.push(format!("{}: {e}", c.display())),
        }
    }
    if moved.is_empty() && !errors.is_empty() { Err(errors.join("\n")) } else { Ok(moved) }
}

#[tauri::command]
pub async fn move_back(pairs: Vec<(String, String)>) -> Result<Vec<(String, String)>, String> {
    tauri::async_runtime::spawn_blocking(move || do_move_back(pairs)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_permanently(paths: Vec<String>) -> Result<u32, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut n = 0;
        let mut errors = Vec::new();
        for p in paths {
            match remove_any(Path::new(&p)) {
                Ok(()) => n += 1,
                Err(e) => errors.push(format!("{p}: {e}")),
            }
        }
        if errors.is_empty() { Ok(n) } else { Err(errors.join("\n")) }
    })
    .await
    .map_err(|e| e.to_string())?
}

/* ---------------- Recycle Bin ---------------- */

#[derive(Serialize)]
pub struct TrashEntry {
    pub id: String,
    pub name: String,
    pub path: String,
    pub location: String,
    pub deleted: u64,
    pub is_dir: bool,
    pub size: u64,
}

fn trash_items() -> Result<Vec<trash::TrashItem>, String> {
    trash::os_limited::list().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn trash_list() -> Result<Vec<TrashEntry>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let items = trash_items()?;
        Ok(items
            .iter()
            .map(|it| {
                let (is_dir, size) = match trash::os_limited::metadata(it).map(|m| m.size) {
                    Ok(trash::TrashItemSize::Bytes(b)) => (false, b),
                    Ok(trash::TrashItemSize::Entries(_)) => (true, 0),
                    Err(_) => (false, 0),
                };
                TrashEntry {
                    id: it.id.to_string_lossy().into_owned(),
                    name: it.name.to_string_lossy().into_owned(),
                    path: to_string(&it.original_path()),
                    location: to_string(&it.original_parent),
                    deleted: (it.time_deleted.max(0) as u64) * 1000,
                    is_dir,
                    size,
                }
            })
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn restore_err(e: trash::Error) -> String {
    match e {
        trash::Error::RestoreCollision { path, .. } => format!("Something already exists at {}", path.display()),
        trash::Error::RestoreTwins { path, .. } => format!("Two deleted items would both go to {}", path.display()),
        e => e.to_string(),
    }
}

#[tauri::command]
pub async fn trash_restore(ids: Vec<String>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pick: Vec<_> = trash_items()?.into_iter().filter(|i| ids.iter().any(|id| *id == i.id.to_string_lossy())).collect();
        let restored: Vec<String> = pick.iter().map(|i| to_string(&i.original_path())).collect();
        trash::os_limited::restore_all(pick).map_err(restore_err)?;
        Ok(restored)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Restores the most recently deleted item for each original path (undo for "move to Recycle Bin")
pub fn do_trash_restore_paths(paths: &[String]) -> Result<Vec<String>, String> {
    let items = trash_items()?;
    let mut pick: Vec<trash::TrashItem> = Vec::new();
    for p in paths {
        let found = items
            .iter()
            .filter(|i| {
                let op = to_string(&i.original_path());
                if cfg!(windows) { op.eq_ignore_ascii_case(p) } else { op == *p }
            })
            .max_by_key(|i| i.time_deleted);
        if let Some(i) = found {
            pick.push(i.clone());
        }
    }
    let restored = pick.iter().map(|i| to_string(&i.original_path())).collect();
    trash::os_limited::restore_all(pick).map_err(restore_err)?;
    Ok(restored)
}

#[tauri::command]
pub async fn trash_restore_paths(paths: Vec<String>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || do_trash_restore_paths(&paths)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn trash_purge(ids: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pick: Vec<_> = trash_items()?.into_iter().filter(|i| ids.iter().any(|id| *id == i.id.to_string_lossy())).collect();
        trash::os_limited::purge_all(pick).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn trash_empty() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| trash::os_limited::purge_all(trash_items()?).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

/* ---------------- info ---------------- */

#[derive(Serialize)]
pub struct Stat {
    name: String,
    path: String,
    is_dir: bool,
    size: u64,
    created: u64,
    modified: u64,
    accessed: u64,
    readonly: bool,
    hidden: bool,
    items: Option<u64>,
}

#[tauri::command]
pub fn stat(path: String) -> Result<Stat, String> {
    let p = Path::new(&path);
    let meta = fs::metadata(p).or_else(|_| fs::symlink_metadata(p)).map_err(|e| e.to_string())?;
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.clone());
    Ok(Stat {
        hidden: is_hidden(&name, &meta),
        items: if meta.is_dir() { fs::read_dir(p).ok().map(|r| r.count() as u64) } else { None },
        is_dir: meta.is_dir(),
        size: if meta.is_dir() { 0 } else { meta.len() },
        created: ms(meta.created()),
        modified: ms(meta.modified()),
        accessed: ms(meta.accessed()),
        readonly: meta.permissions().readonly(),
        name,
        path,
    })
}

#[derive(Serialize)]
pub struct Size {
    bytes: u64,
    files: u64,
    folders: u64,
}

#[tauri::command]
pub async fn folder_size(ops: State<'_, Ops>, op: u64, paths: Vec<String>) -> Result<Size, String> {
    let flag = ops.start(op);
    let r = tauri::async_runtime::spawn_blocking(move || {
        let mut s = Size { bytes: 0, files: 0, folders: 0 };
        for p in paths {
            let (b, f, d) = tree_size(Path::new(&p), Some(&flag));
            let is_dir = Path::new(&p).is_dir();
            s.bytes += b;
            s.files += f;
            s.folders += d + is_dir as u64;
        }
        s
    })
    .await
    .map_err(|e| e.to_string());
    ops.end(op);
    r
}

#[derive(Serialize)]
pub struct Disk {
    path: String,
    label: String,
    kind: String, // fixed | removable | network | cdrom | other
    total: u64,
    free: u64,
}

#[tauri::command]
pub fn disk_space(path: String) -> Result<(u64, u64), String> {
    let total = fs4::total_space(&path).map_err(|e| e.to_string())?;
    let free = fs4::available_space(&path).map_err(|e| e.to_string())?;
    Ok((total, free))
}

#[tauri::command]
pub async fn disks() -> Vec<Disk> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        {
            (b'A'..=b'Z')
                .map(|c| format!("{}:\\", c as char))
                .filter(|p| Path::new(p).exists())
                .map(|p| {
                    let (label, kind) = crate::winshell::volume_info(&p);
                    Disk {
                        total: fs4::total_space(&p).unwrap_or(0),
                        free: fs4::available_space(&p).unwrap_or(0),
                        label,
                        kind,
                        path: p,
                    }
                })
                .collect()
        }
        #[cfg(not(windows))]
        {
            vec![Disk {
                total: fs4::total_space("/").unwrap_or(0),
                free: fs4::available_space("/").unwrap_or(0),
                label: "System".into(),
                kind: "fixed".into(),
                path: "/".into(),
            }]
        }
    })
    .await
    .unwrap_or_default()
}

/* ---------------- search ---------------- */

/// "*.png", "IMG_??.jpg" or a plain substring; case-insensitive
pub fn matches(name: &str, query: &str) -> bool {
    let (n, q) = (name.to_lowercase(), query.to_lowercase());
    if !q.contains(['*', '?']) {
        return n.contains(&q);
    }
    fn glob(n: &[char], q: &[char]) -> bool {
        match (q.first(), n.first()) {
            (None, None) => true,
            (Some('*'), _) => glob(n, &q[1..]) || (!n.is_empty() && glob(&n[1..], q)),
            (Some('?'), Some(_)) => glob(&n[1..], &q[1..]),
            (Some(a), Some(b)) if a == b => glob(&n[1..], &q[1..]),
            _ => false,
        }
    }
    let (n, q): (Vec<char>, Vec<char>) = (n.chars().collect(), q.chars().collect());
    glob(&n, &q)
}

#[derive(Serialize, Clone)]
struct SearchBatch {
    op: u64,
    items: Vec<Entry>,
    scanned: u64,
    done: bool,
}

pub fn walk_search(root: &Path, query: &str, hidden: bool, cancel: &AtomicBool, mut send: impl FnMut(Vec<Entry>, u64, bool)) -> u64 {
    const LIMIT: u64 = 5000;
    let mut stack = vec![root.to_path_buf()];
    let (mut found, mut scanned) = (0u64, 0u64);
    let mut batch = Vec::new();
    let mut last = Instant::now();
    'outer: while let Some(dir) = stack.pop() {
        let Ok(rd) = fs::read_dir(&dir) else { continue };
        for item in rd.flatten() {
            if cancel.load(Ordering::Relaxed) {
                break 'outer;
            }
            scanned += 1;
            let name = item.file_name().to_string_lossy().into_owned();
            let Ok(meta) = fs::symlink_metadata(item.path()) else { continue };
            let h = is_hidden(&name, &meta);
            if h && !hidden {
                continue;
            }
            if meta.is_dir() {
                stack.push(item.path());
            }
            if matches(&name, query) {
                batch.push(Entry {
                    path: to_string(&item.path()),
                    is_dir: meta.is_dir(),
                    size: if meta.is_dir() { 0 } else { meta.len() },
                    modified: ms(meta.modified()),
                    hidden: h,
                    name,
                });
                found += 1;
                if found >= LIMIT {
                    break 'outer;
                }
            }
            if last.elapsed() > Duration::from_millis(120) && (!batch.is_empty() || scanned % 2000 == 0) {
                send(std::mem::take(&mut batch), scanned, false);
                last = Instant::now();
            }
        }
    }
    send(batch, scanned, true);
    found
}

#[tauri::command]
pub async fn search(app: AppHandle, ops: State<'_, Ops>, op: u64, root: String, query: String, hidden: bool) -> Result<u64, String> {
    let flag = ops.start(op);
    let r = tauri::async_runtime::spawn_blocking(move || {
        walk_search(Path::new(&root), &query, hidden, &flag, |items, scanned, done| {
            let _ = app.emit("search-batch", SearchBatch { op, items, scanned, done });
        })
    })
    .await
    .map_err(|e| e.to_string());
    ops.end(op);
    r
}

/* ---------------- create, compress, preview ---------------- */

#[tauri::command]
pub fn new_file(dir: String, name: String) -> Result<String, String> {
    let target = unique_target(Path::new(&dir), std::ffi::OsStr::new(&name));
    fs::File::create_new(&target).map_err(|e| e.to_string())?;
    Ok(to_string(&target))
}

pub fn do_compress(paths: &[String]) -> Result<String, String> {
    let first = Path::new(paths.first().ok_or("Nothing to compress")?);
    let base = first.parent().ok_or("Can't compress a drive")?.to_path_buf();
    let stem = if paths.len() == 1 {
        first.file_stem().unwrap_or_default().to_string_lossy().into_owned()
    } else {
        base.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "Archive".into())
    };
    let target = unique_target(&base, std::ffi::OsStr::new(&format!("{stem}.zip")));
    let file = fs::File::create(&target).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).large_file(true);
    let result: Result<(), String> = (|| {
        for p in paths {
            let mut stack = vec![PathBuf::from(p)];
            while let Some(cur) = stack.pop() {
                let rel = cur.strip_prefix(&base).map_err(|e| e.to_string())?;
                let name = rel.to_string_lossy().replace('\\', "/");
                let meta = fs::symlink_metadata(&cur).map_err(|e| e.to_string())?;
                if meta.is_dir() {
                    zip.add_directory(format!("{name}/"), opts).map_err(|e| e.to_string())?;
                    for e in fs::read_dir(&cur).map_err(|e| e.to_string())?.flatten() {
                        stack.push(e.path());
                    }
                } else if cur != target {
                    zip.start_file(name, opts).map_err(|e| e.to_string())?;
                    io::copy(&mut fs::File::open(&cur).map_err(|e| e.to_string())?, &mut zip).map_err(|e| e.to_string())?;
                }
            }
        }
        zip.finish().map(|_| ()).map_err(|e| e.to_string())
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&target);
        return Err(e);
    }
    Ok(to_string(&target))
}

#[tauri::command]
pub async fn compress(paths: Vec<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || do_compress(&paths)).await.map_err(|e| e.to_string())?
}

/// First 24 KB of a text file for the preview pane; None for binary files
#[tauri::command]
pub fn read_text(path: String) -> Option<String> {
    let mut f = fs::File::open(path).ok()?;
    let mut buf = vec![0u8; 24 * 1024];
    let n = f.read(&mut buf).ok()?;
    buf.truncate(n);
    if buf.iter().take(4096).any(|&b| b == 0) {
        return None;
    }
    Some(String::from_utf8_lossy(&buf).into_owned())
}

/* ---------------- live folder watching ---------------- */

/// One watcher per window: the folder the active tab is showing
#[derive(Default)]
pub struct Watchers(pub Mutex<HashMap<String, notify::RecommendedWatcher>>);

#[derive(Serialize, Clone)]
struct FsChanged {
    window: String,
    path: String,
}

#[tauri::command]
pub fn watch(app: AppHandle, window: tauri::Window, watchers: State<'_, Watchers>, path: Option<String>) -> Result<(), String> {
    use notify::Watcher;
    let label = window.label().to_string();
    let mut map = watchers.0.lock().unwrap();
    map.remove(&label);
    let Some(path) = path else { return Ok(()) };
    let (l2, p2) = (label.clone(), path.clone());
    let mut w = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            if !matches!(ev.kind, notify::EventKind::Access(_)) {
                let _ = app.emit("fs-changed", FsChanged { window: l2.clone(), path: p2.clone() });
            }
        }
    })
    .map_err(|e| e.to_string())?;
    w.watch(Path::new(&path), notify::RecursiveMode::NonRecursive).map_err(|e| e.to_string())?;
    map.insert(label, w);
    Ok(())
}

/* ---------------- attributes ---------------- */

#[tauri::command]
pub fn set_attrs(path: String, readonly: Option<bool>, hidden: Option<bool>) -> Result<(), String> {
    let p = Path::new(&path);
    if let Some(ro) = readonly {
        let mut perm = fs::metadata(p).map_err(|e| e.to_string())?.permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        perm.set_readonly(ro);
        fs::set_permissions(p, perm).map_err(|e| e.to_string())?;
    }
    if let Some(h) = hidden {
        #[cfg(windows)]
        {
            use std::os::windows::ffi::OsStrExt;
            use windows_sys::Win32::Storage::FileSystem::{GetFileAttributesW, SetFileAttributesW, FILE_ATTRIBUTE_HIDDEN, INVALID_FILE_ATTRIBUTES};
            let w: Vec<u16> = p.as_os_str().encode_wide().chain(Some(0)).collect();
            let cur = unsafe { GetFileAttributesW(w.as_ptr()) };
            if cur == INVALID_FILE_ATTRIBUTES {
                return Err("Couldn't read this item's attributes".into());
            }
            let next = if h { cur | FILE_ATTRIBUTE_HIDDEN } else { cur & !FILE_ATTRIBUTE_HIDDEN };
            if unsafe { SetFileAttributesW(w.as_ptr(), next) } == 0 {
                return Err("Windows didn't allow changing the hidden attribute".into());
            }
        }
        #[cfg(not(windows))]
        {
            let _ = h;
            return Err("Hidden attribute is Windows only".into());
        }
    }
    Ok(())
}

/// Entries for specific paths (used to show items dropped in from other apps)
#[tauri::command]
pub fn entries(paths: Vec<String>) -> Vec<Entry> {
    paths.iter().filter_map(|p| entry_for(Path::new(p))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(name);
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        root
    }
    fn s(p: &Path) -> String { to_string(p) }
    fn run(paths: Vec<String>, dest: &Path, copy: bool, c: Conflict) -> Result<TransferResult, String> {
        let never = AtomicBool::new(false);
        let mut ticks = 0;
        let r = do_transfer(1, paths, s(dest), copy, c, &never, &mut |_p| ticks += 1);
        assert!(ticks >= 2);
        r
    }

    #[test]
    fn transfer_rules() {
        let root = tmp("nx_ops_transfer");
        let (a, b) = (root.join("a"), root.join("b"));
        fs::create_dir_all(a.join("sub/deep")).unwrap();
        fs::create_dir_all(&b).unwrap();
        fs::write(a.join("x.txt"), "hello").unwrap();
        fs::write(a.join("sub/deep/y.txt"), "y").unwrap();
        fs::write(b.join("x.txt"), "existing").unwrap();

        // keep both
        let r = run(vec![s(&a.join("x.txt"))], &b, false, Conflict::Both).unwrap();
        assert_eq!(r.done, 1);
        assert_eq!(r.pairs[0].1, s(&b.join("x (2).txt")));
        assert_eq!(fs::read_to_string(b.join("x.txt")).unwrap(), "existing");
        // skip
        fs::write(a.join("x.txt"), "again").unwrap();
        let r = run(vec![s(&a.join("x.txt"))], &b, true, Conflict::Skip).unwrap();
        assert_eq!((r.done, r.skipped), (0, 1));
        // recursive copy keeps the source, progress counts bytes
        let r = run(vec![s(&a.join("sub"))], &b, true, Conflict::Both).unwrap();
        assert_eq!(r.done, 1);
        assert!(a.join("sub/deep/y.txt").exists() && b.join("sub/deep/y.txt").exists());
        // into itself refused
        assert!(run(vec![s(&a.join("sub"))], &a.join("sub/deep"), false, Conflict::Both).is_err());
        // move back (undo)
        let moved = run(vec![s(&a.join("x.txt"))], &root, false, Conflict::Both).unwrap();
        let back = do_move_back(moved.pairs.iter().map(|(o, c)| (o.clone(), c.clone())).collect()).unwrap();
        assert_eq!(back.len(), 1);
        assert_eq!(fs::read_to_string(a.join("x.txt")).unwrap(), "again");
        // cancelled copy leaves nothing half-written
        let flag = AtomicBool::new(true);
        let r = do_transfer(2, vec![s(&a.join("sub"))], s(&root), true, Conflict::Both, &flag, &mut |_| {}).unwrap();
        assert!(r.cancelled && r.done == 0);
        assert!(!root.join("sub").exists());
        // conflicts listing
        assert_eq!(conflicts(vec![s(&a.join("x.txt"))], s(&b), true), vec!["x.txt".to_string()]);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn search_compress_text() {
        let root = tmp("nx_ops_search");
        fs::create_dir_all(root.join("pics/2026")).unwrap();
        fs::write(root.join("pics/2026/IMG_01.png"), "x").unwrap();
        fs::write(root.join("pics/notes.txt"), "hello world").unwrap();
        fs::write(root.join(".secret.png"), "x").unwrap();
        let never = AtomicBool::new(false);
        let mut hits = Vec::new();
        let n = walk_search(&root, "*.png", false, &never, |items, _, _| hits.extend(items.into_iter().map(|e| e.name)));
        assert_eq!((n, hits), (1, vec!["IMG_01.png".to_string()]));
        assert!(matches("IMG_01.png", "img_??.PNG") && matches("Report Final.docx", "final") && !matches("a.txt", "*.png"));

        let z = do_compress(&[s(&root.join("pics"))]).unwrap();
        assert!(z.ends_with("pics.zip"));
        let mut arc = zip::ZipArchive::new(fs::File::open(&z).unwrap()).unwrap();
        assert!(arc.by_name("pics/2026/IMG_01.png").is_ok());

        assert_eq!(read_text(s(&root.join("pics/notes.txt"))).as_deref(), Some("hello world"));
        fs::write(root.join("bin.dat"), [0u8, 1, 2]).unwrap();
        assert_eq!(read_text(s(&root.join("bin.dat"))), None);
        let f = new_file(s(&root), "New text document.txt".into()).unwrap();
        assert!(Path::new(&f).exists());
        assert!(new_file(s(&root), "New text document.txt".into()).unwrap().ends_with("New text document (2).txt"));
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn attrs_and_entries() {
        let root = tmp("nx_ops_attrs");
        let f = root.join("lock.txt");
        fs::write(&f, "x").unwrap();
        set_attrs(s(&f), Some(true), None).unwrap();
        assert!(fs::metadata(&f).unwrap().permissions().readonly());
        set_attrs(s(&f), Some(false), None).unwrap();
        assert!(!fs::metadata(&f).unwrap().permissions().readonly());
        let e = entries(vec![s(&f), s(&root.join("missing"))]);
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].name, "lock.txt");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn recycle_and_restore() {
        let root = tmp("nx_ops_trash");
        let f = root.join("bin-me.txt");
        fs::write(&f, "z").unwrap();
        if trash::delete(&f).is_err() {
            return; // no trash on this machine
        }
        assert!(!f.exists());
        let restored = do_trash_restore_paths(&[s(&f)]).unwrap();
        assert_eq!(restored, vec![s(&f)]);
        assert_eq!(fs::read_to_string(&f).unwrap(), "z");
        fs::remove_dir_all(&root).unwrap();
    }
}
