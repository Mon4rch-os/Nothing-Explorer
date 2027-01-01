"use strict";
// Nothing Explorer — app logic. Depends on settings.js and core.js.

/* ================= state ================= */
const state = {
  cwd: "", entries: [], view: [], back: [], fwd: [], sel: new Set(), anchor: -1, query: "",
  searchOp: 0, searchDone: true, scanned: 0,
  sort: { key: "name", asc: true },
  places: [], drives: [], disks: [],
  tabs: [], active: 0, closedTabs: [],
  clip: null,              // { paths: Set, cut: bool, at: ms }
  undo: [], redo: [],
  rowEls: new Map(),       // path -> row element
  renaming: false, loading: false,
};
const TAB_KEYS = ["cwd", "entries", "back", "fwd", "sel", "anchor", "query", "searchOp", "searchDone", "scanned"];
let opSeq = Math.floor(Date.now() % 1e6) * 10;

/* ================= locations ================= */
const PC = "nx:pc", TRASH = "nx:trash";
const searchLoc = (root, q) => `nx:search:${root}\u0001${q}`;
const parseSearch = (c) => { const [root, q] = c.slice(10).split("\u0001"); return { root, q }; };
const locKind = (c = state.cwd) => (c === PC ? "pc" : c === TRASH ? "trash" : c.startsWith("nx:search:") ? "search" : "fs");
const isFs = () => locKind() === "fs";
const canWrite = () => locKind() === "fs";

async function loadEntries(cwd) {
  const k = locKind(cwd);
  if (k === "fs") return invoke("list_dir", { path: cwd });
  if (k === "trash") {
    const items = await invoke("trash_list");
    return items.map((t) => ({ name: t.name, path: "trash:" + t.id, id: t.id, orig: t.path, location: t.location, modified: t.deleted, is_dir: t.is_dir, size: t.size, hidden: false, trash: true }));
  }
  if (k === "pc") {
    state.disks = await invoke("disks").catch(() => []);
    renderSidebar();
    const drives = state.disks.map((d) => ({
      name: `${d.label || (d.kind === "removable" ? "USB Drive" : d.kind === "network" ? "Network Drive" : "Local Disk")} (${d.path.replace(/\\$/, "")})`,
      path: d.path, is_dir: true, kind: "drive", size: 0, modified: 0, hidden: false, total: d.total, free: d.free, dkind: d.kind,
    }));
    const places = state.places.filter((p) => p.kind !== "home").map((p) => ({ name: p.name, path: p.path, is_dir: true, kind: "place", size: 0, modified: 0, hidden: false }));
    return [...places, ...drives];
  }
  return state.entries; // search keeps streaming into the same array
}

function locTitle() {
  const k = locKind();
  if (k === "pc") return "This PC";
  if (k === "trash") return "Recycle Bin";
  if (k === "search") return "Search";
  const place = state.places.find((p) => samePath(p.path, state.cwd));
  if (place) return place.name;
  const disk = state.disks.find((d) => samePath(d.path, state.cwd));
  if (disk) return disk.label ? `${disk.label} ${disk.path.slice(0, 2)}` : disk.path.slice(0, 2);
  return baseName(state.cwd);
}

/* ================= navigation ================= */
let loadTimer = 0;
async function go(path, { push = true, keepSel = false, dir = "fwd", quiet = false } = {}) {
  const changed = !samePath(state.cwd, path); if (changed && !quiet) Sfx.say("go");
  clearTimeout(loadTimer);
  if (changed && !quiet) loadTimer = setTimeout(() => { state.loading = true; paintSub(); }, 180);
  try {
    if (changed && locKind() === "search" && !state.searchDone) { invoke("cancel_op", { op: state.searchOp }).catch(() => {}); state.searchDone = true; }
    if (changed && locKind(path) === "search") startSearch(path);
    const prevPaths = quiet ? new Set(state.entries.map((e) => e.path)) : null;
    const entries = await loadEntries(path);
    clearTimeout(loadTimer);
    state.loading = false;
    const apply = async () => {
      if (push && state.cwd && changed) { state.back.push(state.cwd); state.fwd = []; }
      const scroll = $("list").scrollTop;
      state.cwd = path;
      if (locKind(path) !== "search") state.entries = entries;
      if (changed) {
        if (locKind(path) !== "search") { state.query = ""; $("search").value = ""; $("searchbox").classList.remove("has-text"); }
        state.sel.clear(); state.anchor = -1;
      } else if (!keepSel) { state.sel.clear(); state.anchor = -1; }
      renderChrome();
      renderList();
      $("list").scrollTop = changed ? 0 : scroll;
      if (changed) { saveTabs(); animateTitle(); }
      if (prevPaths && S.liveUpdates) flashPaths(state.entries.filter((e) => !prevPaths.has(e.path)).map((e) => e.path));
    };
    if (changed && !quiet) await transition(dir, apply); else await apply();
    if (changed) { if (!motionFull() || !S.pageSlide || !document.startViewTransition) animateRows(dir); watchCwd(); paintDisk(); }
    updatePreview();
  } catch (err) {
    clearTimeout(loadTimer);
    state.loading = false;
    paintSub();
    if (!quiet) toast(err);
  }
}
const refresh = ({ quiet = true } = {}) => {
  if (!state.cwd || state.renaming || locKind() === "search") return;
  return go(state.cwd, { push: false, keepSel: true, quiet });
};
async function goBack() {
  if (!state.back.length) return;
  state.fwd.push(state.cwd);
  const p = state.back.pop();
  await go(p, { push: false, dir: "back" });
}
async function goFwd() {
  if (!state.fwd.length) return;
  state.back.push(state.cwd);
  await go(state.fwd.pop(), { push: false });
}
async function goUp() {
  const k = locKind();
  if (k === "search") return go(parseSearch(state.cwd).root, { dir: "back" });
  if (k !== "fs") return;
  const p = await invoke("parent", { path: state.cwd });
  const from = state.cwd;
  await go(p || PC, { dir: "back" });
  const i = state.view.findIndex((e) => samePath(e.path, from));
  if (i >= 0) select(i);
}

/* ================= chrome ================= */
async function renderChrome() {
  const k = locKind();
  let crumbs;
  if (k === "fs") crumbs = [{ name: "This PC", path: PC }, ...(await invoke("crumbs", { path: state.cwd }).catch(() => []))];
  else if (k === "search") {
    const { root, q } = parseSearch(state.cwd);
    crumbs = [...(await invoke("crumbs", { path: root }).catch(() => [])), { name: `“${q}”`, path: state.cwd }];
  } else crumbs = [{ name: k === "pc" ? "This PC" : "Recycle Bin", path: state.cwd }];
  const box = $("crumbs");
  box.replaceChildren();
  crumbs.forEach((c, i) => {
    if (i) box.append(el("span", "sep", "/"));
    const b = el("button", "", c.name);
    b.dataset.path = c.path;
    b.onclick = (ev) => { ev.stopPropagation(); if (!samePath(c.path, state.cwd)) go(c.path, { dir: i < crumbs.length - 1 ? "back" : "fwd" }); };
    box.append(b);
  });
  box.scrollLeft = box.scrollWidth;
  $("title").textContent = locTitle();
  document.title = $("title").textContent + " — Nothing Explorer";
  const t = curTab();
  if (t) { t.title = $("title").textContent; t.cwd = state.cwd; }
  renderTabs();
  $("btn-back").disabled = !state.back.length;
  $("btn-fwd").disabled = !state.fwd.length;
  $("btn-up").disabled = k === "pc" || k === "trash";
  $("btn-new").disabled = !canWrite();
  document.querySelectorAll(".sidebar li button").forEach((b) => b.classList.toggle("active", samePath(b.dataset.path, state.cwd)));
  renderHeadActions();
  paintSub();
}

function animateTitle() {
  const h = $("title");
  if (!motionFull() || !S.titleFlicker) return;
  h.replaceChildren(...[...h.textContent].map((ch) => {
    const s = el("span", "", ch);
    anim(s, [{ opacity: 0 }, { opacity: 1, offset: 0.45 }, { opacity: 0.3, offset: 0.65 }, { opacity: 1 }], { duration: 320, delay: 40 + Math.random() * 240, easing: "steps(4)" });
    return s;
  }));
}
function animateRows(dir) {
  if (motionOff()) return;
  if (S.motion === "reduced" || !S.rowStagger) return void anim($("list"), [{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
  const dx = dir === "back" ? -14 : dir === "fwd" ? 14 : 0, dy = dir === "tab" ? 8 : 0;
  [...$("list").querySelectorAll(".row")].slice(0, 40).forEach((row, i) =>
    anim(row, [{ opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(.99)` }, { opacity: 1, transform: "none" }], { duration: 300, delay: i * 11 }));
}

function paintSub() {
  const sub = $("subtitle");
  sub.replaceChildren();
  const k = locKind();
  const loader = () => { const l = el("span", "loader"); for (let i = 0; i < 9; i++) l.append(el("i")); return l; };
  if (state.loading) sub.append(loader());
  if (k === "search") {
    if (!state.searchDone) sub.append(loader());
    const { root } = parseSearch(state.cwd);
    sub.append(el("span", "", `${plural(state.entries.length, "result")} in ${baseName(root)}${state.searchDone ? "" : ` · ${state.scanned.toLocaleString()} scanned`}`));
    return;
  }
  const n = state.view.length;
  if (k === "pc") return sub.append(el("span", "", plural(state.disks.length, "drive")));
  if (k === "trash") {
    const bytes = state.entries.reduce((a, e) => a + (e.size || 0), 0);
    return sub.append(el("span", "", `${plural(n, "item")}${bytes ? " · " + fmtSize(bytes) : ""}`));
  }
  const dirs = state.view.filter((e) => e.is_dir).length;
  sub.append(el("span", "", `${plural(n, "item")}${dirs && dirs !== n ? ` · ${plural(dirs, "folder")}` : ""}`));
}

function renderHeadActions() {
  const box = $("head-actions");
  box.replaceChildren();
  const k = locKind();
  if (k === "trash") {
    const r = el("button", "pill", "Restore all");
    r.onclick = () => restoreTrash(state.entries);
    const e = el("button", "pill danger", "Empty bin");
    e.onclick = emptyTrash;
    if (state.entries.length) box.append(r, e);
  } else if (k === "search" && !state.searchDone) {
    const s = el("button", "pill", "Stop");
    s.onclick = () => invoke("cancel_op", { op: state.searchOp });
    box.append(s);
  }
}

/* ================= columns, sorting, grouping ================= */
const COLS = {
  name: { label: "Name", w: "minmax(0, 3fr)" },
  modified: { label: "Modified", w: "minmax(0, 1.4fr)", get: (e) => fmtDate(e.modified) },
  type: { label: "Type", w: "minmax(0, .8fr)", get: typeLabel },
  size: { label: "Size", w: "84px", get: (e) => fmtSize(e.size, e.is_dir), right: true },
  location: { label: "Location", w: "minmax(0, 1.7fr)", get: (e) => e.location },
  deleted: { label: "Deleted", w: "minmax(0, 1.3fr)", get: (e) => fmtDate(e.modified) },
};
function activeCols() {
  const k = locKind();
  if (k === "trash") return ["name", "location", "deleted", "size"];
  if (k === "search") return ["name", "location", "modified", "size"];
  return ["name", S.colModified && "modified", S.colType && "type", S.colSize && "size"].filter(Boolean);
}
function renderCols() {
  const cols = activeCols();
  document.documentElement.style.setProperty("--cols", cols.map((c) => COLS[c].w).join(" "));
  const box = $("cols");
  box.replaceChildren(...cols.map((c) => {
    const b = el("button", COLS[c].right ? "right" : "", COLS[c].label);
    const key = c === "deleted" ? "modified" : c;
    b.classList.toggle("sorted", state.sort.key === key);
    b.classList.toggle("asc", state.sort.key === key && state.sort.asc);
    b.onclick = () => setSort(key);
    return b;
  }));
}
function setSort(key, asc) {
  state.sort = { key, asc: asc ?? (state.sort.key === key ? !state.sort.asc : key === "name" || key === "type" || key === "location") };
  try { localStorage.setItem("sort", JSON.stringify(state.sort)); } catch {}
  renderList();
}
$("cols").addEventListener("contextmenu", (ev) => {
  if (locKind() !== "fs") return;
  const t = (k, label) => ({ label, check: S[k], run: () => { S[k] = !S[k]; saveSettings(); renderList(); } });
  showMenu(ev.clientX, ev.clientY, [{ title: "Columns" }, t("colModified", "Modified"), t("colType", "Type"), t("colSize", "Size")]);
});

const DATE_GROUPS = ["Today", "Yesterday", "Earlier this week", "Last week", "Earlier this month", "Last month", "Earlier this year", "A long time ago", "Unknown"];
const SIZE_GROUPS = ["Folders", "Empty", "Tiny (under 16 KB)", "Small (16 KB – 1 MB)", "Medium (1 – 128 MB)", "Large (128 MB – 1 GB)", "Huge (1 – 4 GB)", "Gigantic (over 4 GB)"];
function groupOf(e) {
  const g = S.groupBy;
  if (g === "type") return e.is_dir ? "Folders" : typeLabel(e) + " files";
  if (g === "size") {
    if (e.is_dir) return SIZE_GROUPS[0];
    const s = e.size;
    return SIZE_GROUPS[s === 0 ? 1 : s < 16384 ? 2 : s < 1 << 20 ? 3 : s < 128 << 20 ? 4 : s < 1 << 30 ? 5 : s < 4 * 2 ** 30 ? 6 : 7];
  }
  if (g === "date") {
    if (!e.modified) return "Unknown";
    const now = new Date(), d = new Date(e.modified);
    const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dow = (now.getDay() + 6) % 7;
    const t = e.modified;
    if (t >= day0) return "Today";
    if (t >= day0 - 864e5) return "Yesterday";
    if (t >= day0 - dow * 864e5) return "Earlier this week";
    if (t >= day0 - (dow + 7) * 864e5) return "Last week";
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) return "Earlier this month";
    const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    if (d.getFullYear() === lm.getFullYear() && d.getMonth() === lm.getMonth()) return "Last month";
    if (d.getFullYear() === now.getFullYear()) return "Earlier this year";
    return "A long time ago";
  }
  return "";
}
function groupRank(name) {
  if (S.groupBy === "date") return DATE_GROUPS.indexOf(name);
  if (S.groupBy === "size") return SIZE_GROUPS.indexOf(name);
  return name === "Folders" ? -1 : 0;
}
const grouping = () => S.groupBy !== "none" && locKind() !== "pc";

function computeView() {
  const q = locKind() === "search" ? "" : state.query.trim().toLowerCase();
  const { key, asc } = state.sort;
  const dir = asc ? 1 : -1;
  const cmpName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: S.naturalSort, sensitivity: "base" });
  const grp = grouping();
  state.view = state.entries
    .filter((e) => (S.showHidden || !e.hidden || locKind() === "trash") && (!q || e.name.toLowerCase().includes(q)))
    .map((e) => (grp ? ((e._g = groupOf(e)), e) : e))
    .sort((a, b) => {
      if (grp && a._g !== b._g) return groupRank(a._g) - groupRank(b._g) || a._g.localeCompare(b._g);
      if (locKind() === "pc") return 0;
      if (S.foldersFirst && a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;
      let r = 0;
      if (key === "modified") r = a.modified - b.modified;
      else if (key === "size") r = a.size - b.size;
      else if (key === "type") r = typeLabel(a).localeCompare(typeLabel(b));
      else if (key === "location") r = (a.location || "").localeCompare(b.location || "");
      return (r || cmpName(a, b)) * dir;
    });
}

/* ================= rendering ================= */
const viewMode = () => (locKind() === "pc" ? "pc" : S.view);
const TILE = { s: "96px", m: "124px", l: "168px", xl: "232px" };

function displayName(e) {
  const d = e.name.lastIndexOf(".");
  return !S.showExt && !e.is_dir && d > 0 ? e.name.slice(0, d) : e.name;
}

function makeRow(e, i, mode, cols) {
  const row = el("div", "row" + (mode === "pc" ? " card" : ""));
  row.dataset.i = i;
  if (state.sel.has(e.path)) row.classList.add("sel");
  if (e.hidden) row.classList.add("hidden-item");
  if (state.clip?.cut && state.clip.paths.has(e.path)) row.classList.add("cut");
  if (mode === "pc") {
    row.innerHTML = e.kind === "drive" ? dotIcon("drive") : dotIcon(DOT_ICONS[e.name.toLowerCase()] ? e.name.toLowerCase() : "folder");
    const ct = el("div", "ct");
    ct.append(el("div", "nm", e.name));
    if (e.kind === "drive" && e.total) {
      ct.insertAdjacentHTML("beforeend", dotBar(1 - e.free / e.total));
      ct.append(el("div", "cap", `${fmtSize(e.free)} free of ${fmtSize(e.total)}`));
    } else ct.append(el("div", "cap", e.kind === "drive" ? "Drive" : "Folder"));
    row.append(ct);
    return row;
  }
  const name = el("div", "name");
  name.append(el("span", "chk"));
  if (mode === "grid") {
    const th = el("div", "thumb");
    const x = extOf(e.name);
    if (S.thumbnails && !e.is_dir && !e.trash && IMG_PREVIEW.has(x)) {
      const img = el("img");
      img.loading = "lazy";
      img.decoding = "async";
      img.src = fileSrc(e.path);
      img.onerror = () => { th.innerHTML = iconForEntry(e); };
      th.append(img);
    } else {
      th.innerHTML = iconForEntry(e);
      if (!e.is_dir && x && S.icons === "tags") th.append(el("span", "tag", x.slice(0, 4).toUpperCase()));
    }
    name.append(th);
  } else if (S.icons === "tags" && !e.is_dir) {
    name.append(el("span", "tag", (extOf(e.name) || "—").slice(0, 4).toUpperCase()));
  } else {
    name.insertAdjacentHTML("beforeend", iconForEntry(e));
  }
  name.append(el("span", "nm", displayName(e)));
  row.append(name);
  if (mode !== "grid") for (const c of cols.slice(1)) {
    const cell = el("div", "meta" + (COLS[c].right ? " right" : ""), COLS[c].get(e));
    if (c === "location") cell.title = e.location;
    row.append(cell);
  }
  return row;
}

function renderList() {
  computeView();
  const mode = viewMode();
  const cols = activeCols();
  $("main").dataset.view = mode;
  const list = $("list");
  list.dataset.view = mode;
  document.documentElement.style.setProperty("--tile", TILE[S.gridSize] || TILE.m);
  if (mode === "details") renderCols();
  const frag = document.createDocumentFragment();
  frag.append($("glider"));
  state.rowEls = new Map();
  let lastG = null;
  const grp = (grouping() && mode !== "list") || mode === "pc";
  state.view.forEach((e, i) => {
    if (mode === "pc") e._g = e.kind === "drive" ? "Devices and drives" : "Folders";
    if (grp && e._g !== lastG) {
      lastG = e._g;
      const g = el("div", "group");
      g.append(el("span", "", e._g), el("span", "", String(state.view.filter((x) => x._g === e._g).length)));
      frag.append(g);
    }
    const row = makeRow(e, i, mode, cols);
    state.rowEls.set(e.path, row);
    frag.append(row);
  });
  list.replaceChildren(frag);
  listGlider.hide();
  const empty = $("empty");
  empty.replaceChildren();
  if (!state.view.length && !state.loading) {
    const k = locKind();
    const msg = k === "trash" ? "Recycle Bin is empty" : k === "search" ? (state.searchDone ? "No results" : "Searching") : state.query ? "No matches" : "This folder is empty";
    empty.insertAdjacentHTML("beforeend", dotIcon(k === "trash" ? "trash" : k === "search" ? "search" : "folder"));
    empty.append(el("span", "", msg));
  }
  paintSub();
  updateStatus();
  updateDock();
}

function flashPaths(paths) {
  for (const p of paths) {
    const row = [...state.rowEls].find(([k]) => samePath(k, p))?.[1];
    if (!row) continue;
    row.classList.remove("flash"); void row.offsetWidth; row.classList.add("flash");
    if (motionFull()) anim(row, [{ transform: "scale(.96)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 360, easing: SPRING });
  }
}
// rows fold away before a delete or move refreshes the list
function animateOut(paths) {
  if (!motionFull()) return Promise.resolve();
  const rows = paths.map((p) => state.rowEls.get(p)).filter(Boolean);
  rows.forEach((r) => r.classList.add("leaving"));
  const grid = viewMode() !== "details";
  const anims = rows.map((r, i) => anim(r, grid
    ? [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.85)" }]
    : [{ opacity: 1, transform: "none", height: r.offsetHeight + "px" }, { opacity: 0, transform: "translateX(-18px)", height: "0px" }],
  { duration: 220, delay: Math.min(i, 12) * 14, fill: "forwards" }));
  return Promise.all(anims.map((a) => a?.finished.catch(() => {})));
}

/* ================= status, dock, selection ================= */
function updateStatus() {
  const n = state.view.length, s = state.sel.size;
  let txt = plural(n, "item");
  if (s) {
    const bytes = selected().filter((e) => !e.is_dir).reduce((a, e) => a + (e.size || 0), 0);
    txt += `  ·  ${s} selected` + (bytes ? `  ·  ${fmtSize(bytes)}` : "");
  }
  rollText($("status-count"), txt);
}
const diskCache = new Map();
async function paintDisk() {
  const box = $("status-disk");
  const k = locKind();
  const p = k === "fs" ? state.cwd : k === "search" ? parseSearch(state.cwd).root : null;
  if (!p) return box.replaceChildren();
  const root = /^[a-z]:/i.test(p) ? p.slice(0, 2) + "\\" : "/";
  let d = diskCache.get(root);
  if (!d || Date.now() - d.at > 30000) {
    try { const [total, free] = await invoke("disk_space", { path: root }); d = { total, free, at: Date.now() }; diskCache.set(root, d); }
    catch { return box.replaceChildren(); }
  }
  box.innerHTML = dotBar(1 - d.free / d.total, 20);
  box.append(el("span", "", `${root.replace(/\\$/, "")} · ${fmtSize(d.free)} free`));
}

const selected = () => state.view.filter((e) => state.sel.has(e.path));
function paintSelection() {
  for (const [p, r] of state.rowEls) r.classList.toggle("sel", state.sel.has(p));
  updateStatus();
  updateDock();
  updatePreview();
}
function select(i, { toggle = false, range = false, keep = false } = {}) {
  if (state.anchor !== i || toggle) Sfx.say("pick");
  if (i < 0 || i >= state.view.length) return;
  if (range && state.anchor >= 0) {
    const [a, b] = [Math.min(state.anchor, i), Math.max(state.anchor, i)];
    if (!toggle && !keep) state.sel.clear();
    for (let k = a; k <= b; k++) state.sel.add(state.view[k].path);
  } else if (toggle) {
    const p = state.view[i].path;
    state.sel.has(p) ? state.sel.delete(p) : state.sel.add(p);
    state.anchor = i;
  } else {
    state.sel.clear();
    state.sel.add(state.view[i].path);
    state.anchor = i;
  }
  paintSelection();
  state.rowEls.get(state.view[i].path)?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function selectAll() { Sfx.say("pick"); state.sel = new Set(state.view.map((e) => e.path)); paintSelection(); }
function selectNone() { state.sel.clear(); paintSelection(); }
function invertSel() { state.sel = new Set(state.view.filter((e) => !state.sel.has(e.path)).map((e) => e.path)); paintSelection(); }

let dockShown = false;
function updateDock() {
  const d = $("dock");
  const items = selected();
  const k = locKind();
  const show = S.selectionDock && items.length > 0 && k !== "pc" && !drag.active;
  if (!show) {
    if (dockShown) {
      dockShown = false;
      const a = anim(d, [{ opacity: 1 }, { opacity: 0, transform: "translate(-50%, 16px) scale(.96)" }], { duration: 180, fill: "forwards" });
      if (a) a.onfinish = () => { if (!dockShown) d.hidden = true; a.cancel(); }; else d.hidden = true;
      $("toast").classList.remove("dock-up");
    }
    return;
  }
  d.className = "dock glass liquid";
  d.replaceChildren();
  const cnt = el("span", "cnt");
  const b = el("b", "", String(items.length));
  cnt.append(b, ` selected`);
  d.append(cnt);
  const add = (label, run, cls = "") => { const x = el("button", cls, label); x.onclick = run; d.append(x); };
  if (k === "trash") {
    add("Restore", () => restoreTrash(selected()));
    add("Delete forever", () => deleteForever(selected()), "danger");
  } else {
    if (items.length === 1) add("Open", () => openEntry(items[0]));
    add("Cut", () => clipSet(true));
    add("Copy", () => clipSet(false));
    if (items.length === 1) add("Rename", () => startRename(items[0]));
    if (items.some(isArchive)) add("Extract", extractSelected);
    add("Delete", () => recycleSelected(), "danger");
  }
  d.append(el("span", "sepv"));
  const more = el("button", "", "•••");
  more.onclick = () => { const r = more.getBoundingClientRect(); showMenu(r.left, r.top - 8 - 340, itemMenu(items[0], items.length > 1)); };
  d.append(more);
  if (!dockShown) {
    dockShown = true;
    d.hidden = false;
    anim(d, [{ opacity: 0, transform: "translate(-50%, 24px) scale(.94)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { duration: 420, easing: SPRING });
  } else if (motionFull()) anim(b, [{ transform: "translateY(60%)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 300, easing: SPRING });
  $("toast").classList.add("dock-up");
}

/* ================= preview pane ================= */
let pvTimer = 0, pvKey = "";
function updatePreview() {
  if (!S.previewPane) return;
  clearTimeout(pvTimer);
  pvTimer = setTimeout(renderPreview, 110);
}
async function renderPreview() {
  const body = $("pv-body");
  const items = selected();
  const key = items.length === 1 ? items[0].path : `${state.cwd}|${items.length}`;
  if (key === pvKey && body.childElementCount) return;
  pvKey = key;
  const box = el("div", "pv-swap");
  box.style.cssText = "display:flex;flex-direction:column;gap:14px";
  const kv = (pairs) => { const d = el("dl", "kv"); for (const [k, v] of pairs) if (v) d.append(el("dt", "", k), el("dd", "", v)); return d; };
  if (items.length === 1) {
    const e = items[0];
    const media = el("div", "pv-media");
    const x = extOf(e.name), k = kindOf(e);
    const pairs = [["Type", typeLabel(e)], ["Size", fmtSize(e.size, e.is_dir)], [e.trash ? "Deleted" : "Modified", fmtLong(e.modified)], [e.trash ? "From" : "Location", e.trash ? e.location : dirName(e.path)]];
    if (!e.trash && !e.is_dir && IMG_PREVIEW.has(x)) {
      const img = el("img");
      img.src = fileSrc(e.path);
      img.onload = () => { if (pvKey === key) dl.append(el("dt", "", "Dimensions"), el("dd", "", `${img.naturalWidth} × ${img.naturalHeight}`)); };
      img.onerror = () => { media.innerHTML = iconForEntry(e); };
      media.append(img);
    } else if (!e.trash && k === "video" && /^(mp4|webm|m4v|mov)$/.test(x)) {
      const v = el("video"); v.src = fileSrc(e.path); v.controls = true; v.muted = true; v.preload = "metadata"; media.append(v);
    } else if (!e.trash && k === "audio") {
      media.innerHTML = iconForEntry(e);
      const a = el("audio"); a.src = fileSrc(e.path); a.controls = true; a.preload = "metadata"; media.append(a);
      media.style.cssText = "display:flex;flex-direction:column;align-items:center";
    } else if (!e.trash && x === "pdf") {
      const f = el("iframe"); f.src = fileSrc(e.path); media.append(f);
    } else media.innerHTML = iconForEntry(e);
    box.append(media);
    const t = el("div");
    t.append(el("div", "pv-name", e.name), el("div", "pv-kind", e.trash ? "In Recycle Bin" : typeLabel(e)));
    box.append(t);
    if (!e.trash && !e.is_dir && TEXT_PREVIEW.has(x) && (e.size || 0) < 50 * 2 ** 20) {
      const text = await invoke("read_text", { path: e.path }).catch(() => null);
      if (pvKey !== key) return;
      if (text != null) box.insertBefore(el("pre", "pv-text", text || "(empty)"), t.nextSibling), media.remove();
    }
    const dl = kv(pairs);
    box.append(dl);
    if (!e.trash && e.kind !== "drive") {
      invoke("stat", { path: e.path }).then((st) => {
        if (pvKey !== key) return;
        dl.append(el("dt", "", "Created"), el("dd", "", fmtLong(st.created)));
        if (st.items != null) dl.append(el("dt", "", "Contains"), el("dd", "", plural(st.items, "item")));
      }).catch(() => {});
    }
    const acts = el("div", "pv-actions");
    const btn = (l, f) => { const b = el("button", "pill", l); b.onclick = f; acts.append(b); };
    if (e.trash) btn("Restore", () => restoreTrash([e]));
    else {
      btn("Open", () => openEntry(e));
      if (!e.is_dir) btn("Open with", () => invoke("open_with", { path: e.path }).catch(toast));
      btn("Properties", () => showProps([e]));
    }
    box.append(acts);
  } else {
    const media = el("div", "pv-media");
    media.innerHTML = dotIcon(items.length ? "file" : locKind() === "trash" ? "trash" : locKind() === "pc" ? "pc" : "folder");
    box.append(media);
    const t = el("div");
    t.append(el("div", "pv-name", items.length ? `${items.length} items selected` : $("title").textContent), el("div", "pv-kind", items.length ? "Selection" : "Folder"));
    box.append(t);
    const list = items.length ? items : state.view;
    const files = list.filter((e) => !e.is_dir);
    box.append(kv([["Items", String(list.length)], ["Folders", String(list.length - files.length)], ["Files", String(files.length)], ["Size", fmtSize(files.reduce((a, e) => a + (e.size || 0), 0)) + (list.length - files.length ? " + folders" : "")]]));
  }
  body.replaceChildren(box);
}
function togglePreview(force) {
  Sfx.say("go");
  S.previewPane = force ?? !S.previewPane;
  saveSettings();
  const p = $("preview");
  $("btn-pane").classList.toggle("on", S.previewPane);
  if (S.previewPane) {
    p.hidden = false;
    pvKey = "";
    renderPreview();
    anim(p, [{ opacity: 0, transform: "translateX(24px)", width: "0px" }, { opacity: 1, transform: "none", width: S.paneWidth + "px" }], { duration: 360, easing: SPRING });
  } else {
    const a = anim(p, [{ opacity: 1, width: p.offsetWidth + "px" }, { opacity: 0, transform: "translateX(24px)", width: "0px" }], { duration: 220, fill: "forwards" });
    if (a) a.onfinish = () => { if (!S.previewPane) p.hidden = true; a.cancel(); }; else p.hidden = true;
  }
}
$("btn-pane").onclick = () => togglePreview();
$("pv-resize").addEventListener("mousedown", (ev) => {
  ev.preventDefault();
  const x0 = ev.clientX, w0 = S.paneWidth;
  document.body.classList.add("resizing");
  const mv = (e) => { S.paneWidth = Math.round(Math.min(560, Math.max(220, w0 - (e.clientX - x0)))); document.documentElement.style.setProperty("--pv-w", S.paneWidth + "px"); };
  const up = () => { document.body.classList.remove("resizing"); removeEventListener("mousemove", mv); removeEventListener("mouseup", up); saveSettings(); };
  addEventListener("mousemove", mv);
  addEventListener("mouseup", up);
});

/* ================= opening ================= */
async function openEntry(e) {
  if (!e) return;
  if (e.trash) return showProps([e]);
  if (e.is_dir) return go(e.path);
  try { await invoke("open_path", { path: e.path }); } catch (err) { toast(err); }
}
function openInNewWindow(path) {
  try {
    const W = T.webviewWindow?.WebviewWindow;
    if (!W) throw new Error("New windows aren't available here");
    const w = new W("w-" + Date.now(), {
      url: "index.html?path=" + encodeURIComponent(path || state.cwd),
      title: "Nothing Explorer", width: Math.max(900, innerWidth), height: Math.max(560, innerHeight),
      minWidth: 640, minHeight: 420, decorations: false, transparent: true, shadow: true,
    });
    w.once?.("tauri://error", (e) => toast(e.payload || "Couldn't open a new window"));
  } catch (err) { toast(err.message || err); }
}

/* ================= rename, create ================= */
function startRename(e) {
  if (!e || e.trash || e.kind) return;
  const row = state.rowEls.get(e.path);
  if (!row) return;
  const label = row.querySelector(".nm");
  const input = el("input", "rename");
  input.value = e.name;
  label.replaceWith(input);
  input.focus();
  const dot = e.is_dir ? -1 : e.name.lastIndexOf(".");
  input.setSelectionRange(0, dot > 0 ? dot : e.name.length);
  let done = false;
  state.renaming = true;
  const finish = async (commit) => {
    if (done) return;
    done = true;
    state.renaming = false;
    const name = input.value.trim();
    if (commit && name && name !== e.name) {
      try {
        const np = await invoke("rename", { path: e.path, newName: name });
        pushUndo({ type: "rename", from: e.path, to: np });
        state.sel = new Set([np]);
        await refresh();
        flashPaths([np]);
        $("list").focus();
        return;
      } catch (err) { toast(err); }
    }
    renderList();
    $("list").focus();
  };
  input.onkeydown = (ev) => {
    ev.stopPropagation();
    if (ev.key === "Enter") finish(true);
    if (ev.key === "Escape") finish(false);
    if (ev.key === "Tab") { ev.preventDefault(); finish(true).then(() => { const i = state.view.findIndex((x) => x.name === input.value.trim()); const n = state.view[i + (ev.shiftKey ? -1 : 1)]; if (n) { select(state.view.indexOf(n)); startRename(n); } }); }
  };
  input.onblur = () => finish(true);
  input.onmousedown = input.onclick = input.ondblclick = (ev) => ev.stopPropagation();
}
async function batchRename(items) {
  const base = await prompt1(`Rename ${items.length} items`, items[0].name.replace(/\.[^.]+$/, ""), { selectStem: false });
  if (!base) return;
  const made = [];
  for (const [i, e] of items.entries()) {
    const d = e.is_dir ? -1 : e.name.lastIndexOf(".");
    const ext = d > 0 ? e.name.slice(d) : "";
    try { const np = await invoke("rename", { path: e.path, newName: `${base} (${i + 1})${ext}` }); made.push({ from: e.path, to: np }); } catch (err) { toast(err); break; }
  }
  if (made.length) pushUndo({ type: "batch", ops: made.map((m) => ({ type: "rename", ...m })) });
  state.sel = new Set(made.map((m) => m.to));
  await refresh();
  flashPaths(made.map((m) => m.to));
}
async function createItem(kind) {
  if (!canWrite()) return;
  try {
    const p = kind === "folder"
      ? await invoke("create_folder", { dir: state.cwd, name: "New folder" })
      : await invoke("new_file", { dir: state.cwd, name: { text: "New text document.txt", md: "New note.md", empty: "New file" }[kind] });
    pushUndo({ type: "new", path: p });
    state.query = ""; $("search").value = "";
    await refresh();
    const i = state.view.findIndex((e) => samePath(e.path, p));
    if (i >= 0) { select(i); flashPaths([p]); startRename(state.view[i]); }
  } catch (err) { toast(err); }
}
const newMenu = () => [
  { label: "Folder", key: "Ctrl+Shift+N", run: () => createItem("folder") },
  { label: "Text document", run: () => createItem("text") },
  { label: "Markdown note", run: () => createItem("md") },
  { label: "Empty file", run: () => createItem("empty") },
];
$("btn-new").onclick = () => { const r = $("btn-new").getBoundingClientRect(); showMenu(r.left, r.bottom + 6, newMenu()); };

/* ================= delete, recycle bin ================= */
async function recycleSelected({ confirmed = false } = {}) {
  if (locKind() === "trash") return deleteForever(selected());
  const items = selected().filter((e) => !e.kind);
  if (!items.length) return;
  if (S.confirmDelete && !confirmed) {
    const ok = await ask(`Recycle ${items.length === 1 ? items[0].name : plural(items.length, "item")}?`, "You can restore them from the Recycle Bin.", [
      { label: "Cancel", value: false }, { label: "Move to Recycle Bin", value: true, danger: true, primary: true }]);
    if (!ok) return;
  }
  const paths = items.map((e) => e.path);
  await animateOut(paths);
  try {
    await invoke("recycle", { paths });
    pushUndo({ type: "recycle", paths });
    state.sel.clear();
    toast(`${plural(items.length, "item")} moved to Recycle Bin`, { action: { label: "Undo", run: undo } });
  } catch (err) { toast(err); }
  await refresh();
}
async function deleteForever(items) {
  items = items.filter((e) => !e.kind);
  if (!items.length) return;
  if (S.confirmPermanent) {
    const ok = await ask(`Delete ${items.length === 1 ? items[0].name : plural(items.length, "item")} forever?`, "This can't be undone.", [
      { label: "Cancel", value: false }, { label: "Delete forever", value: true, danger: true, primary: true }], { icon: dotIcon("trash") });
    if (!ok) return;
  }
  const paths = items.map((e) => e.path);
  await animateOut(paths);
  try {
    if (items[0].trash) await invoke("trash_purge", { ids: items.map((e) => e.id) });
    else await invoke("delete_permanently", { paths });
    toast(`${plural(items.length, "item")} deleted forever`);
  } catch (err) { toast(err); }
  state.sel.clear();
  await refresh();
}
async function restoreTrash(items) {
  if (!items.length) return;
  await animateOut(items.map((e) => e.path));
  try {
    const restored = await invoke("trash_restore", { ids: items.map((e) => e.id) });
    pushUndo({ type: "restore", paths: restored });
    toast(`Restored ${plural(restored.length, "item")}`, { action: { label: "Show", run: () => go(dirName(restored[0])) } });
  } catch (err) { toast(err); }
  state.sel.clear();
  await refresh();
}
async function emptyTrash() {
  const ok = await ask("Empty the Recycle Bin?", `${plural(state.entries.length, "item")} will be deleted forever.`, [
    { label: "Cancel", value: false }, { label: "Empty bin", value: true, danger: true, primary: true }], { icon: dotIcon("trash") });
  if (!ok) return;
  await animateOut(state.view.map((e) => e.path));
  try { await invoke("trash_empty"); toast("Recycle Bin emptied"); } catch (err) { toast(err); }
  await refresh();
}

/* ================= jobs with progress ================= */
const jobs = new Map();
function startJob(op, title) {
  const j = { op, title, el: null, started: performance.now(), samples: [], timer: 0, last: null };
  j.timer = setTimeout(() => showJob(j), S.progressAfter);
  jobs.set(op, j);
  return j;
}
function showJob(j) {
  if (j.el) return;
  const c = el("div", "job glass liquid indet");
  const top = el("div", "jt");
  const x = el("button");
  x.innerHTML = X_ICON;
  x.title = "Cancel";
  x.onclick = () => invoke("cancel_op", { op: j.op });
  top.append(el("b", "", j.title), x);
  const bar = el("div", "bar");
  bar.append(el("i"));
  c.append(top, el("div", "js", "Starting…"), bar);
  $("jobs").append(c);
  anim(c, [{ opacity: 0, transform: "translateY(14px) scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: SPRING });
  j.el = c;
  if (j.last) paintJob(j, j.last);
}
function paintJob(j, p) {
  j.last = p;
  if (!j.el) return;
  const bytes = p.total_bytes > 0;
  const frac = bytes ? p.done_bytes / p.total_bytes : p.total_items ? p.done_items / p.total_items : 0;
  j.el.classList.toggle("indet", !bytes && !p.total_items);
  j.el.querySelector(".bar i").style.width = (frac * 100).toFixed(1) + "%";
  const now = performance.now();
  j.samples.push([now, p.done_bytes]);
  while (j.samples.length > 2 && now - j.samples[0][0] > 3000) j.samples.shift();
  const [t0, b0] = j.samples[0];
  const speed = now > t0 ? ((p.done_bytes - b0) / (now - t0)) * 1000 : 0;
  let line = `${Math.round(frac * 100)}%`;
  if (bytes) line += ` · ${fmtSize(p.done_bytes)} of ${fmtSize(p.total_bytes)}`;
  if (speed > 0 && bytes) {
    line += ` · ${fmtSize(speed)}/s`;
    const eta = (p.total_bytes - p.done_bytes) / speed;
    if (eta > 2) line += ` · ${eta < 60 ? Math.round(eta) + " s" : Math.round(eta / 60) + " min"} left`;
  }
  j.el.querySelector(".js").textContent = (p.current ? p.current + " · " : "") + line;
}
function endJob(j) {
  clearTimeout(j.timer);
  jobs.delete(j.op);
  if (!j.el) return;
  j.el.querySelector(".bar i").style.width = "100%";
  const a = anim(j.el, [{ opacity: 1 }, { opacity: 0, transform: "translateX(30px)" }], { duration: 260, delay: 250, fill: "forwards" });
  const c = j.el;
  if (a) a.onfinish = () => c.remove(); else c.remove();
}
T.event.listen("op-progress", (e) => { const j = jobs.get(e.payload.op); if (j) paintJob(j, e.payload); });

/* ================= transfer (move / copy) ================= */
async function askConflict(names, destName) {
  const list = names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");
  return ask(`${plural(names.length, "item")} already in ${destName}`, list, [
    { label: "Cancel", value: null },
    { label: "Skip", value: "skip" },
    { label: "Replace", value: "replace", danger: true },
    { label: "Keep both", value: "both", primary: true },
  ]);
}
async function doTransfer(paths, dest, copy, { name } = {}) {
  name = name || baseName(dest);
  paths = paths.filter((p) => copy || !samePath(dirName(p), dest));
  if (!paths.length) return;
  let conflict = S.conflict === "ask" ? null : S.conflict;
  if (!conflict) {
    const names = await invoke("conflicts", { paths, dest, copy }).catch(() => []);
    if (names.length) { conflict = await askConflict(names, name); if (!conflict) return; }
    else conflict = "both";
  }
  if (!copy) await animateOut(paths.filter((p) => state.rowEls.has(p)));
  const op = ++opSeq;
  const j = startJob(op, `${copy ? "Copying" : "Moving"} ${plural(paths.length, "item")} to ${name}`);
  let made = [];
  try {
    const r = await invoke("transfer", { op, paths, dest, copy, conflict });
    made = r.pairs.map((p) => p[1]);
    if (r.done) {
      pushUndo(copy ? { type: "copy", created: made } : { type: "move", pairs: r.pairs });
      toast(`${copy ? "Copied" : "Moved"} ${plural(r.done, "item")} to ${name}${r.skipped ? ` · ${r.skipped} skipped` : ""}`, { action: { label: "Undo", run: undo } });
    } else if (r.cancelled) toast("Cancelled");
    else if (r.skipped) toast(`${plural(r.skipped, "item")} skipped`);
    if (r.errors.length) toast(r.errors.slice(0, 4).join("\n"));
    if (!copy) state.sel.clear();
  } catch (err) { toast(err); }
  endJob(j);
  await refresh();
  if (samePath(dest, state.cwd)) { state.sel = new Set(made); paintSelection(); flashPaths(made); }
}

/* ================= undo / redo ================= */
function pushUndo(op) { state.undo.push(op); if (state.undo.length > 60) state.undo.shift(); state.redo = []; }
async function runInverse(op) {
  switch (op.type) {
    case "rename": { const np = await invoke("rename", { path: op.to, newName: baseName(op.from) }); return { type: "rename", from: op.to, to: np }; }
    case "move": { const back = await invoke("move_back", { pairs: op.pairs }); return { type: "move", pairs: back.map(([cur, now]) => [cur, now]) }; }
    case "copy": case "new": {
      const paths = op.created || [op.path];
      await invoke("recycle", { paths });
      return { type: "unrecycle", paths, was: op };
    }
    case "unrecycle": { await invoke("trash_restore_paths", { paths: op.paths }); return op.was; }
    case "recycle": { const r = await invoke("trash_restore_paths", { paths: op.paths }); return { type: "rerecycle", paths: r }; }
    case "rerecycle": { await invoke("recycle", { paths: op.paths }); return { type: "recycle", paths: op.paths }; }
    case "restore": { await invoke("recycle", { paths: op.paths }); return { type: "recycle-restore", paths: op.paths }; }
    case "recycle-restore": { const r = await invoke("trash_restore_paths", { paths: op.paths }); return { type: "restore", paths: r }; }
    case "batch": { const inv = []; for (const o of [...op.ops].reverse()) inv.push(await runInverse(o)); return { type: "batch", ops: inv }; }
  }
}
const OP_NAMES = { rename: "rename", move: "move", copy: "copy", new: "new item", recycle: "delete", restore: "restore", batch: "rename", unrecycle: "undo", rerecycle: "restore", "recycle-restore": "restore" };
async function undo() {
  const op = state.undo.pop();
  if (!op) { Sfx.say("fail"); return toast("Nothing to undo"); }
  setTimeout(() => Sfx.say("undo"), 0);
  try { const inv = await runInverse(op); state.redo.push(inv); toast(`Undid ${OP_NAMES[op.type] || "change"}`, { action: { label: "Redo", run: redo } }); }
  catch (err) { toast(err); }
  await refresh();
}
async function redo() {
  const op = state.redo.pop();
  if (!op) { Sfx.say("fail"); return toast("Nothing to redo"); }
  setTimeout(() => Sfx.say("redo"), 0);
  try { const inv = await runInverse(op); state.undo.push(inv); toast(`Redid ${OP_NAMES[inv.type] || "change"}`); }
  catch (err) { toast(err); }
  await refresh();
}

/* ================= clipboard ================= */
function clipSet(cut) {
  const items = selected().filter((e) => !e.trash && !e.kind);
  if (!items.length) return;
  state.clip = { paths: new Set(items.map((e) => e.path)), cut, at: Date.now() }; Sfx.say("copy");
  for (const [p, r] of state.rowEls) r.classList.toggle("cut", cut && state.clip.paths.has(p));
  toast(`${plural(items.length, "item")} ${cut ? "cut" : "copied"}`);
  if (S.systemClipboard) invoke("sys_clip_set", { paths: [...state.clip.paths] }).catch(() => {});
}
async function paste(dest = state.cwd, name) {
  if (locKind(dest) !== "fs") return;
  let paths, cut = false;
  if (S.systemClipboard) {
    const sys = await invoke("sys_clip_get").catch(() => []);
    const ours = state.clip ? [...state.clip.paths] : [];
    const same = sys.length === ours.length && sys.every((p) => ours.some((o) => samePath(o, p)));
    if (sys.length && !same) paths = sys;           // copied in another app, e.g. Windows Explorer
  }
  if (!paths) {
    if (!state.clip?.paths.size) { Sfx.say("fail"); return toast("Clipboard is empty"); }
    paths = [...state.clip.paths];
    cut = state.clip.cut;
    if (cut) state.clip = null;
  }
  Sfx.say("paste");
  await doTransfer(paths, dest, !cut, { name: name || (samePath(dest, state.cwd) ? $("title").textContent : baseName(dest)) });
}
async function copyPath() {
  const items = selected();
  const text = items.length ? items.map((e) => (e.trash ? e.orig : e.path)).join("\n") : state.cwd;
  Sfx.say("copy");
  try { await navigator.clipboard.writeText(text); toast(items.length > 1 ? "Paths copied" : "Path copied"); } catch { toast("Couldn't copy the path"); }
}

/* ================= archives, shell actions ================= */
async function extractSelected() {
  const items = selected().filter(isArchive);
  if (!items.length) return;
  const op = ++opSeq;
  const j = startJob(op, `Extracting ${items.length === 1 ? items[0].name : plural(items.length, "archive")}`);
  try {
    const made = await invoke("extract", { paths: items.map((e) => e.path), mode: S.extractMode });
    if (S.deleteArchive) await invoke("recycle", { paths: items.map((e) => e.path) }).catch(toast);
    pushUndo({ type: "copy", created: made });
    if (S.afterExtract === "open" && made.length === 1) await go(made[0]);
    else {
      await refresh();
      if (S.afterExtract === "select") { state.sel = new Set(made); paintSelection(); }
      flashPaths(made);
    }
    toast(made.length === 1 ? `Extracted to ${baseName(made[0])}` : `Extracted ${plural(made.length, "archive")}`, { action: { label: "Undo", run: undo } });
  } catch (err) { await refresh(); toast(err); }
  endJob(j);
}
async function compressSelected() {
  const items = selected().filter((e) => !e.trash && !e.kind);
  if (!items.length) return;
  const op = ++opSeq;
  const j = startJob(op, `Compressing ${plural(items.length, "item")}`);
  try {
    const zip = await invoke("compress", { paths: items.map((e) => e.path) });
    pushUndo({ type: "new", path: zip });
    await refresh();
    state.sel = new Set([zip]); paintSelection(); flashPaths([zip]);
    toast(`Created ${baseName(zip)}`, { action: { label: "Undo", run: undo } });
  } catch (err) { toast(err); }
  endJob(j);
}
const shell = (cmd, args, ok) => invoke(cmd, args).then((r) => { if (ok) toast(typeof ok === "function" ? ok(r) : ok); return r; }).catch(toast);
async function makeShortcut(e) {
  const lnk = await shell("create_shortcut", { path: e.path });
  if (lnk) { pushUndo({ type: "new", path: lnk }); await refresh(); flashPaths([lnk]); }
}

/* ================= properties ================= */
async function showProps(items) {
  if (!items.length) items = [{ name: $("title").textContent, path: state.cwd, is_dir: true }];
  const one = items.length === 1 ? items[0] : null;
  const op = ++opSeq;
  await openSheet(async (s, close) => {
    const big = el("div", "big");
    const icon = one ? iconForEntry(one) : dotIcon("file", "file");
    big.innerHTML = icon;
    if (one && !one.trash && !one.is_dir && IMG_PREVIEW.has(extOf(one.name))) {
      const img = el("img"); img.src = fileSrc(one.path); img.onload = () => big.firstElementChild.replaceWith(img);
    }
    const t = el("div");
    t.append(el("h3", "", one ? one.name : plural(items.length, "item")), el("div", "pv-kind", one ? (one.trash ? "In Recycle Bin" : typeLabel(one)) : "Selection"));
    big.append(t);
    s.append(big);
    const dl = el("dl", "kv");
    const row = (k, v) => { const dd = el("dd", "", v); dl.append(el("dt", "", k), dd); return dd; };
    s.append(dl);
    const sizeDd = row("Size", "…");
    if (one?.trash) {
      sizeDd.textContent = fmtSize(one.size) || "—";
      row("From", one.location); row("Deleted", fmtLong(one.modified));
    } else if (one) {
      row("Location", dirName(one.path) || one.path);
      const st = await invoke("stat", { path: one.path }).catch(() => null);
      if (st) {
        row("Created", fmtLong(st.created)); row("Modified", fmtLong(st.modified)); row("Accessed", fmtLong(st.accessed));
        if (!st.is_dir) sizeDd.textContent = `${fmtSize(st.size)} (${st.size.toLocaleString()} bytes)`;
        const attrs = el("div");
        const sw = (label, on, key) => {
          const r = el("div", "checkrow"); r.append(el("span", "", label));
          const b = el("button", "switch" + (on ? " on" : ""));
          b.onclick = async () => {
            const next = !b.classList.contains("on");
            try { await invoke("set_attrs", { path: one.path, [key]: next }); b.classList.toggle("on", next); refresh(); } catch (err) { toast(err); }
          };
          r.append(b); attrs.append(r);
        };
        sw("Read-only", st.readonly, "readonly");
        if (isWin) sw("Hidden", st.hidden, "hidden");
        s.append(attrs);
      }
    } else {
      row("Location", dirName(items[0].path));
    }
    if (!one?.trash) {
      const dirs = items.filter((e) => e.is_dir);
      if (!dirs.length) sizeDd.textContent = fmtSize(items.reduce((a, e) => a + (e.size || 0), 0));
      else {
        const l = el("span", "loader"); for (let i = 0; i < 9; i++) l.append(el("i"));
        sizeDd.replaceChildren(l, " Counting…");
        const containsDd = row("Contains", "…");
        invoke("folder_size", { op, paths: items.map((e) => e.path) }).then((r) => {
          sizeDd.textContent = `${fmtSize(r.bytes)} (${r.bytes.toLocaleString()} bytes)`;
          containsDd.textContent = `${plural(r.files, "file")}, ${plural(r.folders, "folder")}`;
        }).catch(() => (sizeDd.textContent = "—"));
      }
    }
    const acts = el("div", "acts");
    if (one && !one.trash && isWin) {
      const w = el("button", "pill", "Windows properties");
      w.onclick = () => shell("shell_verb", { path: one.path, verb: "properties" });
      acts.append(w);
    }
    const c = el("button", "pill primary", "Close");
    c.onclick = () => close(null);
    acts.append(c);
    s.append(acts);
  });
  invoke("cancel_op", { op }).catch(() => {});
}

/* ================= tabs ================= */
const curTab = () => state.tabs[state.active];
const freshTab = (cwd = "") => ({ cwd, entries: [], back: [], fwd: [], sel: new Set(), anchor: -1, query: "", searchOp: 0, searchDone: true, scanned: 0, scroll: 0, title: cwd ? baseName(cwd) : "" });
function stash() {
  const t = curTab();
  if (!t) return;
  TAB_KEYS.forEach((k) => (t[k] = state[k]));
  t.scroll = $("list").scrollTop;
}
async function load(i, { animate = true } = {}) {
  state.active = i;
  const t = curTab();
  TAB_KEYS.forEach((k) => (state[k] = t[k]));
  $("search").value = locKind() === "search" ? parseSearch(state.cwd).q : state.query;
  hideMenu();
  const apply = async () => {
    await renderChrome();
    renderList();
    $("list").scrollTop = t.scroll || 0;
  };
  if (animate) await transition("tab", apply); else await apply();
  saveTabs();
  if (locKind() === "search" && !state.entries.length && state.searchDone) startSearch(state.cwd);
  else await refresh();
  if (animate) animateTitle();
  watchCwd();
  paintDisk();
  updatePreview();
  $("list").focus();
}
async function activate(i) {
  if (i < 0 || i >= state.tabs.length || i === state.active) return;
  Sfx.say("pick");
  stash();
  await load(i);
}
async function newTab(path, { background = false } = {}) {
  path = path || (S.newTabAt === "home" ? null : state.cwd) || (await invoke("home"));
  const t = freshTab(path); Sfx.say("tab");
  t.entering = true;
  const at = state.active + 1;
  if (background) { state.tabs.splice(at, 0, t); renderTabs(); saveTabs(); return; }
  stash();
  state.tabs.splice(at, 0, t);
  await load(at);
}
async function closeTab(i = state.active) {
  const t = state.tabs[i];
  if (!t) return;
  state.closedTabs.push(t.cwd); Sfx.say("untab");
  if (state.tabs.length === 1) {
    if (S.lastTabClose === "window") return appWindow.close();
    state.tabs = [freshTab(await invoke("home"))];
    return load(0);
  }
  const node = t.el;
  if (node?.dataset.closing) return;
  if (node) {
    node.dataset.closing = "1";
    const a = anim(node, [{ maxWidth: node.offsetWidth + "px", opacity: 1 }, { maxWidth: "0px", opacity: 0, paddingLeft: "0px", paddingRight: "0px", marginRight: "-2px" }], { duration: 200, fill: "forwards" });
    if (a) { placeTabGlider(true); await a.finished.catch(() => {}); }
  }
  if (i !== state.active) {
    state.tabs.splice(i, 1);
    if (i < state.active) state.active--;
    renderTabs(); saveTabs();
    return;
  }
  state.tabs.splice(i, 1);
  await load(Math.min(i, state.tabs.length - 1));
}
function reopenTab() { const p = state.closedTabs.pop(); if (p) newTab(p); }

function tabEl(t) {
  if (t.el) return t.el;
  const node = el("div", "tab");
  const label = el("span", "t");
  const x = el("button", "x");
  x.innerHTML = X_ICON;
  x.setAttribute("aria-label", "Close tab");
  const idx = () => state.tabs.indexOf(t);
  x.onclick = (ev) => { ev.stopPropagation(); closeTab(idx()); };
  node.append(label, x);
  node.onclick = () => activate(idx());
  node.onauxclick = (ev) => { if (ev.button === 1) { ev.preventDefault(); closeTab(idx()); } };
  node.onmousedown = (ev) => { if (ev.button === 1) ev.preventDefault(); };
  node.oncontextmenu = (ev) => {
    const i = idx();
    showMenu(ev.clientX, ev.clientY, [
      { label: "New tab", key: "Ctrl+T", run: () => newTab() },
      { label: "Duplicate tab", run: () => newTab(t.cwd) },
      { label: "Open in new window", run: () => openInNewWindow(t.cwd) },
      "-",
      { label: "Close tab", key: "Ctrl+W", run: () => closeTab(i) },
      { label: "Close other tabs", disabled: state.tabs.length < 2, run: () => closeOthers(i) },
      { label: "Close tabs to the right", disabled: i === state.tabs.length - 1, run: () => closeRight(i) },
      { label: "Reopen closed tab", key: "Ctrl+Shift+T", disabled: !state.closedTabs.length, run: reopenTab },
    ]);
  };
  Object.defineProperty(t, "el", { value: node, enumerable: false });
  return node;
}
async function closeOthers(i) {
  const keep = state.tabs[i];
  stash();
  state.tabs.filter((t) => t !== keep).forEach((t) => state.closedTabs.push(t.cwd));
  state.tabs = [keep];
  await load(0, { animate: false });
}
async function closeRight(i) {
  stash();
  state.tabs.splice(i + 1).forEach((t) => state.closedTabs.push(t.cwd));
  if (state.active > i) await load(i, { animate: false }); else { renderTabs(); saveTabs(); }
}
function renderTabs() {
  const box = $("tabs");
  const els = state.tabs.map((t, i) => {
    const node = tabEl(t);
    node.classList.toggle("active", i === state.active);
    node.title = t.cwd.startsWith("nx:") ? t.title : t.cwd;
    node.firstChild.textContent = t.title || baseName(t.cwd);
    if (t.entering) { delete t.entering; anim(node, [{ maxWidth: "0px", opacity: 0, paddingLeft: "0px" }, { maxWidth: "168px", opacity: 1 }], { duration: 320, easing: SPRING }); }
    return node;
  });
  const cur = [...box.querySelectorAll(".tab")];
  if (!(els.length === cur.length && els.every((n, i) => cur[i] === n))) box.replaceChildren($("tab-glider"), ...els);
  placeTabGlider(true);
}
// the black active-tab pill slides between tabs, and follows them while they resize
let glideUntil = 0;
function placeTabGlider(follow) {
  const g = $("tab-glider"), t = state.tabs[state.active]?.el;
  if (!t || !t.isConnected) return (g.style.opacity = "0");
  const box = $("tabs");
  const x = t.offsetLeft, w = t.offsetWidth;
  if (g.style.opacity === "0" || !g.style.width) { g.style.transition = "none"; requestAnimationFrame(() => (g.style.transition = "")); }
  g.style.opacity = "1";
  g.style.transform = `translateX(${x}px)`;
  g.style.width = w + "px";
  t.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (follow) {
    const until = (glideUntil = performance.now() + 420);
    const step = () => {
      if (glideUntil !== until || performance.now() > until) return;
      const tt = state.tabs[state.active]?.el;
      if (tt) { g.style.transform = `translateX(${tt.offsetLeft}px)`; g.style.width = tt.offsetWidth + "px"; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  void box;
}
addEventListener("resize", () => placeTabGlider(false));
function saveTabs() {
  if (!IS_MAIN) return;
  try { localStorage.setItem("tabs", JSON.stringify({ paths: state.tabs.map((t) => t.cwd).filter(Boolean), active: state.active })); } catch {}
}
$("btn-newtab").onclick = () => newTab();

/* ================= path bar ================= */
function editPath() {
  const bar = $("pathbar"), input = $("path-input");
  if (bar.classList.contains("editing")) return;
  bar.classList.add("editing");
  input.value = isFs() ? state.cwd : locKind() === "search" ? parseSearch(state.cwd).root : "";
  input.focus();
  input.select();
}
$("pathbar").onclick = editPath;
$("path-input").onkeydown = async (ev) => {
  ev.stopPropagation();
  if (ev.key === "Escape") { $("pathbar").classList.remove("editing"); $("list").focus(); }
  if (ev.key === "Enter") {
    const v = ev.target.value.trim();
    const special = { "this pc": PC, "recycle bin": TRASH, "shell:recyclebinfolder": TRASH, "shell:mycomputerfolder": PC };
    if (special[v.toLowerCase()]) { $("pathbar").classList.remove("editing"); return go(special[v.toLowerCase()]); }
    try {
      const p = await invoke("resolve", { path: v.replace(/^%userprofile%/i, await invoke("home")) });
      $("pathbar").classList.remove("editing");
      await go(p);
      $("list").focus();
    } catch {
      // not a folder: maybe a file — open it in place
      try { await invoke("open_path", { path: v }); $("pathbar").classList.remove("editing"); } catch (err) { toast(err); }
    }
  }
};
$("path-input").onblur = () => $("pathbar").classList.remove("editing");

/* ================= search ================= */
$("search").oninput = (ev) => {
  $("searchbox").classList.toggle("has-text", !!ev.target.value);
  if (locKind() === "search") return;
  state.query = ev.target.value;
  state.sel.clear(); state.anchor = -1;
  renderList();
};
$("search").onkeydown = (ev) => {
  ev.stopPropagation();
  const v = ev.target.value.trim();
  if (ev.key === "Escape") {
    if (locKind() === "search") return goBack();
    ev.target.value = ""; state.query = ""; $("searchbox").classList.remove("has-text"); renderList(); $("list").focus();
  }
  if (ev.key === "Enter" && v) {
    const root = locKind() === "search" ? parseSearch(state.cwd).root : isFs() ? state.cwd : null;
    if (root) { state.query = ""; go(searchLoc(root, v)); }
  }
  if (ev.key === "ArrowDown") { $("list").focus(); select(0); }
};
function startSearch(loc) {
  const { root, q } = parseSearch(loc);
  const op = ++opSeq;
  state.entries = [];
  state.searchOp = op; state.searchDone = false; state.scanned = 0;
  invoke("search", { op, root, query: q, hidden: S.deepSearchHidden || S.showHidden }).catch(toast);
}
let searchPaint = 0;
T.event.listen("search-batch", ({ payload: b }) => {
  const tab = state.tabs.find((t) => (t === curTab() ? state.searchOp : t.searchOp) === b.op);
  if (!tab) return;
  const live = tab === curTab();
  const target = live ? state : tab;
  for (const e of b.items) { e.location = dirName(e.path); target.entries.push(e); }
  target.scanned = b.scanned;
  if (b.done) target.searchDone = true;
  if (!live) return;
  if (b.done) { cancelAnimationFrame(searchPaint); renderList(); renderHeadActions(); return; }
  if (!searchPaint) searchPaint = requestAnimationFrame(() => { searchPaint = 0; const sc = $("list").scrollTop; renderList(); $("list").scrollTop = sc; });
});

/* ================= context menus ================= */
function viewMenu() {
  const v = (view, size, label, key) => ({ label, key, check: S.view === view && (!size || S.gridSize === size), run: () => setView(view, size) });
  return [
    v("grid", "xl", "Extra large icons", "Ctrl+Shift+1"), v("grid", "l", "Large icons", "Ctrl+Shift+2"),
    v("grid", "m", "Medium icons", "Ctrl+Shift+3"), v("grid", "s", "Small icons", "Ctrl+Shift+4"),
    v("list", null, "List", "Ctrl+Shift+5"), v("details", null, "Details", "Ctrl+Shift+6"),
    "-",
    { label: "Preview pane", key: "Alt+P", check: S.previewPane, run: () => togglePreview() },
    { label: "Thumbnails", check: S.thumbnails, run: () => setOpt("thumbnails") },
    { label: "Item checkboxes", check: S.checkboxes, run: () => setOpt("checkboxes") },
    { label: "File extensions", check: S.showExt, run: () => setOpt("showExt") },
    { label: "Hidden items", check: S.showHidden, run: () => setOpt("showHidden") },
  ];
}
function sortMenu() {
  const s = (k, l) => ({ label: l, check: state.sort.key === k, run: () => setSort(k, state.sort.key === k ? state.sort.asc : undefined) });
  const kind = locKind();
  return [
    s("name", "Name"), s("modified", kind === "trash" ? "Date deleted" : "Date modified"), s("type", "Type"), s("size", "Size"),
    ...(kind === "search" || kind === "trash" ? [s("location", kind === "trash" ? "Original location" : "Location")] : []),
    "-",
    { label: "Ascending", check: state.sort.asc, run: () => setSort(state.sort.key, true) },
    { label: "Descending", check: !state.sort.asc, run: () => setSort(state.sort.key, false) },
  ];
}
function groupMenu() {
  const g = (k, l) => ({ label: l, check: S.groupBy === k, run: () => { S.groupBy = k; saveSettings(); renderList(); } });
  return [g("none", "None"), g("type", "Type"), g("date", "Date modified"), g("size", "Size")];
}
function setView(view, size) {
  S.view = view;
  if (size) S.gridSize = size;
  saveSettings();
  const sc = $("list").scrollTop;
  transition("tab", () => renderList()).then(() => ($("list").scrollTop = sc));
}
function setOpt(k) {
  S[k] = !S[k];
  saveSettings();
  if (typeof applySettings === "function") applySettings(); else renderList();
}

function itemMenu(e, many) {
  if (!e) return [];
  if (e.trash) return [
    { label: "Restore", run: () => restoreTrash(selected()) },
    { label: "Delete forever", danger: true, run: () => deleteForever(selected()) },
    "-",
    { label: "Properties", key: "Alt+Enter", run: () => showProps(selected()) },
  ];
  if (e.kind) return [
    { label: "Open", key: "Enter", run: () => openEntry(e) },
    { label: "Open in new tab", run: () => newTab(e.path) },
    { label: "Open in new window", run: () => openInNewWindow(e.path) },
    { label: "Pin to sidebar", run: () => pin(e.path) },
    "-",
    { label: "Open in Terminal", run: () => shell("open_terminal", { dir: e.path }) },
    { label: "Properties", key: "Alt+Enter", run: () => (isWin ? shell("shell_verb", { path: e.path, verb: "properties" }) : showProps([e])) },
  ];
  const x = extOf(e.name), k = kindOf(e);
  const inSearch = locKind() === "search";
  const items = selected();
  return [
    { label: "Open", key: "Enter", run: () => (many ? items.forEach(openEntry) : openEntry(e)) },
    ...(e.is_dir && !many ? [
      { label: "Open in new tab", key: "Middle-click", run: () => newTab(e.path, { background: S.middleClick === "background" }) },
      { label: "Open in new window", run: () => openInNewWindow(e.path) },
    ] : []),
    ...(!e.is_dir && !many && isWin ? [{ label: "Open with…", run: () => shell("open_with", { path: e.path }) }] : []),
    ...(inSearch ? [{ label: "Open file location", run: async () => { await go(dirName(e.path)); const i = state.view.findIndex((v) => samePath(v.path, e.path)); if (i >= 0) select(i); } }] : []),
    ...(items.some(isArchive) ? [{ label: "Extract", key: "Ctrl+Shift+E", run: extractSelected }] : []),
    "-",
    { label: "Cut", key: "Ctrl+X", run: () => clipSet(true) },
    { label: "Copy", key: "Ctrl+C", run: () => clipSet(false) },
    ...(e.is_dir && !many ? [{ label: "Paste into folder", run: () => paste(e.path, e.name) }] : []),
    { label: "Copy as path", key: "Ctrl+Shift+C", run: copyPath },
    { label: "Compress to ZIP", run: compressSelected },
    { label: many ? "Rename all…" : "Rename", key: "F2", run: () => (many ? batchRename(items) : startRename(e)) },
    { label: "Delete", key: "Del", danger: true, run: () => recycleSelected() },
    "-",
    ...(e.is_dir && !many ? [{ label: "Pin to sidebar", run: () => pin(e.path) }] : []),
    { label: "More options", sub: [
      ...(e.is_dir && !many ? [{ label: "Open in Terminal", run: () => shell("open_terminal", { dir: e.path }) }] : []),
      ...(!many && /^(exe|msi|bat|cmd|ps1)$/.test(x) ? [{ label: "Run as administrator", run: () => shell("shell_verb", { path: e.path, verb: "runas" }) }] : []),
      ...(!many && k === "image" ? [{ label: "Set as desktop background", run: () => shell("set_wallpaper", { path: e.path }, "Wallpaper set") }] : []),
      ...(!many && !e.is_dir && /^(pdf|txt|doc|docx|rtf|png|jpg|jpeg)$/.test(x) ? [{ label: "Print", run: () => shell("shell_verb", { path: e.path, verb: "print" }) }] : []),
      ...(!many ? [{ label: "Create shortcut", run: () => makeShortcut(e) }] : []),
      { label: "Show in Windows Explorer", run: () => shell("reveal_in_explorer", { path: e.path }) },
      ...(!many && isWin ? [{ label: "Windows properties", run: () => shell("shell_verb", { path: e.path, verb: "properties" }) }] : []),
      "-",
      { label: "Delete forever", key: "Shift+Del", danger: true, run: () => deleteForever(items) },
    ] },
    { label: "Properties", key: "Alt+Enter", run: () => showProps(items) },
  ];
}
function backgroundMenu() {
  const k = locKind();
  const base = [
    { label: "View", sub: viewMenu() },
    { label: "Sort by", sub: sortMenu() },
    ...(k !== "pc" ? [{ label: "Group by", sub: groupMenu() }] : []),
    { label: "Refresh", key: "F5", run: () => refresh({ quiet: false }) },
    "-",
  ];
  if (k === "trash") return [...base, { label: "Restore all", run: () => restoreTrash(state.entries) }, { label: "Empty Recycle Bin", danger: true, run: emptyTrash }];
  if (k !== "fs") return base.slice(0, -1);
  return [
    ...base,
    { label: "Paste", key: "Ctrl+V", run: () => paste() },
    { label: `Undo ${state.undo.length ? OP_NAMES[state.undo.at(-1).type] : ""}`.trim(), key: "Ctrl+Z", disabled: !state.undo.length, run: undo },
    { label: "New", sub: newMenu() },
    "-",
    { label: "Open in Terminal", run: () => shell("open_terminal", { dir: state.cwd }) },
    { label: "Open in new window", key: "Ctrl+N", run: () => openInNewWindow() },
    { label: "Pin this folder", run: () => pin(state.cwd) },
    { label: "Copy path", key: "Ctrl+Shift+C", run: copyPath },
    { label: "Properties", key: "Alt+Enter", run: () => showProps([]) },
  ];
}
function moreMenu() {
  return [
    { label: "Undo", key: "Ctrl+Z", disabled: !state.undo.length, run: undo },
    { label: "Redo", key: "Ctrl+Y", disabled: !state.redo.length, run: redo },
    "-",
    { label: "Select all", key: "Ctrl+A", run: selectAll },
    { label: "Select none", key: "Esc", run: selectNone },
    { label: "Invert selection", run: invertSel },
    "-",
    { label: "View", sub: viewMenu() },
    { label: "Sort by", sub: sortMenu() },
    { label: "Group by", sub: groupMenu() },
    { label: "Theme", sub: themeMenu() },
    "-",
    { label: "Open in Terminal", disabled: !isFs(), run: () => shell("open_terminal", { dir: state.cwd }) },
    { label: "New window", key: "Ctrl+N", run: () => openInNewWindow() },
    { label: "Recycle Bin", run: () => go(TRASH) },
    { label: "Full screen", key: "F11", run: toggleFullscreen },
    { label: "Settings", key: "Ctrl+,", run: () => openSettings() },
  ];
}
$("btn-more").onclick = () => { const r = $("btn-more").getBoundingClientRect(); showMenu(r.right - 230, r.bottom + 6, moreMenu()); };
$("btn-view").onclick = () => { const r = $("btn-view").getBoundingClientRect(); showMenu(r.right - 230, r.bottom + 6, viewMenu()); };
async function toggleFullscreen() { try { await appWindow.setFullscreen(!(await appWindow.isFullscreen())); } catch {} }

$("list").addEventListener("contextmenu", (ev) => {
  const row = ev.target.closest(".row");
  if (row) {
    const i = +row.dataset.i;
    if (!state.sel.has(state.view[i].path)) select(i);
    showMenu(ev.clientX, ev.clientY, itemMenu(state.view[i], state.sel.size > 1));
  } else {
    selectNone();
    showMenu(ev.clientX, ev.clientY, backgroundMenu());
  }
});

/* ================= list mouse, marquee ================= */
const listGlider = makeGlider($("list"), $("glider"), ".row");
$("list").addEventListener("mousedown", (ev) => {
  if (ev.button !== 0 || ev.target.tagName === "INPUT") return;
  $("list").focus({ preventScroll: true });
  const row = ev.target.closest(".row");
  if (!row) {
    if (!(ev.ctrlKey || ev.shiftKey)) { state.sel.clear(); state.anchor = -1; paintSelection(); }
    return startMarquee(ev);
  }
  const i = +row.dataset.i;
  const chk = ev.target.closest(".chk");
  const mods = ev.ctrlKey || ev.metaKey || ev.shiftKey || !!chk;
  if (state.sel.has(state.view[i].path) && !mods) drag.pendingSelect = i;
  else select(i, { toggle: ev.ctrlKey || ev.metaKey || !!chk, range: ev.shiftKey });
  listGlider.refresh();
  drag.start = { x: ev.clientX, y: ev.clientY };
  drag.click = mods ? null : i;
});
$("list").addEventListener("auxclick", (ev) => {
  if (ev.button !== 1) return;
  const e = state.view[+ev.target.closest(".row")?.dataset.i];
  if (e?.is_dir && !e.trash) newTab(e.path, { background: S.middleClick === "background" });
});
$("list").addEventListener("dblclick", (ev) => {
  if (S.openWith === "single" || ev.target.closest(".chk")) return;
  const row = ev.target.closest(".row");
  if (row) openEntry(state.view[+row.dataset.i]);
});
$("list").addEventListener("wheel", (ev) => {
  if (!ev.ctrlKey || locKind() === "pc") return;
  ev.preventDefault();
  const order = [["details"], ["list"], ["grid", "s"], ["grid", "m"], ["grid", "l"], ["grid", "xl"]];
  const cur = order.findIndex(([v, s]) => v === S.view && (!s || s === S.gridSize));
  const next = order[Math.max(0, Math.min(order.length - 1, cur + (ev.deltaY < 0 ? 1 : -1)))];
  if (next !== order[cur]) setView(...next);
}, { passive: false });
document.addEventListener("mouseup", (ev) => {
  if (ev.button === 3) { ev.preventDefault(); goBack(); }
  if (ev.button === 4) { ev.preventDefault(); goFwd(); }
});

function startMarquee(ev) {
  const list = $("list");
  const lr = list.getBoundingClientRect();
  const x0 = ev.clientX - lr.left + list.scrollLeft, y0 = ev.clientY - lr.top + list.scrollTop;
  const base = new Set(state.sel);
  let box = null;
  const move = (e) => {
    const x1 = e.clientX - lr.left + list.scrollLeft, y1 = e.clientY - lr.top + list.scrollTop;
    if (!box) {
      if (Math.hypot(x1 - x0, y1 - y0) < 5) return;
      box = el("div", "marquee");
      box.style.cssText = "position:absolute;z-index:3;border-radius:6px;background:var(--tint);box-shadow:inset 0 0 0 1px var(--accent);pointer-events:none";
      list.append(box);
      listGlider.hide();
    }
    const [l, t] = [Math.min(x0, x1), Math.min(y0, y1)];
    const [w, h] = [Math.abs(x1 - x0), Math.abs(y1 - y0)];
    Object.assign(box.style, { left: l + "px", top: t + "px", width: w + "px", height: h + "px" });
    const sel = new Set(e.ctrlKey ? base : []);
    for (const [p, r] of state.rowEls) {
      const rx = r.offsetLeft, ry = r.offsetTop;
      if (rx < l + w && rx + r.offsetWidth > l && ry < t + h && ry + r.offsetHeight > t) sel.add(p);
    }
    state.sel = sel;
    for (const [p, r] of state.rowEls) r.classList.toggle("sel", sel.has(p));
    updateStatus();
    if (e.clientY > lr.bottom - 20) list.scrollTop += 16; else if (e.clientY < lr.top + 20) list.scrollTop -= 16;
  };
  const up = () => {
    removeEventListener("mousemove", move);
    removeEventListener("mouseup", up);
    if (box) { const b = box; const a = anim(b, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" }); if (a) a.onfinish = () => b.remove(); else b.remove(); }
    paintSelection();
  };
  addEventListener("mousemove", move);
  addEventListener("mouseup", up);
}

/* ================= drag and drop (inside the app) ================= */
const drag = { start: null, active: false, items: [], srcDir: "", target: null, hoverEl: null, hoverTimer: 0, pendingSelect: null, ctrl: false, shift: false, external: false, click: null };
const ghost = $("ghost");
const driveOf = (p) => (/^[a-z]:/i.test(p) ? p.slice(0, 2).toLowerCase() : p.split(/[\\/]/).filter(Boolean).slice(0, 2).join("/").toLowerCase());
const wantsCopy = (dest) => (drag.ctrl ? true : drag.shift ? false : S.dropAction === "copy" ? true : S.dropAction === "move" ? false : driveOf(drag.srcDir) !== driveOf(dest));
const dragPaths = () => drag.items.map((e) => (typeof e === "string" ? e : e.path));

function dropTargetAt(x, y) {
  const t = document.elementFromPoint(x, y);
  if (!t) return null;
  const src = dragPaths();
  const bad = (p) => locKind(p) !== "fs" || samePath(p, drag.srcDir) || src.some((s) => samePath(s, p));
  const tab = t.closest(".tab");
  if (tab) {
    const i = state.tabs.findIndex((x) => x.el === tab);
    const tb = state.tabs[i];
    if (!tb || bad(tb.cwd)) return { el: tab, tab: i, path: null };
    return { el: tab, tab: i, path: tb.cwd, name: tb.title || baseName(tb.cwd) };
  }
  const side = t.closest(".sidebar li button, .crumbs button");
  if (side) {
    if (side.dataset.path === TRASH && !drag.external) return { el: side, path: TRASH, name: "Recycle Bin" };
    return bad(side.dataset.path) ? null : { el: side, path: side.dataset.path, name: side.textContent };
  }
  if (t.closest(".main")) {
    const row = t.closest(".row");
    const e = row && state.view[+row.dataset.i];
    if (e && e.is_dir && !e.trash && !bad(e.path)) return { el: row, path: e.path, name: e.name };
    if (isFs() && !samePath(state.cwd, drag.srcDir)) return { el: $("list"), path: state.cwd, name: $("title").textContent };
  }
  return null;
}
function paintGhost() {
  const n = drag.items.length;
  const what = plural(n, "item");
  const t = drag.target;
  ghost.textContent = t?.path === TRASH ? `Delete ${what}` : t?.path ? `${wantsCopy(t.path) ? "Copy" : "Move"} ${what} → ${t.name}` : what;
}
function setTarget(t) {
  if (drag.target?.el !== t?.el) {
    drag.target?.el.classList.remove("drop");
    if (t?.path) t.el.classList.add("drop");
  }
  drag.target = t;
  const hoverTab = t && t.tab !== undefined && t.tab !== state.active ? t.el : null;
  if (hoverTab !== drag.hoverEl) {
    clearTimeout(drag.hoverTimer);
    drag.hoverEl = hoverTab;
    if (hoverTab && S.hoverOpenDelay > 0) drag.hoverTimer = setTimeout(() => { if (drag.active) activate(t.tab); }, S.hoverOpenDelay);
  }
}
function moveGhost(x, y) { ghost.style.transform = `translate(${x + 14}px, ${y + 12}px)`; }
function beginGhost() {
  Sfx.say("grab");
  ghost.hidden = false;
  anim(ghost, [{ opacity: 0, transform: ghost.style.transform + " scale(.6)" }, { opacity: 1, transform: ghost.style.transform }], { duration: 260, easing: SPRING });
  document.body.classList.add("dragging");
  hideMenu();
  updateDock();
}
function endDrag() {
  if (drag.active) Sfx.say("drop");
  clearTimeout(drag.hoverTimer);
  drag.target?.el.classList.remove("drop");
  Object.assign(drag, { start: null, active: false, items: [], target: null, hoverEl: null, pendingSelect: null, click: null, external: false });
  ghost.hidden = true;
  document.body.classList.remove("dragging");
  updateDock();
}
document.addEventListener("mousemove", (ev) => {
  if (!drag.start) return;
  drag.ctrl = ev.ctrlKey || ev.metaKey;
  drag.shift = ev.shiftKey;
  if (!drag.active) {
    if (Math.hypot(ev.clientX - drag.start.x, ev.clientY - drag.start.y) < 6) return;
    drag.pendingSelect = null;
    drag.items = selected().filter((e) => !e.kind);
    if (!drag.items.length || locKind() === "pc") { drag.start = null; return; }
    drag.active = true;
    drag.srcDir = locKind() === "fs" ? state.cwd : drag.items[0].trash ? TRASH : dirName(drag.items[0].path);
    moveGhost(ev.clientX, ev.clientY);
    beginGhost();
  }
  moveGhost(ev.clientX, ev.clientY);
  setTarget(dropTargetAt(ev.clientX, ev.clientY));
  paintGhost();
  const r = $("list").getBoundingClientRect();
  if (ev.clientX > r.left && ev.clientX < r.right) {
    if (ev.clientY < r.top + 30 && ev.clientY > r.top - 40) $("list").scrollTop -= 14;
    else if (ev.clientY > r.bottom - 30 && ev.clientY < r.bottom + 10) $("list").scrollTop += 14;
  }
});
document.addEventListener("mouseup", async (ev) => {
  if (ev.button !== 0 || !drag.start) return;
  if (!drag.active) {
    if (drag.pendingSelect !== null) select(drag.pendingSelect);
    const click = drag.click;
    endDrag();
    if (S.openWith === "single" && click != null && ev.target.closest("#list .row")) openEntry(state.view[click]);
    return;
  }
  const t = drag.target, items = drag.items;
  const copy = t?.path ? wantsCopy(t.path) : false;
  const fromTrash = items[0]?.trash;
  endDrag();
  if (!t?.path) return;
  if (t.path === TRASH) return fromTrash ? null : recycleSelected();
  if (fromTrash) {
    // restoring by dragging out of the bin puts items back where they came from first
    return restoreTrash(items);
  }
  await doTransfer(items.map((e) => e.path), t.path, copy, { name: t.name });
});

/* ================= drops from other apps (Windows Explorer, desktop) ================= */
try {
  T.webview.getCurrentWebview().onDragDropEvent(async ({ payload: p }) => {
    const pos = p.position ? { x: p.position.x / devicePixelRatio, y: p.position.y / devicePixelRatio } : null;
    if (p.type === "enter") {
      drag.external = true;
      drag.items = p.paths || [];
      drag.srcDir = drag.items[0] ? dirName(drag.items[0]) : "";
      drag.active = true;
      if (pos) moveGhost(pos.x, pos.y);
      beginGhost();
    }
    if ((p.type === "over" || p.type === "enter") && pos) {
      moveGhost(pos.x, pos.y);
      setTarget(dropTargetAt(pos.x, pos.y) || (isFs() && !samePath(drag.srcDir, state.cwd) ? { el: $("list"), path: state.cwd, name: $("title").textContent } : null));
      paintGhost();
    }
    if (p.type === "leave") endDrag();
    if (p.type === "drop") {
      const t = drag.target, paths = p.paths || drag.items;
      const copy = t?.path ? wantsCopy(t.path) : true;
      endDrag();
      if (t?.path && paths.length && t.path !== TRASH) await doTransfer(paths, t.path, copy, { name: t.name });
    }
  });
} catch {}

/* ================= keyboard ================= */
function gridCols() {
  const list = $("list");
  const mode = list.dataset.view;
  if (mode === "grid" || mode === "pc") return getComputedStyle(list).gridTemplateColumns.split(" ").length || 1;
  return 1;
}
function listRows() { return Math.max(1, Math.floor(($("list").clientHeight - 28) / 32)); }
document.addEventListener("keydown", (ev) => {
  const k = ev.key, ctrl = ev.ctrlKey || ev.metaKey, lk = k.toLowerCase();
  if (drag.active) {
    ev.preventDefault();
    if (k === "Escape") return endDrag();
    drag.ctrl = ctrl; drag.shift = ev.shiftKey;
    return paintGhost();
  }
  if (sheetOpen()) { if (k === "Escape") closeSheet(null); return; }
  if (!$("menu").hidden && k === "Escape") return hideMenu();
  if (!$("settings").hidden) {
    if (k === "Escape" || (ctrl && k === ",")) { ev.preventDefault(); closeSettings(); }
    return;
  }
  if (ctrl && k === ",") { ev.preventDefault(); return openSettings(); }
  if (k === "F11") { ev.preventDefault(); return toggleFullscreen(); }
  if (ctrl) {
    if (lk === "t" && ev.shiftKey) { ev.preventDefault(); return reopenTab(); }
    if (lk === "t") { ev.preventDefault(); return newTab(); }
    if (lk === "w") { ev.preventDefault(); return closeTab(); }
    if (lk === "n" && !ev.shiftKey) { ev.preventDefault(); return openInNewWindow(); }
    if (k === "Tab") { ev.preventDefault(); const n = state.tabs.length; return activate((state.active + (ev.shiftKey ? n - 1 : 1)) % n); }
    if (/^[1-9]$/.test(k) && !ev.shiftKey) { ev.preventDefault(); return activate(k === "9" ? state.tabs.length - 1 : +k - 1); }
    if (ev.shiftKey && /^Digit[1-6]$/.test(ev.code)) {
      ev.preventDefault();
      return setView(...[["grid", "xl"], ["grid", "l"], ["grid", "m"], ["grid", "s"], ["list"], ["details"]][+ev.code.slice(5) - 1]);
    }
    if (lk === "r") { ev.preventDefault(); return refresh({ quiet: false }); }
    if (lk === "e" && !ev.shiftKey || lk === "f") { ev.preventDefault(); return $("search").focus(); }
    if (/^[pgujsdho]$/.test(lk)) ev.preventDefault();
  }
  if (k === "F3") { ev.preventDefault(); return $("search").focus(); }
  if ((ev.altKey && lk === "d") || k === "F4") { ev.preventDefault(); return editPath(); }
  if (ev.target.tagName === "INPUT") return;
  const cur = state.anchor;
  const n = state.view.length;
  if (ev.altKey && k === "ArrowLeft") return goBack();
  if (ev.altKey && k === "ArrowRight") return goFwd();
  if (ev.altKey && k === "ArrowUp") return goUp();
  if (ev.altKey && k === "Enter") { ev.preventDefault(); return showProps(selected()); }
  if (ev.altKey && lk === "p") { ev.preventDefault(); return togglePreview(); }
  if (k === "Backspace") return S.backspace === "up" ? goUp() : goBack();
  if (k === "F5") { ev.preventDefault(); return refresh({ quiet: false }); }
  if (ctrl && lk === "l") { ev.preventDefault(); return editPath(); }
  if (ctrl && ev.shiftKey && lk === "n") { ev.preventDefault(); return createItem("folder"); }
  if (ctrl && ev.shiftKey && lk === "c") { ev.preventDefault(); return copyPath(); }
  if (ctrl && ev.shiftKey && lk === "e") { ev.preventDefault(); return extractSelected(); }
  if (ctrl && !ev.shiftKey && lk === "c") { ev.preventDefault(); return clipSet(false); }
  if (ctrl && !ev.shiftKey && lk === "x") { ev.preventDefault(); return clipSet(true); }
  if (ctrl && !ev.shiftKey && lk === "v") { ev.preventDefault(); return paste(); }
  if (ctrl && (lk === "y" || (ev.shiftKey && lk === "z"))) { ev.preventDefault(); return redo(); }
  if (ctrl && lk === "z") { ev.preventDefault(); return undo(); }
  if (ctrl && lk === "a") { ev.preventDefault(); return selectAll(); }
  if (ctrl && lk === "d") { ev.preventDefault(); return recycleSelected(); }
  if (ctrl && k === " " && cur >= 0) { ev.preventDefault(); return select(cur, { toggle: true }); }
  if ((ev.shiftKey && k === "F10") || k === "ContextMenu") {
    ev.preventDefault();
    const e = state.view[cur];
    const r = (e && state.rowEls.get(e.path))?.getBoundingClientRect() || $("list").getBoundingClientRect();
    return showMenu(r.left + 40, r.top + 20, e && state.sel.has(e.path) ? itemMenu(e, state.sel.size > 1) : backgroundMenu());
  }
  if (ctrl && k === "Enter") { const s = selected(); s.filter((e) => e.is_dir).forEach((e) => newTab(e.path, { background: true })); return; }
  const mode = $("list").dataset.view;
  const step = mode === "list" ? listRows() : gridCols();
  const nav = (i) => { ev.preventDefault(); select(Math.max(0, Math.min(n - 1, i)), { range: ev.shiftKey }); };
  if (n) {
    if (k === "ArrowDown") return nav(cur < 0 ? 0 : cur + (mode === "list" ? 1 : step));
    if (k === "ArrowUp") return nav(cur < 0 ? 0 : cur - (mode === "list" ? 1 : step));
    if (k === "ArrowRight" && mode !== "details") return nav(cur + (mode === "list" ? step : 1));
    if (k === "ArrowLeft" && mode !== "details") return nav(cur - (mode === "list" ? step : 1));
    if (k === "Home") return nav(0);
    if (k === "End") return nav(n - 1);
    if (k === "PageDown") return nav(cur + Math.max(1, Math.floor($("list").clientHeight / 34)) * (mode === "grid" ? step : 1));
    if (k === "PageUp") return nav(cur - Math.max(1, Math.floor($("list").clientHeight / 34)) * (mode === "grid" ? step : 1));
  }
  if (k === "Enter") { const s = selected(); if (s.length === 1) openEntry(s[0]); else s.filter((e) => !e.is_dir).forEach(openEntry); return; }
  if (k === "F2") { const s = selected(); if (s.length === 1) startRename(s[0]); else if (s.length > 1) batchRename(s); return; }
  if (k === "Delete") return ev.shiftKey ? deleteForever(selected()) : recycleSelected();
  if (k === "Escape") return selectNone();
  if (k.length === 1 && !ctrl && !ev.altKey && /\S/.test(k)) {
    if (S.typeTo === "search") {
      ev.preventDefault();
      const box = $("search");
      box.focus(); box.value += k; box.dispatchEvent(new Event("input"));
      return;
    }
    for (let s = 1; s <= n; s++) {
      const i = (Math.max(cur, -1) + s) % n;
      if (state.view[i].name.toLowerCase().startsWith(lk)) return select(i);
    }
  }
});
document.addEventListener("keyup", (ev) => {
  if (!drag.active) return;
  drag.ctrl = ev.ctrlKey || ev.metaKey; drag.shift = ev.shiftKey;
  paintGhost();
});

/* ================= sidebar ================= */
const sbGlider = makeGlider($("sidebar"), $("sb-glider"), "li button", { inset: 0 });
const iconFor = (p) => (p.kind === "drive" ? "drive" : p.kind === "pc" ? "pc" : p.kind === "trash" ? "trash" : p.pinned ? "folder" : p.kind === "home" ? "home" : DOT_ICONS[p.name.toLowerCase()] ? p.name.toLowerCase() : "folder");
function renderSidebar() {
  const fill = (ul, items) => {
    ul.replaceChildren(...items.map((p) => {
      const li = el("li");
      const b = el("button");
      b.innerHTML = S.icons === "legacy" || S.icons === "squares" ? `<svg class="dico sbdot" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="3"/></svg>` : dotIcon(iconFor(p));
      b.append(el("span", "sb-label", p.name));
      if (p.kind === "drive") {
        const d = state.disks.find((x) => samePath(x.path, p.path));
        if (d?.total) {
          const cap = el("span", "sb-cap" + (1 - d.free / d.total > 0.9 ? " full" : ""));
          const i = el("i"); i.style.width = ((1 - d.free / d.total) * 100).toFixed(0) + "%"; cap.append(i);
          b.append(cap);
          b.title = `${p.path} · ${fmtSize(d.free)} free of ${fmtSize(d.total)}`;
        }
      } else b.title = p.path.startsWith("nx:") ? p.name : p.path;
      b.dataset.path = p.path;
      b.onclick = () => go(p.path);
      b.onauxclick = (ev) => { if (ev.button === 1) newTab(p.path, { background: S.middleClick === "background" }); };
      li.append(b);
      return li;
    }));
  };
  fill($("pins"), S.pins.map((p) => ({ name: baseName(p), path: p, pinned: true })));
  fill($("places"), state.places);
  fill($("drives"), [{ name: "This PC", path: PC, kind: "pc" }, ...(S.showDrives ? state.drives : []), { name: "Recycle Bin", path: TRASH, kind: "trash" }]);
  $("sec-pins").hidden = !S.pins.length;
  $("sec-places").hidden = !S.showPlaces;
  document.querySelectorAll(".sb-sec").forEach((sec) => sec.classList.toggle("collapsed", S.sidebarCollapsed.includes(sec.dataset.sec)));
  document.querySelectorAll(".sidebar li button").forEach((b) => b.classList.toggle("active", samePath(b.dataset.path, state.cwd)));
}
document.querySelectorAll(".sb-head").forEach((h) => {
  h.onclick = () => {
    const id = h.parentElement.dataset.sec;
    const set = new Set(S.sidebarCollapsed);
    set.has(id) ? set.delete(id) : set.add(id);
    S.sidebarCollapsed = [...set];
    saveSettings();
    h.parentElement.classList.toggle("collapsed", set.has(id));
    sbGlider.hide();
  };
});
$("sb-resize").addEventListener("mousedown", (ev) => {
  ev.preventDefault();
  const x0 = ev.clientX, w0 = S.sidebarWidth;
  document.body.classList.add("resizing");
  const mv = (e) => { S.sidebarWidth = Math.round(Math.min(360, Math.max(150, w0 + e.clientX - x0))); document.documentElement.style.setProperty("--sb-w", S.sidebarWidth + "px"); };
  const up = () => { document.body.classList.remove("resizing"); removeEventListener("mousemove", mv); removeEventListener("mouseup", up); saveSettings(); };
  addEventListener("mousemove", mv);
  addEventListener("mouseup", up);
});
$("sb-resize").addEventListener("dblclick", () => { S.sidebarWidth = DEFAULTS.sidebarWidth; document.documentElement.style.setProperty("--sb-w", S.sidebarWidth + "px"); saveSettings(); });
function pin(path) {
  if (S.pins.some((p) => samePath(p, path))) return toast("Already pinned");
  S.pins.push(path); Sfx.say("pin");
  saveSettings();
  renderSidebar();
  toast(`Pinned ${baseName(path)}`);
}
function unpin(path) {
  S.pins = S.pins.filter((p) => !samePath(p, path)); Sfx.say("unpin");
  saveSettings();
  renderSidebar();
  if (typeof renderSettings === "function" && !$("settings").hidden) renderSettings();
}
$("sidebar").addEventListener("contextmenu", (ev) => {
  const b = ev.target.closest("li button");
  if (!b) return;
  const p = b.dataset.path;
  const pinned = S.pins.some((x) => samePath(x, p));
  if (p === TRASH) return showMenu(ev.clientX, ev.clientY, [{ label: "Open", run: () => go(TRASH) }, { label: "Empty Recycle Bin", danger: true, run: async () => { await go(TRASH); emptyTrash(); } }]);
  if (p === PC) return showMenu(ev.clientX, ev.clientY, [{ label: "Open", run: () => go(PC) }, { label: "Open in new tab", run: () => newTab(PC) }]);
  showMenu(ev.clientX, ev.clientY, [
    { label: "Open", run: () => go(p) },
    { label: "Open in new tab", run: () => newTab(p) },
    { label: "Open in new window", run: () => openInNewWindow(p) },
    "-",
    pinned ? { label: "Unpin", run: () => unpin(p) } : { label: "Pin", run: () => pin(p) },
    { label: "Paste here", run: () => paste(p, b.textContent) },
    { label: "Open in Terminal", run: () => shell("open_terminal", { dir: p }) },
    ...(isWin ? [{ label: "Properties", run: () => shell("shell_verb", { path: p, verb: "properties" }) }] : []),
  ]);
});

/* ================= live updates ================= */
function watchCwd() {
  if (!S.liveUpdates) return invoke("watch", { path: null }).catch(() => {});
  invoke("watch", { path: isFs() ? state.cwd : null }).catch(() => {});
}
let fsTimer = 0;
T.event.listen("fs-changed", ({ payload }) => {
  if (payload.window !== WIN_LABEL || !S.liveUpdates || !samePath(payload.path, state.cwd)) return;
  clearTimeout(fsTimer);
  fsTimer = setTimeout(() => { if (!drag.active && !state.renaming && !sheetOpen()) refresh(); }, 350);
});
addEventListener("focus", () => {
  if (S.autoRefresh && locKind() === "trash") refresh();
  else if (S.autoRefresh && !S.liveUpdates) refresh();
});

/* ================= window ================= */
$("btn-back").onclick = goBack;
$("btn-fwd").onclick = goFwd;
$("btn-up").onclick = goUp;
$("win-min").onclick = () => appWindow.minimize();
$("win-max").onclick = () => appWindow.toggleMaximize();
$("win-close").onclick = () => appWindow.close();
$("status-disk").onclick = () => go(PC);

/* ================= start ================= */
addEventListener("storage", (e) => {
  if (e.key !== "settings" || !e.newValue) return;
  try { Object.assign(S, JSON.parse(e.newValue)); themeCrossfade(() => applySettings()); } catch {}
});
async function init() {
  if (S.followDotbar) { await loadDotbarTheme(); applySettings(); }
  try { const s = JSON.parse(localStorage.getItem("sort") || "null"); if (s?.key) state.sort = s; } catch {}
  [state.places, state.drives] = await Promise.all([invoke("places"), invoke("drives")]);
  invoke("disks").then((d) => { state.disks = d; renderSidebar(); }).catch(() => {});
  renderSidebar();
  const home = await invoke("home");
  const resolveLoc = async (p) => (p.startsWith("nx:") ? p : invoke("resolve", { path: p }));
  const ok = [];
  let first = 0;
  const qp = new URLSearchParams(location.search).get("path");
  if (!IS_MAIN) ok.push(qp ? await resolveLoc(qp).catch(() => home) : home);
  else {
    let saved = { paths: [], active: 0 };
    try { saved = JSON.parse(localStorage.getItem("tabs") || "null") || saved; } catch {}
    if (S.startup === "restore") {
      for (const p of saved.paths || []) { try { ok.push(await resolveLoc(p)); } catch {} }
      first = Math.max(0, saved.active | 0);
    } else if (S.startup === "folder" && S.startupPath) {
      try { ok.push(await invoke("resolve", { path: S.startupPath })); } catch {}
    }
    if (!ok.length) ok.push(home);
    const start = await invoke("startup_path").catch(() => null);
    if (start) {
      const i = ok.findIndex((p) => samePath(p, start));
      if (i >= 0) first = i; else { ok.push(start); first = ok.length - 1; }
    }
  }
  state.tabs = ok.map((p) => freshTab(p));
  await load(Math.min(first, state.tabs.length - 1), { animate: false });
  animateRows("tab");
  animateTitle();
  if (S.previewPane) { $("preview").hidden = false; $("btn-pane").classList.add("on"); renderPreview(); }
  if (IS_MAIN) T.event.listen("open-path", async (e) => {
    const p = e.payload || home;
    const i = state.tabs.findIndex((t) => samePath(t.cwd, p));
    if (i >= 0) activate(i); else newTab(p);
  });
  setInterval(() => invoke("disks").then((d) => { state.disks = d; renderSidebar(); }).catch(() => {}), 60000);
}
