"use strict";
// Settings page: schema, rendering, and applying settings live.

const ACCENTS = {
  red: ["#d71921", "#ffffff"], orange: ["#ff5a00", "#ffffff"], yellow: ["#ffc400", "#000000"],
  green: ["#00a368", "#ffffff"], blue: ["#2b6bff", "#ffffff"], pink: ["#ff3d8b", "#ffffff"], mono: null,
};
const TITLE_FONTS = {
  dot: '"Doto", "Space Mono", monospace',
  mono: '"Space Mono", ui-monospace, monospace',
  sans: '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
};
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
let appliedGlass = null, appliedTheme = null;

/* ---------- applying ---------- */
function applySettings({ first = false } = {}) {
  const root = document.documentElement;
  const css = (k, v) => (v == null ? root.style.removeProperty(k) : root.style.setProperty(k, v));
  Sfx.set({ on: S.sounds, kit: S.soundKit, vol: S.soundVol / 100, typing: S.soundTyping });
  const dark = themeMode();
  root.dataset.theme = dark ? "dark" : "light";
  const winTheme = dark ? "dark" : "light";
  if (appliedTheme !== winTheme) {
    appliedTheme = winTheme;
    try { appWindow.setTheme?.(winTheme)?.catch?.(() => {}); } catch {}
  }
  const glass = glassNow(), liquid = glass === "liquid";
  Liquid.set(liquid);
  if (appliedGlass !== glass) {
    appliedGlass = glass;
    root.dataset.glass = glass;
    try {
      const p = glass === "off" ? appWindow.clearEffects?.() : appWindow.setEffects?.({ effects: [liquid ? "acrylic" : glass] });
      p?.catch?.(() => (root.dataset.glass = "off"));
    } catch { root.dataset.glass = "off"; }
  }
  css("--tint-amt", tintNow() + "%");
  if (S.accent !== "theme") {
    const a = ACCENTS[S.accent];
    css("--accent", a ? a[0] : "var(--ink)");
    css("--on-accent", a ? a[1] : "var(--on-ink)");
    css("--toast-dot", a ? null : "var(--on-ink)");
  }
  for (const [k, v] of Object.entries(themeVars(activeTheme(), dark))) css(k, v);
  const shape = shapeNow();
  root.dataset.themed = activeTheme() ? "on" : "off";
  css("--title-font", TITLE_FONTS[shape.titleFont]);
  css("--title-size", { s: "22px", m: "30px", l: "44px" }[S.titleSize]);
  css("--row-h", { compact: "26px", comfortable: "32px", spacious: "40px" }[S.density]);
  css("--ms", String(1 / (S.motionSpeed || 1)));
  css("--sb-w", S.sidebarWidth + "px");
  css("--pv-w", S.paneWidth + "px");
  Object.assign(root.dataset, {
    uifont: shape.uiFont, corners: shape.corners, icons: S.icons, motion: S.motion,
    hoverglide: S.hoverGlide && S.motion !== "off" ? "on" : "off",
    sbstyle: S.sidebarStyle, sbicons: S.sidebarAccentIcons ? "accent" : "ink",
    sidebar: S.showSidebar ? "on" : "off", statusbar: S.statusBar ? "on" : "off",
    title: S.showTitle ? "on" : "off", checkboxes: S.checkboxes ? "on" : "off",
  });
  try { T.webview.getCurrentWebview().setZoom(S.zoom / 100); } catch {}
  try { appWindow.setAlwaysOnTop(S.alwaysOnTop)?.catch?.(() => {}); } catch {}
  if (!first) {
    if (!!S.previewPane === $("preview").hidden) togglePreview(S.previewPane);
    renderSidebar();
    if (state.cwd) renderList();
    watchCwd();
  }
}
darkQuery.addEventListener("change", () => S.theme === "system" && applySettings());

const visSig = () => SECTIONS.flatMap((s) => s.items.map((it) => (!it.when || it.when() ? 1 : 0))).join("");
function set(key, value, { rerender = true } = {}) {
  const before = visSig();
  // picking a corner or a font by hand while Wothing sets them: keep what's on screen, then yours counts
  if (["corners", "titleFont", "uiFont"].includes(key) && withWothing() && S.followShape) { Object.assign(S, shapeNow()); S.followShape = false; }
  S[key] = value;
  saveSettings();
  applySettings();
  if (rerender && visSig() !== before) renderSettings();
}

/* ---------- schema ---------- */
const seg = (key, label, desc, options, extra = {}) => ({ type: "seg", key, label, desc, options, ...extra });
const tog = (key, label, desc, extra = {}) => ({ type: "toggle", key, label, desc, ...extra });
const range = (key, label, desc, min, max, step, fmt, extra = {}) => ({ type: "range", key, label, desc, min, max, step, fmt, ...extra });

const SECTIONS = [
  { id: "themes", title: "Themes", items: [
    { type: "wothing", label: "Match Wothing OS", desc: "Wears its theme while it runs, and changes with it. Picking a theme turns this off" },
    tog("followShape", "Its corners and lettering too", "Round, soft or square, dot-matrix or plain, as Wothing has them", { when: () => S.followWothing }),
    { type: "follow", label: "Follow DotBar", desc: "Use whatever theme DotBar is using, and change with it" },
    { type: "themes", label: "Theme", text: [...WOTHING_SKINS, ...PR43_COLOURS].map((k) => k[1]).join(" ") + THEMES.map((t) => `${t.name} ${t.desc}`).join(" ") + " wallpaper dotbar wothing 43pr" },
  ] },
  { id: "appearance", title: "Appearance", items: [
    seg("theme", "Mode", "Wothing OS themes come in both. With any other theme on, the theme decides", [["light", "Light"], ["dark", "Dark"], ["system", "System"], ["schedule", "Schedule"]], { when: () => !withWothing() }),
    { type: "times", label: "Schedule", desc: "Light from, dark from", when: () => S.theme === "schedule" && !withWothing() && !activeTheme()?.theme },
    seg("glass", "Glass", "Windows 11 see-through backdrop behind the window", [["liquid", "Liquid"], ["mica", "Mica"], ["tabbed", "Mica Alt"], ["acrylic", "Acrylic"], ["off", "Off"]]),
    range("glassTint", "Glass tint", "How much solid color sits over the glass", 10, 95, 5, (v) => `${v}%`, { when: () => S.glass !== "off" }),
    { type: "swatch", key: "accent", label: "Accent color", desc: "New-tab button, focus, drops, the dot on the open folder" },
    seg("uiFont", "Interface font", "Sans is easier to read; Mono is pure Nothing", [["sans", "Sans"], ["mono", "Mono"]]),
    seg("titleFont", "Heading font", "Font for the big folder title", [["dot", "Dot matrix"], ["mono", "Mono"], ["sans", "Sans"]]),
    tog("showTitle", "Big folder title", "Show the folder name above the files"),
    seg("titleSize", "Title size", "", [["s", "S"], ["m", "M"], ["l", "L"]], { when: () => S.showTitle }),
    range("zoom", "Interface size", "Scales the whole window", 80, 140, 5, (v) => `${v}%`),
    seg("density", "Row density", "", [["compact", "Compact"], ["comfortable", "Comfortable"], ["spacious", "Spacious"]]),
    seg("corners", "Corners", "", [["round", "Round"], ["soft", "Soft"], ["square", "Square"]]),
    seg("icons", "Item icons", "The original rings and squares, dot-matrix pictures, or file-type tags like PNG", [["legacy", "Legacy"], ["squares", "Squares"], ["dots", "Dot matrix"], ["tags", "Tags"]]),
  ] },
  { id: "views", title: "Views", items: [
    seg("view", "Layout", "Ctrl + mouse wheel also switches", [["details", "Details"], ["list", "List"], ["grid", "Icons"]]),
    seg("gridSize", "Icon size", "", [["s", "S"], ["m", "M"], ["l", "L"], ["xl", "XL"]], { when: () => S.view === "grid" }),
    tog("thumbnails", "Picture thumbnails", "Show image previews in icon view"),
    seg("groupBy", "Group by", "", [["none", "None"], ["type", "Type"], ["date", "Date"], ["size", "Size"]]),
    tog("checkboxes", "Item checkboxes", "Tick items to select several without Ctrl"),
    tog("previewPane", "Preview pane", "Pictures, video, audio, PDFs and text on the right (Alt+P)"),
    tog("selectionDock", "Selection dock", "Floating glass bar with actions when items are selected"),
  ] },
  { id: "files", title: "Files and list", items: [
    tog("colModified", "Modified column", ""),
    tog("colType", "Type column", ""),
    tog("colSize", "Size column", ""),
    seg("dateFormat", "Date format", "", [["iso", "2026-12-12 14:30"], ["relative", "3 h ago"], ["locale", "Dec 12, 2026"], ["date", "Date only"]]),
    seg("sizeUnits", "Size units", "Windows uses 1024", [["binary", "1 KB = 1024 B"], ["decimal", "1 kB = 1000 B"]]),
    tog("showExt", "File extensions", "Show .png, .exe and so on"),
    tog("showHidden", "Hidden items", "Show hidden and system files"),
    tog("foldersFirst", "Folders first", ""),
    tog("naturalSort", "Natural number order", "file2 before file10"),
  ] },
  { id: "sounds", title: "Sounds", items: [
    tog("sounds", "Little sounds", "For taps, switches, menus, tabs and files. While Wothing OS runs, its sound settings count"),
    seg("soundKit", "Made of", "", [["nothing", "Nothing"], ["drops", "Drops"], ["wood", "Wood"], ["keys", "Switches"]], { when: () => S.sounds }),
    range("soundVol", "Volume", "", 5, 100, 5, (v) => `${v}%`, { when: () => S.sounds }),
    tog("soundTyping", "Typing", "In the path, search and names", { when: () => S.sounds }),
  ] },
  { id: "motion", title: "Motion", items: [
    seg("motion", "Animations", "Reduced keeps simple fades", [["full", "Full"], ["reduced", "Reduced"], ["off", "Off"]]),
    range("motionSpeed", "Speed", "", 0.5, 2, 0.25, (v) => `${v}×`, { when: () => S.motion !== "off" }),
    tog("pageSlide", "Page slide", "Folders slide and blur as you go in and out", { when: () => S.motion === "full" }),
    tog("hoverGlide", "Gliding highlight", "A soft pill springs to whatever you point at", { when: () => S.motion !== "off" }),
    tog("titleFlicker", "Title flicker", "Dot-matrix letters flicker on", { when: () => S.motion === "full" }),
    tog("rowStagger", "Cascading rows", "", { when: () => S.motion === "full" }),
  ] },
  { id: "behavior", title: "Behavior", items: [
    seg("openWith", "Open items with", "", [["double", "Double-click"], ["single", "Single click"]]),
    seg("startup", "On launch", "", [["restore", "Restore tabs"], ["home", "Home"], ["folder", "A folder"]]),
    { type: "path", key: "startupPath", label: "Launch folder", desc: "", when: () => S.startup === "folder" },
    seg("newTabAt", "New tabs open", "", [["current", "Current folder"], ["home", "Home"]]),
    seg("middleClick", "Middle-click a folder", "", [["background", "Background tab"], ["foreground", "Switch to it"]]),
    seg("lastTabClose", "Closing the last tab", "", [["window", "Closes window"], ["keep", "Opens Home"]]),
    seg("backspace", "Backspace goes", "", [["back", "Back"], ["up", "Up"]]),
    seg("typeTo", "Typing letters", "", [["jump", "Jumps to item"], ["search", "Searches"]]),
    tog("confirmDelete", "Confirm before Recycle Bin", ""),
    tog("confirmPermanent", "Confirm permanent delete", "Shift+Delete and emptying the bin"),
    tog("liveUpdates", "Live updates", "Show changes made by other apps right away"),
    tog("autoRefresh", "Refresh on focus", "Also reload when you switch back to the window"),
    tog("deepSearchHidden", "Search hidden items", "Include hidden files when searching subfolders"),
  ] },
  { id: "ops", title: "Copying and moving", items: [
    seg("conflict", "When a name already exists", "", [["ask", "Ask"], ["both", "Keep both"], ["replace", "Replace"], ["skip", "Skip"]]),
    { type: "note", text: "Replaced items go to the Recycle Bin, not into the void.", when: () => S.conflict === "replace" || S.conflict === "ask" },
    tog("systemClipboard", "Share clipboard with Windows", "Copy here, paste in Explorer — and the other way round"),
    range("progressAfter", "Show progress after", "Short jobs don't flash a card", 0, 2000, 100, (v) => (v ? `${v} ms` : "Always")),
    seg("dropAction", "Default drop", "Ctrl forces copy, Shift forces move", [["auto", "Auto"], ["move", "Always move"], ["copy", "Always copy"]]),
    range("hoverOpenDelay", "Hover to open tab", "While dragging over a tab", 0, 1500, 50, (v) => (v ? `${v} ms` : "Off")),
  ] },
  { id: "archives", title: "Archives", items: [
    seg("extractMode", "Extract into", "For .zip, .7z and .tar", [["smart", "Smart"], ["folder", "Always a folder"]]),
    seg("afterExtract", "After extracting", "", [["select", "Select it"], ["open", "Open it"], ["stay", "Nothing"]]),
    tog("deleteArchive", "Recycle the archive", "After a successful extract"),
  ] },
  { id: "sidebar", title: "Sidebar and window", items: [
    tog("showSidebar", "Sidebar", ""),
    seg("sidebarStyle", "Sidebar style", "", [["mac", "Mac"], ["minimal", "Minimal"]], { when: () => S.showSidebar }),
    tog("sidebarAccentIcons", "Colored icons", "", { when: () => S.showSidebar }),
    range("sidebarWidth", "Sidebar width", "You can also drag its edge", 150, 360, 10, (v) => `${v} px`, { when: () => S.showSidebar }),
    { type: "pins", label: "Pinned folders", desc: "Right-click a folder → Pin to sidebar", when: () => S.showSidebar },
    tog("showPlaces", "Places", "", { when: () => S.showSidebar }),
    tog("showDrives", "Drives", "", { when: () => S.showSidebar }),
    tog("statusBar", "Status bar", "Counts and free space"),
    tog("alwaysOnTop", "Always on top", ""),
  ] },
  { id: "system", title: "System", items: [
    { type: "default", label: "Default file manager", desc: "Open folders, drives and Win+E here" },
    { type: "shortcuts", label: "Keyboard shortcuts", desc: "Everything you can do from the keyboard" },
    { type: "reset", label: "Reset settings", desc: "Back to defaults. Pinned folders are kept." },
    { type: "about", label: "About" },
  ] },
];

const SHORTCUTS = [
  ["Ctrl+T / Ctrl+W", "New tab / close tab"], ["Ctrl+Shift+T", "Reopen closed tab"], ["Ctrl+Tab, Ctrl+1–9", "Switch tabs"],
  ["Ctrl+N", "New window"], ["Alt+←  Alt+→  Alt+↑", "Back, forward, up"], ["Ctrl+L, Alt+D, F4", "Type a path"],
  ["Ctrl+F, Ctrl+E, F3", "Search · Enter searches subfolders"], ["Ctrl+Shift+N", "New folder"], ["F2", "Rename (several: rename all)"],
  ["Ctrl+C / X / V", "Copy, cut, paste — works with Explorer too"], ["Ctrl+Shift+C", "Copy as path"], ["Ctrl+Z / Ctrl+Y", "Undo / redo"],
  ["Del, Ctrl+D", "Move to Recycle Bin"], ["Shift+Del", "Delete forever"], ["Alt+Enter", "Properties"], ["Alt+P", "Preview pane"],
  ["Ctrl+Shift+1–6", "Icon sizes, list, details"], ["Ctrl+wheel", "Zoom the view"], ["Ctrl+Shift+E", "Extract"],
  ["Ctrl+A, Esc", "Select all / none"], ["Ctrl+Space", "Toggle selection"], ["Shift+F10, Menu key", "Context menu"],
  ["Ctrl+Enter", "Open folders in new tabs"], ["F5, Ctrl+R", "Refresh"], ["F11", "Full screen"], ["Ctrl+,", "Settings"],
];

/* ---------- rendering ---------- */
function placeSegGlider(g) {
  const glider = g.querySelector(".seg-glider"), on = g.querySelector("button.on");
  if (!glider || !on) return;
  glider.style.width = on.offsetWidth + "px";
  glider.style.transform = `translateX(${on.offsetLeft - 3}px)`;
  glider.style.left = "3px";
}
function control(item) {
  const box = el("div", "set-ctl");
  switch (item.type) {
    case "seg": {
      const g = el("div", "seg");
      const glider = el("span", "seg-glider");
      glider.style.transition = "none";
      g.append(glider);
      for (const [v, label] of item.options) {
        const b = el("button", S[item.key] === v ? "on" : "", label);
        b.onclick = () => {
          g.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
          placeSegGlider(g);
          if (item.key === "theme") {
            S.followDotbar = false;
            if (!S.themePreset.startsWith("w:")) { S.themePreset = ""; if (S.accent === "theme") S.accent = "red"; }
            S.theme = v; saveSettings();
            themeCrossfade(() => applySettings());
            return renderSettings();
          }
          set(item.key, v);
        };
        g.append(b);
      }
      requestAnimationFrame(() => { placeSegGlider(g); requestAnimationFrame(() => (glider.style.transition = "")); });
      box.append(g);
      break;
    }
    case "toggle": {
      const b = el("button", "switch" + (S[item.key] ? " on" : ""));
      b.setAttribute("role", "switch");
      b.setAttribute("aria-checked", String(!!S[item.key]));
      b.setAttribute("aria-label", item.label);
      b.onclick = () => { b.classList.toggle("on", !S[item.key]); b.setAttribute("aria-checked", String(!S[item.key])); set(item.key, !S[item.key]); };
      box.append(b);
      break;
    }
    case "range": {
      const val = el("span", "set-val", item.fmt(S[item.key]));
      const r = el("input", "set-range");
      Object.assign(r, { type: "range", min: item.min, max: item.max, step: item.step, value: S[item.key] });
      r.oninput = () => { val.textContent = item.fmt(+r.value); set(item.key, +r.value, { rerender: false }); };
      box.append(r, val);
      break;
    }
    case "swatch": {
      const g = el("div", "swatches");
      const th = activeTheme();
      const list = th ? [["theme", [th.accent]], ...Object.entries(ACCENTS)] : Object.entries(ACCENTS);
      for (const [name, c] of list) {
        const b = el("button", S.accent === name ? "on" : "");
        b.style.setProperty("--c", c ? c[0] : "var(--ink)");
        b.title = name === "theme" ? `${th.name} accent` : name[0].toUpperCase() + name.slice(1);
        b.setAttribute("aria-label", b.title);
        b.onclick = () => { g.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); set("accent", name); };
        g.append(b);
      }
      box.append(g);
      break;
    }
    case "wothing": {
      const on = S.followWothing, live = withWothing();
      const b = el("button", "switch" + (on ? " on" : ""));
      b.setAttribute("role", "switch"); b.setAttribute("aria-checked", String(on)); b.setAttribute("aria-label", item.label);
      b.onclick = () => { setFollowWothing(!on); renderSettings(); };
      box.append(el("span", "set-val", live ? wothingName() : on ? "Not running" : ""), b);
      break;
    }
    case "follow": {
      const b = el("button", "switch" + (S.followDotbar ? " on" : ""));
      b.setAttribute("role", "switch");
      b.setAttribute("aria-label", item.label);
      b.onclick = async () => { b.classList.toggle("on", !S.followDotbar); const on = await setFollowDotbar(!S.followDotbar); b.classList.toggle("on", on); renderSettings(); };
      const st = el("span", "set-val", "");
      if (S.followDotbar && dotbarTheme) st.textContent = activeTheme()?.name || "";
      box.append(st, b);
      break;
    }
    case "times": {
      const mk = (key) => {
        const i = el("input", "set-input");
        i.type = "time"; i.value = S[key]; i.style.width = "120px";
        i.onkeydown = (e) => e.stopPropagation();
        i.onchange = () => { S[key] = i.value || DEFAULTS[key]; saveSettings(); themeCrossfade(() => applySettings()); };
        return i;
      };
      box.append(el("span", "set-val", "Light"), mk("themeLightAt"), el("span", "set-val", "Dark"), mk("themeDarkAt"));
      break;
    }
    case "path": {
      const inp = el("input", "set-input");
      inp.value = S.startupPath;
      inp.placeholder = "C:\\Users\\you\\Downloads";
      inp.spellcheck = false;
      inp.onkeydown = (e) => e.stopPropagation();
      inp.onchange = async () => {
        try { set("startupPath", await invoke("resolve", { path: inp.value }), { rerender: false }); inp.value = S.startupPath; }
        catch (err) { toast(err); }
      };
      const use = el("button", "set-btn", "Use current");
      use.onclick = () => { if (isFs()) { inp.value = state.cwd; set("startupPath", state.cwd, { rerender: false }); } };
      box.append(inp, use);
      break;
    }
    case "pins": {
      const list = el("div", "pins");
      if (!S.pins.length) list.append(el("span", "set-val", "None yet"));
      for (const p of S.pins) {
        const row = el("div");
        const name = el("span", "", p);
        name.title = p;
        const x = el("button");
        x.innerHTML = X_ICON;
        x.setAttribute("aria-label", "Unpin");
        x.onclick = () => unpin(p);
        row.append(name, x);
        list.append(row);
      }
      if (isFs()) { const add = el("button", "set-btn", "Pin current folder"); add.onclick = () => { pin(state.cwd); renderSettings(); }; list.append(add); }
      box.append(list);
      break;
    }
    case "default": {
      const status = el("span", "set-val", "…");
      const btn = el("button", "set-btn", "…");
      box.append(status, btn);
      invoke("default_status").then((s) => {
        if (!s.supported) { status.textContent = "Windows only"; btn.remove(); return; }
        status.textContent = s.enabled ? "On" : "Off";
        btn.textContent = s.enabled ? "Restore Windows Explorer" : "Make default";
        btn.className = "set-btn" + (s.enabled ? "" : " primary");
        btn.onclick = async () => {
          try { const on = await invoke("set_default", { enable: !s.enabled }); toast(on ? "Folders now open in Nothing Explorer" : "Windows Explorer is the default again"); }
          catch (err) { toast(err); }
          renderSettings();
        };
      }).catch(() => { status.textContent = "Unavailable"; btn.remove(); });
      break;
    }
    case "shortcuts": {
      const b = el("button", "set-btn", "Show");
      b.onclick = () => openSheet((s, close) => {
        s.append(el("h3", "", "Keyboard shortcuts"));
        const dl = el("dl", "kv");
        for (const [k, v] of SHORTCUTS) dl.append(el("dt", "", k), el("dd", "", v));
        s.append(dl);
        const acts = el("div", "acts");
        const c = el("button", "pill primary", "Close");
        c.onclick = () => close(null);
        acts.append(c);
        s.append(acts);
      });
      box.append(b);
      break;
    }
    case "reset": {
      const b = el("button", "set-btn danger", "Reset");
      b.onclick = () => {
        if (!b.dataset.armed) { b.dataset.armed = "1"; b.textContent = "Click again to reset"; return; }
        const pins = S.pins;
        Object.assign(S, structuredClone(DEFAULTS), { pins });
        saveSettings();
        applySettings();
        renderSettings();
        toast("Settings reset");
      };
      box.append(b);
      break;
    }
    case "about": {
      const v = el("span", "set-val", "Nothing Explorer");
      box.append(v);
      Promise.resolve(T.app?.getVersion?.()).then((ver) => { if (ver) v.textContent = `Nothing Explorer ${ver.replace(/\.0$/, "")}`; }).catch(() => {});
      break;
    }
  }
  return box;
}

function themeCard(t, id, opts = {}) {
  const cur = withWothing() ? "wothing" : S.followDotbar ? "dotbar" : S.themePreset || "";
  const b = el("button", "tcard" + (cur === id ? " on" : ""));
  const dark = t ? t.dark ?? t.theme === "Dark" : false;
  const base = t?.panel || t?.swatch || (dark ? "#0A0A0A" : "#F6F6F4");
  const card = t?.card || (dark ? "#1B1B1B" : "#FFFFFF");
  const ink = t?.text || (dark ? "#F1F1EF" : "#0B0B0B");
  const acc = t?.accent || "#D71921";
  const pv = el("div", "tprev");
  pv.style.cssText = `--b:${base};--c:${card};--i:${ink};--a:${acc}`;
  pv.innerHTML = '<i class="ts"></i><i class="tr r1"></i><i class="tr r2 sel"></i><i class="tr r3"></i><i class="td"></i>';
  if (opts.icon) pv.insertAdjacentHTML("beforeend", `<span class="tic">${dotIcon(opts.icon)}</span>`);
  b.append(pv, el("b", "", opts.name || t?.name || "Default"), el("small", "", opts.desc || t?.desc || "Nothing Explorer's own look"));
  b.onclick = opts.run || (() => { applyThemePreset(id); renderSettings(); });
  return b;
}
const THEME_TABS = [["wothing", "Wothing OS"], ["pr43", "43PR"], ["dotbar", "DotBar"]];
function themesOf(tab) {
  const dark = modeDark(S.theme);
  return tab === "wothing" ? WOTHING_SKINS.map((k) => wothingTheme("w:" + k[0], dark)) : tab === "pr43" ? PR43_COLOURS.map((k) => wothingTheme("p:" + k[0])) : THEMES;
}
function themeGrid(q) {
  const box = el("div", "tbox"), g = el("div", "tgrid");
  if (q) { // searching looks through all of them
    for (const [id, name] of THEME_TABS) for (const t of themesOf(id)) if (`${t.name} ${t.desc} ${name} themes`.toLowerCase().includes(q)) g.append(themeCard(t, t.id, { desc: `${name}${t.desc && !t.desc.startsWith(name) ? ", " + t.desc.toLowerCase() : ""}` }));
    box.append(g); return box;
  }
  const bar = el("div", "tbar"), seg = el("div", "seg"), glider = el("span", "seg-glider"); seg.append(glider);
  for (const [id, name] of THEME_TABS) {
    const b = el("button", S.themeTab === id ? "on" : "", name);
    b.onclick = () => { if (S.themeTab === id) return; S.themeTab = id; saveSettings(); renderSettings(); };
    seg.append(b);
  }
  glider.style.transition = "none"; requestAnimationFrame(() => { placeSegGlider(seg); });
  bar.append(seg, el("span", "set-val", `${themesOf(S.themeTab).length} themes`));
  const wall = wallpaperTheme();
  g.append(themeCard(null, "", {}), themeCard(wall, "wallpaper", { name: "From my wallpaper", desc: wall ? "Click to pick again" : "Colours picked from your wallpaper", icon: wall ? null : "pictures", run: pickWallpaperTheme }));
  themesOf(S.themeTab).forEach((t) => g.append(themeCard(t, t.id)));
  box.append(bar, g); return box;
}

function renderSettings() {
  const content = $("set-content"), nav = $("set-nav");
  const q = $("set-search").value.trim().toLowerCase();
  const scroll = content.scrollTop;
  content.replaceChildren();
  nav.replaceChildren();
  let hits = 0;
  for (const sec of SECTIONS) {
    const rows = sec.items.filter((it) => (!it.when || it.when()) &&
      (!q || `${sec.title} ${it.label || ""} ${it.desc || ""} ${it.text || ""} ${(it.options || []).map((o) => o[1]).join(" ")}`.toLowerCase().includes(q)));
    if (!rows.length) continue;
    hits += rows.length;
    const s = el("section", "set-section");
    s.id = "set-" + sec.id;
    s.append(el("h3", "", sec.title));
    for (const it of rows) {
      if (it.type === "note") { const n = el("div", "set-row set-text"); n.append(el("small", "", it.text)); s.append(n); continue; }
      if (it.type === "themes") { s.append(themeGrid(q)); continue; }
      const row = el("div", "set-row");
      const text = el("div", "set-text");
      text.append(el("b", "", it.label));
      if (it.desc) text.append(el("small", "", it.desc));
      row.append(text, control(it));
      s.append(row);
    }
    content.append(s);
    const b = el("button", "", sec.title);
    b.dataset.sec = sec.id;
    b.onclick = () => s.scrollIntoView({ block: "start", behavior: motionOff() ? "auto" : "smooth" });
    nav.append(b);
  }
  if (!hits) content.append(el("div", "set-empty", "No settings match"));
  content.scrollTop = scroll;
  spy();
}
function spy() {
  const content = $("set-content");
  const top = content.getBoundingClientRect().top + 40;
  let cur = null;
  content.querySelectorAll(".set-section").forEach((s) => { if (s.getBoundingClientRect().top <= top) cur = s.id; });
  cur = cur || content.querySelector(".set-section")?.id;
  $("set-nav").querySelectorAll("button").forEach((b) => b.classList.toggle("on", "set-" + b.dataset.sec === cur));
}
$("set-content").addEventListener("scroll", spy);
$("set-search").oninput = renderSettings;
$("set-search").onkeydown = (ev) => {
  ev.stopPropagation();
  if (ev.key === "Escape") { if (ev.target.value) { ev.target.value = ""; renderSettings(); } else closeSettings(); }
};

function openSettings() {
  const p = $("settings");
  if (!p.hidden) return;
  Sfx.say("open");
  hideMenu();
  $("set-search").value = "";
  p.hidden = false;
  renderSettings();
  $("set-content").scrollTop = 0;
  spy();
  anim(p, [{ opacity: 0, transform: "translateY(18px) scale(.99)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: SPRING });
  [...$("set-content").querySelectorAll(".set-row")].slice(0, 10).forEach((r, i) =>
    anim(r, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: 60 + i * 28 }));
  $("set-search").focus();
}
function closeSettings() {
  const p = $("settings");
  if (p.hidden) return;
  Sfx.say("close");
  const a = anim(p, [{ opacity: 1 }, { opacity: 0, transform: "translateY(12px) scale(.99)" }], { duration: 180, fill: "forwards" });
  const done = () => { p.hidden = true; a?.cancel(); $("list").focus(); };
  if (a) a.onfinish = done; else done();
}
$("btn-settings").onclick = openSettings;
$("set-close").onclick = closeSettings;

/* ---------- start ---------- */
applySettings({ first: true });
init().catch((err) => toast(err));
