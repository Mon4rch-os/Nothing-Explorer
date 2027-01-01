"use strict";
// Settings store. Loaded first so everything can read `S`.

const DEFAULTS = {
  // appearance
  theme: "system",         // light | dark | system | schedule
  glass: "liquid",         // liquid | mica | tabbed | acrylic | off
  followWothing: true,     // take Wothing OS's glass and colours while it runs
  followShape: true,       // and its corners and lettering
  themeTab: "wothing",     // which themes Settings shows: wothing | pr43 | dotbar
  shapeWas: "",            // your corners and lettering from before a Wothing theme (JSON)
  liquidSet: true,         // 1.3: Liquid Glass became the default look once
  glassTint: 55,           // % of the base color laid over the glass
  accent: "red",           // red | orange | yellow | green | blue | pink | mono | theme
  themePreset: "",         // "" = default look, "w:…" Wothing OS, "p:…" 43PR, a DotBar theme id, or "wallpaper"
  wallpaperTheme: "",      // colours picked from the wallpaper (JSON)
  followDotbar: false,     // mirror DotBar's current theme live
  themeLightAt: "07:00",   // Schedule mode, same defaults as DotBar
  themeDarkAt: "19:00",
  uiFont: "sans",          // sans | mono
  titleFont: "dot",        // dot | mono | sans
  showTitle: true,
  titleSize: "m",          // s | m | l
  zoom: 100,
  density: "comfortable",  // compact | comfortable | spacious
  corners: "round",        // round | soft | square
  icons: "legacy",         // legacy | squares | dots (dot matrix) | tags
  legacyIconsSet: true,    // 1.2: switched everyone back to legacy icons once
  // views
  view: "details",         // details | list | grid
  gridSize: "m",           // s | m | l | xl
  thumbnails: true,
  groupBy: "none",         // none | type | date | size
  checkboxes: false,
  previewPane: false,
  paneWidth: 300,
  // list
  colModified: true,
  colType: true,
  colSize: true,
  dateFormat: "iso",
  sizeUnits: "binary",
  showExt: true,
  showHidden: false,
  foldersFirst: true,
  naturalSort: true,
  // little sounds
  sounds: true,            // a sound for what you do; Wothing OS plays them while it runs
  soundKit: "nothing",     // nothing | drops | wood | keys
  soundVol: 50,
  soundTyping: true,
  // motion
  motion: "full",          // full | reduced | off
  motionSpeed: 1,
  titleFlicker: true,
  rowStagger: true,
  pageSlide: true,
  hoverGlide: true,
  // behavior
  openWith: "double",
  startup: "restore",
  startupPath: "",
  newTabAt: "current",
  middleClick: "background",
  lastTabClose: "window",
  backspace: "back",
  typeTo: "jump",
  confirmDelete: false,
  confirmPermanent: true,
  autoRefresh: true,
  liveUpdates: true,
  deepSearchHidden: false,
  // files
  conflict: "ask",         // ask | both | replace | skip
  systemClipboard: true,
  progressAfter: 400,      // ms before the progress card shows
  // drag and drop
  dropAction: "auto",
  hoverOpenDelay: 650,
  // archives
  extractMode: "smart",
  afterExtract: "select",
  deleteArchive: false,
  // sidebar and window
  showSidebar: true,
  sidebarStyle: "mac",
  sidebarWidth: 210,
  sidebarCollapsed: [],
  sidebarAccentIcons: true,
  showPlaces: true,
  showDrives: true,
  pins: [],
  statusBar: true,
  selectionDock: true,
  alwaysOnTop: false,
};

const S = (() => {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem("settings") || "{}") || {}; } catch {}
  try { if (!("showHidden" in saved) && localStorage.getItem("showHidden") === "1") saved.showHidden = true; } catch {}
  if (!saved.legacyIconsSet) { saved.icons = "legacy"; saved.legacyIconsSet = true; }
  if (!saved.liquidSet) { saved.liquidSet = true; if (saved.glass && saved.glass !== "off") saved.glass = "liquid"; }
  const s = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (k in saved && typeof saved[k] === typeof DEFAULTS[k]) s[k] = saved[k];
  return s;
})();

function saveSettings() {
  try { localStorage.setItem("settings", JSON.stringify(S)); } catch {}
}
