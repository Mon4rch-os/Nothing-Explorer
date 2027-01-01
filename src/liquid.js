"use strict";
// Liquid Glass. The window is painted with the blurred wallpaper that lies behind it, lined up with the
// screen, so the panes on top can bend real pixels at their edges. Wothing OS supplies that picture (moving
// wallpapers included) and its colours; without Wothing the app makes a still one itself.
// Shared by Nothing Explorer and Nothing Text. Needs: a host with ask(name) and where().

const Liquid = (() => {
  let host = null, look = null, own = null, stamp = 0, on = false, layer = null, frame = 0, n = 0;
  const seen = new WeakMap(), root = document.documentElement;

  /* ---------- the picture behind ---------- */
  function build() {
    if (layer) return;
    layer = document.createElement("div"); layer.id = "behind"; layer.append(document.createElement("i"), document.createElement("i")); document.body.prepend(layer);
  }
  let shown = "";
  function picture(src, sharp) {
    if (!src || src === shown) return; shown = src;
    const im = new Image(); im.onload = () => {
      const [a, b] = layer.children, top = a.classList.contains("on") ? b : a, old = top === a ? b : a;
      if (sharp) { // the wallpaper itself: painted small and soft once, then only stretched
        const c = document.createElement("canvas"), sh = screen.height / screen.width; c.width = 240; c.height = Math.round(240 * sh); const g = c.getContext("2d"), k = Math.max(c.width / im.width, c.height / im.height) * 1.06, w = im.width * k, h = im.height * k; g.filter = "blur(6px) saturate(1.2)"; g.drawImage(im, (c.width - w) / 2, (c.height - h) / 2, w, h); top.style.backgroundImage = ""; top.replaceChildren(c);
      } else { top.replaceChildren(); top.style.backgroundImage = `url("${src}")`; } top.classList.add("on"); old.classList.remove("on"); root.dataset.behind = "yes";
    }; im.onerror = () => { if (shown === src) shown = ""; }; im.src = src;
  }
  function place() {
    cancelAnimationFrame(frame); frame = requestAnimationFrame(async () => {
      if (!on || !layer) return; const w = await host.where(); if (!w) return; const k = w.scale || devicePixelRatio || 1;
      layer.style.setProperty("--sw", w.sw / k + "px"); layer.style.setProperty("--sh", w.sh / k + "px"); layer.style.setProperty("--sx", -(w.x - w.mx) / k + "px"); layer.style.setProperty("--sy", -(w.y - w.my) / k + "px");
    });
  }

  /* ---------- the lens: a map that says how far each edge pixel looks to the side ---------- */
  const NS = "http://www.w3.org/2000/svg"; let defs = null;
  function map(w, h, r, d) {
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"), im = g.createImageData(w, h), p = im.data; r = Math.min(r, w / 2, h / 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x + .5 - w / 2, py = y + .5 - h / 2, qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r), ax = Math.max(qx, 0), ay = Math.max(qy, 0), l = Math.hypot(ax, ay), dist = l + Math.min(Math.max(qx, qy), 0) - r;
      let nx = 0, ny = 0; if (l > 0) { nx = ax / l * Math.sign(px); ny = ay / l * Math.sign(py); } else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
      const t = Math.max(0, 1 + dist / d), k = t * t * t, i = (y * w + x) * 4; p[i] = 128 - nx * k * 127; p[i + 1] = 128 - ny * k * 127; p[i + 2] = 128; p[i + 3] = 255;
    }
    g.putImageData(im, 0, 0); return c.toDataURL();
  }
  function lens(e) {
    const w = Math.round(e.offsetWidth), h = Math.round(e.offsetHeight); if (w < 24 || h < 20 || w * h > 900000) return; const r = parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, key = `${w}x${h}x${r}`; let s = seen.get(e); if (s && s.key === key) return;
    if (!defs) { const v = document.createElementNS(NS, "svg"); v.setAttribute("width", 0); v.setAttribute("height", 0); v.style.cssText = "position:absolute;pointer-events:none"; defs = document.createElementNS(NS, "defs"); v.append(defs); document.body.append(v); }
    if (!s) { s = { id: "lens" + ++n }; seen.set(e, s); } s.key = key; const old = document.getElementById(s.id), f = document.createElementNS(NS, "filter"), add = (tag, o) => { const x = document.createElementNS(NS, tag); for (const k in o) x.setAttribute(k, o[k]); f.append(x); };
    for (const [k, v] of Object.entries({ id: s.id, x: 0, y: 0, width: w, height: h, filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" })) f.setAttribute(k, v);
    const soft = e.dataset.lens === "clear" ? 0.4 : 9; add("feGaussianBlur", { in: "SourceGraphic", stdDeviation: soft, result: "b" }); add("feImage", { href: map(w, h, r, 20), x: 0, y: 0, width: w, height: h, result: "m", preserveAspectRatio: "none" }); add("feDisplacementMap", { in: "b", in2: "m", scale: 30 + 34 * (look?.bend ?? 0.65), xChannelSelector: "R", yChannelSelector: "G", result: "d" }); add("feColorMatrix", { in: "d", type: "saturate", values: 1.35 });
    old?.remove(); defs.append(f); e.style.setProperty("--lens", `url(#${s.id})`);
  }
  let panes = ""; const size = new ResizeObserver((v) => { if (on) for (const x of v) lens(x.target); }), born = new MutationObserver((v) => { if (on) for (const m of v) for (const x of m.addedNodes) if (x.nodeType === 1) watch(x); });
  function watch(e) { for (const x of [...(e.matches?.(panes) ? [e] : []), ...e.querySelectorAll(panes)]) { size.observe(x); lens(x); } }

  /* ---------- on, off, and keeping up ---------- */
  function set(v) {
    if (v === on) { if (on) place(); return; } on = v; root.dataset.liquid = v ? "on" : "off"; if (!v) { size.disconnect(); born.disconnect(); return; }
    build(); watch(document.body); born.observe(document.body, { childList: true, subtree: true }); source(); place();
  }
  async function source() { if (!on) return; if (look?.on && look.glass && look.src) picture(look.src); else { own ??= await host.ask("own").catch(() => null); if (own && on) picture(own, host.sharp); } }
  async function poll(first) {
    if (document.hidden && !first) return false; const r = await host.ask("look", stamp).catch(() => null); if (!r) return false; stamp = r.stamp; const was = JSON.stringify({ ...look, src: 0 }); look = r; look.src = r.on && r.picture ? host.src(r.picture) + (host.src(r.picture).includes("?") ? "&" : "?") + (r.pic ?? r.stamp) : ""; for (const [k, v] of [["--shine", 0.35 + (r.shine ?? 0.65)]]) root.style.setProperty(k, v); source(); return was !== JSON.stringify({ ...look, src: 0 });
  }
  return { start(h, sel) { host = h; panes = sel; }, set, poll, place, get look() { return look; }, get on() { return on; }, follows: () => !!(look?.on && look.glass) };
})();
