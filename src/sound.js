"use strict";
// Small sounds for what you do. The page only says what happened; the native side makes the sound, or hands
// it to Wothing OS while that runs, so everything on the desktop sounds like one thing.
// Shared by Nothing Explorer and Nothing Text. Needs: a host with play(kind, value) and set(on, kit, volume).

const Sfx = (() => {
  const RANK = { press: 0, min: 4, max: 4, tap: 1, key: 1, space: 1, back: 1, enter: 2, tick: 2, pick: 2, on: 3, off: 3, open: 3, close: 3, tab: 4, untab: 4, grab: 3, drop: 4, go: 4, copy: 5, paste: 5, undo: 5, redo: 5, new: 5, launch: 5, pin: 5, unpin: 5, theme: 5, save: 6, delete: 6, done: 6, fail: 7 };
  let warm = false, host = null, on = true, typing = true, next = null, notch = -1;
  // several things in one go: only the most telling one is heard
  function say(kind, v = 0.5) {
    if (!warm || !host || !on || !(kind in RANK)) return; if (next) { if (RANK[kind] >= RANK[next.kind]) { next.kind = kind; next.v = v; } return; }
    next = { kind, v }; queueMicrotask(() => setTimeout(() => { const n = next; next = null; if (n) host.play(n.kind, n.v); }, 0));
  }
  const tick = (v) => { const n = Math.round(v * 20); if (n !== notch) { notch = n; say("tick", v); } };
  const HOT = "button, [role=button], [role=switch], a, .sw, .pill, input[type=checkbox], select, summary", TEXT = "textarea, input:not([type]), input[type=text], input[type=search], [contenteditable=true]";
  for (const k of ["pointerdown", "keydown", "drop"]) addEventListener(k, () => { warm = true; }, true); // nothing sounds before you do something
  addEventListener("pointerdown", (e) => { if (e.button === 0 && e.target.closest?.(HOT)) say("press"); }, true);
  addEventListener("click", (e) => {
    const b = e.target.closest?.(HOT); if (!b || b.disabled) return;
    // switches say which way they went, once they have gone there
    if (b.matches("[role=switch], .switch, .tg")) { const was = b.classList.contains("on"); setTimeout(() => say(was ? "off" : "on"), 0); return; }
    say(b.dataset.sfx || (b.closest(".seg, .sws") ? "pick" : "tap"));
  }, true);
  addEventListener("input", (e) => {
    const t = e.target; if (t.type === "range") { const a = +t.min || 0, b = +t.max || 100; return tick((t.value - a) / (b - a || 1)); }
    if (!typing || !t.matches?.(TEXT)) return; const k = e.inputType || "";
    if (k === "historyUndo") say("undo"); else if (k === "historyRedo") say("redo"); else if ((k.startsWith("insertFromPaste") || (e.data?.length ?? 0) > 5)) say("paste"); else if (k.startsWith("deleteByCut")) say("copy"); else if (k.startsWith("delete")) say("back"); else if (k === "insertLineBreak" || k === "insertParagraph" || e.data === "\n") say("enter"); else if (e.data === " ") say("space"); else if (k.startsWith("insert")) say("key");
  }, true);
  addEventListener("copy", () => { if (String(getSelection()) || /TEXTAREA|INPUT/.test(document.activeElement?.tagName)) say("copy"); }, true);
  return { say, tick, start(h) { host = h; }, set(s) { on = s.on; typing = s.typing; host?.set(s.on, s.kit, s.vol); } };
})();
