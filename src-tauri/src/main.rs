// Hide the console window on Windows release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri_plugin_opener::OpenerExt;

mod sound;
mod ops;
mod themes;
mod winshell;
use ops::unique_target;

#[derive(Serialize, Clone)]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: u64, // ms since epoch, 0 if unknown
    pub hidden: bool,
}

#[derive(Serialize)]
struct Place {
    name: String,
    path: String,
    kind: String, // "home" | "folder" | "drive"
}

#[derive(Serialize)]
struct Crumb {
    name: String,
    path: String,
}

pub(crate) fn to_string(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

#[cfg(windows)]
pub(crate) fn is_hidden(name: &str, meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    name.starts_with('.') || meta.file_attributes() & (HIDDEN | SYSTEM) != 0
}

#[cfg(not(windows))]
pub(crate) fn is_hidden(name: &str, _meta: &fs::Metadata) -> bool {
    name.starts_with('.')
}

#[tauri::command]
fn list_dir(path: String) -> Result<Vec<Entry>, String> {
    let read = fs::read_dir(&path).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for item in read.flatten() {
        let name = item.file_name().to_string_lossy().into_owned();
        // symlink_metadata first so broken links don't drop out; follow links for type/size
        let meta = match fs::metadata(item.path()).or_else(|_| item.metadata()) {
            Ok(m) => m,
            Err(_) => continue,
        };
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        out.push(Entry {
            hidden: is_hidden(&name, &meta),
            path: to_string(&item.path()),
            is_dir: meta.is_dir(),
            size: if meta.is_dir() { 0 } else { meta.len() },
            modified,
            name,
        });
    }
    Ok(out)
}

#[tauri::command]
fn places() -> Vec<Place> {
    let mut v = Vec::new();
    let mut push = |name: &str, p: Option<PathBuf>, kind: &str| {
        if let Some(p) = p {
            if p.exists() {
                v.push(Place { name: name.into(), path: to_string(&p), kind: kind.into() });
            }
        }
    };
    push("Home", dirs::home_dir(), "home");
    push("Desktop", dirs::desktop_dir(), "folder");
    push("Documents", dirs::document_dir(), "folder");
    push("Downloads", dirs::download_dir(), "folder");
    push("Pictures", dirs::picture_dir(), "folder");
    push("Music", dirs::audio_dir(), "folder");
    push("Videos", dirs::video_dir(), "folder");
    v
}

#[tauri::command]
fn drives() -> Vec<Place> {
    #[cfg(windows)]
    {
        (b'A'..=b'Z')
            .map(|c| format!("{}:\\", c as char))
            .filter(|p| Path::new(p).exists())
            .map(|p| Place { name: p.trim_end_matches('\\').to_string(), path: p, kind: "drive".into() })
            .collect()
    }
    #[cfg(not(windows))]
    {
        vec![Place { name: "/".into(), path: "/".into(), kind: "drive".into() }]
    }
}

#[tauri::command]
fn home() -> String {
    dirs::home_dir().map(|p| to_string(&p)).unwrap_or_else(|| "/".into())
}

#[tauri::command]
fn parent(path: String) -> Option<String> {
    Path::new(&path).parent().map(to_string)
}

#[tauri::command]
fn crumbs(path: String) -> Vec<Crumb> {
    let mut v: Vec<Crumb> = Path::new(&path)
        .ancestors()
        .map(|a| Crumb {
            name: a
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| to_string(a).trim_end_matches(['\\', '/']).to_string()),
            path: to_string(a),
        })
        .filter(|c| !c.path.is_empty())
        .collect();
    v.reverse();
    if let Some(first) = v.first_mut() {
        if first.name.is_empty() {
            first.name = "/".into();
        }
    }
    v
}

#[tauri::command]
fn resolve(path: String) -> Result<String, String> {
    let p = PathBuf::from(path.trim());
    let p = fs::canonicalize(&p).map_err(|e| e.to_string())?;
    if !p.is_dir() {
        return Err("Not a folder".into());
    }
    let s = to_string(&p);
    // canonicalize on Windows returns \\?\C:\..., strip that prefix
    Ok(s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s))
}

#[tauri::command]
fn open_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_folder(dir: String, name: String) -> Result<String, String> {
    let base = Path::new(&dir);
    let mut target = base.join(&name);
    let mut n = 2;
    while target.exists() {
        target = base.join(format!("{name} ({n})"));
        n += 1;
    }
    fs::create_dir(&target).map_err(|e| e.to_string())?;
    Ok(to_string(&target))
}

#[tauri::command]
fn rename(path: String, new_name: String) -> Result<String, String> {
    if new_name.is_empty() || new_name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
        return Err("That name has characters Windows doesn't allow".into());
    }
    let src = Path::new(&path);
    let dst = src.with_file_name(&new_name);
    if dst.exists() {
        return Err("Something with that name already exists".into());
    }
    fs::rename(src, &dst).map_err(|e| e.to_string())?;
    Ok(to_string(&dst))
}

#[tauri::command]
fn recycle(paths: Vec<String>) -> Result<(), String> {
    trash::delete_all(&paths).map_err(|e| e.to_string())
}

/* ---------------- extracting archives ---------------- */

const ARCHIVE_EXTS: [&str; 6] = [".tar.gz", ".tgz", ".tar", ".zip", ".7z", ".jar"];

fn archive_ext(p: &Path) -> Option<&'static str> {
    let n = p.file_name()?.to_string_lossy().to_lowercase();
    ARCHIVE_EXTS.iter().copied().find(|e| n.ends_with(e))
}

fn unpack(src: &Path, ext: &str, out: &Path) -> Result<(), String> {
    let file = fs::File::open(src).map_err(|e| e.to_string())?;
    match ext {
        ".zip" | ".jar" => zip::ZipArchive::new(file)
            .and_then(|mut z| z.extract(out))
            .map_err(|e| e.to_string()),
        ".7z" => sevenz_rust2::decompress_file(src, out).map_err(|e| e.to_string()),
        ".tar" => tar::Archive::new(file).unpack(out).map_err(|e| e.to_string()),
        _ => tar::Archive::new(flate2::read::GzDecoder::new(file)).unpack(out).map_err(|e| e.to_string()),
    }
}

/// Extracts one archive next to itself. If the archive holds a single top-level item it's
/// placed directly; otherwise everything goes into a folder named after the archive.
/// Works in a hidden staging folder so a failure never leaves half-extracted files behind.
fn extract_one(src: &Path, dest: &Path, smart: bool) -> Result<PathBuf, String> {
    let ext = archive_ext(src).ok_or("Not an archive I can open")?;
    let name = src.file_name().unwrap().to_string_lossy().into_owned();
    let stem = name[..name.len() - ext.len()].to_string();
    let nanos = std::time::SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let staging = dest.join(format!(".nx-extract-{nanos}"));
    fs::create_dir(&staging).map_err(|e| e.to_string())?;

    let result: Result<PathBuf, String> = (|| {
        unpack(src, ext, &staging)?;
        let items: Vec<_> = fs::read_dir(&staging).map_err(|e| e.to_string())?.flatten().collect();
        if smart && items.len() == 1 {
            let only = &items[0];
            let target = unique_target(dest, &only.file_name());
            fs::rename(only.path(), &target).map_err(|e| e.to_string())?;
            fs::remove_dir(&staging).map_err(|e| e.to_string())?;
            Ok(target)
        } else {
            let target = unique_target(dest, std::ffi::OsStr::new(if stem.is_empty() { "Extracted" } else { &stem }));
            fs::rename(&staging, &target).map_err(|e| e.to_string())?;
            Ok(target)
        }
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    result.map_err(|e| format!("{name}: {e}"))
}

#[tauri::command]
async fn extract(paths: Vec<String>, mode: Option<String>) -> Result<Vec<String>, String> {
    let smart = mode.as_deref() != Some("folder");
    tauri::async_runtime::spawn_blocking(move || {
        let mut made = Vec::new();
        let mut errors = Vec::new();
        for p in paths {
            let src = PathBuf::from(&p);
            let dest = src.parent().map(Path::to_path_buf).unwrap_or_default();
            match extract_one(&src, &dest, smart) {
                Ok(t) => made.push(to_string(&t)),
                Err(e) => errors.push(e),
            }
        }
        if errors.is_empty() { Ok(made) } else { Err(errors.join("\n")) }
    })
    .await
    .map_err(|e| e.to_string())?
}

/* ---------------- default file manager (Windows) ---------------- */

#[cfg(windows)]
mod default_fm {
    use std::path::{Path, PathBuf};
    use winreg::{enums::*, RegKey};

    const VERB: &str = "nothingexplorer";
    // "This PC" — Win+E and the taskbar Explorer button open this
    const WIN_E: &str = r"Software\Classes\CLSID\{52205fd8-5dfb-447d-801a-d0b52f2e83e1}";

    fn hkcu() -> RegKey { RegKey::predef(HKEY_CURRENT_USER) }

    pub fn registered_exe() -> Option<String> {
        let cmd: String = hkcu()
            .open_subkey(format!(r"Software\Classes\Directory\shell\{VERB}\command"))
            .ok()?
            .get_value("")
            .ok()?;
        cmd.split('"').nth(1).map(str::to_string)
    }

    pub fn is_set() -> bool {
        hkcu()
            .open_subkey(r"Software\Classes\Directory\shell")
            .and_then(|k| k.get_value::<String, _>(""))
            .map(|v| v == VERB)
            .unwrap_or(false)
    }

    /// Copies the app into %LOCALAPPDATA%\Programs so folder-opening keeps working
    /// even if the downloaded copy is moved or deleted. Returns the installed exe path.
    fn install_copy() -> std::io::Result<PathBuf> {
        let cur = std::env::current_exe()?;
        let dir = dirs::data_local_dir().unwrap_or_default().join("Programs").join("Nothing Explorer");
        let target = dir.join("Nothing Explorer.exe");
        if cur != target {
            std::fs::create_dir_all(&dir)?;
            std::fs::copy(&cur, &target)?;
            let dll = cur.with_file_name("WebView2Loader.dll");
            if dll.exists() {
                std::fs::copy(&dll, dir.join("WebView2Loader.dll"))?;
            }
        }
        Ok(target)
    }

    pub fn set() -> std::io::Result<()> {
        let exe = install_copy()?;
        let exe = exe.to_string_lossy();
        let hk = hkcu();
        for class in ["Directory", "Drive"] {
            let (shell, _) = hk.create_subkey(format!(r"Software\Classes\{class}\shell"))?;
            shell.set_value("", &VERB)?;
            let (verb, _) = shell.create_subkey(VERB)?;
            verb.set_value("", &"Open in Nothing Explorer")?;
            let (cmd, _) = verb.create_subkey("command")?;
            cmd.set_value("", &format!("\"{exe}\" \"%1\""))?;
        }
        let (cmd, _) = hk.create_subkey(format!(r"{WIN_E}\shell\opennewwindow\command"))?;
        cmd.set_value("", &format!("\"{exe}\""))?;
        cmd.set_value("DelegateExecute", &"")?;
        Ok(())
    }

    /// Puts Windows Explorer back. Only removes keys this app wrote.
    pub fn unset() -> std::io::Result<()> {
        let hk = hkcu();
        for class in ["Directory", "Drive"] {
            if let Ok(shell) = hk.open_subkey_with_flags(format!(r"Software\Classes\{class}\shell"), KEY_ALL_ACCESS) {
                if shell.get_value::<String, _>("").map(|v| v == VERB).unwrap_or(false) {
                    let _ = shell.delete_value("");
                }
                let _ = shell.delete_subkey_all(VERB);
            }
        }
        let ours = hk
            .open_subkey(format!(r"{WIN_E}\shell\opennewwindow\command"))
            .and_then(|k| k.get_value::<String, _>(""))
            .map(|v| v.contains("Nothing Explorer"))
            .unwrap_or(false);
        if ours {
            hk.delete_subkey_all(WIN_E)?;
        }
        Ok(())
    }

    /// If the registered copy went missing or is from an older build than this one, this one takes its place,
    /// so folders keep opening, and in the version you started.
    pub fn heal() {
        if !is_set() { return; }
        let time = |p: &Path| std::fs::metadata(p).and_then(|m| m.modified()).ok();
        let old = match (registered_exe().and_then(|p| time(Path::new(&p))), std::env::current_exe().ok().and_then(|p| time(&p))) {
            (None, _) => true,
            (Some(theirs), Some(ours)) => ours.duration_since(theirs).map(|d| d.as_secs() > 2).unwrap_or(false),
            _ => false,
        };
        if old { let _ = set(); }
    }
}

#[derive(Serialize)]
struct DefaultStatus {
    supported: bool,
    enabled: bool,
}

#[tauri::command]
fn default_status() -> DefaultStatus {
    #[cfg(windows)]
    return DefaultStatus { supported: true, enabled: default_fm::is_set() };
    #[cfg(not(windows))]
    DefaultStatus { supported: false, enabled: false }
}

#[tauri::command]
fn set_default(enable: bool) -> Result<bool, String> {
    #[cfg(windows)]
    {
        let r = if enable { default_fm::set() } else { default_fm::unset() };
        r.map_err(|e| e.to_string())?;
        Ok(default_fm::is_set())
    }
    #[cfg(not(windows))]
    {
        let _ = enable;
        Err("Only available on Windows".into())
    }
}

/* ---------------- launching with a folder ---------------- */

/// The folder Windows asked us to open ("Nothing Explorer.exe" "C:\some\folder"), if any
fn path_from_args(args: &[String]) -> Option<String> {
    args.iter()
        .skip(1)
        .find(|a| !a.starts_with("--"))
        .map(|a| a.trim_matches('"').to_string())
        .filter(|a| Path::new(a).is_dir())
}

#[tauri::command]
fn startup_path() -> Option<String> {
    path_from_args(&std::env::args().collect::<Vec<_>>())
}

/// A small sound for something that just happened on the page.
#[tauri::command]
fn sfx(kind: &str, v: f32) { if let Some(k) = sound::Kind::from(kind) { sound::say(k, v); } }
#[tauri::command]
fn sfx_set(on: bool, kit: String, vol: f32) { sound::configure(sound::Set { on, kit, vol }); }

fn main() {
    // Rescue switch: "Nothing Explorer.exe --restore-explorer" puts Windows Explorer back
    if std::env::args().any(|a| a == "--restore-explorer") {
        #[cfg(windows)]
        let _ = default_fm::unset();
        return;
    }
    #[cfg(windows)]
    default_fm::heal();

    use tauri::{Emitter, Manager};
    tauri::Builder::default()
        // a second launch (double-clicked folder, Win+E) opens a tab in the running window instead
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
            let _ = app.emit("open-path", path_from_args(&argv));
        }))
        .plugin(tauri_plugin_opener::init())
        .manage(ops::Ops::default())
        .manage(ops::Watchers::default())
        .invoke_handler(tauri::generate_handler![
            list_dir, places, drives, home, parent, crumbs, resolve,
            open_path, create_folder, rename, recycle,
            extract, default_status, set_default, startup_path,
            ops::transfer, ops::cancel_op, ops::conflicts, ops::move_back, ops::delete_permanently,
            ops::trash_list, ops::trash_restore, ops::trash_restore_paths, ops::trash_purge, ops::trash_empty,
            ops::stat, ops::folder_size, ops::disk_space, ops::disks, ops::search,
            ops::new_file, ops::compress, ops::read_text, ops::watch, ops::set_attrs, ops::entries,
            themes::dotbar_theme, themes::wallpaper_theme, themes::wothing_look, themes::own_glass, sfx, sfx_set,
            winshell::shell_verb, winshell::open_with, winshell::open_terminal, winshell::reveal_in_explorer,
            winshell::set_wallpaper, winshell::create_shortcut, winshell::sys_clip_set, winshell::sys_clip_get
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nothing Explorer");
}

#[cfg(test)]
mod extract_tests {
    use super::*;
    use std::io::Write;

    fn make_zip(path: &Path, entries: &[(&str, &str)]) {
        let mut z = zip::ZipWriter::new(fs::File::create(path).unwrap());
        for (name, body) in entries {
            z.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(body.as_bytes()).unwrap();
        }
        z.finish().unwrap();
    }

    #[test]
    fn extract_rules() {
        let root = std::env::temp_dir().join("nx_extract_test");
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();

        // several top-level items -> folder named after the archive
        make_zip(&root.join("pics.zip"), &[("a.txt", "A"), ("b/c.txt", "C")]);
        let out = extract_one(&root.join("pics.zip"), &root, true).unwrap();
        assert_eq!(out, root.join("pics"));
        assert_eq!(fs::read_to_string(root.join("pics/b/c.txt")).unwrap(), "C");

        // again -> never overwrites
        assert_eq!(extract_one(&root.join("pics.zip"), &root, true).unwrap(), root.join("pics (2)"));

        // single top-level folder -> placed directly
        make_zip(&root.join("proj.zip"), &[("proj/readme.md", "hi"), ("proj/src/x.rs", "x")]);
        assert_eq!(extract_one(&root.join("proj.zip"), &root, true).unwrap(), root.join("proj"));
        assert!(root.join("proj/src/x.rs").exists());
        // "always a folder" mode wraps even a single folder
        assert_eq!(extract_one(&root.join("proj.zip"), &root, false).unwrap(), root.join("proj (2)"));
        assert!(root.join("proj (2)/proj/readme.md").exists());

        // tar.gz
        {
            let gz = flate2::write::GzEncoder::new(fs::File::create(root.join("logs.tar.gz")).unwrap(), flate2::Compression::default());
            let mut t = tar::Builder::new(gz);
            for (n, body) in [("one.log", "1"), ("two.log", "2")] {
                let mut h = tar::Header::new_gnu();
                h.set_size(body.len() as u64);
                h.set_mode(0o644);
                h.set_cksum();
                t.append_data(&mut h, n, body.as_bytes()).unwrap();
            }
            t.into_inner().unwrap().finish().unwrap();
        }
        assert_eq!(extract_one(&root.join("logs.tar.gz"), &root, true).unwrap(), root.join("logs"));
        assert_eq!(fs::read_to_string(root.join("logs/two.log")).unwrap(), "2");

        // malicious zip with "../" must not write outside, and leaves no staging folder
        make_zip(&root.join("evil.zip"), &[("../escaped.txt", "bad")]);
        let _ = extract_one(&root.join("evil.zip"), &root, true);
        assert!(!root.parent().unwrap().join("escaped.txt").exists());
        assert!(!fs::read_dir(&root).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with(".nx-extract")));

        // not an archive
        fs::write(root.join("plain.txt"), "x").unwrap();
        assert!(extract_one(&root.join("plain.txt"), &root, true).is_err());

        // command-line folder parsing
        let args = vec!["app.exe".to_string(), format!("\"{}\"", root.display())];
        assert_eq!(path_from_args(&args), Some(root.display().to_string()));
        assert_eq!(path_from_args(&["app.exe".into(), "::{20D04FE0}".into()]), None);

        fs::remove_dir_all(&root).unwrap();
    }
}
