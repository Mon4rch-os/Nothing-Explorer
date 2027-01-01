"use strict";
// Themes: all of Wothing OS's, 43PR's colour presets, the 25 from DotBar, "From my wallpaper", and following Wothing OS or DotBar live.
// Fields match DotBar's ThemePreset: theme mode, accent, swatch, panel, pill, card, flyout, text, accent tint.

const T_ = (id, name, desc, theme, accent, swatch, panel = "", pill = "", card = "", flyout = "", text = "", tint = 0, extra = null) =>
  ({ id, name, desc, theme, accent, swatch, panel, pill, card, flyout, text, tint, extra });

const THEMES = [
  T_("nothing", "Nothing", "Light grey, black and Nothing red", "Light", "#D71921", "#F2F2F2"),
  T_("nothingdark", "Nothing dark", "Black with Nothing red", "Dark", "#D71921", "#0A0A0A"),
  T_("sakura", "Sakura", "Blossom pink on soft blush glass", "Light", "#DB5584", "#F7D9E3", "#F7E6EC", "#FFF5F8", "#FFF5F8", "#FCEFF3", "#3B2230", 0.1, { glass: "acrylic", glassTint: 62 }),
  T_("sakuraglass", "Sakura glass", "Blossom pink, frosted and see-through", "Light", "#DB5584", "#FBEFF3", "#F9EDF1", "#FFFFFF", "#FFFFFF", "#FDF4F7", "#33202A", 0.06, { glass: "acrylic", glassTint: 40 }),
  T_("sakuranight", "Sakura night", "Blossom pink on black", "Dark", "#F06C9B", "#2A1620", "#180E13", "#24151C", "#24151C", "#1D1117", "#F7E4EB", 0.08),
  T_("midnight", "Midnight", "Navy and soft blue", "Dark", "#7C9CFF", "#0F1424", "#0E1322", "#192036", "#192036", "#131A2D", "#E8EDF7", 0.05),
  T_("forest", "Forest", "Dark with a moss green", "Dark", "#6FBF73", "#101A12", "#0F1711", "#1A261C", "#1A261C", "#141E16", "#E6F0E6", 0.05),
  T_("ocean", "Ocean", "Light with a sea blue", "Light", "#1E88E5", "#E6F1FA", "#E3EDF6", "#F6FAFE", "#F6FAFE", "#EEF5FB", "#132235", 0.06),
  T_("sunset", "Sunset", "Warm orange on light", "Light", "#FF7A45", "#FFF1E8", "#F6E7DD", "#FFF8F3", "#FFF8F3", "#FCF0E8", "#2E1C12", 0.06),
  T_("lavender", "Lavender", "Soft purple on light", "Light", "#9C7BE8", "#F1ECFB", "#ECE6F7", "#FAF8FF", "#FAF8FF", "#F3EFFC", "#251D38", 0.06),
  T_("mono", "Mono", "Black and white only", "Light", "#111111", "#FFFFFF"),
  T_("monodark", "Mono dark", "White on black", "Dark", "#F5F5F5", "#000000"),
  T_("gold", "Gold", "Black with warm gold", "Dark", "#E2B355", "#141109", "#13110B", "#211D13", "#211D13", "#1A170F", "#F3EBDA", 0.04),
  T_("mint", "Mint", "Fresh mint on light", "Light", "#2BB59A", "#E7F7F2", "#E2F1EC", "#F6FCFA", "#F6FCFA", "#EEF8F5", "#12302A", 0.05),
  T_("cherry", "Cherry", "Deep red on dark", "Dark", "#FF3355", "#1A0A0D", "#170A0D", "#241115", "#241115", "#1D0D11", "#F6E6E9", 0.05),
  T_("misty", "Misty forest", "Deep green-grey with a soft sage", "Dark", "#9FB8A8", "#2B302D", "#1A1D1B", "#252926", "#252926", "#1F2320", "#E6ECE8", 0.06, { glass: "acrylic" }),
  T_("graphite", "Graphite", "Soft dark grey with Nothing red", "Dark", "#D71921", "#2A2A2A", "#1E1E1E", "#2B2B2B", "#2B2B2B", "#242424", "#EDEDED"),
  T_("paper", "Paper", "Warm paper white with red ink", "Light", "#D71921", "#F3EFE6", "#E9E4D8", "#F8F4EB", "#F8F4EB", "#F2EDE2", "#1C1A17"),
  T_("nord", "Nord", "Arctic blue-grey with frost cyan", "Dark", "#88C0D0", "#2E3440", "#2A2F3A", "#3B4252", "#3B4252", "#343B48", "#ECEFF4", 0.04),
  T_("dracula", "Dracula", "Night purple with violet", "Dark", "#BD93F9", "#282A36", "#21222C", "#343746", "#343746", "#2B2D3A", "#F8F8F2", 0.05),
  T_("solarized", "Solarized", "Cream with a calm blue", "Light", "#268BD2", "#FDF6E3", "#EEE8D5", "#FDF6E3", "#FDF6E3", "#F6F0DD", "#073642", 0.03),
  T_("matcha", "Matcha", "Pale green tea with olive", "Light", "#7A9A3A", "#EEF2E4", "#E3E9D6", "#F6F8F0", "#F6F8F0", "#EEF2E6", "#1F2A14", 0.05),
  T_("coral", "Coral", "Peach white with living coral", "Light", "#FF6B6B", "#FFF0EE", "#F7E3E0", "#FFF8F7", "#FFF8F7", "#FCEFEC", "#2E1614", 0.06),
  T_("neon", "Neon", "Black with electric mint", "Dark", "#00E5A0", "#050807", "#070A09", "#121815", "#121815", "#0D1210", "#E8FFF6", 0.04),
  T_("rosegold", "Rose gold", "Blush with warm copper", "Light", "#C9826B", "#F7EDE8", "#EFE2DC", "#FCF6F3", "#FCF6F3", "#F6ECE7", "#2E1E18", 0.05),
];

/* ---------- colour maths (same rules DotBar uses) ---------- */
const rgbOf = (hex) => {
  const h = String(hex || "").replace("#", "").trim();
  const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.length === 8 ? h.slice(2) : h;
  const n = parseInt(v, 16);
  return Number.isNaN(n) || v.length !== 6 ? null : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hexOf = (c) => "#" + c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("").toUpperCase();
const mixC = (a, b, k) => a.map((x, i) => x + (b[i] - x) * Math.max(0, Math.min(1, k)));
const lumC = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
const rgba = (c, a) => `rgba(${c.map(Math.round).join(", ")}, ${a})`;

/* ---------- Wothing OS's themes: everything is worked out from one base colour, by Wothing's own rules ---------- */
const contrastC = (a, b) => {
  const l = (c) => { const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const x = l(a), y = l(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const WH = [255, 255, 255], BK = [0, 0, 0];
function skinColours(id, dark, darkBase, lightBase) { // background, surface, card, text, second, third
  const b = dark ? darkBase : lightBase;
  if (id === "nothing" || (id === "mono" && dark)) return (dark ? ["000000", "0a0a0b", "18181a", "f5f5f5", "a0a0a5", "68686e"] : ["efeff0", "f7f7f8", "ffffff", "0c0c0d", "5f5f66", "92929a"]).map(rgbOf);
  if (dark) { const tx = mixC(WH, b, 0.035), l = lumC(b), up = (v) => mixC(b, WH, v * (1 + l)); return [b, up(0.035), up(0.085), tx, mixC(tx, b, 0.34 - 0.25 * l), mixC(tx, b, 0.56 - 0.3 * l)]; }
  const d = mixC(darkBase, BK, 0.35), tx = lumC(d) > 0.13 ? mixC(d, BK, 0.6) : d; return [b, mixC(b, WH, 0.5), mixC(b, WH, 0.82), tx, mixC(tx, b, 0.33), mixC(tx, b, 0.52)];
}
const roundName = (r) => (r >= 0.75 ? "round" : r >= 0.25 ? "soft" : "square");
function wothingTheme(id, dark) { // "w:lagoon" in light or dark, "p:nord" as it is
  const key = String(id || "").slice(2);
  if (id?.startsWith("w:")) {
    const k = WOTHING_SKINS.find((s) => s[0] === key); if (!k) return null;
    const c = skinColours(key, dark, rgbOf(k[2]), rgbOf(k[3])); let ac = rgbOf(k[4]) || c[3]; if (contrastC(ac, c[0]) < 1.35) ac = c[3];
    return { id, name: k[1], desc: k[5] >= 0.75 ? "Round" : k[5] >= 0.25 ? "Soft corners" : "Sharp corners", theme: "", dark, accent: hexOf(ac), swatch: hexOf(c[0]), panel: hexOf(c[1]), card: hexOf(c[2]), pill: hexOf(c[2]), flyout: hexOf(c[2]), text: hexOf(c[3]), dim: hexOf(c[4]), faint: hexOf(c[5]), tint: 0,
      onAccent: contrastC(ac, WH) < 2.6 ? "#0A0A0A" : "#FFFFFF", shape: { corners: roundName(k[5]), titleFont: k[6] ? "dot" : "sans", uiFont: "sans" } };
  }
  if (id?.startsWith("p:")) {
    const p = PR43_COLOURS.find((s) => s[0] === key); if (!p) return null;
    let [bg, tx, dim, ac, panel, card] = p.slice(2).map(rgbOf); const dk = lumC(bg) < 0.5;
    for (let i = 0; i < 6 && contrastC(dim, card) < 3.2; i++) dim = mixC(dim, tx, 0.2);
    return { id, name: p[1], desc: dk ? "43PR, dark" : "43PR, light", theme: dk ? "Dark" : "Light", dark: dk, accent: hexOf(ac), swatch: hexOf(bg), panel: hexOf(bg), card: hexOf(card), pill: hexOf(card), flyout: hexOf(panel), text: hexOf(tx), dim: hexOf(dim), faint: hexOf(mixC(dim, bg, 0.38)), tint: 0,
      onAccent: lumC(ac) > 0.5 ? "#050505" : "#FFFFFF", shape: { corners: "soft", titleFont: "mono", uiFont: "mono" } };
  }
  return null;
}

/* ---------- Wothing OS itself, while it runs ---------- */
const withWothing = () => !!(S.followWothing && Liquid.look?.on);
function wothingName() {
  const w = Liquid.look; if (!w?.skin) return "Wothing OS";
  if (w.skin === "43pr") { const p = PR43_COLOURS.find((x) => x[0] === w.palette); return p && p[0] !== "default" ? `43PR, ${p[1]}` : "43PR"; }
  return WOTHING_SKINS.find((x) => x[0] === w.skin)?.[1] || "Wothing OS";
}
// corners and lettering: Wothing's while following it, otherwise your own settings
function shapeNow() {
  const own = { corners: S.corners, titleFont: S.titleFont, uiFont: S.uiFont };
  if (!withWothing() || !S.followShape) return own;
  const w = Liquid.look, mono = w.skin === "43pr" || /mono|jetbrains/.test(w.font || "");
  return { corners: w.round == null ? own.corners : roundName(w.round), titleFont: w.dots == null ? own.titleFont : w.dots ? "dot" : mono ? "mono" : "sans", uiFont: mono ? "mono" : "sans" };
}
// how much colour lies over the glass, in percent
function tintNow() {
  if (!Liquid.follows() || !S.followWothing) return S.glassTint;
  const w = Liquid.look; if (w.skin === "43pr" && w.solid != null) return Math.round(Math.max(34, Math.min(96, w.solid * 100)));
  return Math.round((w.dark ? 34 : 30) + w.tint * 58);
}

/* ---------- live DotBar theme ---------- */
let dotbarTheme = null;
async function loadDotbarTheme() {
  try { dotbarTheme = await invoke("dotbar_theme"); } catch { dotbarTheme = null; }
  return dotbarTheme;
}
function wallpaperTheme() { try { return S.wallpaperTheme ? JSON.parse(S.wallpaperTheme) : null; } catch { return null; } }

function activeTheme() {
  if (withWothing()) { const w = Liquid.look; return { id: "wothing", name: wothingName(), theme: w.dark ? "Dark" : "Light", accent: w.accent, panel: w.base, card: w.card, pill: w.card, flyout: w.card, text: w.ink, tint: 0 }; }
  if (S.followDotbar && dotbarTheme) {
    const named = THEMES.find((t) => t.id === dotbarTheme.id);
    return { ...dotbarTheme, name: named ? named.name : "DotBar", fromDotbar: true };
  }
  if (S.themePreset === "wallpaper") return wallpaperTheme();
  if (/^[wp]:/.test(S.themePreset)) return wothingTheme(S.themePreset, modeDark(S.theme));
  return THEMES.find((t) => t.id === S.themePreset) || null;
}

const parseHM = (s, d) => { const m = /^(\d{1,2}):(\d{2})/.exec(s || ""); return m ? +m[1] * 60 + +m[2] : d; };
function scheduleDark(lightAt, darkAt) {
  const L = parseHM(lightAt || S.themeLightAt, 420), D = parseHM(darkAt || S.themeDarkAt, 1140);
  const now = new Date(), t = now.getHours() * 60 + now.getMinutes();
  return L < D ? t < L || t >= D : t >= D && t < L;
}
function modeDark(mode, lightAt, darkAt) {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  if (mode === "schedule") return scheduleDark(lightAt, darkAt);
  return matchMedia("(prefers-color-scheme: dark)").matches;
}
function themeMode() { // Wothing's themes come in light and dark, so they leave the choice to Mode
  const t = activeTheme();
  return modeDark((t?.theme || S.theme).toLowerCase(), t?.light_at, t?.dark_at);
}

// CSS variables for a theme; null values fall back to the stylesheet's light/dark defaults
function themeVars(t, dark) {
  const v = {};
  const accentHex = S.accent === "theme" || t?.id === "wothing" ? (t?.accent || "#D71921") : null;
  if (accentHex) {
    const a = rgbOf(accentHex) || [215, 25, 33];
    v["--accent"] = hexOf(a);
    v["--on-accent"] = t?.onAccent || (lumC(a) > 0.62 ? "#111111" : "#FFFFFF");
    v["--toast-dot"] = lumC(a) > 0.85 || lumC(a) < 0.12 ? "var(--on-ink)" : null;
  }
  const keys = ["--base", "--panel", "--raise", "--ink", "--on-ink", "--dim", "--faint", "--line", "--line2", "--hover", "--press", "--sel", "--glass-fill"];
  keys.forEach((k) => (v[k] = null));
  if (!t || !(t.panel || t.card || t.text)) return v;
  const acc = rgbOf(t.accent) || [215, 25, 33];
  const defBase = dark ? [10, 10, 10] : [246, 246, 244];
  let base = rgbOf(t.panel) || defBase;
  if (t.tint > 0.001) base = mixC(base, acc, t.tint);
  const card = rgbOf(t.card) || rgbOf(t.pill) || (dark ? [20, 20, 20] : [255, 255, 255]);
  const fly = rgbOf(t.flyout) || card;
  const ink = rgbOf(t.text) || (dark ? [241, 241, 239] : [11, 11, 11]);
  Object.assign(v, {
    "--base": hexOf(base), "--panel": hexOf(card), "--raise": hexOf(fly), "--ink": hexOf(ink),
    "--on-ink": lumC(ink) > 0.5 ? hexOf(mixC(base, [0, 0, 0], lumC(base) > 0.3 ? 0.85 : 0.2)) : "#FFFFFF",
    "--dim": t.dim || hexOf(mixC(ink, card, 0.45)), "--faint": t.faint || hexOf(mixC(ink, card, 0.72)),
    "--line": rgba(ink, 0.08), "--line2": rgba(ink, 0.14), "--hover": rgba(ink, 0.055), "--press": rgba(ink, 0.095), "--sel": rgba(ink, 0.085),
    "--glass-fill": rgba(fly, 0.78),
  });
  return v;
}

// pick a theme: DotBar-style, it sets the mode, accent and colours together
function applyThemePreset(id) {
  const ours = /^[wp]:/.test(id), t = ours ? wothingTheme(id, modeDark(S.theme)) : id === "wallpaper" ? wallpaperTheme() : THEMES.find((x) => x.id === id);
  S.followDotbar = false; if (Liquid.look?.on) S.followWothing = false; Sfx.say("theme");
  S.themePreset = t ? id : "";
  S.accent = t ? "theme" : S.accent === "theme" ? "red" : S.accent;
  if (t?.theme && !ours) S.theme = t.theme.toLowerCase();
  if (t?.extra) Object.assign(S, t.extra);
  // Wothing's themes bring corners and lettering along; leaving them puts yours back
  if (t?.shape) { if (!S.shapeWas) S.shapeWas = JSON.stringify({ corners: S.corners, titleFont: S.titleFont, uiFont: S.uiFont }); Object.assign(S, t.shape); }
  else if (S.shapeWas) { try { const w = JSON.parse(S.shapeWas); for (const k of ["corners", "titleFont", "uiFont"]) if (typeof w[k] === "string") S[k] = w[k]; } catch {} S.shapeWas = ""; }
  saveSettings();
  themeCrossfade(() => applySettings());
}

// the old look fades into the new one instead of snapping
function themeCrossfade(fn) {
  if (!motionFull() || !document.startViewTransition) return fn();
  document.documentElement.dataset.nav = "theme";
  const vt = document.startViewTransition(fn);
  vt.ready.catch(() => {});
  vt.finished.catch(() => {}).finally(() => { if (document.documentElement.dataset.nav === "theme") delete document.documentElement.dataset.nav; });
}

async function pickWallpaperTheme() {
  toast("Reading your wallpaper", { busy: true });
  try {
    const t = await invoke("wallpaper_theme");
    S.wallpaperTheme = JSON.stringify({ ...t, name: "From my wallpaper", desc: "Colours picked from your wallpaper" });
    hideToast();
    applyThemePreset("wallpaper");
    if (typeof renderSettings === "function" && !$("settings").hidden) renderSettings();
    toast("Theme made from your wallpaper");
  } catch (err) { toast(err); }
}

async function setFollowDotbar(on) {
  if (on) {
    const t = await loadDotbarTheme();
    if (!t) { toast("DotBar isn't installed here, or hasn't saved a theme yet"); return false; }
    S.followDotbar = true; if (Liquid.look?.on) S.followWothing = false;
    S.accent = "theme";
  } else S.followDotbar = false;
  saveSettings();
  themeCrossfade(() => applySettings());
  return S.followDotbar;
}

// keep up with DotBar while following it, and with the clock on Schedule
let lastDotbarMod = 0, lastDark = null;
setInterval(async () => {
  if (S.followDotbar) {
    const t = await loadDotbarTheme();
    if (t && t.modified !== lastDotbarMod) {
      const first = !lastDotbarMod;
      lastDotbarMod = t.modified;
      if (!first) themeCrossfade(() => applySettings());
    }
  }
  const d = themeMode();
  if (lastDark !== null && d !== lastDark) themeCrossfade(() => applySettings());
  lastDark = d;
}, 3000);

function setFollowWothing(on) {
  S.followWothing = on; if (on) S.followDotbar = false;
  saveSettings(); themeCrossfade(() => applySettings());
  if (on && !Liquid.look?.on) toast("Wothing OS isn't running. Its look comes on when it starts");
}
function themeMenu() {
  const live = withWothing(), cur = live ? "wothing" : S.followDotbar ? "dotbar" : S.themePreset || "";
  const item = (id, name) => ({ label: name, check: cur === id, run: () => applyThemePreset(id) });
  return [
    { label: "Match Wothing OS", check: live, run: () => setFollowWothing(!live) },
    { label: "Follow DotBar", check: cur === "dotbar", run: () => setFollowDotbar(!S.followDotbar) },
    { label: "From my wallpaper", check: cur === "wallpaper", run: pickWallpaperTheme },
    { label: "See all themes", run: () => openSettings() },
    "-",
    item("", "Default"),
    { title: { wothing: "Wothing OS", pr43: "43PR", dotbar: "DotBar" }[S.themeTab] || "DotBar" },
    ...themesOf(S.themeTab).map((t) => item(t.id, t.name)),
  ];
}

/* ---------- Liquid Glass and Wothing OS ---------- */
const glassNow = () => S.glass;
Sfx.start({ play: (kind, v) => invoke("sfx", { kind, v }).catch(() => {}), set: (on, kit, vol) => invoke("sfx_set", { on, kit, vol }).catch(() => {}) });
Liquid.start({
  ask: (what, seen) => invoke(what === "look" ? "wothing_look" : "own_glass", what === "look" ? { seen: seen || 0 } : {}).then((r) => (what === "own" && r ? fileSrc(r) + "?" + Date.now() : r)),
  src: fileSrc,
  where: async () => {
    try {
      const [p, m, k] = await Promise.all([appWindow.innerPosition(), T.window.currentMonitor(), appWindow.scaleFactor()]);
      const z = (S.zoom || 100) / 100; // page zoom makes a page pixel larger than a window one
      return { x: p.x, y: p.y, mx: m.position.x, my: m.position.y, sw: m.size.width, sh: m.size.height, scale: k * z };
    } catch { return null; }
  },
}, ".liquid");
try { appWindow.onMoved(() => Liquid.place()); appWindow.onResized(() => Liquid.place()); } catch {}
async function watchWothing(first) {
  const was = withWothing() ? JSON.stringify(activeTheme()) : ""; if (!(await Liquid.poll(first))) return;
  const now = withWothing() ? JSON.stringify(activeTheme()) : "";
  if (was !== now && !first) themeCrossfade(() => applySettings()); else applySettings();
  if (!$("settings").hidden) renderSettings();
}
addEventListener("load", () => watchWothing(true)); setInterval(() => watchWothing(), 1500); addEventListener("focus", () => watchWothing(true)); document.addEventListener("visibilitychange", () => document.hidden || watchWothing(true));
