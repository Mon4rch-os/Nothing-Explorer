"use strict";
// Shared helpers: Tauri bridge, formatting, icons, motion, toasts, menus and dialogs.

const T = window.__TAURI__;
// what a finished job sounds like; anything that goes wrong sounds the same
const HEARD = { rename: "save", create_folder: "new", new_file: "new", recycle: "delete", delete_permanently: "delete", trash_purge: "delete", trash_empty: "delete", trash_restore: "undo", extract: "done", compress: "done", transfer: "done", open_path: "launch", create_shortcut: "new", set_wallpaper: "theme" };
const invoke = async (c, a) => { const s = HEARD[c]; if (!s) return T.core.invoke(c, a); try { const r = await T.core.invoke(c, a); if (typeof Sfx !== "undefined") Sfx.say(s); return r; } catch (e) { if (typeof Sfx !== "undefined") Sfx.say("fail"); throw e; } };
const appWindow = T.window.getCurrentWindow();
const WIN_LABEL = appWindow.label || "main";
const IS_MAIN = WIN_LABEL === "main";
const $ = (id) => document.getElementById(id);
const isWin = navigator.userAgent.includes("Windows");
const samePath = (a, b) => (isWin ? a?.toLowerCase() === b?.toLowerCase() : a === b);
const baseName = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
const dirName = (p) => { const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/")); return i > 0 ? p.slice(0, i) : p; };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const svg = (d, vb = 16) => `<svg viewBox="0 0 ${vb} ${vb}">${d}</svg>`;
const X_ICON = svg('<path d="M3 3l6 6M9 3l-6 6"/>', 12);
const CHEV = svg('<path d="M4.5 3l3 3-3 3"/>', 12);
const fileSrc = (p) => { try { return T.core.convertFileSrc(p); } catch { return ""; } };

/* ---------------- formatting ---------------- */
function extOf(name) { const i = name.lastIndexOf("."); return i > 0 ? name.slice(i + 1).toLowerCase() : ""; }
function typeLabel(e) {
  if (e.kind === "drive") return "Drive";
  if (e.is_dir) return "Folder";
  const x = extOf(e.name);
  return x ? x.toUpperCase() : "File";
}
function fmtSize(n, dir) {
  if (dir || n == null) return "";
  const dec = S.sizeUnits === "decimal";
  const base = dec ? 1000 : 1024;
  const u = dec ? ["B", "kB", "MB", "GB", "TB"] : ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= base && i < u.length - 1) { n /= base; i++; }
  return (i === 0 ? n : n.toFixed(n < 10 ? 1 : 0)) + " " + u[i];
}
function fmtDate(ms, fmt = S.dateFormat) {
  if (!ms) return "";
  const d = new Date(ms), p = (x) => String(x).padStart(2, "0");
  if (fmt === "relative") {
    const sec = (Date.now() - ms) / 1000;
    if (sec < 60) return "Just now";
    if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
    if (sec < 86400) return `${Math.floor(sec / 3600)} h ago`;
    if (sec < 172800) return "Yesterday";
    if (sec < 30 * 86400) return `${Math.floor(sec / 86400)} days ago`;
  }
  if (fmt === "locale") return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  if (fmt === "date" || fmt === "relative") return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
const fmtLong = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" }) : "—");

/* ---------------- file kinds ---------------- */
const KINDS = {
  image: "png jpg jpeg gif webp bmp ico svg avif jfif tif tiff heic",
  video: "mp4 webm mov mkv avi m4v wmv",
  audio: "mp3 wav ogg flac m4a aac opus wma",
  archive: "zip 7z rar tar gz tgz bz2 xz jar iso cab",
  code: "js ts jsx tsx json css html htm xml rs py c cpp h hpp cs java go kt swift rb php lua sh ps1 bat cmd toml yaml yml ini cfg sql vue svelte",
  text: "txt md log csv tsv rtf nfo srt",
  app: "exe msi appx msix lnk url dll sys",
  doc: "pdf doc docx odt xls xlsx ods ppt pptx odp epub",
};
const KIND_OF = {};
for (const [k, list] of Object.entries(KINDS)) for (const x of list.split(" ")) KIND_OF[x] = k;
const kindOf = (e) => (e.kind === "drive" ? "drive" : e.is_dir ? "folder" : KIND_OF[extOf(e.name)] || "file");
const IMG_PREVIEW = new Set("png jpg jpeg gif webp bmp ico svg avif jfif".split(" "));
const TEXT_PREVIEW = new Set((KINDS.code + " " + KINDS.text).split(" ").filter((x) => x !== "rtf"));
const isArchive = (e) => !e.is_dir && /\.(zip|7z|tar|tgz|jar)$|\.tar\.gz$/i.test(e.name);

/* ---------------- dot-matrix icons ---------------- */
const DOT_ICONS = {
  home:      ["...#...", "..#.#..", ".#...#.", "#######", ".#...#.", ".#.#.#.", ".#####."],
  desktop:   ["#######", "#.....#", "#.....#", "#######", "...#...", "..###..", "......."],
  documents: [".####..", ".#..##.", ".#...#.", ".#.#.#.", ".#...#.", ".#.#.#.", ".#####."],
  downloads: ["...#...", "...#...", ".#.#.#.", "..###..", "...#...", "#.....#", "#######"],
  pictures:  ["#######", "#.....#", "#.#...#", "#...#.#", "#..#.##", "#.#...#", "#######"],
  music:     ["..#####", "..#...#", "..#...#", "..#...#", "###.###", "###.###", "......."],
  videos:    ["#######", "#.#...#", "#.##..#", "#.###.#", "#.##..#", "#.#...#", "#######"],
  folder:    [".......", "###....", "#..####", "#.....#", "#.....#", "#.....#", "#######"],
  drive:     [".......", ".......", "#######", "#.....#", "#...#.#", "#######", "......."],
  pc:        ["#######", "#.....#", "#.....#", "#######", "...#...", "..###..", "......."],
  trash:     ["..###..", "#######", ".#...#.", ".#.#.#.", ".#.#.#.", ".#...#.", "..###.."],
  file:      [".####..", ".#..#..", ".#..##.", ".#...#.", ".#...#.", ".#...#.", ".#####."],
  image:     ["#######", "#.....#", "#.#...#", "#...#.#", "#..#.##", "#.#...#", "#######"],
  video:     ["#######", "#.#...#", "#.##..#", "#.###.#", "#.##..#", "#.#...#", "#######"],
  audio:     ["..#####", "..#...#", "..#...#", "..#...#", "###.###", "###.###", "......."],
  archive:   ["#######", "#..#..#", "#######", "#..#..#", "#.###.#", "#..#..#", "#######"],
  code:      [".#...#.", "#.....#", "#..#..#", "#.....#", "#..#..#", "#.....#", ".#...#."],
  text:      [".#####.", ".#...#.", ".#.#.#.", ".#...#.", ".#.#.#.", ".#...#.", ".#####."],
  app:       ["#######", "#.#.#.#", "#######", "#.....#", "#.....#", "#.....#", "#######"],
  doc:       [".####..", ".#..##.", ".#...#.", ".####.#", ".#...#.", ".####.#", ".#####."],
  search:    [".###...", "#...#..", "#...#..", "#...#..", ".####..", ".....#.", "......#"],
};
// built once into a hidden sprite; every icon on screen is a light <use> reference
(function buildSprite() {
  const NS = "http://www.w3.org/2000/svg";
  const sprite = document.createElementNS(NS, "svg");
  sprite.setAttribute("style", "position:absolute;width:0;height:0;overflow:hidden");
  sprite.setAttribute("aria-hidden", "true");
  let html = "";
  for (const [name, rows] of Object.entries(DOT_ICONS)) {
    let dots = "";
    rows.forEach((r, y) => [...r].forEach((ch, x) => {
      dots += ch === "#" ? `<circle cx="${1 + x * 2}" cy="${1 + y * 2}" r=".85"/>` : `<circle cx="${1 + x * 2}" cy="${1 + y * 2}" r=".6" opacity=".14"/>`;
    }));
    html += `<symbol id="d-${name}" viewBox="0 0 14 14">${dots}</symbol>`;
  }
  sprite.innerHTML = html;
  document.body.prepend(sprite);
})();
function dotIcon(name, cls = "") {
  return `<svg class="dico ${cls}" viewBox="0 0 14 14" aria-hidden="true"><use href="#d-${DOT_ICONS[name] ? name : "file"}"/></svg>`;
}
// legacy item glyphs (v0.4–v0.5): ring = file, solid rounded square = folder; "squares" makes files square too
function legacyIcon(isDir, square) {
  const shape = isDir ? `<rect class="lg-fill" x="2" y="2" width="10" height="10" rx="2.6"/>`
    : square ? `<rect class="lg-ring" x="2.6" y="2.6" width="8.8" height="8.8" rx="1.6"/>`
    : `<circle class="lg-ring" cx="7" cy="7" r="4.4"/>`;
  return `<svg class="dico legacy${isDir ? "" : " file"}" viewBox="0 0 14 14" aria-hidden="true">${shape}</svg>`;
}
const iconForEntry = (e) => {
  if (S.icons === "legacy" || S.icons === "squares") return legacyIcon(e.is_dir || kindOf(e) === "drive", S.icons === "squares");
  const k = kindOf(e); return dotIcon(k, k === "folder" || k === "drive" ? "" : "file");
};
function dotBar(frac, n = 24) {
  const on = Math.round(Math.max(0, Math.min(1, frac)) * n);
  return `<div class="dotbar${frac > 0.9 ? " full" : ""}">${Array.from({ length: n }, (_, i) => `<i class="${i < on ? "on" : ""}" style="animation-delay:${i * 18}ms"></i>`).join("")}</div>`;
}

/* ---------------- motion ---------------- */
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const EASE = "cubic-bezier(.2,.8,.2,1)";
const SPRING = "cubic-bezier(.3,1.35,.45,1)";
const motionOff = () => calm.matches || S.motion === "off";
const motionFull = () => !motionOff() && S.motion === "full";
const anim = (node, frames, opts = {}) => {
  if (motionOff() || !node?.animate) return null;
  const k = 1 / (S.motionSpeed || 1);
  return node.animate(frames, { easing: EASE, fill: "backwards", ...opts, duration: (opts.duration || 200) * k, delay: (opts.delay || 0) * k });
};
// page swaps slide and blur via the View Transitions API when available
async function transition(dir, fn) {
  if (!motionFull() || !S.pageSlide || !document.startViewTransition) return fn();
  document.documentElement.dataset.nav = dir;
  const t = document.startViewTransition(fn);
  t.ready.catch(() => {});
  try { await t.updateCallbackDone; } catch {}
  t.finished.catch(() => {}).finally(() => delete document.documentElement.dataset.nav);
}
function rollText(node, text) {
  if (node.textContent === text) return;
  node.textContent = text;
  if (motionFull()) { node.classList.remove("roll"); void node.offsetWidth; node.classList.add("roll"); }
}

/* ---------------- toast ---------------- */
let toastTimer;
function toast(msg, { busy = false, action = null, ms = 3600 } = {}) {
  const t = $("toast");
  const m = el("span", "tmsg", String(msg));
  t.replaceChildren(m);
  if (action) {
    const b = el("button", "", action.label);
    b.onclick = () => { hideToast(); action.run(); };
    t.append(b);
  }
  t.classList.toggle("busy", busy);
  t.classList.toggle("plain", !action);
  t.classList.toggle("dock-up", !$("dock").hidden);
  if (t.hidden) {
    t.hidden = false;
    anim(t, [{ opacity: 0, transform: "translate(-50%, 16px) scale(.94)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { duration: 340, easing: SPRING });
  }
  clearTimeout(toastTimer);
  if (!busy) toastTimer = setTimeout(hideToast, action ? ms + 2400 : ms);
}
function hideToast() {
  const t = $("toast");
  if (t.hidden) return;
  const a = anim(t, [{ opacity: 1 }, { opacity: 0, transform: "translate(-50%, 10px) scale(.97)" }], { duration: 180, fill: "forwards" });
  if (!a) { t.hidden = true; return; }
  a.onfinish = () => { t.hidden = true; a.cancel(); };
}

/* ---------------- menus ---------------- */
// items: { label, key, run, danger, check, sub: [...items], disabled } | "-" | { title }
function buildMenu(m, items, depth) {
  m.replaceChildren();
  items.filter(Boolean).forEach((it, idx) => {
    if (it === "-") return m.append(el("hr"));
    if (it.title) return m.append(el("div", "mtitle", it.title));
    const b = el("button", it.danger ? "danger" : "");
    const mk = el("span", "mk");
    if (it.check) mk.append(el("i"));
    b.append(mk, el("span", "ml", it.label));
    if (it.sub) b.insertAdjacentHTML("beforeend", CHEV.replace("<svg", '<svg class="chev"'));
    else if (it.key) b.append(el("kbd", "", it.key));
    if (it.disabled) b.style.opacity = ".4";
    if (it.sub) {
      const open = () => {
        if (b.classList.contains("open") && !$("submenu").hidden) return;
        m.querySelectorAll("button.open").forEach((x) => x.classList.remove("open"));
        b.classList.add("open");
        // layout values, not the animated box, so the submenu never lands on top of its parent
        showSubmenu(m.offsetLeft + m.offsetWidth + 4, m.offsetTop + b.offsetTop - 6, it.sub, m.offsetLeft);
      };
      b.onmouseenter = open;
      b.onclick = open;
    } else {
      b.onmouseenter = () => { if (depth === 0) { $("submenu").hidden = true; m.querySelectorAll("button.open").forEach((x) => x.classList.remove("open")); } };
      b.onclick = () => { if (it.disabled) return; hideMenu(); it.run?.(); };
    }
    m.append(b);
    if (motionFull()) anim(b, [{ opacity: 0, transform: "translateY(-3px)" }, { opacity: 1, transform: "none" }], { duration: 180, delay: 20 + idx * 14 });
  });
}
function placeMenu(m, x, y, exact = false) {
  m.hidden = false;
  const r = { width: m.offsetWidth, height: m.offsetHeight };
  const left = exact ? x : x + r.width > innerWidth - 8 ? Math.max(8, x - r.width) : x;
  const top = Math.min(y, innerHeight - r.height - 8);
  m.style.left = left + "px";
  m.style.top = Math.max(8, top) + "px";
  m.style.transformOrigin = `${left < x ? "right" : "left"} ${top < y ? "bottom" : "top"}`;
  anim(m, [{ opacity: 0, transform: "scale(.92)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: SPRING });
}
function showMenu(x, y, items) {
  const m = $("menu");
  m.className = "menu glass liquid";
  $("submenu").hidden = true;
  buildMenu(m, items, 0);
  placeMenu(m, x, y);
  Sfx.say("open");
}
function showSubmenu(x, y, items, parentLeft) {
  const m = $("submenu");
  m.className = "menu glass liquid";
  buildMenu(m, items, 1);
  m.hidden = false;
  const w = m.offsetWidth;
  placeMenu(m, x + w > innerWidth - 8 ? Math.max(8, parentLeft - w - 4) : x, y, true);
}
function hideMenu() { if (!$("menu").hidden) Sfx.say("close"); $("menu").hidden = true; $("submenu").hidden = true; }
document.addEventListener("mousedown", (ev) => { if (!ev.target.closest(".menu")) hideMenu(); }, true);
document.addEventListener("contextmenu", (ev) => { if (!ev.target.closest("input, textarea, .pv-text")) ev.preventDefault(); });
addEventListener("blur", hideMenu);

/* ---------------- dialogs ---------------- */
let sheetResolve = null;
function openSheet(build) {
  Sfx.say("open");
  return new Promise((resolve) => {
    sheetResolve = resolve;
    const s = $("sheet");
    s.className = "sheet glass liquid";
    s.replaceChildren();
    build(s, closeSheet);
    $("scrim").hidden = false;
    anim($("scrim"), [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
    anim(s, [{ opacity: 0, transform: "translateY(18px) scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: SPRING });
    setTimeout(() => s.querySelector("button.primary, button")?.focus(), 30);
  });
}
function closeSheet(value) {
  const r = sheetResolve;
  sheetResolve = null;
  const a = anim($("sheet"), [{ opacity: 1 }, { opacity: 0, transform: "translateY(10px) scale(.98)" }], { duration: 160, fill: "forwards" });
  const done = () => { $("scrim").hidden = true; a?.cancel(); };
  if (a) a.onfinish = done; else done();
  r?.(value);
}
$("scrim").addEventListener("mousedown", (ev) => { if (ev.target === $("scrim")) closeSheet(null); });
const sheetOpen = () => !$("scrim").hidden;

// simple question with buttons: [{ label, value, primary, danger }]
function ask(title, text, buttons, { icon } = {}) {
  return openSheet((s, close) => {
    if (icon) { const b = el("div", "big"); b.innerHTML = icon; const h = el("h3", "", title); b.append(h); s.append(b); }
    else s.append(el("h3", "", title));
    if (text) s.append(el("p", "", text));
    const acts = el("div", "acts");
    for (const btn of buttons) {
      const b = el("button", "pill" + (btn.primary ? " primary" : "") + (btn.danger ? " danger" : ""), btn.label);
      b.onclick = () => close(btn.value);
      acts.append(b);
    }
    s.append(acts);
  });
}
function prompt1(title, value, { placeholder = "", selectStem = true } = {}) {
  return openSheet((s, close) => {
    s.append(el("h3", "", title));
    const inp = el("input", "set-input");
    inp.style.width = "100%";
    inp.value = value;
    inp.placeholder = placeholder;
    inp.spellcheck = false;
    s.append(inp);
    const acts = el("div", "acts");
    const ok = el("button", "pill primary", "OK");
    const cancel = el("button", "pill", "Cancel");
    ok.onclick = () => close(inp.value.trim() || null);
    cancel.onclick = () => close(null);
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") ok.click(); if (e.key === "Escape") cancel.click(); };
    acts.append(cancel, ok);
    s.append(acts);
    setTimeout(() => { inp.focus(); const d = value.lastIndexOf("."); inp.setSelectionRange(0, selectStem && d > 0 ? d : value.length); }, 40);
  });
}

/* ---------------- gliders ---------------- */
// a soft pill that springs to whatever the pointer is over
function makeGlider(container, glider, selector, { inset = 0 } = {}) {
  let cur = null;
  const place = (target) => {
    if (!target || S.motion === "off" || !S.hoverGlide) { glider.style.opacity = "0"; cur = null; return; }
    const cr = container.getBoundingClientRect(), r = target.getBoundingClientRect();
    const x = r.left - cr.left + container.scrollLeft + inset, y = r.top - cr.top + container.scrollTop;
    const first = cur === null;
    if (first) glider.style.transition = "opacity .18s";
    glider.style.transform = `translate(${x}px, ${y}px)`;
    glider.style.width = r.width - inset * 2 + "px";
    glider.style.height = r.height + "px";
    glider.style.opacity = target.classList.contains("sel") || target.classList.contains("active") ? "0" : "1";
    if (first) requestAnimationFrame(() => (glider.style.transition = ""));
    cur = target;
  };
  container.addEventListener("mouseover", (ev) => {
    const t = ev.target.closest(selector);
    if (t && container.contains(t) && t !== cur) place(t);
  });
  container.addEventListener("mouseleave", () => place(null));
  return { hide: () => place(null), refresh: () => cur && place(cur.isConnected ? cur : null) };
}
