// KEIM Color Explorer
// Loads colors.json, lets you explore the catalog through perceptual (CIELAB)
// relationships, import a color from an image, walk a step-history, and save a palette.

// ---------- color math ----------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0; const l = (max + min) / 2;
  const d = max - min;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      default: h = (r - g) / d + 4;
    }
    h *= 60;
  }
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  let r, g, b;
  if (s === 0) { r = g = b = l; }
  else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3); g = hue2rgb(p, q, h); b = hue2rgb(p, q, h - 1 / 3);
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function rgbToLab(r, g, b) {
  let R = r / 255, G = g / 255, B = b / 255;
  const lin = c => c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92;
  R = lin(R); G = lin(G); B = lin(B);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = (R * 0.2126 + G * 0.7152 + B * 0.0722) / 1.0;
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function rgbToCmyk(r, g, b) {
  const R = r / 255, G = g / 255, B = b / 255;
  const k = 1 - Math.max(R, G, B);
  if (k === 1) return [0, 0, 0, 100];
  const c = (1 - R - k) / (1 - k);
  const m = (1 - G - k) / (1 - k);
  const y = (1 - B - k) / (1 - k);
  return [c, m, y, k].map(v => Math.round(v * 100));
}

// CIE76 ΔE — Euclidean distance in Lab. Good enough for "perceptual nearness".
function deltaE(a, b) {
  const dl = a[0] - b[0], da = a[1] - b[1], db = a[2] - b[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    switch (max) {
      case r: h = ((g - b) / d) % 6; break;
      case g: h = (b - r) / d + 2; break;
      default: h = (r - g) / d + 4;
    }
    h *= 60; if (h < 0) h += 360;
  }
  return [h, max === 0 ? 0 : d / max, max];
}

function hsvToRgb(h, s, v) {
  h = ((h % 360) + 360) % 360;
  const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
  let r = 0, g = 0, b = 0;
  const i = Math.floor(h / 60);
  if (i === 0) { r = c; g = x; } else if (i === 1) { r = x; g = c; }
  else if (i === 2) { g = c; b = x; } else if (i === 3) { g = x; b = c; }
  else if (i === 4) { r = x; b = c; } else { r = c; b = x; }
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

// Inverse of rgbToLab (D65), clamped to the sRGB gamut.
function labToRgb(L, a, bb) {
  let y = (L + 16) / 116, x = a / 500 + y, z = y - bb / 200;
  const fi = t => { const t3 = t * t * t; return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787; };
  x = 0.95047 * fi(x); y = 1.0 * fi(y); z = 1.08883 * fi(z);
  let r = x * 3.2406 - y * 1.5372 - z * 0.4986;
  let g = -x * 0.9689 + y * 1.8758 + z * 0.0415;
  let b = x * 0.0557 - y * 0.2040 + z * 1.0570;
  const gam = c => c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return [clamp(Math.round(gam(r) * 255), 0, 255),
    clamp(Math.round(gam(g) * 255), 0, 255),
    clamp(Math.round(gam(b) * 255), 0, 255)];
}

function labToLch(L, a, b) {
  let h = Math.atan2(b, a) * 180 / Math.PI; if (h < 0) h += 360;
  return [L, Math.hypot(a, b), h];
}
function lchToLab(L, C, h) {
  const r = h * Math.PI / 180;
  return [L, C * Math.cos(r), C * Math.sin(r)];
}

// ---------- state ----------
let CATALOG = [];          // valid colors with precomputed lab/hsl
let history = [];          // array of catalog color objects (the path)
let cursor = -1;           // index into history of the current color
let saved = [];            // saved palette
let mode = 'nearest';      // current exploration axis key
let density = 6;           // explorer slider 1..10: how many variants each lens shows
let view = 'list';         // 'list' | 'wheel'
let wheelSpace = 'hsv';    // 'hsv' | 'lab'

// ---------- load ----------
async function load() {
  // Use colors embedded by the bundler (single-file build) if present,
  // otherwise fetch the sidecar colors.json (dev / served mode).
  const raw = window.__COLORS__ || await (await fetch('colors.json')).json();
  CATALOG = raw.filter(c => c.hex && c.r != null).map(c => {
    const lab = rgbToLab(c.r, c.g, c.b);
    const hsl = rgbToHsl(c.r, c.g, c.b);
    return { id: c.id, name: c.name, hex: c.hex, r: c.r, g: c.g, b: c.b, lab, hsl };
  });
  document.getElementById('stats').textContent =
    `${CATALOG.length.toLocaleString()} colors loaded`;
  restore();
  if (cursor < 0) selectColor(CATALOG[0], true);
  render();
}

// ---------- nearest-neighbor search ----------
function nearestTo(lab, k, excludeIds = new Set()) {
  const arr = [];
  for (const c of CATALOG) {
    if (excludeIds.has(c.id)) continue;
    arr.push([deltaE(lab, c.lab), c]);
  }
  arr.sort((p, q) => p[0] - q[0]);
  return arr.slice(0, k).map(x => x[1]);
}

function nearestToHsl(h, s, l, excludeIds) {
  const [r, g, b] = hslToRgb(h, clamp(s, 0, 1), clamp(l, 0, 1));
  return nearestTo(rgbToLab(r, g, b), 1, excludeIds)[0];
}

// n evenly spaced values in [a, b].
function linspace(a, b, n) {
  if (n < 2) return [(a + b) / 2];
  const out = [];
  for (let i = 0; i < n; i++) out.push(a + (b - a) * i / (n - 1));
  return out;
}
// n hue angles evenly around the wheel, anchored on the current hue.
function wheelAngles(n, base = 0) {
  return Array.from({ length: n }, (_, i) => base + i * 360 / n);
}

// Every axis maps the current colour to a list of RGB targets along one dimension
// of some colour space; relatedColors() then snaps each target to a real catalog
// colour. Grouped for the dropdown. `n` is derived from the density slider.
const AXES = [
  { key: 'nearest', group: 'Perceptual', label: 'Nearest (ΔE)', type: 'nearest',
    hint: 'The most perceptually similar colours overall — smallest ΔE in CIELAB.' },

  { key: 'hsl-l', group: 'HSL', label: 'Lightness', type: 'axis',
    hint: 'HSL lightness: dark → light, holding hue & saturation.',
    sample: (c, n) => linspace(0.06, 0.95, n).map(l => hslToRgb(c.hsl[0], c.hsl[1], l)) },
  { key: 'hsl-s', group: 'HSL', label: 'Saturation', type: 'axis',
    hint: 'HSL saturation: muted → vivid, holding hue & lightness.',
    sample: (c, n) => linspace(0.02, 0.98, n).map(s => hslToRgb(c.hsl[0], s, c.hsl[2])) },
  { key: 'hsl-h', group: 'HSL', label: 'Hue (full wheel)', type: 'axis',
    hint: 'Full 360° hue rotation at the same saturation & lightness.',
    sample: (c, n) => wheelAngles(n, c.hsl[0]).map(h => hslToRgb(h, c.hsl[1], c.hsl[2])) },

  { key: 'hsv-v', group: 'HSV', label: 'Value / Brightness', type: 'axis',
    hint: 'HSV value (brightness), holding hue & saturation.',
    sample: (c, n) => { const [h, s] = rgbToHsv(c.r, c.g, c.b); return linspace(0.08, 1, n).map(v => hsvToRgb(h, s, v)); } },
  { key: 'hsv-s', group: 'HSV', label: 'Saturation (HSV)', type: 'axis',
    hint: 'HSV saturation, holding hue & brightness.',
    sample: (c, n) => { const [h, , v] = rgbToHsv(c.r, c.g, c.b); return linspace(0.02, 1, n).map(s => hsvToRgb(h, s, v)); } },

  { key: 'lab-l', group: 'CIELAB', label: 'L* (perceptual lightness)', type: 'axis',
    hint: 'Perceptually-uniform lightness, holding a* & b*.',
    sample: (c, n) => linspace(8, 96, n).map(L => labToRgb(L, c.lab[1], c.lab[2])) },
  { key: 'lab-a', group: 'CIELAB', label: 'a* (green ↔ red)', type: 'axis',
    hint: 'The green–red axis of CIELAB.',
    sample: (c, n) => linspace(-70, 70, n).map(a => labToRgb(c.lab[0], a, c.lab[2])) },
  { key: 'lab-b', group: 'CIELAB', label: 'b* (blue ↔ yellow)', type: 'axis',
    hint: 'The blue–yellow axis of CIELAB.',
    sample: (c, n) => linspace(-70, 70, n).map(b => labToRgb(c.lab[0], c.lab[1], b)) },

  { key: 'lch-c', group: 'LCh', label: 'Chroma (vividness)', type: 'axis',
    hint: 'Perceptual chroma: grey → vivid, holding hue & lightness.',
    sample: (c, n) => { const [L, , h] = labToLch(...c.lab); return linspace(2, 120, n).map(C => labToRgb(...lchToLab(L, C, h))); } },
  { key: 'lch-h', group: 'LCh', label: 'Hue° (perceptual)', type: 'axis',
    hint: 'Perceptual hue rotation — more even spacing than HSL hue.',
    sample: (c, n) => { const [L, C, h] = labToLch(...c.lab); return wheelAngles(n, h).map(hh => labToRgb(...lchToLab(L, C, hh))); } },

  { key: 'rgb-r', group: 'RGB', label: 'Red channel', type: 'axis',
    hint: 'Vary the red channel only.',
    sample: (c, n) => linspace(0, 255, n).map(r => [Math.round(r), c.g, c.b]) },
  { key: 'rgb-g', group: 'RGB', label: 'Green channel', type: 'axis',
    hint: 'Vary the green channel only.',
    sample: (c, n) => linspace(0, 255, n).map(g => [c.r, Math.round(g), c.b]) },
  { key: 'rgb-b', group: 'RGB', label: 'Blue channel', type: 'axis',
    hint: 'Vary the blue channel only.',
    sample: (c, n) => linspace(0, 255, n).map(b => [c.r, c.g, Math.round(b)]) },

  { key: 'temp', group: 'Special', label: 'Warm ↔ Cool', type: 'axis',
    hint: 'Shift colour temperature warmer or cooler (along Lab a*/b*).',
    sample: (c, n) => linspace(-1, 1, n).map(t => labToRgb(c.lab[0], c.lab[1] + t * 35, c.lab[2] + t * 45)) },
  { key: 'mono', group: 'Special', label: 'Monochrome (tints & shades)', type: 'axis',
    hint: 'One hue at constant chroma, walking lightness — a tonal ramp.',
    sample: (c, n) => { const [, C, h] = labToLch(...c.lab); return linspace(12, 92, n).map(L => labToRgb(...lchToLab(L, C, h))); } },

  { key: 'harmony', group: 'Harmonies', label: 'Harmonies (all)', type: 'harmony',
    hint: 'Complementary, triadic, split & tetradic, mapped to the nearest real colours.' },
];
const AXIS_MAP = Object.fromEntries(AXES.map(a => [a.key, a]));

function relatedColors(cur) {
  const axis = AXIS_MAP[mode] || AXIS_MAP.nearest;
  const n = density; // 1..10
  if (axis.type === 'nearest') return nearestTo(cur.lab, 6 * n); // includes cur (ΔE 0) first
  if (axis.type === 'harmony') {
    const [h, s, l] = cur.hsl;
    const anchors = [
      ['Complement', h + 180], ['Triadic', h + 120], ['Triadic', h + 240],
      ['Split', h + 150], ['Split', h + 210], ['Tetradic', h + 90], ['Tetradic', h + 270],
      ['Analogous', h + 30], ['Analogous', h - 30],
    ];
    const per = Math.max(1, Math.round(n / 3));
    const out = [], seen = new Set([cur.id]);
    for (const [label, hh] of anchors) {
      const [r, g, b] = hslToRgb(hh, clamp(s, 0, 1), clamp(l, 0, 1));
      for (const c of nearestTo(rgbToLab(r, g, b), per, seen)) { seen.add(c.id); out.push({ ...c, _label: label }); }
    }
    return out;
  }
  // generic axis: sample targets, snap each to nearest catalog colour (current
  // colour is NOT excluded, so it appears in its natural place on the ramp).
  const targets = axis.sample(cur, n + 4);
  const out = [], seen = new Set();
  for (const t of targets) {
    const c = nearestTo(rgbToLab(t[0], t[1], t[2]), 1, seen)[0];
    if (c) { seen.add(c.id); out.push(c); }
  }
  return out;
}

// ---------- selection / history ----------
function current() { return history[cursor]; }

function selectColor(c, resetPath = false) {
  if (!c) return;
  if (resetPath) { history = [c]; cursor = 0; }
  else {
    // truncate any forward history, then push
    history = history.slice(0, cursor + 1);
    if (current() && current().id === c.id) return; // no-op if same
    history.push(c); cursor = history.length - 1;
  }
  persist(); render();
}

function jumpTo(i) { cursor = i; persist(); render(); }
function back() { if (cursor > 0) { cursor--; persist(); render(); } }

// ---------- saved palette ----------
function saveCurrent() {
  const c = current();
  if (!c || saved.some(s => s.id === c.id)) return;
  saved.push({ id: c.id, name: c.name, hex: c.hex, r: c.r, g: c.g, b: c.b });
  persist(); renderSaved();
}
function removeSaved(id) { saved = saved.filter(s => s.id !== id); persist(); renderSaved(); }

function exportSaved() {
  if (!saved.length) return alert('Nothing saved yet.');
  const lines = ['name,hex,r,g,b', ...saved.map(s =>
    `"${s.name.replace(/"/g, '""')}",#${s.hex},${s.r},${s.g},${s.b}`)];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'saved-palette.csv';
  a.click();
}

// ---------- persistence ----------
function persist() {
  localStorage.setItem('cx_state', JSON.stringify({
    path: history.map(c => c.id), cursor, saved, mode, density, view, wheelSpace,
  }));
}
function restore() {
  try {
    const st = JSON.parse(localStorage.getItem('cx_state') || '{}');
    if (st.mode && AXIS_MAP[st.mode]) mode = st.mode; // ignore stale axis keys
    if (st.density) density = st.density;
    if (st.view === 'wheel' || st.view === 'list') view = st.view;
    if (st.wheelSpace === 'hsv' || st.wheelSpace === 'lab') wheelSpace = st.wheelSpace;
    if (Array.isArray(st.saved)) saved = st.saved;
    if (Array.isArray(st.path) && st.path.length) {
      const byId = new Map(CATALOG.map(c => [c.id, c]));
      history = st.path.map(id => byId.get(id)).filter(Boolean);
      cursor = clamp(st.cursor ?? history.length - 1, 0, history.length - 1);
    }
  } catch { /* ignore */ }
}

// ---------- rendering ----------
const css = (r, g, b) => `rgb(${r},${g},${b})`;

function render() {
  const c = current();
  if (!c) return;
  document.getElementById('selectedSwatch').style.background = css(c.r, c.g, c.b);
  document.getElementById('selName').textContent = c.name || '(unnamed)';
  document.getElementById('selHex').textContent = '#' + c.hex;
  document.getElementById('selRgb').textContent = `${c.r}, ${c.g}, ${c.b}`;
  const [h, s, l] = c.hsl;
  document.getElementById('selHsl').textContent =
    `${Math.round(h)}°, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%`;
  document.getElementById('selCmyk').textContent = rgbToCmyk(c.r, c.g, c.b).join(', ');
  document.getElementById('selLab').textContent = c.lab.map(v => v.toFixed(1)).join(', ');

  document.getElementById('saveBtn').disabled = saved.some(s => s.id === c.id);
  document.getElementById('saveBtn').textContent =
    saved.some(s => s.id === c.id) ? '★ Saved' : '★ Save color';

  const axis = AXIS_MAP[mode] || AXIS_MAP.nearest;
  document.getElementById('modeHint').textContent = axis.hint;
  document.getElementById('axis').value = mode;
  document.getElementById('wheelSpace').value = wheelSpace;
  document.querySelectorAll('.vbtn').forEach(t =>
    t.classList.toggle('active', t.dataset.view === view));
  document.getElementById('listView').hidden = view !== 'list';
  document.getElementById('wheelView').hidden = view !== 'wheel';
  document.getElementById('axisWrap').hidden = view !== 'list';
  document.getElementById('wheelSpaceWrap').hidden = view !== 'wheel';

  if (view === 'list') {
    document.getElementById('density').value = density;
    let rel = relatedColors(c);
    // make sure the colour we're viewing is present and flagged (you-are-here),
    // inserted at its natural spot in the ramp (next to its closest neighbour)
    if (!rel.some(x => x.id === c.id)) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < rel.length; i++) {
        const dd = deltaE(c.lab, rel[i].lab);
        if (dd < bd) { bd = dd; bi = i; }
      }
      rel.splice(bi, 0, c);
    }
    document.getElementById('densityCount').textContent = `${rel.length} shown`;
    renderGrid(rel);
  } else {
    renderWheel();
  }
  renderBreadcrumb();
  renderSaved();
  document.getElementById('backBtn').disabled = cursor <= 0;
}

function renderGrid(colors) {
  const grid = document.getElementById('grid');
  grid.innerHTML = '';
  const curId = current().id;
  for (const c of colors) {
    const el = document.createElement('div');
    const isCur = c.id === curId;
    el.className = 'swatch' + (isCur ? ' current' : '');
    const de = deltaE(current().lab, c.lab);
    el.innerHTML = `
      <div class="chip" style="background:${css(c.r, c.g, c.b)}">${isCur ? '<span class="now">● current</span>' : ''}</div>
      <div class="meta">
        <div class="nm" title="${escapeHtml(c.name)}">${escapeHtml(c._label ? c._label + ' · ' : '')}${escapeHtml(c.name)}</div>
        <div class="sub"><span>#${c.hex}</span><span>Δ${de.toFixed(0)}</span></div>
      </div>`;
    el.onclick = () => selectColor(c);
    grid.appendChild(el);
  }
}

// ---------- colour wheel / 2D plane ----------
// Both spaces are treated as a flat (x, y) plane:
//   HSV : x = cos(h)·s, y = sin(h)·s   (the colour wheel as a unit disc)
//   Lab : x = a*, y = b*
// The view zooms to fit the displayed neighbours, so we only ever show the
// relevant patch instead of the whole wheel.
const WHEEL_DOTS = 160;
let lastViewport = null;

function planeXY(c) {
  if (wheelSpace === 'hsv') {
    const [h, s] = rgbToHsv(c.r, c.g, c.b);
    const a = h * Math.PI / 180;
    return { x: Math.cos(a) * s, y: Math.sin(a) * s };
  }
  return { x: c.lab[1], y: c.lab[2] };
}

// Square viewport (centre + half-extent) that snugly contains the current colour
// and its nearest neighbours, with a little padding.
function wheelViewport(cur, neighbours) {
  const pts = [planeXY(cur), ...neighbours.map(planeXY)];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  const minHalf = wheelSpace === 'hsv' ? 0.05 : 5;
  const half = Math.max(minHalf, Math.max(maxX - minX, maxY - minY) / 2 * 1.3);
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, half };
}

const planeToCanvas = (p, g) => ({
  x: g.cxp + (p.x - g.vp.cx) / g.vp.half * g.R,
  y: g.cyp - (p.y - g.vp.cy) / g.vp.half * g.R,
});

function renderWheel() {
  const cv = document.getElementById('wheel');
  const ctx = cv.getContext('2d');
  const cxp = cv.width / 2, cyp = cv.height / 2, R = cv.width / 2;
  const level = +document.getElementById('wheelLevel').value / 100;
  const cur = current();
  const neighbours = nearestTo(cur.lab, WHEEL_DOTS).filter(c => c.id !== cur.id);
  const vp = wheelViewport(cur, neighbours);
  lastViewport = vp;
  const g = { cxp, cyp, R, vp };

  const img = ctx.createImageData(cv.width, cv.height);
  const d = img.data;
  for (let y = 0; y < cv.height; y++) {
    for (let x = 0; x < cv.width; x++) {
      const idx = (y * cv.width + x) * 4;
      const px = vp.cx + (x - cxp) / R * vp.half;
      const py = vp.cy - (y - cyp) / R * vp.half;
      let rgb;
      if (wheelSpace === 'hsv') {
        const s = Math.hypot(px, py);
        if (s > 1) { d[idx + 3] = 0; continue; }     // outside the colour wheel
        let h = Math.atan2(py, px) * 180 / Math.PI; if (h < 0) h += 360;
        rgb = hsvToRgb(h, s, level);
      } else {
        rgb = labToRgb(level * 100, px, py);
      }
      d[idx] = rgb[0]; d[idx + 1] = rgb[1]; d[idx + 2] = rgb[2]; d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // plot the neighbours, then the you-are-here marker on top
  ctx.lineWidth = 1;
  for (const c of neighbours) {
    const p = planeToCanvas(planeXY(c), g);
    ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, 7);
    ctx.fillStyle = css(c.r, c.g, c.b); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.stroke();
  }
  const pc = planeToCanvas(planeXY(cur), g);
  ctx.beginPath(); ctx.arc(pc.x, pc.y, 9, 0, 7);
  ctx.fillStyle = css(cur.r, cur.g, cur.b); ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#000'; ctx.stroke();

  document.getElementById('wheelInfo').textContent = wheelSpace === 'hsv'
    ? `HSV wheel · Value ${Math.round(level * 100)} · zoomed to fit`
    : `CIELAB a*b* plane · L* ${Math.round(level * 100)} · zoomed to fit`;
}

function wheelClick(e) {
  const cv = document.getElementById('wheel');
  if (!lastViewport) return;
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left) * cv.width / r.width;
  const y = (e.clientY - r.top) * cv.height / r.height;
  const cxp = cv.width / 2, cyp = cv.height / 2, R = cv.width / 2;
  const vp = lastViewport;
  const px = vp.cx + (x - cxp) / R * vp.half;
  const py = vp.cy - (y - cyp) / R * vp.half;
  const level = +document.getElementById('wheelLevel').value / 100;
  let lab;
  if (wheelSpace === 'hsv') {
    const s = Math.hypot(px, py);
    if (s > 1) return;
    let h = Math.atan2(py, px) * 180 / Math.PI; if (h < 0) h += 360;
    lab = rgbToLab(...hsvToRgb(h, s, level));
  } else {
    lab = rgbToLab(...labToRgb(level * 100, px, py));
  }
  const c = nearestTo(lab, 1)[0];
  if (c) selectColor(c);
}

function buildAxisSelect() {
  const sel = document.getElementById('axis');
  const groups = {};
  for (const a of AXES) (groups[a.group] ||= []).push(a);
  sel.innerHTML = '';
  for (const g of Object.keys(groups)) {
    const og = document.createElement('optgroup'); og.label = g;
    for (const a of groups[g]) {
      const o = document.createElement('option'); o.value = a.key; o.textContent = a.label;
      og.appendChild(o);
    }
    sel.appendChild(og);
  }
  sel.value = mode;
}

function renderBreadcrumb() {
  const bc = document.getElementById('breadcrumb');
  bc.innerHTML = '';
  history.forEach((c, i) => {
    if (i) { const s = document.createElement('span'); s.className = 'sep'; s.textContent = '›'; bc.appendChild(s); }
    const d = document.createElement('div');
    d.className = 'crumb' + (i === cursor ? ' current' : '');
    d.style.background = css(c.r, c.g, c.b);
    d.title = `${c.name} (#${c.hex})`;
    d.onclick = () => jumpTo(i);
    bc.appendChild(d);
  });
}

function renderSaved() {
  document.getElementById('savedCount').textContent = `(${saved.length})`;
  const list = document.getElementById('savedList');
  list.innerHTML = '';
  for (const s of saved) {
    const it = document.createElement('div');
    it.className = 'saved-item';
    it.innerHTML = `
      <div class="sw" style="background:${css(s.r, s.g, s.b)}" title="Select"></div>
      <div class="txt"><div class="nm" title="${escapeHtml(s.name)}">${escapeHtml(s.name)}</div>
        <div class="hx">#${s.hex}</div></div>
      <span class="rm" title="Remove">✕</span>`;
    it.querySelector('.sw').onclick = () => {
      const c = CATALOG.find(x => x.id === s.id);
      if (c) selectColor(c);
    };
    it.querySelector('.rm').onclick = () => removeSaved(s.id);
    list.appendChild(it);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}

// ---------- image import ----------
// Strategy: cluster pixels in CIELAB (perceptually uniform, so lighting/shadow
// don't fragment one hue the way RGB does), extract finely, then merge clusters
// that are within a ΔE threshold. The slider controls that threshold, so you can
// dial how many distinct shades to keep ("a bit discretized, not too much").
let lastClusters = [];   // fine k-means result, cached so the slider re-merges instantly
let fullClusters = [];   // extraction of the whole image (restored when selection is cleared)
let lastImageURL = null; // object URL of the imported image (for the comparison thumbnail)
let loadedImg = null;    // the decoded <img> we sample pixels from
let selRect = null;      // current selection rectangle in overlay/display pixels, or null
let selStart = null, selecting = false;

function collectPixels(imgData) {
  const px = [];
  for (let i = 0; i < imgData.length; i += 4) {
    if (imgData[i + 3] < 125) continue; // skip transparent
    px.push([imgData[i], imgData[i + 1], imgData[i + 2]]);
  }
  return px;
}

// k-means in Lab space. Returns clusters with Lab centroid, representative RGB, count.
function kmeansLab(pixels, k, iters = 16) {
  if (!pixels.length) return [];
  k = Math.min(k, pixels.length);
  const labs = pixels.map(p => rgbToLab(p[0], p[1], p[2]));
  let cents = [];
  for (let i = 0; i < k; i++) cents.push(labs[Math.floor((i + 0.5) / k * labs.length)].slice());
  const assign = new Array(labs.length).fill(-1);

  const accumulate = () => {
    const acc = Array.from({ length: k }, () => ({ l: 0, a: 0, b: 0, r: 0, g: 0, bl: 0, n: 0 }));
    for (let i = 0; i < labs.length; i++) {
      const a = acc[assign[i]];
      a.l += labs[i][0]; a.a += labs[i][1]; a.b += labs[i][2];
      a.r += pixels[i][0]; a.g += pixels[i][1]; a.bl += pixels[i][2]; a.n++;
    }
    return acc;
  };

  for (let it = 0; it < iters; it++) {
    let moved = false;
    for (let i = 0; i < labs.length; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = deltaE(labs[i], cents[c]);
        if (d < bd) { bd = d; best = c; }
      }
      if (assign[i] !== best) { assign[i] = best; moved = true; }
    }
    const acc = accumulate();
    for (let c = 0; c < k; c++) if (acc[c].n) cents[c] = [acc[c].l / acc[c].n, acc[c].a / acc[c].n, acc[c].b / acc[c].n];
    if (!moved) break;
  }

  return accumulate().filter(a => a.n > 0).map(a => ({
    lab: [a.l / a.n, a.a / a.n, a.b / a.n],
    rgb: [Math.round(a.r / a.n), Math.round(a.g / a.n), Math.round(a.bl / a.n)],
    count: a.n,
  }));
}

// Agglomerative merge: repeatedly fuse the two closest clusters until the nearest
// pair is at least `mergeDE` apart (weighted by pixel count).
function mergeClusters(clusters, mergeDE) {
  const cl = clusters.map(c => ({ lab: c.lab.slice(), rgb: c.rgb.slice(), count: c.count }));
  while (cl.length > 1) {
    let bi = -1, bj = -1, bd = Infinity;
    for (let i = 0; i < cl.length; i++)
      for (let j = i + 1; j < cl.length; j++) {
        const d = deltaE(cl[i].lab, cl[j].lab);
        if (d < bd) { bd = d; bi = i; bj = j; }
      }
    if (bd >= mergeDE) break;
    const a = cl[bi], b = cl[bj], n = a.count + b.count;
    a.lab = a.lab.map((v, k) => (v * a.count + b.lab[k] * b.count) / n);
    a.rgb = a.rgb.map((v, k) => Math.round((v * a.count + b.rgb[k] * b.count) / n));
    a.count = n;
    cl.splice(bj, 1);
  }
  return cl.sort((x, y) => y.count - x.count);
}

// Extract clusters from the whole image, or just the region `rect`
// (rect is in overlay/display pixels; mapped here to the image's natural pixels).
function extractFromImage(img, rect) {
  let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
  if (rect) {
    const cv = document.getElementById('importOverlay');
    const kx = img.naturalWidth / cv.width, ky = img.naturalHeight / cv.height;
    sx = rect.x * kx; sy = rect.y * ky; sw = rect.w * kx; sh = rect.h * ky;
  }
  const sc = Math.min(1, 160 / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * sc)), dh = Math.max(1, Math.round(sh * sc));
  const off = document.createElement('canvas');
  off.width = dw; off.height = dh;
  const ctx = off.getContext('2d');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  return kmeansLab(collectPixels(ctx.getImageData(0, 0, dw, dh).data), 24);
}

function sizeOverlay() {
  const cv = document.getElementById('importOverlay');
  const thumb = document.getElementById('importThumb');
  cv.width = thumb.clientWidth;
  cv.height = thumb.clientHeight;
}

// Draw the selection: while dragging, darken everything outside the rect;
// once selected, show the image fully with just a white outline.
function drawSelOverlay(darken) {
  const cv = document.getElementById('importOverlay');
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (darken) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, cv.width, cv.height);
    if (selRect) ctx.clearRect(selRect.x, selRect.y, selRect.w, selRect.h);
  }
  if (selRect) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.strokeRect(selRect.x + 1, selRect.y + 1, selRect.w - 2, selRect.h - 2);
  }
}

function handleImage(file) {
  if (lastImageURL) URL.revokeObjectURL(lastImageURL);
  lastImageURL = URL.createObjectURL(file);
  selRect = null;
  document.getElementById('importPanel').hidden = false;
  document.getElementById('importSwatches').innerHTML = '';
  const thumb = document.getElementById('importThumb');
  thumb.onload = () => { sizeOverlay(); drawSelOverlay(false); };
  thumb.src = lastImageURL;
  const img = new Image();
  img.onload = () => {
    loadedImg = img;
    fullClusters = extractFromImage(img, null);
    lastClusters = fullClusters;
    renderImportPanel();
  };
  img.src = lastImageURL;
}

function clampRect(r, cv) {
  const x = clamp(r.x, 0, cv.width), y = clamp(r.y, 0, cv.height);
  return { x, y, w: clamp(r.w, 0, cv.width - x), h: clamp(r.h, 0, cv.height - y) };
}

function setupSelection() {
  const cv = document.getElementById('importOverlay');
  const pos = e => {
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  cv.addEventListener('mousedown', e => {
    selStart = pos(e); selecting = true; selRect = null; drawSelOverlay(true);
  });
  cv.addEventListener('mousemove', e => {
    if (!selecting) return;
    const c = pos(e);
    selRect = clampRect({
      x: Math.min(selStart.x, c.x), y: Math.min(selStart.y, c.y),
      w: Math.abs(c.x - selStart.x), h: Math.abs(c.y - selStart.y),
    }, cv);
    drawSelOverlay(true);
  });
  window.addEventListener('mouseup', () => {
    if (!selecting) return;
    selecting = false;
    if (selRect && selRect.w > 4 && selRect.h > 4) {
      drawSelOverlay(false);                       // keep white outline, no darkening
      lastClusters = extractFromImage(loadedImg, selRect);
    } else {
      selRect = null;                              // treat as a click -> whole image
      drawSelOverlay(false);
      lastClusters = fullClusters;
    }
    renderImportPanel();
  });
}

function renderImportPanel() {
  const wrap = document.getElementById('importSwatches');
  wrap.innerHTML = '';
  if (!lastClusters.length) return;
  // slider 1 (few/coarse) .. 10 (many/fine) -> merge threshold ΔE 16.5 .. 3
  const v = +document.getElementById('granularity').value;
  const mergeDE = 18 - 1.5 * v;
  const total = lastClusters.reduce((s, c) => s + c.count, 0);
  // merge, then drop negligible specks (<0.5%) but keep up to 16 real variants
  const pal = mergeClusters(lastClusters, mergeDE)
    .filter(c => c.count / total >= 0.005)
    .slice(0, 16);
  document.getElementById('granCount').textContent = `${pal.length} shades`;
  for (const d of pal) {
    const [r, g, b] = d.rgb;
    const match = nearestTo(d.lab, 1)[0]; // match on the cluster's true Lab centroid
    const pct = Math.round(100 * d.count / total);
    const el = document.createElement('div');
    el.className = 'imp';
    el.innerHTML = `<div class="blk" style="background:${css(r, g, b)}"></div><div class="cap">${pct}%</div>`;
    el.title = `Image rgb(${r}, ${g}, ${b}) · ${pct}% of image\n→ nearest KEIM: ${match.name} (#${match.hex})`;
    el.onclick = () => {
      selectColor(match, true); // reset path: imported color becomes the origin
      document.getElementById('importPanel').hidden = true;
    };
    wrap.appendChild(el);
  }
}

// ---------- wiring ----------
buildAxisSelect();
document.getElementById('axis').onchange = e => { mode = e.target.value; persist(); render(); };
document.getElementById('viewToggle').onclick = e => {
  const b = e.target.closest('.vbtn');
  if (b) { view = b.dataset.view; persist(); render(); }
};
document.getElementById('wheelSpace').onchange = e => { wheelSpace = e.target.value; persist(); render(); };
document.getElementById('wheelLevel').oninput = renderWheel;
document.getElementById('wheel').addEventListener('click', wheelClick);
document.getElementById('density').oninput = e => { density = +e.target.value; persist(); render(); };
document.getElementById('backBtn').onclick = back;
document.getElementById('saveBtn').onclick = saveCurrent;
document.getElementById('exportBtn').onclick = exportSaved;
document.getElementById('clearSavedBtn').onclick = () => {
  if (confirm('Clear the whole saved palette?')) { saved = []; persist(); renderSaved(); render(); }
};
document.getElementById('randomBtn').onclick = () =>
  selectColor(CATALOG[Math.floor(Math.random() * CATALOG.length)]);
document.getElementById('imgInput').onchange = e => {
  if (e.target.files[0]) handleImage(e.target.files[0]);
  e.target.value = '';
};
document.getElementById('closeImport').onclick = () =>
  document.getElementById('importPanel').hidden = true;
document.getElementById('granularity').oninput = renderImportPanel;
setupSelection();
document.addEventListener('keydown', e => {
  if (e.key === 'Backspace' && e.target.tagName !== 'INPUT') { e.preventDefault(); back(); }
});

load();
