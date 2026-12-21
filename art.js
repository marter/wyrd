// Wyrd card art: original inline-SVG illustrations, generated from shared helpers.
// Art.svg(id) -> '<svg viewBox="0 0 100 100">…</svg>'. Pure strings, no DOM, no external refs.
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(() => { try { return require('./cards'); } catch (e) { return null; } });
  else global.Art = factory(() => global.Cards);
})(this, function (getCards) {
  'use strict';

  // ---------------------------------------------------------------- primitives
  const n1 = (n) => Math.round(n * 10) / 10;
  const X = (x) => (x ? ' ' + x : '');
  const P = (d, f, x) => `<path d="${d}" fill="${f}"${X(x)}/>`;
  const S = (d, c, w, x) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${X(x)}/>`;
  const C = (cx, cy, r, f, x) => `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r)}" fill="${f}"${X(x)}/>`;
  const E = (cx, cy, rx, ry, f, x) => `<ellipse cx="${n1(cx)}" cy="${n1(cy)}" rx="${n1(rx)}" ry="${n1(ry)}" fill="${f}"${X(x)}/>`;
  const R = (x, y, w, h, f, rx, x2) => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" fill="${f}"${rx ? ` rx="${rx}"` : ''}${X(x2)}/>`;
  const pl = (pts, f, x) => P('M' + pts.map((p) => p[0] + ',' + p[1]).join('L') + 'Z', f, x);
  const T = (x, y, s = 1, r = 0) => `translate(${n1(x)} ${n1(y)})${r ? ` rotate(${r})` : ''}${s !== 1 ? ` scale(${s})` : ''}`;
  const G = (t, ...k) => `<g transform="${t}">${k.join('')}</g>`;
  // Mirror a local-space group around x=0.
  const FL = (...k) => `<g transform="scale(-1 1)">${k.join('')}</g>`;
  const SP = (x, y, r, f, o = 1) => P(`M${x},${y - r}Q${x},${y} ${x + r * .6},${y}Q${x},${y} ${x},${y + r}Q${x},${y} ${x - r * .6},${y}Q${x},${y} ${x},${y - r}Z`, f, o < 1 ? `opacity="${o}"` : '');

  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; }
  function rng(seed) { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Per-svg context: owns the <defs> and hands out namespaced gradient ids.
  function Ctx(id, def) {
    const sid = String(id).replace(/[^A-Za-z0-9_-]/g, '_');
    let n = 0; const defs = [];
    const stops = (a) => a.map((s) => `<stop offset="${s[0]}" stop-color="${s[1]}"${s[2] != null ? ` stop-opacity="${s[2]}"` : ''}/>`).join('');
    const B = {
      sid, def, defs, hero: !!(def && def.hero),
      lg(a, x1 = 0, y1 = 0, x2 = 0, y2 = 1) { const k = `g-${sid}-${++n}`; defs.push(`<linearGradient id="${k}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops(a)}</linearGradient>`); return `url(#${k})`; },
      rg(a, cx = .5, cy = .5, r = .5) { const k = `g-${sid}-${++n}`; defs.push(`<radialGradient id="${k}" cx="${cx}" cy="${cy}" r="${r}">${stops(a)}</radialGradient>`); return `url(#${k})`; },
      clip(shape) { const k = `c-${sid}-${++n}`; defs.push(`<clipPath id="${k}">${shape}</clipPath>`); return `url(#${k})`; },
    };
    return B;
  }
  const glow = (B, x, y, r, c, o = .7) => C(x, y, r, B.rg([[0, c, o], [.5, c, o * .35], [1, c, 0]]));

  // ---------------------------------------------------------------- palettes
  const PAL = {
    north: { sky: ['#0f203d', '#3a6597', '#e2b86a'], far: '#2b4668', mid: '#1b304e', near: '#0e1b2f', dark: '#08111f', glow: '#ffdf99',
      steel: '#aebfd6', steel2: '#6b84a6', gold: '#e8bd5a', cloth: '#2f63b5', cloth2: '#1d3f78', accent: '#e8bd5a' },
    monsters: { sky: ['#140a20', '#432458', '#b5472c'], far: '#2f1b42', mid: '#1f1130', near: '#0d0716', dark: '#07040d', glow: '#ff9a55',
      steel: '#a8b46a', steel2: '#6b8a3c', gold: '#b6e04a', cloth: '#5f2f82', cloth2: '#3a1c52', accent: '#9be03d' },
  };
  PAL.court = { sky: ['#1a0814', '#521a34', '#d89060'], far: '#42182c', mid: '#2c0f1e', near: '#16070f', dark: '#0d0509', glow: '#ffc78a', hall: ['#240a14', '#5a1c30'],
    steel: '#d6d2dc', steel2: '#8a8498', gold: '#f0cd7a', cloth: '#8a2342', cloth2: '#4e1126', accent: '#f0cd7a' };
  PAL.neutral = { sky: ['#14110c', '#4a4030', '#d0aa68'], far: '#463c2c', mid: '#2e271c', near: '#16120c', dark: '#0c0a06', glow: '#ffd890', hall: ['#1a1610', '#3a3020'],
    steel: '#b8b4a8', steel2: '#7a7668', gold: '#d0aa68', cloth: '#7a6a4a', cloth2: '#4a3f2a', accent: '#d0aa68' };
  PAL.north.hall = ['#1c1226', '#3a2330']; PAL.monsters.hall = ['#10081a', '#2a1426'];
  function palFor(faction) {
    if (PAL[faction]) return PAL[faction];
    if (!faction) return PAL.north;
    const h = hash(String(faction)) % 360;
    const c = (s, l) => `hsl(${h} ${s}% ${l}%)`;
    return PAL[faction] = { sky: [c(55, 8), c(45, 26), c(60, 52)], far: c(40, 22), mid: c(40, 14), near: c(40, 8), dark: c(40, 5), glow: c(80, 72),
      steel: c(25, 72), steel2: c(25, 45), gold: `hsl(${(h + 150) % 360} 70% 62%)`, cloth: c(55, 40), cloth2: c(55, 24), accent: `hsl(${(h + 150) % 360} 70% 62%)` };
  }

  // ---------------------------------------------------------------- scenery
  function ridge(B, seed, y, amp, fill, jag, step = 12) {
    const r = rng(seed); const pts = [];
    for (let x = -step; x <= 100 + step; x += step) pts.push([x, y + (r() - .5) * amp]);
    let d = `M-10,100L${pts[0][0]},${n1(pts[0][1])}`;
    if (jag) pts.slice(1).forEach((p) => { d += `L${p[0]},${n1(p[1])}`; });
    else for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; d += `Q${a[0]},${n1(a[1])} ${n1((a[0] + b[0]) / 2)},${n1((a[1] + b[1]) / 2)}`; }
    return P(d + 'L110,100Z', fill);
  }
  function pines(seed, n, y, h, fill, x0 = 0, x1 = 100) {
    const r = rng(seed); let s = '';
    for (let i = 0; i < n; i++) {
      const x = x0 + (x1 - x0) * (i + r() * .6) / n, hh = h * (.7 + r() * .6), w = hh * .32;
      s += P(`M${n1(x)},${n1(y - hh)}L${n1(x + w * .55)},${n1(y - hh * .6)}L${n1(x + w * .25)},${n1(y - hh * .6)}L${n1(x + w * .8)},${n1(y - hh * .25)}L${n1(x + w * .3)},${n1(y - hh * .25)}L${n1(x + w)},${y}L${n1(x - w)},${y}L${n1(x - w * .3)},${n1(y - hh * .25)}L${n1(x - w * .8)},${n1(y - hh * .25)}L${n1(x - w * .25)},${n1(y - hh * .6)}L${n1(x - w * .55)},${n1(y - hh * .6)}Z`, fill);
    }
    return s;
  }
  function stars(seed, n, c = '#fff', y1 = 55) {
    const r = rng(seed); let s = '';
    for (let i = 0; i < n; i++) s += C(r() * 100, r() * y1, .25 + r() * .5, c, `opacity="${n1(.35 + r() * .6)}"`);
    return s;
  }
  function castle(B, x, y, s, fill, lit) {
    // Keep silhouette with crenellated towers and a few lit windows (local base y=0).
    let d = '';
    const tower = (tx, w, h) => { d += R(tx, -h, w, h, fill) + R(tx - 1, -h - 1, w + 2, 3, fill); for (let i = 0; i < 3; i++) d += R(tx - 1 + i * ((w + 2) / 3 + .1), -h - 4, (w + 2) / 5, 3.2, fill); d += pl([[tx - 1, -h - 1], [tx + w / 2, -h - 9 - w * .3], [tx + w + 1, -h - 1]], fill); if (lit) d += R(tx + w / 2 - .7, -h * .6, 1.4, 3, lit); };
    tower(0, 9, 30); tower(11, 14, 22); tower(27, 8, 36); tower(37, 12, 20);
    d += R(0, -14, 50, 14, fill);
    return G(T(x, y, s), d);
  }
  const mist = (B, y, c = '#cfe', o = .25, seed = 3) => { const r = rng(seed); let s = ''; for (let i = 0; i < 4; i++) s += E(r() * 100, y + r() * 12, 30 + r() * 25, 3 + r() * 3, c, `opacity="${n1(o * (.5 + r() * .5))}"`); return s; };
  const moon = (B, x, y, r, c = '#f3efd6', gc) => glow(B, x, y, r * 3, gc || c, .35) + C(x, y, r, c) + C(x - r * .3, y - r * .2, r * .22, '#000', 'opacity=".07"') + C(x + r * .35, y + r * .3, r * .3, '#000', 'opacity=".06"');
  const halo = (B, x, y, r) => {
    const g = B.rg([[0, B.P.gold, .55], [.6, B.P.gold, .15], [1, B.P.gold, 0]]);
    let s = C(x, y, r * 1.5, g);
    for (let i = 0; i < 12; i++) s += G(T(x, y, 1, i * 30), pl([[-2.2, -r * .9], [0, -r * 1.55], [2.2, -r * .9]], B.P.gold, 'opacity=".22"'));
    return s + C(x, y, r, 'none', `stroke="${B.P.gold}" stroke-width="1.1" opacity=".75"`) + C(x, y, r * .86, 'none', `stroke="${B.P.gold}" stroke-width=".5" opacity=".6" stroke-dasharray="1.2 2"`);
  };

  // backdrop(B, kind, opts) paints sky + distant scenery + ground. Figures stand at y~90.
  function backdrop(B, kind, o = {}) {
    const P_ = B.P; const sky = o.sky || P_.sky;
    let s = R(0, 0, 100, 100, B.lg([[0, sky[0]], [.62, sky[1]], [1, sky[2]]]));
    s += glow(B, o.gx ?? 50, o.gy ?? 66, o.gr ?? 55, o.gc || P_.glow, o.go ?? .55);
    if (o.stars) s += stars(hash(B.sid), o.stars, '#fff');
    if (o.moon) s += moon(B, ...o.moon);
    if (B.hero && !o.nohalo) s += halo(B, o.hx ?? 50, o.hy ?? 46, 33);
    const far = o.far || P_.far, mid = o.mid || P_.mid, near = o.near || P_.near;
    const seed = hash(B.sid);
    if (kind === 'keep') s += ridge(B, seed, 66, 12, far) + castle(B, o.cx ?? 58, 74, o.cs ?? .8, mid, '#ffd27a') + ridge(B, seed + 1, 78, 8, mid);
    else if (kind === 'forest') s += ridge(B, seed, 62, 10, far) + pines(seed, 14, 76, 24, mid) + pines(seed + 2, 9, 84, 30, near, -4, 104);
    else if (kind === 'crag') s += ridge(B, seed, 58, 26, far, true, 14) + ridge(B, seed + 1, 72, 20, mid, true, 11);
    else if (kind === 'swamp') s += ridge(B, seed, 68, 8, far) + deadTrees(seed, 4, 78, mid) + mist(B, 74, '#9c8', .16, seed);
    else if (kind === 'cave') s += ridge(B, seed, 20, 14, near, true, 9).replace(/M-10,100/, 'M-10,0').replace(/L110,100Z/, 'L110,0Z');
    else if (kind === 'hall') s += R(0, 0, 100, 100, B.lg([[0, (o.hall || P_.hall || ['#1c1226', '#3a2330'])[0]], [1, (o.hall || P_.hall || ['#1c1226', '#3a2330'])[1]]])) + [10, 36, 64, 90].map((x) => R(x - 3, 8, 6, 78, P_.dark)).join('') + [[22, 10], [50, 6], [78, 10]].map((c) => S(`M${c[0] - 14},0Q${c[0]},${c[1] + 10} ${c[0] + 14},0`, P_.gold, .6, 'opacity=".35"')).join('') + glow(B, 50, 52, 52, P_.glow, .5) + R(0, 86, 100, 14, P_.near, 0, 'opacity=".7"');
    else s += ridge(B, seed, 70, 10, far) + ridge(B, seed + 1, 78, 8, mid);
    // ground strip
    s += ridge(B, seed + 7, o.gy2 ?? 86, 4, near);
    return s;
  }
  function deadTrees(seed, n, y, fill) {
    const r = rng(seed); let s = '';
    for (let i = 0; i < n; i++) {
      const x = 8 + (i + r() * .5) * 88 / n, h = 18 + r() * 14;
      s += S(`M${x},${y}L${x},${y - h}M${x},${y - h * .5}L${x - 6},${y - h * .8}M${x},${y - h * .65}L${x + 6},${y - h * .95}M${x},${y - h * .85}L${x - 3},${y - h - 3}`, fill, 1.6);
    }
    return s;
  }

  // ---------------------------------------------------------------- effects
  const flame = (B, x, y, w, h, cols) => {
    cols = cols || ['#ff4a1c', '#ff9a2e', '#ffe58a'];
    const d = (k) => { const ww = w * k, hh = h * k; return `M${x - ww},${y}C${x - ww * 1.2},${y - hh * .4} ${x - ww * .3},${y - hh * .55} ${x - ww * .1},${y - hh}C${x + ww * .1},${y - hh * .6} ${x + ww * 1.1},${y - hh * .5} ${x + ww},${y}Z`; };
    return P(d(1), cols[0]) + P(d(.68), cols[1]) + P(d(.38), cols[2]);
  };
  const embers = (seed, n, x0, y0, w, h, c = '#ffb04a') => { const r = rng(seed); let s = ''; for (let i = 0; i < n; i++) s += C(x0 + r() * w, y0 + r() * h, .4 + r() * .7, c, `opacity="${n1(.5 + r() * .5)}"`); return s; };
  const bolt = (x, y, h, c = '#fff6a8') => S(`M${x},${y}L${x - h * .18},${y + h * .45}L${x + h * .06},${y + h * .45}L${x - h * .14},${y + h}`, c, 1.8) + S(`M${x},${y}L${x - h * .18},${y + h * .45}L${x + h * .06},${y + h * .45}L${x - h * .14},${y + h}`, '#fff', .7);
  const bat = (x, y, s, c = '#0a0510') => G(T(x, y, s), P('M0,0Q-3,-3 -7,-2Q-8,0 -10,1Q-7,1 -6,3Q-3,1 0,3Q3,1 6,3Q7,1 10,1Q8,0 7,-2Q3,-3 0,0Z', c));
  const eyes = (B, x, y, gap, c = '#ff3b2a', r = 1.5) => glow(B, x - gap, y, r * 3, c, .5) + glow(B, x + gap, y, r * 3, c, .5) + E(x - gap, y, r * 1.2, r * .7, c) + E(x + gap, y, r * 1.2, r * .7, c);
  const rows = ['melee', 'ranged', 'siege'];
  const sword = (x, y, len, ang, blade = '#dfe8f5', hilt = '#c89a3a', w = 2.4) => G(T(x, y, 1, ang), P(`M${-w / 2},0L${-w / 2},${-len}L0,${-len - 3}L${w / 2},${-len}L${w / 2},0Z`, blade), R(-w / 2 - .3, -len * .2, w * .26, len * .8, '#fff', 0, 'opacity=".6"'), R(-4, -1, 8, 2, hilt, 1), R(-.9, 1, 1.8, 5, '#4a2c12'), C(0, 6.4, 1.3, hilt));
  const star = (x, y, r, c) => SP(x, y, r, c);

  // ---------------------------------------------------------------- human figure
  // Local space: feet at (0,0), head top near y=-62. o.head picks headgear; o.wpn is a list of hand items.
  const WPN = {
    sword: (o) => sword(15, -33, 26, 14, o.blade, o.hilt),
    greatsword: (o) => sword(15, -30, 34, 8, o.blade, o.hilt, 3.4),
    raised: (o) => sword(14, -40, 26, -6, o.blade, o.hilt),
    pike: (o) => R(14.4, -88, 1.3, 90, '#6b4a26') + pl([[12.8, -88], [15, -99], [17.2, -88]], o.blade || '#cfd8e6'),
    spear: (o) => R(14.4, -84, 1.3, 86, '#6b4a26') + pl([[12.8, -84], [15, -96], [17.2, -84]], o.blade || '#cfd8e6'),
    staff: (o) => R(15, -72, 1.6, 74, '#5a3b1c') + (o.top || ''),
    dagger: (o) => G(T(15, -32, 1, 20), P('M-1,0L-.8,-9L0,-11L.8,-9L1,0Z', '#e8eef7'), R(-2.5, 0, 5, 1.4, '#a07a2e')),
    shield: (o) => G(T(-15, -30), P('M-9,-12L9,-12L9,2Q9,13 0,18Q-9,13 -9,2Z', o.shield || '#2c5aa8'), P('M-9,-12L9,-12L9,2Q9,13 0,18Q-9,13 -9,2Z', 'none', `stroke="${o.trim || '#e8bd5a'}" stroke-width="1.4"`), o.emblem || P('M0,-8L2.6,0L0,10L-2.6,0Z', o.trim || '#e8bd5a')),
    bigshield: (o) => G(T(-13, -26), P('M-14,-20L14,-20L14,6Q14,22 0,30Q-14,22 -14,6Z', o.shield || '#2c5aa8'), P('M-14,-20L14,-20L14,6Q14,22 0,30Q-14,22 -14,6Z', 'none', `stroke="${o.trim || '#e8bd5a'}" stroke-width="2"`), o.emblem || '', S('M0,-20L0,30M-14,0L14,0', o.trim || '#e8bd5a', .9, 'opacity=".5"')),
    bow: (o) => S('M14,-64Q30,-38 14,-12', '#6b4a26', 2) + S('M14,-64L14,-12', '#eee', .5),
    orb: (o) => glow(o.B, 20, -40, 13, o.orb || '#8cf', .8) + C(20, -40, 5, o.orb || '#8cf') + C(18.5, -41.5, 1.8, '#fff', 'opacity=".8"'),
    banner: (o) => R(14.4, -98, 1.4, 100, '#6b4a26') + C(15.1, -99, 1.8, '#e8bd5a') + P('M16,-95Q30,-90 42,-95L42,-66Q30,-61 16,-66Z', o.flag || '#2c5aa8') + P('M16,-95Q30,-90 42,-95', 'none', `stroke="${o.trim || '#e8bd5a'}" stroke-width="1.2"`) + (o.emblem || star(29, -80, 7, o.trim || '#e8bd5a')),
    axe: (o) => R(14.4, -52, 1.6, 54, '#5a3b1c') + P('M16,-52Q30,-56 30,-42Q24,-36 16,-40Z', o.blade || '#cfd8e6'),
    club: (o) => G(T(15, -30, 1, 18), P('M-1.5,0L-4,-26Q0,-33 4,-26L1.5,0Z', '#5a3b1c')),
    lantern: (o) => R(15.4, -32, .8, 8, '#555') + glow(o.B, 16, -22, 10, '#ffc45a', .8) + R(13.5, -27, 5, 7, '#ffd27a', 1),
    cross: (o) => '',
    halberd: (o) => R(14.4, -88, 1.4, 90, '#5a3b1c') + P('M15,-88L15,-98L16,-100L17,-98L17,-88ZM16,-82Q28,-86 28,-72Q22,-70 16,-72Z', o.blade || '#d8d4dc') + R(13.4, -90, 5, 1.6, o.trim, 0),
    crossbow: (o) => R(11, -36, 24, 2.6, '#5a3b1c', 1) + S('M30,-48L26,-35L30,-22', '#3a2410', 2.4) + S('M30,-48L33,-35L30,-22', '#eee', .5) + pl([[35, -37], [41, -35.5], [35, -34]], '#cfd8e6'),
    trumpet: (o) => G(T(15, -42, 1, -18), R(-.8, -34, 1.6, 34, '#e8bd5a'), P('M-.8,-34L-5,-48L5,-48L.8,-34Z', '#f4d27a'), P('M-1.4,-30Q-6,-30 -6,-25L-6,-18', 'none', 'stroke="#e8bd5a" stroke-width="1.2"'), P('M0,-44L0,-56L12,-52L0,-48Z', o.flag || '#8a2342')),
    rapier: (o) => sword(15, -32, 30, 28, '#eef2fa', '#d4a53c', 1.3),
    lute: (o) => G(T(14, -34, 1, 35), E(0, 0, 8, 6.4, '#a86a2c'), E(0, 0, 3, 2.4, '#2a1608'), R(-1, -24, 2, 18, '#5a3b1c'), R(-2, -28, 4, 5, '#3a2410', 1)),
    goblet: (o) => G(T(16, -33), P('M-3.5,-7Q-3.5,0 0,1Q3.5,0 3.5,-7Z', '#e8bd5a'), R(-.7, 1, 1.4, 4, '#e8bd5a'), R(-3, 5, 6, 1, '#e8bd5a'), E(0, -7, 3.5, .9, o.orb || '#7a1030')),
    scroll: (o) => G(T(16, -33, 1, 10), R(-2.5, -9, 5, 12, '#efe5c8', 2.5), C(0, 2, 2.6, '#d8c8a0'), C(0, -9, 2.6, '#d8c8a0'), C(0, -3, 1.6, '#b0202a')),
    spyglass: (o) => G(T(15, -34, 1, 62), R(0, -2, 20, 4, '#6a4a2a', 1), R(16, -2.6, 5, 5.2, '#e8bd5a', 1)),
  };
  function person(B, o = {}) {
    const P_ = B.P;
    const body = o.body || P_.cloth, trim = o.trim || P_.gold, skin = o.skin || '#d9b290', legs = o.legs || P_.dark;
    const oo = Object.assign({ B, blade: '#e6edf8', hilt: '#d4a53c', trim, shield: P_.cloth2 }, o);
    let g = '';
    if (o.cape) g += P('M-9,-45L-18,-1Q0,5 18,-1L9,-45Z', o.cape);
    g += R(-6.5, -22, 5.6, 22, legs) + R(1, -22, 5.6, 22, legs) + R(-7.6, -4, 7.4, 4, '#0b0d14', 1.2) + R(.6, -4, 7.4, 4, '#0b0d14', 1.2);
    // back arm
    g += S('M-8,-42L-13,-28', body, 5);
    g += P('M-9.5,-45Q0,-49.5 9.5,-45L12,-14L-12,-14Z', body);
    if (o.tabard) g += P('M-4,-46L4,-46L5,-12L-5,-12Z', o.tabard);
    g += R(-12, -20, 24, 2.8, trim, 0, 'opacity=".9"') + C(0, -18.6, 2, trim);
    g += R(-9.5, -46, 19, 3, o.collar || trim, 1.4, 'opacity=".85"');
    // wpn behind head (lists may include shield first)
    const w = o.wpn ? [].concat(o.wpn) : [];
    const front = w.filter((k) => k !== 'bigshield' && k !== 'shield');
    const sh = w.filter((k) => k === 'bigshield' || k === 'shield');
    // front arm
    const raised = w.includes('raised') || w.includes('banner') || w.includes('orb');
    g += S(raised ? 'M8,-42L16,-36' : 'M8,-42L15,-32', body, 5) + C(raised ? 16 : 15, raised ? -35 : -31, 2.4, skin);
    if (o.back) g += o.back;
    // head
    const hy = -52;
    const H = o.head || 'bare';
    if (H !== 'wolf') g += R(-2, -48, 4, 4, skin);
    const face = C(0, hy, 5.6, skin) + R(-3.4, hy - .5, 1.3, 1.1, '#2a1a10', 0, 'opacity=".8"') + R(2.1, hy - .5, 1.3, 1.1, '#2a1a10', 0, 'opacity=".8"');
    if (H === 'bare') g += face + P(`M-6.2,${hy + 1}Q-7.4,${hy - 9} 0,${hy - 7.5}Q7.4,${hy - 9} 6.2,${hy + 1}Q4,${hy - 3.5} 0,${hy - 3.6}Q-4,${hy - 3.5} -6.2,${hy + 1}Z`, o.hair || '#3a2414') + (o.long ? P(`M-6.4,${hy}L-7.4,${hy + 13}Q-4,${hy + 10} -3.4,${hy + 2}ZM6.4,${hy}L7.4,${hy + 13}Q4,${hy + 10} 3.4,${hy + 2}Z`, o.hair || '#3a2414') : '');
    else if (H === 'helm') g += face + P(`M-6.8,${hy + 1}L-6.8,${hy - 3}Q-6.8,${hy - 9.5} 0,${hy - 9.5}Q6.8,${hy - 9.5} 6.8,${hy - 3}L6.8,${hy + 1}L3,${hy + 1}L3,${hy - 2}L-3,${hy - 2}L-3,${hy + 1}Z`, o.metal || '#aebfd6') + R(-.6, hy - 9, 1.2, 8, '#fff', 0, 'opacity=".35"') + (o.plume ? P(`M-1,${hy - 9.5}Q-7,${hy - 17} -14,${hy - 6}Q-6,${hy - 10.5} 1,${hy - 8}Z`, o.plume) : '');
    else if (H === 'greathelm') g += P(`M-7,${hy + 5}L-7,${hy - 5}Q-7,${hy - 11} 0,${hy - 11}Q7,${hy - 11} 7,${hy - 5}L7,${hy + 5}Q0,${hy + 8} -7,${hy + 5}Z`, o.metal || '#aebfd6') + R(-5.4, hy - 3, 10.8, 1.8, '#0a0e18') + R(-.6, hy - 3, 1.2, 9, '#0a0e18') + R(-.8, hy - 11, 1.6, 20, '#fff', 0, 'opacity=".25"') + (o.plume ? P(`M-1,${hy - 11}Q-8,${hy - 22} -16,${hy - 7}Q-7,${hy - 13} 1,${hy - 10}Z`, o.plume) : '');
    else if (H === 'hood') g += P(`M-8.5,-42Q-9,${hy - 10} 0,${hy - 10}Q9,${hy - 10} 8.5,-42Q0,-45 -8.5,-42Z`, o.hood || body) + E(0, hy + .5, 4.6, 5.2, '#08060c') + (o.mask ? P(`M-4.6,${hy + .5}Q0,${hy - 3} 4.6,${hy + .5}Q4.2,${hy + 5.4} 0,${hy + 5.4}Q-4.2,${hy + 5.4} -4.6,${hy + .5}Z`, o.mask) : C(0, hy + 2, 3.4, skin, 'opacity=".9"')) + R(-3.6, hy - .5, 2.3, 1.1, o.eye || '#ffe9a6') + R(1.3, hy - .5, 2.3, 1.1, o.eye || '#ffe9a6');
    else if (H === 'hat') g += face + P(`M-10,${hy - 5}Q0,${hy - 9} 10,${hy - 5}L2,${hy - 8}Q4,${hy - 18} 8,${hy - 26}Q-2,${hy - 22} -4,${hy - 8}Z`, o.hood || body) + R(-4.5, hy - 8.6, 9, 1.7, o.trim || trim) + (o.long ? P(`M-6.4,${hy}L-7.4,${hy + 13}Q-4,${hy + 10} -3.4,${hy + 2}ZM6.4,${hy}L7.4,${hy + 13}Q4,${hy + 10} 3.4,${hy + 2}Z`, o.hair || '#3a2414') : '');
    else if (H === 'cap') g += face + P(`M-6.3,${hy - 1}Q-6.3,${hy - 8.5} 0,${hy - 8.5}Q6.3,${hy - 8.5} 6.3,${hy - 1}Q0,${hy - 3.5} -6.3,${hy - 1}Z`, o.hood || '#6b4a30');
    else if (H === 'kettle') g += face + P(`M-10,${hy - 4}Q0,${hy - 6} 10,${hy - 4}L5,${hy - 5}Q5,${hy - 11} 0,${hy - 11}Q-5,${hy - 11} -5,${hy - 5}Z`, o.metal || '#8f9bb0');
    else if (H === 'winged') g += face + P(`M-6.8,${hy + 1}L-6.8,${hy - 3}Q-6.8,${hy - 9.5} 0,${hy - 9.5}Q6.8,${hy - 9.5} 6.8,${hy - 3}L6.8,${hy + 1}L3,${hy + 1}L3,${hy - 2}L-3,${hy - 2}L-3,${hy + 1}Z`, o.metal || '#f1e6c0') + P(`M-6.8,${hy - 4}Q-15,${hy - 5} -19,${hy - 15}Q-12,${hy - 12} -7,${hy - 9}ZM6.8,${hy - 4}Q15,${hy - 5} 19,${hy - 15}Q12,${hy - 12} 7,${hy - 9}Z`, '#fff7da') + (o.long ? P(`M-6.4,${hy}L-8,${hy + 15}Q-4,${hy + 10} -3.4,${hy + 2}ZM6.4,${hy}L8,${hy + 15}Q4,${hy + 10} 3.4,${hy + 2}Z`, o.hair || '#f0cf8a') : '');
    else if (H === 'crown') g += face + P(`M-5.5,${hy - 5}L-5.5,${hy - 11}L-2.7,${hy - 7.5}L0,${hy - 12}L2.7,${hy - 7.5}L5.5,${hy - 11}L5.5,${hy - 5}Z`, o.metal || '#e8bd5a');
    else if (H === 'beak') g += P(`M-8.5,-42Q-9,${hy - 10} 0,${hy - 10}Q9,${hy - 10} 8.5,-42Q0,-45 -8.5,-42Z`, o.hood || body) + C(0, hy, 5.6, o.skin2 || '#d8cfb8') + P(`M-2,${hy + 1}Q0,${hy + 14} 2,${hy + 1}Q0,${hy + 3} -2,${hy + 1}Z`, o.skin2 || '#d8cfb8') + C(-2.6, hy - 1, 1.7, '#14100c') + C(2.6, hy - 1, 1.7, '#14100c') + C(-2.6, hy - 1, .8, o.eye || '#ffdc7a') + C(2.6, hy - 1, .8, o.eye || '#ffdc7a') + P(`M-10,${hy - 5}Q0,${hy - 8} 10,${hy - 5}L7,${hy - 6}Q0,${hy - 11} -7,${hy - 6}Z`, o.hood || body);
    else if (H === 'jester') g += face + P(`M-6,${hy - 3}Q-12,${hy - 8} -14,${hy - 18}Q-8,${hy - 14} 0,${hy - 8}Q8,${hy - 14} 14,${hy - 18}Q12,${hy - 8} 6,${hy - 3}Z`, o.hood || body) + C(-14, hy - 18, 1.8, '#f0cd7a') + C(14, hy - 18, 1.8, '#f0cd7a') + P(`M-6,${hy - 3}Q0,${hy - 6} 6,${hy - 3}L6,${hy - 4.4}Q0,${hy - 7.4} -6,${hy - 4.4}Z`, trim);
    else if (H === 'wolf') {
      // wolf mask: grey muzzle, pointed ears, amber eyes
      g += P(`M-7,${hy - 7}L-6,${hy - 17}L-1.5,${hy - 10}L1.5,${hy - 10}L6,${hy - 17}L7,${hy - 7}Q8,${hy + 1} 3,${hy + 4}L0,${hy + 11}L-3,${hy + 4}Q-8,${hy + 1} -7,${hy - 7}Z`, o.fur || '#7d8796')
        + P(`M-4,${hy - 1}L0,${hy + 1}L4,${hy - 1}L3,${hy + 4}L0,${hy + 10}L-3,${hy + 4}Z`, '#c9d0da') + P(`M-5.8,${hy - 8}L-5.2,${hy - 14}L-2.8,${hy - 9.5}Z M5.8,${hy - 8}L5.2,${hy - 14}L2.8,${hy - 9.5}Z`, '#3b4150')
        + P(`M-5.4,${hy - 3.4}L-1.2,${hy - 2}L-1.6,${hy - .6}L-5.4,${hy - 1.6}ZM5.4,${hy - 3.4}L1.2,${hy - 2}L1.6,${hy - .6}L5.4,${hy - 1.6}Z`, '#ffb324') + C(0, hy + 9.4, 1.3, '#111') + R(-8, -47, 16, 4, o.fur || '#7d8796', 2);
    }
    if (o.mask && H !== 'hood') g += P(`M-5.8,${hy - .6}Q0,${hy - 3.6} 5.8,${hy - .6}Q4.6,${hy + 2.6} 0,${hy + 1.4}Q-4.6,${hy + 2.6} -5.8,${hy - .6}Z`, o.mask) + R(-3.6, hy - .6, 2, .9, '#08060c') + R(1.6, hy - .6, 2, .9, '#08060c');
    if (o.feather) g += P(`M5,${hy - 8}Q18,${hy - 22} 22,${hy - 8}Q14,${hy - 14} 6,${hy - 6}Z`, o.feather);
    if (o.extra) g += o.extra;
    // item layers
    g += sh.map((k) => WPN[k](oo)).join('') + front.map((k) => WPN[k](oo)).join('');
    const t = T(o.x ?? 50, o.y ?? 90, o.s ?? 1);
    return `<g transform="${t}${o.flip ? ' scale(-1 1)' : ''}">${g}</g>`;
  }

  // ---------------------------------------------------------------- bespoke scenes: The Marches
  const SC = {};
  const hd = (s, y = 92) => y - 52 * s; // world y of a figure's head centre
  WPN.wand = (o) => G(T(15, -33, 1, 28), R(-.7, -22, 1.4, 22, '#5a3b1c'), glow(o.B, 0, -24, 8, o.orb || '#bdf', .9), SP(0, -24, 4.2, o.orb || '#e6f6ff'));
  WPN.stafftop = (o) => R(15, -72, 1.6, 74, '#5a3b1c') + glow(o.B, 15.8, -76, 12, o.orb || '#ffe08a', .8) + SP(15.8, -76, 6, o.orb || '#fff0b0');

  SC.kael = (B) => backdrop(B, 'keep', { stars: 40, moon: [26, 27, 9], sky: ['#070d1c', '#1d3358', '#53709a'], gc: '#9fc0ff', cx: 52 })
    + wolfShade(B)
    + person(B, { x: 50, y: 93, s: 1.14, head: 'wolf', body: '#2a4573', cape: '#121a30', tabard: '#1a2c52', wpn: ['raised'], blade: '#e8f1ff', collar: '#aab4c6' })
    + glow(B, 62, 22, 12, '#cfe3ff', .5) + SP(63, 20, 4, '#fff');
  const wolfShade = (B) => P('M8,60Q10,46 14,40L16,30L21,38Q26,34 30,38L35,30L36,42Q42,50 42,60Z', '#0a1224', 'opacity=".45"');

  SC.sera = (B) => backdrop(B, 'field', { sky: ['#1c2f5e', '#6f8fc8', '#ffe2a0'], gc: '#fff1b8', go: .8, gy: 55, far: '#4a6490', mid: '#2e4570' })
    + bolt(18, 14, 38, '#fff3a0') + bolt(84, 12, 42, '#fff3a0')
    + person(B, { x: 50, y: 93, s: 1.14, head: 'winged', long: true, body: '#f1e9d0', trim: '#e8bd5a', cape: '#2c5aa8', tabard: '#e8bd5a', wpn: ['raised'], blade: '#fffbe0', metal: '#fff1c8', hair: '#f4d27a' })
    + glow(B, 64, 30, 16, '#fff6c0', .8) + SP(64, 22, 6, '#fff');

  SC.brannoch = (B) => backdrop(B, 'keep', { cx: 62, sky: ['#14284a', '#3b6a9c', '#e9b76a'] })
    + person(B, { x: 50, y: 93, s: 1.16, head: 'greathelm', plume: '#b3262e', body: '#8497b5', trim: '#e8bd5a', tabard: '#2c5aa8', cape: '#7a1f2a', legs: '#2a3550', wpn: ['bigshield', 'sword'], shield: '#2c5aa8', emblem: P('M0,-16L9,-8L9,8L0,20L-9,8L-9,-8Z', '#e8bd5a') + P('M-3,-6L0,-11L3,-6L3,6L-3,6Z', '#14284a'), blade: '#e6edf8' });

  SC.ilsa = (B) => {
    const s = 1.12, hy = hd(s, 93);
    return backdrop(B, 'field', { sky: ['#1a0d1c', '#5f2236', '#f09040'], gc: '#ff9a3a', go: .7, far: '#4a2030', mid: '#2e1424', near: '#160a12' })
      + embers(5, 16, 14, 20, 72, 60)
      + person(B, { x: 50, y: 93, s, head: 'bare', hair: '#ff8a2e', long: false, body: '#7a1f33', trim: '#ffcf6a', cape: '#3a0f1c', tabard: '#ffcf6a', wpn: ['orb'], orb: '#ff7a2a' })
      + flame(B, 50, hy - 3, 8, 20, ['#ff3a1c', '#ff9a2e', '#ffe58a'])
      + flame(B, 50 + 20 * s, 93 - 40 * s + 6, 6, 14, ['#ff4a1c', '#ffb02e', '#fff0a8']);
  };

  SC.morwen = (B) => backdrop(B, 'forest', { sky: ['#0b1224', '#2c4468', '#9ab4d8'], gc: '#cfe6ff', moon: [74, 24, 7, '#eef6ff'], stars: 30, far: '#26385a', mid: '#162540', near: '#0a1424' })
    + E(50, 90, 34, 6, 'none', 'stroke="#8fd0ff" stroke-width=".8" opacity=".7"') + E(50, 90, 26, 4.4, 'none', 'stroke="#8fd0ff" stroke-width=".5" opacity=".5" stroke-dasharray="2 2"')
    + person(B, { x: 46, y: 92, s: 1.1, head: 'hood', body: '#dfe7f5', hood: '#c4d2ea', trim: '#8fb4e8', cape: '#9fb4d6', eye: '#8fe3ff', wpn: ['orb'], orb: '#bfe8ff' })
    + [[24, 40, 2], [78, 52, 2.4], [18, 66, 1.8], [84, 72, 2], [70, 34, 1.6]].map((p) => SP(p[0], p[1], p[2] * 1.6, '#cfeeff', .9)).join('')
    + S('M72,44L72,64M64,54L80,54', '#bfe8ff', 1.4, 'opacity=".5"');

  SC.azure_guard = (B) => backdrop(B, 'keep', { cx: 58 })
    + person(B, { x: 50, y: 93, s: 1.14, head: 'helm', plume: '#2f8cf0', body: '#4b79c4', trim: '#e8bd5a', tabard: '#dfe9ff', cape: '#1d3f78', wpn: ['shield', 'sword'], shield: '#2c6fd0', blade: '#e6edf8' });

  SC.pikeman = (B) => backdrop(B, 'field', { sky: ['#162744', '#43668f', '#d9ad70'] })
    + [[20, 4], [78, 8], [86, 0]].map((p, i) => S(`M${p[0] - 6},95L${p[0] + 4},14`, '#3a2a18', 1.3, 'opacity=".7"') + pl([[p[0] + 2.8, 20], [p[0] + 4, 10], [p[0] + 5.4, 20]], '#8a97ad')).join('')
    + person(B, { x: 50, y: 93, s: 1.1, head: 'kettle', body: '#6d5b3f', trim: '#8a7650', tabard: '#2c5aa8', cape: null, wpn: ['pike'], legs: '#2c2a2a' });

  SC.whisperer = (B) => backdrop(B, 'hall')
    + person(B, { x: 74, y: 94, s: .95, head: 'hood', body: '#1b1626', hood: '#1b1626', eye: '#a99', wpn: [] })
    + person(B, { x: 36, y: 93, s: 1.12, head: 'hood', body: '#31407a', hood: '#2a3868', trim: '#e8bd5a', mask: '#efe5c8', cape: '#1a2348', eye: '#ffdc7a', wpn: [] })
    + S('M50,43Q58,40 64,44M52,49Q60,47 66,50M50,55Q57,55 63,56', '#e8d9a0', 1, 'opacity=".75"')
    + glow(B, 14, 28, 10, '#ffb45a', .8) + R(13.4, 28, 1.2, 9, '#ead6a8') + C(14, 27, 1.4, '#fff0b0');

  SC.cutpurse = (B) => backdrop(B, 'keep', { stars: 30, moon: [76, 24, 7, '#e9ecf5'], sky: ['#080c18', '#18253f', '#3b4a68'], gc: '#8fa8d8', cx: 4, cs: .7 })
    + person(B, { x: 50, y: 94, s: 1.05, head: 'hood', body: '#2b3550', hood: '#232c44', trim: '#8a6a2a', cape: '#161c2e', eye: '#ffdc7a', wpn: ['dagger'] })
    + G(T(33, 70), P('M-7,2Q-8,-8 -3,-11L3,-11Q8,-8 7,2Q0,6 -7,2Z', '#7a5a2a'), R(-3.5, -13, 7, 3, '#4a3a1a', 1), C(0, -3, 2.4, '#e8bd5a'))
    + [[40, 82, 1.7], [28, 86, 1.4], [44, 90, 1.2]].map((c) => C(c[0], c[1], c[2], '#e8bd5a') + C(c[0] - .4, c[1] - .4, c[2] * .4, '#fff6c0')).join('');

  SC.dragonbane = (B) => backdrop(B, 'crag', { sky: ['#101a30', '#47506e', '#d89a5a'], gc: '#ffb070' })
    + G(T(34, 28, 1.1), P('M0,0Q-8,-10 -28,-8Q-16,-3 -14,4Q-26,4 -30,12Q-16,10 -10,14Q-4,10 0,12L10,10Q22,14 26,6Q20,2 12,2Q22,-4 26,-14Q10,-10 4,-2Q6,-8 12,-12L8,-12Q2,-8 0,0Z', '#150c14') + P('M0,12L-3,24Q-1,28 4,24L6,12Z', '#150c14') + P('M10,2L20,-6L16,2Z', '#150c14') + C(-1, 2, 1, '#ff5a2a') + S('M-6,16Q-14,30 -22,32', '#150c14', 2.4))
    + S('M52,63L24,32', '#d8c8a0', 1) + pl([[22, 30], [27, 31], [25, 36]], '#e8f2ff') + glow(B, 24, 32, 6, '#ffe08a', .7)
    + person(B, { x: 66, y: 94, s: 1.1, flip: true, head: 'cap', hood: '#2c4f3a', body: '#3a5f4a', trim: '#8a6a2a', cape: '#1f3a2c', wpn: ['bow'] });

  SC.tamsin = (B) => backdrop(B, 'forest', { sky: ['#0d1c2c', '#2a5a6a', '#b8d890'], gc: '#e6ffc0', far: '#1f4a56', mid: '#15343e', near: '#0b2028' })
    + person(B, { x: 46, y: 93, s: 1.12, head: 'bare', long: true, hair: '#b8442a', body: '#1f6f7a', trim: '#e8bd5a', cape: '#124a56', tabard: '#8ad7c8', wpn: ['stafftop'], orb: '#ffe58a' })
    + [[22, 34, 2.4], [78, 46, 2], [26, 62, 1.6], [84, 28, 1.8], [72, 70, 1.5]].map((p) => SP(p[0], p[1], p[2] * 1.7, '#fff0b0', .9)).join('');

  SC.wren = (B) => backdrop(B, 'hall')
    + glow(B, 70, 40, 30, '#7ab8ff', .45)
    + person(B, { x: 40, y: 93, s: 1.08, head: 'hat', long: true, hair: '#6a3a22', hood: '#2a3a8a', body: '#3a56b0', trim: '#e8bd5a', cape: '#1c2a66', tabard: '#8ac0ff', wpn: ['wand'], orb: '#9fd6ff' })
    + S('M60,38L70,30L66,42L78,32L72,46L84,38', '#bfe6ff', 1.2, 'opacity=".9"') + [[80, 24, 3], [86, 52, 2.2], [66, 58, 2]].map((p) => SP(p[0], p[1], p[2] * 1.6, '#d6efff', .9)).join('');

  SC.ballista = (B) => backdrop(B, 'keep', { cx: 4, cs: .65, sky: ['#14284a', '#3b6a9c', '#e9b76a'] })
    + wheel(32, 80, 11) + wheel(68, 82, 11)
    + R(22, 70, 58, 6, '#5a3a1c', 1.5) + R(22, 70, 58, 1.6, '#8a6030', 1)
    + P('M34,70L40,58L66,52L70,70Z', '#4a2e16')
    + S('M30,64L80,38', '#6b4524', 6) + S('M30,64L80,38', '#9a6a36', 1.6, 'opacity=".7"')
    + S('M58,18Q76,44 62,72', '#3a2410', 4.5) + S('M58,18Q76,44 62,72', '#6a4624', 1.2, 'opacity=".8"')
    + S('M58,18L44,50L62,72', '#e8dcc0', .8)
    + S('M44,50L90,32', '#8a6030', 2.2) + pl([[90, 28], [99, 31], [91, 36]], '#cfd8e6') + glow(B, 44, 50, 7, '#ffe08a', .5)
    + R(20, 86, 62, 5, '#0b1220', 2);
  const wheel = (x, y, r) => C(x, y, r, '#4a2e16') + C(x, y, r - 2.2, '#7a5028') + C(x, y, r - 4, '#4a2e16') + S(`M${x - r + 2},${y}L${x + r - 2},${y}M${x},${y - r + 2}L${x},${y + r - 2}M${x - r * .65},${y - r * .65}L${x + r * .65},${y + r * .65}M${x - r * .65},${y + r * .65}L${x + r * .65},${y - r * .65}`, '#4a2e16', 1.3) + C(x, y, 2.2, '#c89a3a');

  SC.catapult = (B) => backdrop(B, 'field', { sky: ['#1a2744', '#5a4a6a', '#f0a050'], gc: '#ffb060', go: .7 })
    + S('M50,20Q68,10 86,36', '#ffb060', 1, 'opacity=".4" stroke-dasharray="1.5 2.5"')
    + wheel(30, 82, 10) + wheel(70, 82, 10)
    + R(20, 72, 60, 6, '#5a3a1c', 1.5)
    + P('M34,72L46,46L54,46L66,72L60,72L50,52L40,72Z', '#6a4624')
    + R(42, 44, 16, 4, '#8a6030', 1.5)
    + S('M50,48L76,26', '#7a5028', 5) + S('M50,48L76,26', '#a67a40', 1.3)
    + P('M70,30Q80,28 82,34Q82,42 74,40Z', '#4a2e16')
    + C(80, 22, 7.5, '#6a6068') + C(78, 20, 3, '#8a828a') + flame(B, 80, 17, 6, 13) + embers(9, 8, 66, 4, 26, 30)
    + S('M50,48L40,74', '#3a2410', 1.5) + R(18, 86, 64, 5, '#0b1220', 2);

  SC.siege_tower = (B) => backdrop(B, 'keep', { cx: 52, cs: 1.0, sky: ['#2a1a30', '#6a4a60', '#f0a860'], gc: '#ffc070' })
    + R(30, 26, 40, 56, '#5a3a1c') + [34, 42, 50, 58, 66, 74].map((y) => R(30, y, 40, .9, '#2e1c0c', 0, 'opacity=".7"')).join('')
    + [38, 49, 60].map((x) => R(x, 20, 7, 6, '#5a3a1c')).join('') + R(28, 24, 44, 4, '#7a5028', 1)
    + S('M30,82L50,26L70,82', '#3a2410', 2.4) + S('M30,26L70,82', '#3a2410', 2.4)
    + R(44, 36, 12, 9, '#14100c', 1) + R(46, 38, 8, 5, '#ffb45a', 1, 'opacity=".5"')
    + R(70, 34, 18, 3, '#7a5028') + R(70, 34, 18, 1, '#a67a40')
    + R(49.4, 6, 1.2, 18, '#4a2e16') + P('M50.6,7L64,10.5L50.6,14Z', '#2c5aa8') + C(56, 10.5, 1.8, '#e8bd5a')
    + wheel(38, 85, 8) + wheel(62, 85, 8);

  SC.standard = (B) => backdrop(B, 'field', { sky: ['#162744', '#4a6ea0', '#f0c080'], gc: '#ffe2a0', go: .7 })
    + person(B, { x: 36, y: 93, s: .98, head: 'helm', metal: '#aebfd6', body: '#5a82c8', trim: '#e8bd5a', tabard: '#e8bd5a', cape: '#1d3f78', wpn: ['banner'], flag: '#2c5aa8',
      emblem: P('M26,-84L32,-90L38,-84L38,-74L32,-68L26,-74Z', '#e8bd5a') + P('M29,-82L32,-86L35,-82L35,-75L32,-72L29,-75Z', '#2c5aa8') })
    + S('M66,18Q76,20 88,16M66,26Q78,28 92,24', '#fff', .8, 'opacity=".4"');

  SC.field_medic = (B) => backdrop(B, 'field', { sky: ['#14284a', '#46688f', '#f0c8a0'], gc: '#fff0c8', go: .6 })
    + glow(B, 66, 72, 22, '#9fffb0', .5)
    + person(B, { x: 40, y: 93, s: 1.1, head: 'cap', hood: '#f1ecdd', body: '#efe8d6', trim: '#2c5aa8', tabard: '#fff', cape: '#7a8aa8', wpn: ['orb'], orb: '#9fffb0' })
    + P('M38,52L42,52L42,56L46,56L46,60L42,60L42,64L38,64L38,60L34,60L34,56L38,56Z', '#c4352c', `transform="translate(2 2)"`)
    + [[70, 46, 3], [58, 58, 2.2], [78, 62, 2.4], [84, 40, 1.8]].map((p) => P(`M${p[0] - .8},${p[1] - p[2]}h1.6v${p[2] - .8}h${p[2] - .8}v1.6h-${p[2] - .8}v${p[2] - .8}h-1.6v-${p[2] - .8}h-${p[2] - .8}v-1.6h${p[2] - .8}Z`, '#b8ffc4', 'opacity=".9"')).join('')
    + E(70, 90, 14, 3, '#9fffb0', 'opacity=".25"');

  // ---------------------------------------------------------------- bespoke scenes: The Wilds
  // sym(...) draws the right half in local x (0 = centre line) and mirrors it.
  const sym = (...half) => G('translate(50 0)', half.join(''), FL(half.join('')));
  const vein = (x1, y1, x2, y2, c) => S(`M${x1},${y1}L${x2},${y2}`, c, 1.1);
  // Feathered wing: blades fanned from (x,y); dir=1 right wing, -1 left. Angle 0 = straight up.
  const wing = (x, y, dir, angles, len, w, c1, c2) => angles.map((a, i) => G(T(x, y, 1, dir * a), P(`M0,0Q${-w},${-len * .5} 0,${-len * (1 - Math.abs(i - 1.5) * .07)}Q${w},${-len * .5} 0,0Z`, i % 2 ? c1 : c2))).join('');
  const spores = (seed, n, c = '#c6ff6a') => embers(seed, n, 8, 14, 84, 70, c);

  SC.gorrath = (B) => backdrop(B, 'crag', { sky: ['#1c0a14', '#6a1f26', '#ff7a3a'], gc: '#ff6a2a', go: .8, gy: 60 })
    + embers(3, 18, 8, 10, 84, 70)
    + sym(
      P('M0,100L0,66L30,66Q46,72 50,100Z', '#2d2024'), P('M24,68L38,56L40,70Z', '#7a6a58'), P('M36,66L50,52L50,70Z', '#8a7a68'),
      P('M0,26Q22,24 29,40Q31,60 24,66L0,70Z', '#8a3d2c'),
      S('M22,40Q46,46 46,26Q46,8 30,10Q22,12 25,20Q28,25 33,22', '#e9dcc0', 5.4),
      S('M22,40Q46,46 46,26Q46,8 30,10', '#a8987a', 1.2, 'stroke-dasharray="1.5 3"'),
      P('M4,44L16,40L20,48L8,50Z', '#3a1812'), P('M8,41L19,44L16,47L7,45Z', '#ffcb3a'),
      P('M14,66L18,80L22,66Z', '#f1ead6'), P('M4,68Q0,70 0,70L0,62Q8,60 14,64Z', '#4a1a14'))
    + glow(B, 50, 44, 16, '#ff9a2a', .5)
    + P('M36,56Q50,50 64,56L64,60Q50,56 36,60Z', '#2a0e0a') + R(46, 56, 8, 10, '#6e2e22') + C(46, 62, 1, '#220a08') + C(54, 62, 1, '#220a08');

  SC.hollow_king = (B) => backdrop(B, 'crag', { sky: ['#06141a', '#0f3a3e', '#3a8f86'], gc: '#6affc4', go: .5, far: '#10343a', mid: '#0a2228', near: '#050f12', gy: 55 })
    + [[16, 80], [84, 74], [30, 90], [72, 90]].map((p, i) => S(`M${p[0]},${p[1]}Q${p[0] + 6},${p[1] - 20} ${p[0] - 4},${p[1] - 40}`, '#6affc4', 2, 'opacity=".25"')).join('')
    + P('M6,100Q10,74 32,68L68,68Q90,74 94,100Z', '#0c1a22') + P('M20,76L28,100L36,80L50,100L64,80L72,100L80,76L70,70L30,70Z', '#16303a', 'opacity=".8"')
    + P('M26,46Q24,22 50,22Q76,22 74,46Q74,58 64,62L64,70L36,70L36,62Q26,58 26,46Z', '#d7dfcc')
    + P('M36,40Q36,34 44,35Q48,42 42,52Q36,52 36,40ZM64,40Q64,34 56,35Q52,42 58,52Q64,52 64,40Z', '#05100f')
    + glow(B, 42, 44, 8, '#5affc0', .9) + glow(B, 58, 44, 8, '#5affc0', .9) + C(42, 45, 2.2, '#c8fff0') + C(58, 45, 2.2, '#c8fff0')
    + P('M46,54L50,48L54,54Z', '#05100f') + R(38, 62, 24, 7, '#e9efe0', 1.5) + [44, 50, 56].map((x) => R(x - .3, 62, .6, 7, '#6a7a6a')).join('') + R(38, 61.4, 24, 1, '#6a7a6a')
    + S('M28,42Q27,30 36,26M72,42Q73,30 64,26', '#9aa690', .8)
    + P('M28,28L28,14L37,22L43,8L50,20L57,8L63,22L72,14L72,28Q50,24 28,28Z', '#b9a14a') + P('M28,28Q50,24 72,28L72,31Q50,27 28,31Z', '#7a6a2a') + C(50, 17, 2.2, '#6affc4') + C(36, 24, 1.3, '#6affc4') + C(64, 24, 1.3, '#6affc4');

  SC.maw = (B) => backdrop(B, 'swamp', { sky: ['#050616', '#1a1a4a', '#2a6a7a'], gc: '#6a3aff', go: .5, far: '#10143a', mid: '#0a0c26', near: '#04040f', stars: 20 })
    + [[8, 100, 20, 40, 14, 14], [92, 100, 80, 40, 86, 14], [30, 100, 8, 70, 4, 56], [70, 100, 92, 70, 96, 56]].map((t) => S(`M${t[0]},${t[1]}Q${t[2]},${t[3]} ${t[4]},${t[5]}`, '#3a2a6a', 7) + S(`M${t[0]},${t[1]}Q${t[2]},${t[3]} ${t[4]},${t[5]}`, '#6a4aa0', 1.2, 'opacity=".6" stroke-dasharray="1 4"')).join('')
    + C(50, 54, 32, '#4a1a5a') + C(50, 54, 30, B.rg([[0, '#06020c'], [.55, '#1a0830'], [1, '#6a1f6a']]))
    + Array.from({ length: 16 }, (_, i) => G(T(50, 54, 1, i * 22.5), pl([[-3, -29], [0, -15 - (i % 2) * 3], [3, -29]], '#efe6d6'))).join('')
    + Array.from({ length: 10 }, (_, i) => G(T(50, 54, 1, i * 36 + 18), pl([[-2.2, -17], [0, -8], [2.2, -17]], '#d8cfc0'))).join('')
    + glow(B, 50, 54, 8, '#b06aff', .7) + C(50, 54, 2.2, '#e8d0ff')
    + [[30, 20], [50, 14], [70, 20]].map((p) => glow(B, p[0], p[1], 6, '#ff3a8a', .6) + E(p[0], p[1], 3, 1.8, '#ff6aa8') + R(p[0] - .5, p[1] - 1.6, 1, 3.2, '#200')).join('');

  SC.elder_oak = (B) => backdrop(B, 'forest', { sky: ['#06120f', '#1d4a3a', '#a8d060'], gc: '#d0ff80', go: .5, far: '#143a2e', mid: '#0e2a22', near: '#071611', hy: 40 })
    + [[16, 24], [84, 28], [10, 60], [90, 54], [30, 78], [70, 80]].map((p) => glow(B, p[0], p[1], 3, '#e6ff80', .9)).join('')
    + S('M40,48Q18,44 8,24M60,48Q82,44 92,24M42,56Q26,58 12,52M58,56Q74,58 88,52', '#3a2a1a', 4.5)
    + [[14, 22, 9], [26, 14, 10], [40, 10, 11], [54, 8, 11], [68, 12, 10], [82, 20, 9], [10, 38, 7], [90, 38, 7], [30, 28, 9], [50, 24, 11], [70, 28, 9], [20, 42, 6], [80, 44, 6]].map((c, i) => C(c[0], c[1], c[2], i % 3 ? '#2a5a2c' : '#3a7a34') + C(c[0] - 2, c[1] - 2, c[2] * .5, '#58a448', 'opacity=".45"')).join('')
    + P('M26,96Q38,86 40,70Q38,56 34,44L66,44Q62,56 60,70Q62,86 74,96Q50,90 26,96Z', '#4a3220') + P('M44,44Q42,70 40,88M56,44Q58,70 60,88', 'none', 'stroke="#2e1e12" stroke-width="1.2"')
    + S('M34,92Q26,90 18,96M66,92Q74,90 82,96', '#3a2616', 3.2)
    + P('M38,62L47,66L47,69L38,66ZM62,62L53,66L53,69L62,66Z', '#ffd24a') + glow(B, 42.5, 66, 7, '#ffcf3a', .6) + glow(B, 57.5, 66, 7, '#ffcf3a', .6)
    + P('M44,78Q50,74 56,78Q50,86 44,78Z', '#120a06') + P('M40,56Q44,52 48,56M52,56Q56,52 60,56', 'none', 'stroke="#2e1e12" stroke-width="1.6"');

  SC.ghoul = (B) => backdrop(B, 'swamp', { sky: ['#0d1410', '#2a3a2a', '#84a070'], gc: '#d0ffb0', go: .45, moon: [74, 26, 9, '#dff0c0'], far: '#1f2e24', mid: '#142016' })
    + [[16, 82], [30, 84], [86, 82]].map((p) => P(`M${p[0] - 4},${p[1] + 8}L${p[0] - 4},${p[1] - 5}Q${p[0]},${p[1] - 10} ${p[0] + 4},${p[1] - 5}L${p[0] + 4},${p[1] + 8}Z`, '#2a3a30')).join('')
    + S('M64,58Q82,64 80,88M62,62L86,90', '#5d6b4e', 6) + P('M78,88L82,96L84,90L88,96L88,88Z', '#d6dcc0')
    + P('M26,94Q18,72 32,56Q42,44 58,48Q74,52 74,68Q74,84 70,94Z', '#5d6b4e')
    + [[40, 48], [48, 46], [57, 49], [65, 54]].map((p) => pl([[p[0] - 3, p[1] + 2], [p[0], p[1] - 5], [p[0] + 3, p[1] + 2]], '#3a4630')).join('')
    + P('M28,70L54,74L52,84L48,80L44,90L40,82L34,92L30,82Z', '#3a2e28', 'opacity=".9"')
    + S('M36,62Q22,74 22,92', '#6e7c5c', 6) + P('M18,92L20,99L23,93L26,99L27,91Z', '#d6dcc0')
    + E(40, 42, 12, 12, '#7e8c6a') + P('M29,38L18,28L33,33ZM51,36L60,26L47,33Z', '#7e8c6a')
    + E(36, 40, 3.2, 2.2, '#ffe46a') + E(46, 40, 3.2, 2.2, '#ffe46a') + glow(B, 36, 40, 7, '#ffe46a', .55) + glow(B, 46, 40, 7, '#ffe46a', .55) + C(36, 40, 1, '#210') + C(46, 40, 1, '#210')
    + P('M32,48Q41,56 50,48L48,52L46,50L43,54L40,50L37,54L35,50Z', '#1c0e0c');

  SC.imp = (B) => backdrop(B, 'cave', { sky: ['#1a0610', '#5a1420', '#ff6a2a'], gc: '#ff7a2a', go: .9, gy: 80 })
    + flame(B, 14, 96, 9, 26) + flame(B, 86, 96, 9, 30) + embers(2, 14, 10, 20, 80, 70)
    + P('M30,64Q10,40 6,24Q22,30 34,48Z M70,64Q90,40 94,24Q78,30 66,48Z', '#7a1a1c')
    + P('M36,66Q36,50 50,50Q64,50 64,66L68,86L32,86Z', '#c8362a')
    + S('M64,80Q82,84 86,66Q88,56 80,52', '#c8362a', 3) + pl([[76, 50], [86, 52], [80, 60]], '#8a1a1c')
    + P('M36,84L28,94L40,92ZM64,84L72,94L60,92Z', '#8a1a1c')
    + S('M30,66L18,58M70,66L82,48', '#c8362a', 4) + R(80.4, 28, 1.4, 26, '#5a3a1a') + P('M77,30L77,22M81,30L81,20M85,30L85,22M77,30L85,30', 'none', 'stroke="#d8d8e0" stroke-width="1.4"')
    + E(50, 40, 16, 15, '#d8402e') + P('M36,32L26,14L44,26ZM64,32L74,14L56,26Z', '#2a0a0a') + P('M34,36L22,36L36,42ZM66,36L78,36L64,42Z', '#d8402e')
    + P('M42,36L48,40L42,42ZM58,36L52,40L58,42Z', '#ffe94a') + glow(B, 44, 39, 5, '#ffe94a', .6) + glow(B, 56, 39, 5, '#ffe94a', .6)
    + P('M38,46Q50,60 62,46Q50,52 38,46Z', '#2a0a0a') + pl([[41, 48], [43, 52], [45, 49.5]], '#fff') + pl([[55, 49.5], [57, 52], [59, 48]], '#fff');

  SC.brute = (B) => backdrop(B, 'forest', { sky: ['#10100c', '#3a3a28', '#c89a4a'], gc: '#ffc060', go: .55, far: '#2a2a1c', mid: '#1c1c12', near: '#0c0c08' })
    + sym(S('M10,36Q18,24 14,12M14,28Q24,24 30,14M10,36Q4,28 0,24M13,20Q20,14 20,6', '#cfc29a', 3.2), S('M10,36L16,34', '#cfc29a', 4))
    + P('M8,96Q8,66 30,60L70,60Q92,66 92,96Z', '#6a4a30') + [[24, 66], [38, 74], [60, 70], [74, 78], [30, 86], [66, 90]].map((p) => S(`M${p[0]},${p[1]}l3,5`, '#4a3220', 1.4)).join('')
    + R(76, 40, 6, 52, '#4a3220', 2) + E(79, 38, 10, 9, '#5a3e28') + [[72, 36], [78, 31], [85, 36], [80, 43]].map((p) => P(`M${p[0]},${p[1]}l2,-3l2,3Z`, '#cfcfd4')).join('')
    + E(50, 44, 17, 17, '#7a5638') + P('M36,56Q50,72 64,56L64,64Q50,76 36,64Z', '#5a3e28') + E(50, 54, 8, 6, '#3a281a')
    + P('M40,38L47,41L40,43ZM60,38L53,41L60,43Z', '#ffa43a') + glow(B, 43, 41, 6, '#ffa43a', .6) + glow(B, 57, 41, 6, '#ffa43a', .6) + R(34, 33, 14, 3, '#2a1a10', 1, 'transform="rotate(14 41 34)"') + R(52, 33, 14, 3, '#2a1a10', 1, 'transform="rotate(-14 59 34)"')
    + P('M40,60L43,70L46,60ZM54,60L57,70L60,60Z', '#efe8d0') + C(47, 54, 1, '#120a06') + C(53, 54, 1, '#120a06');

  SC.werewolf = (B) => backdrop(B, 'forest', { sky: ['#05060e', '#1a2038', '#3a4a70'], gc: '#e8e0b0', go: .55, far: '#141a2c', mid: '#0c1220', near: '#05080f', stars: 24 })
    + moon(B, 50, 34, 24, '#f4eecb', '#fff0a0')
    + sym(P('M0,100L0,64L34,60Q48,72 50,100Z', '#2c2a34'), P('M0,58Q18,60 24,46L30,26L20,28L8,16L2,24L0,24Z', '#3d3a46'), P('M24,50L34,40L36,60Z', '#5a566a'),
      P('M2,26Q8,24 14,28L6,42Q2,38 2,26Z', '#201e28'), P('M14,26L22,10L24,30Z', '#3d3a46'))
    + P('M26,64Q26,34 50,34Q74,34 74,64Q60,72 50,70Q40,72 26,64Z', '#4a4656')
    + P('M26,42L22,20L40,34ZM74,42L78,20L60,34Z', '#3d3a46') + P('M28,38L25,26L36,34ZM72,38L75,26L64,34Z', '#a8a0b8', 'opacity=".5"')
    + P('M36,46Q50,40 64,46Q60,56 50,54Q40,56 36,46Z', '#5a566a')
    + P('M38,44L47,48L38,50ZM62,44L53,48L62,50Z', '#ffd02a') + glow(B, 42, 47, 5, '#ffd02a', .7) + glow(B, 58, 47, 5, '#ffd02a', .7)
    + P('M38,58Q50,50 62,58Q58,76 50,76Q42,76 38,58Z', '#2a2632') + P('M42,58L44,66L47,58ZM53,58L56,66L58,58Z', '#fff') + P('M44,70Q50,66 56,70Q50,74 44,70Z', '#a82a3a')
    + S('M44,52Q50,50 56,52', '#1a1822', 1.4) + pl([[46, 56], [50, 52], [54, 56]], '#17141c');

  SC.griffin = (B) => backdrop(B, 'crag', { sky: ['#1a2848', '#6a6a9a', '#ffc070'], gc: '#ffd890', go: .8, far: '#4a4a6a', mid: '#2a2a44', near: '#14142a' })
    + wing(56, 66, 1, [18, 38, 58, 78, 98], 52, 8, '#b49a68', '#d8c496') + wing(44, 66, -1, [18, 38, 58, 78, 98], 52, 8, '#b49a68', '#d8c496')
    + wing(56, 66, 1, [28, 48, 68, 88], 36, 7, '#e6d6b0', '#f4ead0') + wing(44, 66, -1, [28, 48, 68, 88], 36, 7, '#e6d6b0', '#f4ead0')
    + P('M32,96Q30,76 36,64Q50,56 64,64Q70,76 68,96Z', '#c8883a') + P('M36,64Q50,58 64,64L62,72Q50,66 38,72Z', '#e8b25a', 'opacity=".6"')
    + R(38, 78, 8, 16, '#a8742e', 2) + R(54, 78, 8, 16, '#a8742e', 2) + P('M36,94L36,98L47,98L46,94ZM53,94L54,98L65,98L64,94Z', '#f0c060')
    + P('M34,40Q34,24 50,24Q66,24 66,40Q66,52 58,58L50,64L42,58Q34,52 34,40Z', '#f6f1e6')
    + P('M44,42L50,62L56,42Q50,38 44,42Z', '#f0b43a') + P('M46,50Q50,72 54,50Q50,54 46,50Z', '#c8841a')
    + P('M36,38L45,40L39,44ZM64,38L55,40L61,44Z', '#ffd02a') + C(41, 40, 1.3, '#1a1008') + C(59, 40, 1.3, '#1a1008') + R(35, 35, 10, 1.8, '#7a6444', 1, 'transform="rotate(14 40 36)"') + R(55, 35, 10, 1.8, '#7a6444', 1, 'transform="rotate(-14 60 36)"')
    + P('M38,26L34,14L46,22ZM62,26L66,14L54,22Z', '#f6f1e6')

  SC.blight_maiden = (B) => backdrop(B, 'swamp', { sky: ['#07100a', '#1e3a24', '#7aa040'], gc: '#aaff60', go: .55, far: '#1a3020', mid: '#10201a', near: '#07100a' })
    + spores(8, 16)
    + person(B, { x: 50, y: 94, s: 1.12, head: 'bare', long: true, hair: '#14240f', skin: '#c3d8ae', body: '#2e5a34', trim: '#9ad04a', cape: '#1a3a22', legs: '#1a3a22', wpn: [] })
    + S('M30,60Q20,48 30,36Q40,24 30,14M70,60Q80,48 70,36Q60,24 70,14M36,86Q50,76 64,86', '#4a7a28', 2)
    + [[28, 44], [34, 22], [72, 44], [66, 24]].map((p) => pl([[p[0] - 2, p[1] + 2], [p[0] + 1, p[1] - 3], [p[0] + 2, p[1] + 2]], '#7ab038')).join('')
    + P('M44,36L42,24L47,32L50,22L53,32L58,24L56,36Z', '#3a5a22') + glow(B, 50, 28, 6, '#b6ff5a', .4)
    + glow(B, 46, 42, 4, '#b6ff5a', .9) + glow(B, 54, 42, 4, '#b6ff5a', .9) + C(46, 42, 1.2, '#eaffc0') + C(54, 42, 1.2, '#eaffc0')
    + C(70, 70, 5, '#d8e8a0') + C(70, 70, 2, '#7a9a30') + [0, 72, 144, 216, 288].map((a) => G(T(70, 70, 1, a), E(0, -6.5, 2.2, 3.6, '#7a4a8a'))).join('');

  SC.night_stalker = (B) => backdrop(B, 'keep', { sky: ['#12040a', '#4a1426', '#c0503a'], gc: '#ff5a4a', go: .6, moon: [74, 24, 11, '#ffb0a0', '#ff4a3a'], far: '#2a0e18', mid: '#1a0810', cx: 4, cs: .7, near: '#0a0306' })
    + bat(20, 20, 1.3) + bat(30, 36, .9) + bat(84, 52, 1.1)
    + P('M50,52Q30,40 4,32Q10,46 8,60Q14,56 18,64Q24,58 30,68Q34,60 40,70L50,70Z', '#1a0a14') + P('M50,52Q70,40 96,32Q90,46 92,60Q86,56 82,64Q76,58 70,68Q66,60 60,70L50,70Z', '#1a0a14')
    + S('M50,52L8,36M50,52L10,56M50,52L30,68', '#4a1a2a', 1)
    + person(B, { x: 50, y: 94, s: 1.1, head: 'bare', hair: '#0a0608', skin: '#e6e0ee', body: '#20101c', trim: '#a0182a', cape: '#2a0a18', collar: '#7a1022', tabard: '#7a1022', wpn: [] })
    + P('M44,41L49,43L44,45ZM56,41L51,43L56,45Z', '#ff2a3a') + glow(B, 46, 43, 5, '#ff2a3a', .6) + glow(B, 54, 43, 5, '#ff2a3a', .6)
    + pl([[47.6, 47.6], [48.6, 50.4], [49.4, 47.6]], '#fff') + pl([[50.6, 47.6], [51.4, 50.4], [52.4, 47.6]], '#fff')
    + P('M38,48L34,36L42,44ZM62,48L66,36L58,44Z', '#7a1022');

  SC.harpy = (B) => backdrop(B, 'crag', { sky: ['#140e24', '#4a3a6a', '#d88a6a'], gc: '#ffa070', go: .7, far: '#3a2a50', mid: '#241a38', near: '#120c1e' })
    + wing(56, 54, 1, [52, 70, 88, 106, 122], 44, 7, '#5a3a78', '#8a62a8') + wing(44, 54, -1, [52, 70, 88, 106, 122], 44, 7, '#5a3a78', '#8a62a8')
    + wing(56, 54, 1, [60, 80, 100], 28, 6, '#b890d0', '#d8b8e8') + wing(44, 54, -1, [60, 80, 100], 28, 6, '#b890d0', '#d8b8e8')
    + S('M44,74L40,90M56,74L60,90', '#c89a4a', 2.4) + P('M36,90L38,97L41,91L44,96L43,88Z M64,90L62,97L59,91L56,96L57,88Z', '#e8d8a8')
    + P('M40,52Q50,48 60,52L58,76Q50,80 42,76Z', '#3a2548') + P('M44,54L56,54L55,66L45,66Z', '#d8b8a0')
    + P('M42,76Q50,86 58,76Q56,70 50,72Q44,70 42,76Z', '#7a4a98')
    + C(50, 40, 8, '#e0c2a8') + P('M40,38Q40,26 50,26Q60,26 60,38Q56,33 50,35Q44,33 40,38Z', '#2a1830') + S('M41,36L33,50M59,36L67,50M43,31L37,25M57,31L63,25', '#2a1830', 2.2)
    + P('M43,40L48,41L43,43ZM57,40L52,41L57,43Z', '#ffd24a') + P('M47,46Q50,48 53,46Q50,49 47,46Z', '#8a2a3a')

  SC.hag = (B) => backdrop(B, 'swamp', { sky: ['#0a0a14', '#2a2040', '#78a060'], gc: '#9aff70', go: .5, moon: [20, 24, 8, '#d8f0b0'], far: '#1a2a28', mid: '#10201e' })
    + P('M24,92Q18,56 36,36Q50,26 66,38Q80,58 74,92Z', '#2a1a38') + P('M30,92Q28,62 40,48L60,48Q72,62 70,92Z', '#3a2450', 'opacity=".8"')
    + P('M34,44Q34,28 50,28Q66,28 66,44Q66,56 58,60L42,60Q34,56 34,44Z', '#2a1a38')
    + E(50, 46, 12, 13, '#7a9a4a') + P('M48,46Q40,54 48,56Q46,52 50,52Z', '#6a8a3a') + C(40, 41, 2.6, '#ffe54a') + C(58, 41, 2.6, '#ffe54a') + C(40, 41, .9, '#120') + C(58, 41, .9, '#120') + glow(B, 40, 41, 6, '#ffe54a', .5) + glow(B, 58, 41, 6, '#ffe54a', .5)
    + P('M48,42Q56,48 52,56Q50,52 49,46Z', '#8aaa5a') + S('M44,56Q50,58 56,54', '#1a0e1a', 1.2) + C(58, 50, 1.2, '#4a6a2a')
    + S('M36,40Q26,56 32,72M64,40Q74,56 70,72', '#c8c4b8', 1.4, 'opacity=".7"')
    + S('M64,66Q72,72 72,84', '#6a8a4a', 4) + R(70.6, 70, 1.8, 28, '#5a3b1c', 0, 'transform="rotate(-18 72 84)"')
    + flame(B, 50, 96, 16, 14) + P('M22,70Q18,90 30,92L70,92Q82,90 78,70Z', '#14101a') + E(50, 70, 28, 6, '#14101a') + E(50, 70, 24, 4.4, '#7aff4a') + E(50, 69.4, 14, 2, '#d6ff9a', 'opacity=".6"')
    + [[40, 62, 2.2], [56, 58, 3], [62, 64, 1.6], [46, 54, 1.4]].map((b) => C(b[0], b[1], b[2], '#b8ff80', 'opacity=".65"')).join('') + glow(B, 50, 62, 22, '#7aff4a', .35);

  SC.cockatrice = (B) => backdrop(B, 'crag', { sky: ['#0a1a12', '#24502e', '#d0d060'], gc: '#e8f080', go: .55, far: '#2a3a2a', mid: '#1a281c', near: '#0a140c' })
    + G(T(14, 94), P('M-6,0L-6,-30Q-6,-40 0,-44Q6,-40 6,-30L6,0Z', '#7a7a74'), C(0, -48, 5, '#8a8a84'), S('M6,-30L14,-38', '#7a7a74', 3.4), glow(B, 0, -48, 12, '#a8ff6a', .35))
    + S('M70,66Q96,60 90,42Q86,30 76,36', '#4a8a3a', 7) + S('M70,66Q96,60 90,42Q86,30 76,36', '#9ad050', 1.2, 'stroke-dasharray="1 3"') + pl([[70, 30], [80, 33], [74, 42]], '#2a5a28')
    + S('M72,60Q84,40 72,26M74,64Q94,50 90,30M70,58Q76,40 64,28', '#1f6a50', 4) + S('M72,60Q84,40 72,26M74,64Q94,50 90,30', '#4ac8a0', 1, 'opacity=".7"')
    + P('M40,66Q40,50 58,48Q76,50 76,68Q74,84 56,86Q42,84 40,66Z', '#2f7a64') + P('M46,70Q50,58 62,58Q70,62 70,72Q64,80 54,80Q46,78 46,70Z', '#58b8a0')
    + S('M50,66Q58,62 66,66M48,72Q58,68 68,72M50,77Q58,74 66,77', '#1a4a3a', 1.1)
    + P('M52,56Q64,44 78,52Q70,56 74,62Q62,60 56,62Z', '#1a4a3a') + S('M56,58L74,50', '#58b8a0', .8)
    + S('M54,86L52,96M64,86L66,96', '#d8b84a', 2.4) + P('M47,96L52,96L56,98L50,99ZM62,96L67,96L71,98L65,99Z', '#d8b84a')
    + P('M42,60Q34,50 34,40L44,38Q44,50 52,56Z', '#2f7a64')
    + C(38, 34, 8.4, '#3a9a80') + P('M31,34L20,38L31,41Z', '#f0c030') + P('M34,28Q31,16 36,18Q37,10 41,17Q45,12 45,26Z', '#d8342c') + P('M32,42Q36,54 41,42Z', '#d8342c')
    + C(38, 33, 2.6, '#ffe94a') + R(37.6, 31.4, 1.2, 3.2, '#120') + glow(B, 38, 33, 12, '#b8ff4a', .6)
    + S('M30,34L16,36', '#b8ff4a', 1, 'opacity=".5" stroke-dasharray="1.5 2"')

  SC.bog_toad = (B) => backdrop(B, 'swamp', { sky: ['#0a1410', '#2a4a2a', '#a8c060'], gc: '#e0ff80', go: .5, moon: [80, 20, 7, '#e0f0b0'], far: '#1a3020', mid: '#10241a' })
    + R(0, 76, 100, 24, B.lg([[0, '#2a4a2a'], [1, '#0a1a10']])) + E(24, 86, 14, 3, '#3a6a2a') + E(78, 90, 16, 3.4, '#3a6a2a') + E(24, 85, 10, 1.8, '#5a8a3a', 'opacity=".5"')
    + S('M10,80L8,56M16,80L18,52M88,82L90,50M94,82L96,60', '#2a5a22', 1.8)
    + E(50, 72, 38, 20, '#6a8a36') + E(50, 82, 26, 10, '#c8d88a') + P('M18,76Q12,88 24,90Q28,84 26,76Z M82,76Q88,88 76,90Q72,84 74,76Z', '#5a7a2a')
    + E(50, 56, 28, 18, '#789a3a') + P('M26,60Q50,74 74,60Q74,68 50,76Q26,68 26,60Z', '#4a6a24')
    + [[34, 62], [44, 70], [60, 68], [70, 64], [30, 76], [66, 80], [54, 52], [42, 54]].map((p) => C(p[0], p[1], 1.6, '#4a6a24') + C(p[0] - .4, p[1] - .4, .6, '#a0c05a')).join('')
    + C(34, 40, 9, '#789a3a') + C(66, 40, 9, '#789a3a') + C(34, 39, 6.2, '#ffd23a') + C(66, 39, 6.2, '#ffd23a') + E(34, 39, 1.3, 5, '#120') + E(66, 39, 1.3, 5, '#120')
    + glow(B, 34, 39, 12, '#ffe86a', .4) + glow(B, 66, 39, 12, '#ffe86a', .4)
    + S('M26,66Q50,80 74,66', '#1a2e12', 1.6) + E(46, 56, .9, .6, '#1a2e12') + E(54, 56, .9, .6, '#1a2e12')
    + S('M50,70Q62,76 70,62', '#d8546a', 3) + C(71, 60, 2, '#d8546a') + C(78, 44, 1.2, '#e0f0b0', 'opacity=".9"') + [[86, 30], [14, 28], [22, 14]].map((p) => glow(B, p[0], p[1], 3, '#e6ff80', .9)).join('');

  SC.cave_spider = (B) => backdrop(B, 'cave', { sky: ['#0a0612', '#1c1230', '#3a2a5a'], gc: '#8a5aff', go: .3, gy: 60 })
    + [0, 1, 2, 3, 4, 5, 6].map((i) => S(`M${i * 17 - 4},0L50,50`, '#cfc8e0', .5, 'opacity=".25"')).join('')
    + [14, 26, 38].map((r) => S(`M${50 - r * 1.3},${50 - r * .1}Q50,${50 - r * .5} ${50 + r * 1.3},${50 - r * .1}`, '#cfc8e0', .5, 'opacity=".22"')).join('')
    + R(49.6, 0, .8, 34, '#cfc8e0', 0, 'opacity=".5"')
    + sym(S('M4,50L14,30L24,24M4,56L20,40L30,40M4,62L18,62L26,52M6,66L12,84L20,92', '#1a0e24', 3.6), S('M4,50L14,30L24,24M4,56L20,40L30,40M4,62L18,62L26,52M6,66L12,84L20,92', '#3a2a4a', .8, 'opacity=".8"'))
    + E(50, 64, 14, 18, '#1a0e24') + P('M50,50L50,78M42,54Q50,58 58,54M40,64Q50,68 60,64', 'none', 'stroke="#c8242a" stroke-width="1.4"') + P('M50,56L55,64L50,74L45,64Z', '#c8242a') + P('M50,59L52.6,64L50,70L47.4,64Z', '#ff6a4a', 'opacity=".6"')
    + E(50, 42, 9, 8, '#2a1a34') + [[45, 40, 1.6], [55, 40, 1.6], [47.6, 37.4, 1.1], [52.4, 37.4, 1.1], [43, 43, .9], [57, 43, .9]].map((e) => glow(B, e[0], e[1], e[2] * 3, '#ff3a2a', .5) + C(e[0], e[1], e[2], '#ff3a2a')).join('')
    + P('M44,48L46,54L48,48ZM52,48L54,54L56,48Z', '#e8e0f0');

  SC.fire_elem = (B) => backdrop(B, 'crag', { sky: ['#16060a', '#5a1410', '#ff7a2a'], gc: '#ff6a1a', go: .9, gy: 70, far: '#4a1a14', mid: '#2e100c', near: '#140605' })
    + glow(B, 50, 56, 44, '#ff5a1a', .55) + embers(4, 20, 8, 6, 84, 80, '#ffd36a')
    + sym(S('M18,34Q30,30 34,16', '#ff7a1a', 8), S('M18,34Q30,30 34,16', '#ffd36a', 3), S('M12,40Q8,52 14,62', '#ff7a1a', 7), flame(B, 20, 20, 6, 14, ['#ff4a1c', '#ffa02e', '#fff0a0']))
    + flame(B, 50, 96, 30, 70, ['#ff3a14', '#ff8a1e', '#ffe08a'])
    + P('M34,50Q34,40 50,40Q66,40 66,50L70,74Q64,92 50,92Q36,92 30,74Z', '#2a1210')
    + S('M40,52L46,62L42,72M60,52L54,62L58,72M50,64L50,86M38,80L50,76L62,80', '#ff9a2a', 1.6) + glow(B, 50, 66, 18, '#ff6a1a', .45)
    + E(50, 30, 11, 12, '#2a1210') + flame(B, 50, 24, 12, 26, ['#ff4a1c', '#ffa02e', '#fff0a0'])
    + P('M42,28L48,31L42,32ZM58,28L52,31L58,32Z', '#fff2a0') + glow(B, 45, 30, 5, '#ffe06a', .8) + glow(B, 55, 30, 5, '#ffe06a', .8)
    + S('M44,38Q50,42 56,38', '#ffb02e', 1.4);

  SC.earth_elem = (B) => backdrop(B, 'crag', { sky: ['#0e1210', '#3a3a30', '#c0a060'], gc: '#e8d090', go: .5, far: '#4a4a3a', mid: '#2e2e24', near: '#14140e' })
    + sym(
      P('M16,92L10,68L20,52L36,56L40,80L34,94Z', '#6a6256'), P('M10,68L20,52L26,60L16,72Z', '#8a8274'), P('M-2,44L-8,28L2,20L12,28L10,42Z', '#7a7268'),
      P('M24,52L32,34L44,42L42,60L32,62Z', '#756d62'), P('M30,38L40,32L44,42Z', '#9a9284'),
      P('M32,32L34,10L38,26ZM38,28L42,12L44,28Z', '#5ae0d0'), P('M33,31L34,16L36,28Z', '#c8fff6'))
    + P('M32,92L30,66L36,50L50,44L64,50L70,66L68,92Z', '#6a6256') + P('M36,50L50,44L50,64L38,66Z', '#8a8274') + P('M50,44L64,50L62,64L50,64Z', '#5a5246')
    + S('M40,70L46,80L42,90M58,66L54,76L60,88', '#2a261e', 1.2) + P('M34,76Q40,72 44,78Q38,82 34,80Z M58,52Q64,50 66,56Q60,58 58,52Z', '#4a7a30')
    + P('M38,40Q38,26 50,26Q62,26 62,40L58,48L42,48Z', '#7a7268') + P('M40,30L50,26L50,36L42,38Z', '#9a9284') + P('M42,38L58,38L58,42L42,42Z', '#2a261e')
    + P('M43,39L48,39L48,41.5L43,41.5ZM52,39L57,39L57,41.5L52,41.5Z', '#ffc23a') + glow(B, 45.5, 40, 6, '#ffc23a', .7) + glow(B, 54.5, 40, 6, '#ffc23a', .7)
    + P('M46,92L46,80L54,80L54,92Z', '#4a4338');

  // ---------------------------------------------------------------- specials & weather
  SC.horn = (B) => {
    // Crescent war horn: sampled centre line with a width that flares into the bell.
    const pt = (t) => { const u = 1 - t; return [u * u * 12 + 2 * u * t * 38 + t * t * 86, u * u * 52 + 2 * u * t * 96 + t * t * 34]; };
    const nm = (t) => { const a = pt(Math.max(0, t - .01)), b = pt(Math.min(1, t + .01)); const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [-dy / l, dx / l]; };
    const wd = (t) => 2.2 + 17 * Math.pow(t, 2.1);
    const A = [], Z = [], ts = Array.from({ length: 21 }, (_, i) => i / 20);
    ts.forEach((t) => { const p = pt(t), q = nm(t), w = wd(t); A.push([n1(p[0] + q[0] * w), n1(p[1] + q[1] * w)]); Z.push([n1(p[0] - q[0] * w), n1(p[1] - q[1] * w)]); });
    const body = pl(A.concat(Z.reverse()), B.lg([[0, '#7a4a0c'], [.5, '#e0a62c'], [1, '#fff0a0']], 0, 1, 1, 0));
    const band = (t, c) => { const p = pt(t), q = nm(t), w = wd(t) + .8; return S(`M${n1(p[0] + q[0] * w)},${n1(p[1] + q[1] * w)}L${n1(p[0] - q[0] * w)},${n1(p[1] - q[1] * w)}`, c, 3.2); };
    const e = pt(1), en = nm(1), ew = wd(1);
    const mouth = G(T(e[0], e[1], 1, Math.atan2(en[1], en[0]) * 180 / Math.PI), E(0, 0, 4.6, ew, '#2a1604'), E(-1, 0, 2.6, ew * .7, '#0a0602'));
    return backdrop(B, 'field', { sky: ['#2a1a08', '#8a5a1a', '#ffd070'], gc: '#ffe9a0', go: .55, gy: 50, far: '#4a3010', mid: '#2e1c08', near: '#140c04', nohalo: true })
      + Array.from({ length: 14 }, (_, i) => G(T(60, 50, 1, i * 25.7), pl([[-2.4, -20], [0, -64], [2.4, -20]], '#fff2b0', 'opacity=".1"'))).join('')
      + S('M14,50Q10,22 38,16Q58,14 66,24', '#5a3a1c', 1.4, 'opacity=".9"')
      + body + band(.28, '#7a4a0c') + band(.52, '#7a4a0c') + band(.78, '#f4d27a') + band(.94, '#7a4a0c') + mouth
      + S(`M${A[3][0]},${A[3][1]}L${A[10][0]},${A[10][1]}L${A[16][0]},${A[16][1]}`, '#fff6c0', 1.1, 'opacity=".5"')
      + C(12, 52, 3.4, '#7a4a0c') + C(12, 52, 1.8, '#f4d27a')
      + [0, 1, 2].map((i) => S(`M${90 + i * 5},${28 + i * 4}Q${100 + i * 3},${42 + i * 5} ${92 + i * 5},${56 + i * 6}`, '#fff2b0', 1.8 - i * .4, `opacity="${.9 - i * .25}"`)).join('')
      + SP(24, 24, 6, '#fff2b0', .8) + SP(84, 84, 5, '#fff2b0', .7);
  };

  SC.wildfire = (B) => backdrop(B, 'crag', { sky: ['#12040a', '#6a1414', '#ff7a2a'], gc: '#ff8a2a', go: .9, gy: 60, far: '#3a0e0e', mid: '#220808', near: '#0c0303', nohalo: true })
    + flame(B, 14, 92, 14, 44, ['#c8200c', '#ff6a14', '#ffc040']) + flame(B, 86, 92, 14, 40, ['#c8200c', '#ff6a14', '#ffc040'])
    + flame(B, 30, 94, 16, 56) + flame(B, 70, 94, 16, 60) + flame(B, 50, 96, 24, 84, ['#e02a10', '#ff8a1e', '#fff0a0'])
    + flame(B, 40, 96, 8, 40, ['#ffb02e', '#ffe08a', '#fffbe0']) + flame(B, 62, 96, 7, 34, ['#ffb02e', '#ffe08a', '#fffbe0'])
    + embers(6, 26, 8, 6, 84, 70, '#ffd36a') + S('M44,20Q50,10 58,14Q64,8 70,16', '#1a0a0a', 4, 'opacity=".4"')
    + P('M0,100L0,90Q20,86 36,92Q50,88 64,92Q84,86 100,90L100,100Z', '#0a0303');

  SC.frost = (B) => backdrop(B, 'crag', { sky: ['#0c1c3a', '#3a6a9c', '#cfeaff'], gc: '#e8f6ff', go: .8, gy: 40, far: '#6a96bc', mid: '#3a6288', near: '#1a3a5a', nohalo: true })
    + stars(11, 20, '#fff', 40)
    + P('M0,100L0,84Q20,78 40,84Q60,78 80,82Q92,80 100,84L100,100Z', '#dff2ff')
    + Array.from({ length: 6 }, (_, i) => G(T(50, 44, 1, i * 60), S('M0,0L0,-27M0,-9L-6,-15M0,-9L6,-15M0,-17L-5.5,-23M0,-17L5.5,-23', '#f0fbff', 2.4), S('M0,-27L0,-31', '#bfe8ff', 2.4), SP(0, -31, 3, '#fff'))).join('')
    + C(50, 44, 3.4, '#fff') + C(50, 44, 6, 'none', 'stroke="#bfe8ff" stroke-width=".8"') + glow(B, 50, 44, 28, '#bfe8ff', .4)
    + [[8, 100, 16, 70, 24, 100], [24, 100, 32, 78, 40, 100], [66, 100, 76, 68, 84, 100], [82, 100, 90, 76, 98, 100]].map((t) => pl([[t[0], t[1]], [t[2], t[3]], [t[4], t[5]]], '#a8dcff', 'opacity=".9"') + pl([[t[2], t[3]], [t[0] + 8, t[1]], [t[2] + 2, t[1]]], '#e8f8ff', 'opacity=".6"')).join('')
    + [[18, 34, 2], [84, 30, 2.4], [74, 62, 1.6], [24, 58, 1.8]].map((p) => SP(p[0], p[1], p[2] * 1.8, '#fff')).join('');

  SC.fog = (B) => backdrop(B, 'swamp', { sky: ['#1a2024', '#4a5a5a', '#a8b4aa'], gc: '#e8f0e0', go: .5, far: '#5a6a68', mid: '#3a4a48', near: '#1c2626', nohalo: true })
    + pines(21, 7, 80, 40, '#3a4a48', 0, 100) + glow(B, 70, 50, 12, '#ffd88a', .5) + C(70, 50, 2, '#fff3c0')
    + mist(B, 38, '#d8e4dc', .5, 4) + mist(B, 54, '#e6efe8', .55, 9) + mist(B, 70, '#e6efe8', .6, 14)
    + S('M6,30Q30,20 52,30T96,26M2,48Q24,38 48,48T98,44M8,64Q34,56 56,64T98,60', '#f2f8f2', 2.4, 'opacity=".35"')
    + S('M10,80Q30,72 54,80T94,76', '#f2f8f2', 3.4, 'opacity=".4"')
    + [[28, 56], [52, 66]].map((p) => glow(B, p[0], p[1], 4, '#cfffe0', .7) + glow(B, p[0] + 6, p[1], 4, '#cfffe0', .7)).join('');

  SC.rain = (B) => backdrop(B, 'field', { sky: ['#0a1224', '#22304a', '#4a5a78'], gc: '#8aa8d8', go: .35, far: '#26344c', mid: '#18243a', near: '#0a1220', nohalo: true })
    + [[14, 14, 18], [32, 10, 20], [50, 12, 22], [68, 10, 20], [86, 14, 18], [24, 24, 16], [44, 26, 18], [62, 24, 18], [78, 26, 16]].map((c) => C(c[0], c[1], c[2], '#2a3550') + C(c[0] - 3, c[1] - 4, c[2] * .7, '#3a4a6a', 'opacity=".7"')).join('')
    + bolt(54, 28, 40, '#fff6a8') + glow(B, 54, 50, 22, '#cfe0ff', .35)
    + (() => { const r = rng(5); let s = ''; for (let i = 0; i < 46; i++) { const x = r() * 110 - 5, y = 26 + r() * 62; s += S(`M${n1(x)},${n1(y)}L${n1(x - 3)},${n1(y + 8)}`, '#a8c4ee', .8, `opacity="${n1(.35 + r() * .5)}"`); } return s; })()
    + R(0, 88, 100, 12, '#0c1626') + [[20, 93, 8], [50, 95, 10], [78, 92, 7]].map((e) => E(e[0], e[1], e[2], 1.6, 'none', 'stroke="#8aa8d8" stroke-width=".6" opacity=".7"') + E(e[0], e[1], e[2] * .55, .9, 'none', 'stroke="#8aa8d8" stroke-width=".5" opacity=".7"')).join('');

  SC.clear = (B) => backdrop(B, 'field', { sky: ['#2a6ac0', '#6ab4ee', '#ffe9b0'], gc: '#fff6c0', go: .9, gx: 50, gy: 40, far: '#4a8a5a', mid: '#2e6a3c', near: '#1a4a2a', nohalo: true })
    + Array.from({ length: 16 }, (_, i) => G(T(50, 38, 1, i * 22.5), pl([[-2.4, -20], [0, -(i % 2 ? 42 : 56)], [2.4, -20]], '#fff6c0', 'opacity=".4"'))).join('')
    + glow(B, 50, 38, 36, '#fff6c0', .9) + C(50, 38, 15, B.rg([[0, '#fffbe0'], [.7, '#ffe27a'], [1, '#ffc23a']])) + C(50, 38, 18, 'none', 'stroke="#fff6c0" stroke-width=".8" opacity=".7"')
    + [[12, 50, 10], [28, 54, 8], [74, 58, 9], [88, 50, 10]].map((c) => E(c[0], c[1], c[2] * 1.6, c[2] * .6, '#fff', 'opacity=".85"') + E(c[0] + 3, c[1] - 3, c[2], c[2] * .5, '#fff', 'opacity=".9"')).join('')
    + [[20, 82], [50, 86], [78, 80]].map((p) => P(`M${p[0]},${p[1]}l-1,-8M${p[0]},${p[1]}l3,-6M${p[0]},${p[1]}l-4,-5`, 'none', 'stroke="#ffe27a" stroke-width="1.2" stroke-linecap="round"')).join('');


  // ---------------------------------------------------------------- bespoke scenes: later cards
  // Court / neutral / extra units are mostly drawn from person() recipes over a themed hall or field.
  const hall = (B, o) => backdrop(B, 'hall', o || {});
  const NB = (B, o) => backdrop(B, 'field', o || {});
  const note = (x, y, c = '#f0cd7a') => C(x, y, 2, c) + R(x + 1.4, y - 9, 1, 9.4, c) + P(`M${x + 2.4},${y - 9}q4,1 4,5q-2,-2 -4,-2Z`, c);
  const dove = (x, y, s) => G(T(x, y, s), P('M0,0Q4,-3 8,-2Q5,0 3,1Q5,4 1,4Q-3,2 0,0Z', '#fff'), P('M0,0Q-5,-7 -11,-6Q-7,-2 -3,0Z', '#e8e4f0'), P('M3,-1L5,-3L4,0Z', '#e8bd5a'));

  SC.lancer = (B) => backdrop(B, 'field', { sky: ['#16294a', '#4a6ea0', '#f0c080'], gc: '#ffe2a0', go: .7 })
    + person(B, { x: 44, y: 93, s: 1.12, head: 'greathelm', plume: '#2f8cf0', body: '#7f93b4', trim: '#e8bd5a', tabard: '#2c5aa8', cape: '#14284a', wpn: ['shield'], shield: '#2c5aa8',
      extra: S('M12,-8L40,-96', '#6b4a26', 1.8) + pl([[38, -92], [42, -104], [43, -92]], '#cfd8e6') + P('M40,-90Q52,-88 60,-98L41,-96Z', '#2c5aa8') })
    + S('M70,60L94,58M74,68L96,68', '#fff', .8, 'opacity=".35"');
  SC.scout = (B) => backdrop(B, 'forest', { sky: ['#0c1a22', '#2a4a50', '#d8b070'], gc: '#ffd890', far: '#1e3a40', mid: '#142a30', near: '#0a1a1e' })
    + glow(B, 80, 84, 10, '#ff9a3a', .6) + flame(B, 80, 90, 3, 7)
    + person(B, { x: 48, y: 93, s: 1.1, head: 'hood', body: '#3a5a4a', hood: '#2a4a3a', trim: '#8a6a2a', cape: '#1e3a30', eye: '#ffe9a6', wpn: ['spyglass', 'bow'] });
  SC.boar = (B) => backdrop(B, 'forest', { sky: ['#100e0a', '#3a3020', '#b88a4a'], gc: '#ffb060', go: .8, far: '#3a3020', mid: '#2a2314', near: '#120e08' })
    + E(30, 90, 22, 3, '#8a7a5a', 'opacity=".35"') + E(66, 91, 26, 3, '#8a7a5a', 'opacity=".3"')
    + [40, 52, 66, 78].map((x, i) => R(x, 76, 7, 15 - (i % 2), '#2e2418', 2) + R(x - .5, 89, 8, 3, '#0c0a06', 1)).join('')
    + P('M28,60Q30,44 56,42Q84,42 90,62Q92,78 80,80L36,80Q26,74 28,60Z', '#7a6048')
    + Array.from({ length: 10 }, (_, i) => pl([[38 + i * 5, 46 - Math.abs(i - 5) * .6], [40.5 + i * 5, 36 - (i % 2) * 3 - Math.abs(i - 5) * .4], [43 + i * 5, 46]], '#2a2016')).join('')
    + S('M90,58Q98,52 94,44', '#2e2418', 2.4)
    + P('M36,56Q24,48 12,58Q8,66 14,72Q22,76 34,72Z', '#5e4838') + E(12, 65, 5.4, 6.4, '#8a6a58') + C(10, 64, 1, '#1a1008') + C(14, 66, 1, '#1a1008')
    + P('M24,52L26,40L34,52Z', '#2e2418') + P('M30,62L36,60L36,66Z', '#2a1a10')
    + S('M16,72Q10,66 14,58', '#f4ecd4', 3) + S('M22,74Q18,76 14,72', '#f4ecd4', 2.4)
    + P('M24,58L30,59L25,61Z', '#ff3a2a') + glow(B, 27, 59, 6, '#ff3a2a', .5);
  SC.wyvern = (B) => backdrop(B, 'crag', { sky: ['#0c1a1a', '#3a5a50', '#d0b070'], gc: '#e8d890', go: .6, far: '#2a4038', mid: '#1a2c26', near: '#0c1612' })
    + sym(P('M10,52L46,8Q42,26 52,30Q40,32 38,46Q32,38 26,48Q22,40 12,56Z', '#2e6a46'), S('M10,52L46,8M12,52L38,46M12,52L26,48', '#143a26', 1.4), P('M10,52L46,8Q42,26 52,30', 'none', 'stroke="#8ad28a" stroke-width=".7" opacity=".6"'), S('M12,70Q22,82 14,92', '#3e7a4a', 2.4))
    + S('M50,76Q66,86 78,76Q90,66 86,54', '#3e7a4a', 5) + pl([[82, 54], [88, 46], [92, 56]], '#c8d890')
    + P('M42,52Q50,46 58,52L58,78Q50,86 42,78Z', '#3e7a4a') + P('M45,56L55,56L54,80L46,80Z', '#b8d890') + S('M45,62L55,62M45,68L55,68M45,74L55,74', '#7aa860', .8)
    + S('M44,78L40,90M56,78L60,90', '#3e7a4a', 3) + P('M36,90L38,97L41,91L43,96L43,88Z M64,90L62,97L59,91L57,96L57,88Z', '#e8e4c0')
    + P('M44,50Q42,38 46,30L54,30Q58,38 56,50Z', '#4a8a56')
    + P('M40,32Q50,18 60,32L56,44Q50,50 44,44Z', '#5a9a62') + P('M40,28L34,16L44,26ZM60,28L66,16L56,26Z', '#e8e4c0')
    + P('M43,34L48,36L43,38ZM57,34L52,36L57,38Z', '#ffe040') + glow(B, 45, 36, 5, '#ffe040', .6) + glow(B, 55, 36, 5, '#ffe040', .6)
    + P('M44,42L56,42L55,46Q50,48 45,46Z', '#2a0a0a') + pl([[45, 42], [46.4, 45], [47.6, 42]], '#fff') + pl([[52.4, 42], [53.6, 45], [55, 42]], '#fff') + C(50, 50, 1.2, '#b8ff4a', 'opacity=".9"');

  SC.sellsword = (B) => NB(B, { sky: ['#1a140c', '#5a4a30', '#e0b070'], gc: '#ffc880', go: .6 })
    + person(B, { x: 50, y: 93, s: 1.12, head: 'bare', hair: '#3a2414', body: '#6b5a40', trim: '#a08040', cape: '#4a2a22', tabard: '#8a3a2a', legs: '#2a2418', wpn: ['greatsword'], blade: '#d8dce4',
      extra: R(-5.4, -54, 6, 1.1, '#a8423a', 0, 'transform="rotate(-24 -2 -54)"') + P('M-6,-50L6,-50L7,-47L-7,-47Z', '#7a2a24', 'opacity="0"') })
    + C(80, 74, 3, '#d0aa68') + C(80, 74, 1.6, '#f0d890') + C(86, 80, 2.2, '#d0aa68') + C(20, 78, 2, '#d0aa68');
  SC.hedge_witch = (B) => backdrop(B, 'forest', { sky: ['#0c1410', '#2a3a28', '#a8b870'], gc: '#e0f0a0', go: .5, far: '#1e2c1e', mid: '#14201a', near: '#0a140e', moon: [24, 22, 7, '#e8f0c8'] })
    + glow(B, 50, 70, 30, '#9aff7a', .3)
    + person(B, { x: 50, y: 93, s: 1.1, head: 'hat', long: true, hair: '#6a3a22', hood: '#4a5a2a', body: '#5a4a2a', trim: '#b0a050', cape: '#3a3a22', tabard: '#7a8a3a', wpn: ['orb'], orb: '#9aff7a',
      extra: S('M-10,-44L-14,-32M-6,-44L-9,-30M-14,-44L-19,-34', '#6a8a3a', 1.2) + [[-14, -32], [-9, -30], [-19, -34]].map((p) => C(p[0], p[1], 1.8, '#a85a8a')).join('') })
    + [[30, 56, 1.8], [72, 50, 2.2], [20, 70, 1.4], [78, 70, 1.6]].map((p) => SP(p[0], p[1], p[2] * 1.6, '#c8ffb0', .9)).join('');
  SC.bard = (B) => NB(B, { sky: ['#1a0e1c', '#5a3050', '#f0a860'], gc: '#ffb870', go: .75 })
    + glow(B, 20, 86, 18, '#ff9a3a', .6) + flame(B, 20, 94, 5, 10) + S('M12,96L28,96M14,94L26,98M26,94L14,98', '#3a2410', 2)
    + person(B, { x: 52, y: 93, s: 1.12, head: 'cap', hood: '#3a6a5a', feather: '#e8bd5a', body: '#a8402a', trim: '#e8bd5a', tabard: '#e8c070', cape: '#4a2a4a', wpn: ['lute'] })
    + note(24, 40) + note(78, 34, '#ffe0a0') + note(86, 58) + note(16, 58, '#ffe0a0');
  SC.nameless = (B) => backdrop(B, 'crag', { sky: ['#06070c', '#1a1e2c', '#4a5266'], gc: '#9ab0d8', go: .4, far: '#222838', mid: '#141824', near: '#080a10', stars: 24 })
    + person(B, { x: 50, y: 93, s: 1.14, head: 'greathelm', metal: '#4a4f5c', body: '#343844', trim: '#8a92a6', cape: '#1c1f28', legs: '#23262e', collar: '#8a92a6', wpn: ['greatsword'], blade: '#aab6cc', hilt: '#8a92a6',
      extra: R(-3.6, -63, 7.2, 1.3, '#bfe6ff') + glow(B, 0, -62.4, 8, '#8fd0ff', .7) })
    + S('M30,96Q34,84 28,76M70,96Q66,86 72,78', '#8a92a6', .8, 'opacity=".35"');

  // ---- The Gilded Court
  SC.champion = (B) => hall(B)
    + person(B, { x: 50, y: 93, s: 1.14, head: 'greathelm', plume: '#8a2342', metal: '#d6d2dc', body: '#a8a4b8', trim: '#f0cd7a', tabard: '#8a2342', cape: '#4e1126', wpn: ['greatsword', 'shield'], shield: '#8a2342', blade: '#f2f4fa' });
  SC.duchess = (B) => hall(B, { hx: 50 })
    + person(B, { x: 50, y: 93, s: 1.12, head: 'bare', long: true, hair: '#1a0a12', body: '#5a1230', trim: '#f0cd7a', cape: '#8a2342', tabard: '#2a0a18', collar: '#f0cd7a', wpn: ['goblet'], orb: '#a01030',
      back: [-9, -5, 0, 5, 9].map((x) => pl([[x * .5 - 2.4, -44], [x * 2.1, -62 + Math.abs(x) * .9], [x * .5 + 2.4, -44]], '#f0cd7a', 'opacity=".85"')).join(''),
      extra: P('M-5.5,-57Q-3,-66 0,-58Q3,-66 5.5,-57Z', '#f0cd7a') })
    + dove(76, 36, 1) + glow(B, 50, 28, 8, '#ffe0a0', .4);
  SC.chancellor = (B) => hall(B)
    + person(B, { x: 50, y: 93, s: 1.14, head: 'hood', hood: '#1a0a14', mask: '#e8c870', body: '#1a0a14', trim: '#f0cd7a', cape: '#3a0e22', tabard: '#8a2342', eye: '#ffe9a6', wpn: ['staff'], top: C(15.8, -77, 4.6, 'none', 'stroke="#f0cd7a" stroke-width="1.6"') + C(15.8, -77, 1.6, '#b0202a') })
    + glow(B, 60, 24, 14, '#f0cd7a', .35);
  SC.almoner = (B) => hall(B, { hall: ['#2a1a1c', '#6a3a34'] })
    + glow(B, 50, 50, 36, '#fff0b0', .4)
    + person(B, { x: 50, y: 93, s: 1.12, head: 'hood', hood: '#efe8d8', body: '#e8e0cc', trim: '#f0cd7a', cape: '#c8b890', tabard: '#f0cd7a', eye: '#d89a3a', wpn: ['orb'], orb: '#fff0b0' })
    + dove(24, 36, 1.2) + dove(80, 30, 1) + dove(72, 56, .8);
  SC.courtier = (B) => hall(B)
    + person(B, { x: 50, y: 93, s: 1.12, head: 'bare', hair: '#d8c070', mask: '#efe5c8', feather: '#f0cd7a', body: '#8a2342', trim: '#f0cd7a', tabard: '#f0cd7a', cape: '#4e1126', wpn: ['goblet'] })
    + glow(B, 82, 30, 9, '#ffb45a', .6) + C(82, 30, 1.4, '#fff0b0');
  SC.envoy = (B) => hall(B, { hall: ['#1a0e24', '#3a1a44'] })
    + person(B, { x: 48, y: 93, s: 1.1, head: 'hood', hood: '#3a1a44', mask: '#d6d2dc', body: '#4a2a5a', trim: '#f0cd7a', cape: '#1e0e28', eye: '#ffe9a6', wpn: ['scroll'] })
    + S('M20,40Q30,36 38,42M16,52Q28,50 36,56', '#f0cd7a', 1, 'opacity=".5"');
  SC.informant = (B) => backdrop(B, 'keep', { stars: 20, sky: ['#080610', '#241430', '#4a2a44'], gc: '#c86a8a', go: .4, cx: 60, cs: .9, far: '#1e1028', mid: '#140a1c' })
    + person(B, { x: 46, y: 94, s: 1.06, head: 'hood', hood: '#1d1218', body: '#241824', trim: '#8a6a2a', cape: '#120a10', eye: '#ffdc7a', wpn: ['lantern'] })
    + [[72, 78, 2], [80, 84, 1.6]].map((c) => C(c[0], c[1], c[2], '#f0cd7a')).join('') + S('M76,70Q82,64 90,66', '#f0cd7a', 1, 'opacity=".5"');
  SC.poisoner = (B) => hall(B)
    + person(B, { x: 50, y: 93, s: 1.12, head: 'cap', hood: '#efe5d0', body: '#e8e0cc', trim: '#8a2342', tabard: '#8a2342', cape: null, wpn: ['goblet'], orb: '#5aff6a' })
    + glow(B, 66, 56, 8, '#5aff6a', .5) + S('M66,58Q64,66 66,72', '#5aff6a', 1.2) + C(66, 74, 1.2, '#5aff6a');
  SC.halberdier = (B) => hall(B, { hall: ['#241418', '#4a2a24'] })
    + person(B, { x: 50, y: 93, s: 1.12, head: 'kettle', metal: '#f0cd7a', body: '#d6d2dc', trim: '#f0cd7a', tabard: '#8a2342', cape: '#4e1126', wpn: ['halberd'], blade: '#e8dcb0' });
  SC.crossbow = (B) => hall(B)
    + person(B, { x: 46, y: 93, s: 1.12, head: 'cap', hood: '#8a2342', feather: '#f0cd7a', body: '#7a1f3a', trim: '#f0cd7a', tabard: '#d6d2dc', cape: '#2e0e1c', wpn: ['crossbow'] })
    + S('M66,52L92,52', '#d8c8a0', .9, 'opacity=".5" stroke-dasharray="2 2"');
  SC.culverin = (B) => hall(B, { hall: ['#241418', '#4a2a24'] })
    + wheel(34, 82, 10) + wheel(68, 82, 10) + R(24, 70, 52, 7, '#5a3a1c', 1.5)
    + G(T(48, 66, 1, -20), R(-8, -9, 44, 14, B.lg([[0, '#fff0b0'], [.5, '#e0a62c'], [1, '#7a4a0c']], 0, 0, 0, 1), 5), R(-12, -7, 6, 10, '#c8841a', 2), R(8, -10, 3, 16, '#7a4a0c'), R(22, -10, 3, 16, '#7a4a0c'), C(36, -2, 6, '#2a1a0a'), C(-12, 6, 2.4, '#7a4a0c'))
    + glow(B, 82, 38, 14, '#ffd870', .8) + SP(82, 38, 9, '#fff6c0') + C(84, 42, 3, '#e07a2a') + [[90, 28], [74, 24], [92, 48]].map((p) => C(p[0], p[1], 3, '#5a4a4a', 'opacity=".6"')).join('');
  SC.duelist = (B) => hall(B, { hall: ['#1a1018', '#3a2030'] })
    + person(B, { x: 46, y: 93, s: 1.12, head: 'bare', hair: '#e8e0d0', mask: '#d6d2dc', body: '#efe8e0', trim: '#8a2342', tabard: '#8a2342', cape: '#3a0e22', legs: '#1a0e18', wpn: ['rapier'] })
    + S('M66,48L84,42', '#fff', .8, 'opacity=".5"') + SP(84, 40, 4, '#fff', .9);
  SC.physician = (B) => hall(B, { hall: ['#0e1a14', '#26382e'] })
    + person(B, { x: 50, y: 93, s: 1.12, head: 'beak', hood: '#16101a', body: '#1a1218', trim: '#f0cd7a', cape: '#2a1a24', tabard: '#2a1a24', eye: '#9aff9a', wpn: ['orb'], orb: '#7aff9a' })
    + mist(B, 80, '#9aff9a', .18, 6) + [[26, 60, 3], [74, 40, 2.4], [80, 70, 2]].map((p) => P(`M${p[0] - .8},${p[1] - p[2]}h1.6v${p[2] - .8}h${p[2] - .8}v1.6h-${p[2] - .8}v${p[2] - .8}h-1.6v-${p[2] - .8}h-${p[2] - .8}v-1.6h${p[2] - .8}Z`, '#b8ffc4', 'opacity=".9"')).join('');
  SC.herald = (B) => hall(B, { hall: ['#24101a', '#5a2a34'] })
    + [[78, 40, 8], [86, 46, 11], [94, 52, 14]].map((a, i) => S(`M${a[0]},${a[1] - 6}Q${a[0] + 4},${a[1]} ${a[0]},${a[1] + 6}`, '#f0cd7a', 1.6 - i * .3, `opacity="${.9 - i * .2}"`)).join('')
    + person(B, { x: 44, y: 93, s: 1.1, head: 'cap', hood: '#f0cd7a', feather: '#8a2342', body: '#c8a050', trim: '#8a2342', tabard: '#8a2342', cape: '#4e1126', wpn: ['trumpet'], extra: pl([[-6, -42], [6, -42], [0, -22]], '#f0cd7a') });
  SC.jester = (B) => hall(B, { hall: ['#1a1230', '#3a2a5a'] })
    + person(B, { x: 50, y: 93, s: 1.12, head: 'jester', hood: '#8a2342', body: '#2a2a7a', trim: '#f0cd7a', tabard: '#c8a02a', cape: null, legs: '#8a2342', wpn: [],
      extra: R(-12, -46, 12, 32, '#8a2342', 0, 'opacity=".9"') + R(0, -46, 12, 32, '#c8a02a', 0, 'opacity="0"') + P('M-9.5,-45Q0,-49.5 0,-45L0,-14L-12,-14Z', '#8a2342') + S('M8,-42L22,-60M-8,-42L-22,-60', '#2a2a7a', 5) + C(22, -60, 2.4, '#d9b290') + C(-22, -60, 2.4, '#d9b290') })
    + [[28, 24, '#e04a4a'], [50, 14, '#4ac8e0'], [72, 24, '#f0cd7a']].map((b) => glow(B, b[0], b[1], 7, b[2], .4) + C(b[0], b[1], 4, b[2]) + C(b[0] - 1.2, b[1] - 1.2, 1.2, '#fff', 'opacity=".7"')).join('');
  SC.mortar = (B) => hall(B, { hall: ['#241418', '#4a2a24'] })
    + R(28, 78, 44, 8, '#5a3a1c', 2) + R(34, 70, 32, 9, '#3a2410', 2)
    + G(T(50, 70, 1, 14), P('M-14,0L-10,-26L10,-26L14,0Z', B.lg([[0, '#fff0b0'], [.5, '#e0a62c'], [1, '#7a4a0c']], 0, 0, 1, 0)), R(-11, -30, 22, 5, '#f0cd7a', 2), E(0, -30, 9, 2.2, '#1a0e04'), R(-14, -8, 28, 3, '#7a4a0c'))
    + glow(B, 64, 28, 16, '#ffd870', .7) + C(66, 20, 6, '#6a5a60') + flame(B, 66, 16, 5, 12) + embers(5, 8, 56, 8, 24, 36)
    + [[18, 90, 5], [28, 92, 5]].map((c) => C(c[0], c[1], c[2], '#4a4048') + C(c[0] - 1.4, c[1] - 1.4, 1.6, '#8a8088', 'opacity=".6"')).join('');
  SC.falconer = (B) => backdrop(B, 'crag', { sky: ['#1a1428', '#6a4a60', '#f0b070'], gc: '#ffc890', go: .75, far: '#4a3248', mid: '#2e2030', near: '#16101a' })
    + person(B, { x: 40, y: 93, s: 1.12, head: 'cap', hood: '#5a3a28', feather: '#8a2342', body: '#7a3a30', trim: '#f0cd7a', tabard: '#d6d2dc', cape: '#3a1a22', wpn: ['raised'], blade: '#5a3a28', hilt: '#5a3a28',
      extra: P('M13,-44Q24,-52 30,-48L30,-43Q22,-44 15,-38Z', '#6a4a30') })
    + G(T(70, 40, 1.3), wing(2, 2, 1, [55, 75, 95, 115], 18, 3.6, '#6a5238', '#8a6a48'), wing(-2, 2, -1, [55, 75, 95, 115], 18, 3.6, '#6a5238', '#8a6a48'), E(0, 5, 3.4, 6.5, '#a8845a'), E(0, 7, 2, 4, '#efe5d0'), C(0, -3, 3, '#6a5238'), P('M-1,-3L1,-3L0,0Z', '#e8bd5a'), C(-1.2, -3.4, .6, '#fff'), P('M-1.5,10L0,19L1.5,10Z', '#6a5238'));
  SC.sentinel = (B) => backdrop(B, 'keep', { sky: ['#14081a', '#4a2a44', '#e0905a'], gc: '#ffb070', go: .6, cx: 54, cs: .7, far: '#3a1c34', mid: '#26122a' })
    + person(B, { x: 50, y: 88, s: 1.12, head: 'greathelm', plume: '#8a2342', metal: '#d6d2dc', body: '#b8b4c4', trim: '#f0cd7a', tabard: '#8a2342', cape: '#2e0e1c', wpn: ['spear', 'shield'], shield: '#4e1126', blade: '#e8e4f0' })
    + R(0, 82, 100, 20, '#2a1620') + [0, 26, 52, 78].map((x) => R(x + 2, 74, 18, 10, '#2a1620') + R(x + 2, 74, 18, 1.4, '#4a2c3a')).join('') + R(0, 91, 100, 1, '#4a2c3a');
  SC.bravo = (B) => hall(B, { hall: ['#1a1010', '#3a2420'] })
    + person(B, { x: 50, y: 93, s: 1.14, head: 'bare', hair: '#2a1a10', body: '#5a4034', trim: '#8a6a40', tabard: '#8a2342', cape: null, legs: '#2a1e18', wpn: ['club'],
      extra: P('M-6,-55L6,-55L7,-52L-7,-52Z', '#8a2342') + S('M-2,-54L2,-51', '#a8423a', 1) + R(-14, -46, 5, 5, '#5a4034', 2) + R(9, -46, 5, 5, '#5a4034', 2) });
  SC.chambermaid = (B) => hall(B, { hall: ['#1a1018', '#3a2030'] })
    + person(B, { x: 46, y: 93, s: 1.08, head: 'cap', hood: '#f0e8d8', body: '#3a1a2a', trim: '#f0cd7a', tabard: '#f0e8d8', cape: '#2a0e1c', wpn: ['lantern'],
      extra: S('M4,-54L3,-45', '#d9b290', 1.2) })
    + S('M62,44Q70,40 78,44M64,52Q72,50 82,53M62,60Q70,60 78,62', '#f0cd7a', 1, 'opacity=".6"') + glow(B, 80, 30, 9, '#ffb45a', .5);

  // ---------------------------------------------------------------- bespoke scenes: unlockable cards
  // Cards earned by winning games (Cards.UNLOCKS), drawn in the style of their house.
  const plus = (x, y, r, c, o = .9) => P(`M${x - .8},${y - r}h1.6v${r - .8}h${r - .8}v1.6h-${r - .8}v${r - .8}h-1.6v-${r - .8}h-${r - .8}v-1.6h${r - .8}Z`, c, `opacity="${o}"`);
  const mush = (x, y, s, cap, dots = '#fff') => G(T(x, y, s), R(-1.6, -7, 3.2, 7, '#e8dcc0', 1), P('M-7,-6Q-7,-15 0,-15Q7,-15 7,-6Q0,-4 -7,-6Z', cap), C(-2.6, -10, 1, dots, 'opacity=".9"'), C(2.4, -11.4, .8, dots, 'opacity=".9"'), C(.4, -8, .7, dots, 'opacity=".9"'));
  const waves = (x, y, rs, c, o = .5) => rs.map((r, i) => S(`M${x + r},${y - r * .6}Q${x + r * 1.3},${y} ${x + r},${y + r * .6}`, c, 1.3 - i * .25, `opacity="${n1(o - i * .12)}"`) + S(`M${x - r},${y - r * .6}Q${x - r * 1.3},${y} ${x - r},${y + r * .6}`, c, 1.3 - i * .25, `opacity="${n1(o - i * .12)}"`)).join('');
  const fireball = (B, x, y, s) => glow(B, x, y, 9 * s, '#ff8a2a', .7) + S(`M${x - 3 * s},${y - 2 * s}Q${x - 9 * s},${y - 10 * s} ${x - 16 * s},${y - 12 * s}`, '#ffb060', 1, 'opacity=".5" stroke-dasharray="1.4 2.2"') + C(x, y, 3.4 * s, '#6a6068') + C(x - 1 * s, y - 1 * s, 1.2 * s, '#8a828a') + flame(B, x - 1.6 * s, y - 1 * s, 2.6 * s, 7 * s);

  // The Marches
  SC.drummer = (B) => backdrop(B, 'field', { sky: ['#162744', '#4a6ea0', '#f0c080'], gc: '#ffe2a0', go: .75 })
    + waves(42, 62, [20, 28, 36], '#fff', .5) + note(80, 36) + note(14, 46) + note(86, 62, '#fff0b0')
    + person(B, { x: 42, y: 94, s: 1.1, head: 'cap', hood: '#2c5aa8', feather: '#e8bd5a', body: '#4b79c4', trim: '#e8bd5a', tabard: '#dfe9ff', cape: '#1d3f78', wpn: [],
      extra: S('M-9,-40L-14,-33', '#4b79c4', 4.4) + C(-14.4, -32.4, 2.2, '#d9b290')
        + R(-12, -36, 24, 15, '#8a2c2c', 2) + R(-12, -36, 24, 2.6, '#e8bd5a') + R(-12, -23.6, 24, 2.6, '#e8bd5a') + E(0, -36, 12, 3.4, '#efe3c2') + E(0, -36, 9.6, 2.4, '#d8c9a0')
        + S('M-12,-34L-7,-23M-7,-34L-2,-23M-2,-34L3,-23M3,-34L8,-23M8,-34L12,-24', '#d6c08a', .9, 'opacity=".8"')
        + S('M-14,-33L-25,-50', '#d8b070', 1.6) + C(-25.6, -51, 1.9, '#f0e0b0')
        + S('M15,-31L25,-47', '#d8b070', 1.6) + C(25.6, -48, 1.9, '#f0e0b0') });

  SC.vanguard = (B) => backdrop(B, 'keep', { cx: 62, sky: ['#14284a', '#3b6a9c', '#e9b76a'] })
    + person(B, { x: 80, y: 90, s: .88, head: 'kettle', body: '#35558c', trim: '#a8884a', tabard: '#c8d6f0', cape: null, wpn: ['spear'], blade: '#b8c4d6', legs: '#1d2a46' })
    + person(B, { x: 18, y: 90, s: .88, flip: true, head: 'kettle', body: '#35558c', trim: '#a8884a', tabard: '#c8d6f0', cape: null, wpn: ['spear'], blade: '#b8c4d6', legs: '#1d2a46' })
    + person(B, { x: 48, y: 95, s: 1.2, head: 'greathelm', plume: '#2f8cf0', body: '#4b79c4', trim: '#e8bd5a', tabard: '#dfe9ff', cape: '#1d3f78', legs: '#1d2a46', wpn: ['bigshield', 'sword'], shield: '#2c6fd0', blade: '#e6edf8',
      emblem: C(-4.4, 4, 6.2, 'none', 'stroke="#e8bd5a" stroke-width="2.4"') + C(4.4, 4, 6.2, 'none', 'stroke="#e8bd5a" stroke-width="2.4"') + SP(0, -9, 5, '#e8bd5a') });

  SC.surgeon = (B) => backdrop(B, 'field', { sky: ['#0c1428', '#2a3a5a', '#c0805a'], gc: '#ffb070', go: .5, far: '#1e2a40', mid: '#141c30', near: '#0a1020' })
    + P('M2,90L24,54L46,90Z', '#cfc3a2') + P('M24,54L46,90L30,90Z', '#b0a380') + P('M17,90L24,70L31,90Z', '#241a12') + glow(B, 24, 84, 9, '#ffb45a', .7)
    + R(23.4, 44, 1.2, 11, '#5a4a30') + P('M24.6,45L34,48L24.6,51Z', '#c4352c') + P('M16,76L19,76L19,79L22,79L22,82L19,82L19,85L16,85L16,82L13,82L13,79L16,79Z', '#c4352c', 'opacity=".85"')
    + person(B, { x: 64, y: 93, s: 1.12, head: 'cap', hood: '#efe8d6', body: '#4a4a56', trim: '#8a6a2a', tabard: '#efe8d6', cape: null, wpn: ['orb'], orb: '#9fffb0',
      extra: S('M8,-46L-10,-26', '#4a3220', 1.6) + P('M-15,-30L-5,-30L-5,-17L-15,-17Z', '#6a4a2a') + R(-15, -30, 10, 3, '#4a3220') + P('M-11.6,-26L-8.4,-26L-8.4,-23.4L-5.8,-23.4L-5.8,-20.6L-8.4,-20.6L-8.4,-18L-11.6,-18L-11.6,-20.6L-14.2,-20.6L-14.2,-23.4L-11.6,-23.4Z', '#c4352c', 'transform="translate(1.6 -.4) scale(.82)"') })
    + plus(84, 52, 3, '#b8ffc4') + plus(76, 66, 2.2, '#b8ffc4') + plus(88, 70, 2.4, '#b8ffc4') + plus(54, 36, 2, '#b8ffc4', .7)
    + E(84, 91, 12, 2.6, '#9fffb0', 'opacity=".25"');

  SC.trebuchet = (B) => backdrop(B, 'keep', { cx: 4, cs: .7, sky: ['#2a1a30', '#7a4a5a', '#f0a860'], gc: '#ffc070', go: .8 })
    + R(12, 84, 76, 6, '#5a3a1c', 2) + R(12, 84, 76, 1.6, '#8a6030', 1)
    + S('M26,86L48,43M70,86L48,43', '#4a2e16', 5.5) + S('M26,86L48,43M70,86L48,43', '#7a5028', 1.3, 'opacity=".7"') + S('M32,72L64,72M38,60L58,60', '#3a2410', 2.4)
    + R(47.4, 26, 1.2, 18, '#4a2e16') + P('M48.6,27L61,30.5L48.6,34Z', '#2c5aa8') + C(54, 30.5, 1.6, '#e8bd5a')
    + S('M28,58L90,12', '#6b4524', 5.2) + S('M28,58L90,12', '#a67a40', 1.3, 'opacity=".7"')
    + S('M28,58L21,64M28,58L35,64', '#e8dcc0', .9) + R(19, 63, 18, 15, '#3a2a1c', 2) + R(19, 66, 18, 2, '#8a6030') + R(19, 73, 18, 2, '#8a6030') + R(26, 63, 4, 15, '#2a1c10', 0, 'opacity=".5"')
    + C(48, 43, 2.8, '#c89a3a') + C(48, 43, 1, '#4a2e16')
    + S('M90,12L95,24', '#e8dcc0', .9) + glow(B, 95, 28, 11, '#ff8a2a', .6) + C(95.4, 28, 4.4, '#6a6068') + C(94, 26.6, 1.6, '#8a828a') + flame(B, 95, 24.6, 3.2, 9)
    + wheel(24, 88, 5.4) + wheel(74, 88, 5.4)
    + person(B, { x: 86, y: 92, s: .5, head: 'helm', body: '#4b79c4', trim: '#e8bd5a', tabard: '#dfe9ff', cape: null, wpn: [] })
    + C(10, 90, 3.4, '#6a6068') + C(15, 92, 2.8, '#7a727a') + C(5, 92, 2.6, '#5a525a');

  SC.isolde = (B) => backdrop(B, 'keep', { cx: 66, cs: .85, sky: ['#1a2448', '#9a5a5a', '#ffd890'], gc: '#ffcf80', go: .85, gy: 58 })
    + fireball(B, 16, 28, 1.1) + fireball(B, 30, 12, .8) + fireball(B, 86, 20, .9)
    + R(66, 84, 26, 3, '#0b1220') + S('M78,84L88,64', '#0b1220', 2.6) + C(89, 62, 3, '#0b1220') + C(72, 87, 3.4, '#0b1220') + C(86, 87, 3.4, '#0b1220')
    + person(B, { x: 46, y: 94, s: 1.14, head: 'bare', long: true, hair: '#e0c080', body: '#8aa0c4', trim: '#e8bd5a', cape: '#2c5aa8', tabard: '#e8bd5a', legs: '#2a3550', wpn: ['raised'], blade: '#eef4ff',
      extra: P('M-5.8,-55Q0,-59.4 5.8,-55L5.8,-56.6Q0,-61 -5.8,-56.6Z', '#e8bd5a') + C(0, -59.6, 1.2, '#ff6a4a') + P('M-6,-44L6,-44L5,-30L-5,-30Z', '#c8d6ea', 'opacity=".55"') + S('M-9,-45L-7,-20', '#e8bd5a', .8, 'opacity=".7"') })
    + glow(B, 64, 24, 9, '#fff6c0', .6);

  // The Wilds
  const wolf = (x, y, s, c, rim, flip) => G(T(x, y, s), (flip ? FL : (...k) => k.join(''))(
    S('M19,-19Q33,-23 35,-8', c, 3.8) + E(4, -17, 15, 7.5, c)
    + R(-8, -15, 3.4, 15, c, 1.4) + R(-2, -15, 3.4, 15, c, 1.4) + R(11, -15, 3.6, 15, c, 1.4) + R(16, -14, 3.4, 14, c, 1.4)
    + P('M-8,-24L-15,-29L-24,-40L-12,-43L-5,-30Z', c) + C(-18, -42, 6, c)
    + P('M-14,-47L-31,-56L-30,-52.6L-20,-39Z', c) + P('M-20,-36L-28,-49L-25.6,-50L-17,-40Z', c)
    + pl([[-15, -47], [-14.6, -54.5], [-10, -46]], c) + pl([[-19.5, -48], [-21, -54.6], [-14.6, -47]], c)
    + S('M-8,-24Q4,-26 18,-22', rim, .8, 'opacity=".55"') + S('M-14,-47Q-22,-51 -31,-56', rim, .7, 'opacity=".55"')));
  SC.howler = (B) => backdrop(B, 'field', { sky: ['#05081a', '#1c2858', '#5a70b0'], gc: '#cfe0ff', go: .6, gy: 50, far: '#1a2244', mid: '#0e1530', near: '#05080f', stars: 36, moon: [30, 26, 15, '#f0f0dc', '#cfe0ff'] })
    + [8, 14, 20].map((r, i) => S(`M${22 - r},${20 - r * .55}Q${17 - r * 1.5},24 ${22 - r},${28 + r * .55}`, '#cfe0ff', 1.2, `opacity="${n1(.5 - i * .12)}"`)).join('')
    + wolf(88, 74, .36, '#0e1426', '#4a5a8a', true) + wolf(10, 78, .32, '#0e1426', '#4a5a8a')
    + P('M34,100L44,78Q62,68 82,78L98,100Z', '#090c18')
    + wolf(62, 74, .95, '#03040a', '#a8c0f0')
    + [[78, 56], [20, 62], [92, 40]].map((p) => SP(p[0], p[1], 2, '#cfe0ff', .6)).join('');

  const ghoulFace = (B, skin) => E(0, 0, 12, 12, skin) + P('M-11,-4L-22,-14L-7,-9ZM11,-4L22,-14L7,-9Z', skin)
    + E(-4, -2, 3.2, 2.2, '#ffe46a') + E(4, -2, 3.2, 2.2, '#ffe46a') + glow(B, -4, -2, 7, '#ffe46a', .5) + glow(B, 4, -2, 7, '#ffe46a', .5) + C(-4, -2, 1, '#210') + C(4, -2, 1, '#210')
    + P('M-8,6Q0,16 8,6L6,9L4,7.4L0,11L-4,7.4L-6,9Z', '#1c0e0c');
  const ghoulBust = (B, x, y, s, skin, dark) => G(T(x, y, s), P('M-17,24Q-17,8 0,6Q17,8 17,24Z', dark), ghoulFace(B, skin));
  SC.ghoul_alpha = (B) => backdrop(B, 'swamp', { sky: ['#0a120e', '#243a2a', '#7a9a64'], gc: '#c8ffa0', go: .45, moon: [76, 24, 10, '#dff0c0'], far: '#1c2a20', mid: '#121e16' })
    + ghoulBust(B, 15, 72, .8, '#6a7a58', '#3a4630') + ghoulBust(B, 85, 74, .76, '#6a7a58', '#3a4630')
    + S('M6,92Q10,84 16,86M94,94Q90,84 84,86', '#6e7c5c', 4) + P('M4,92L6,98L8,93L11,98L11,91Z', '#d6dcc0')
    + P('M20,98Q16,72 34,62Q50,55 66,62Q84,72 80,98Z', '#4a5640') + P('M34,62Q50,55 66,62L62,70Q50,64 38,70Z', '#5d6b4e', 'opacity=".7"')
    + S('M30,66Q12,78 14,95', '#5d6b4e', 8) + S('M70,66Q88,78 86,95', '#5d6b4e', 8)
    + P('M9,95L12,99L14,95L17,99L18,93Z M91,95L88,99L86,95L83,99L82,93Z', '#d6dcc0')
    + C(41, 70, 2.4, '#d6dcc0') + C(50, 74, 3.4, '#d6dcc0') + C(59, 70, 2.4, '#d6dcc0') + R(49, 75.4, 2, 1.4, '#3a4630') + S('M42,68Q50,78 58,68', '#8a7a5a', .9)
    + G(T(50, 42, 1.3), ghoulFace(B, '#7e8c6a') + S('M-6,-11L-1,-4', '#3a4630', 1))
    + R(37, 26.6, 26, 4, '#b8bea0', 1) + [[38, 28, 41, 15, 44.4, 28], [45, 28, 50, 10, 55, 28], [55.6, 28, 59, 15, 62, 28]].map((t) => pl([[t[0], t[1]], [t[2], t[3]], [t[4], t[5]]], '#e0e4cc')).join('');

  SC.spore_seer = (B) => backdrop(B, 'forest', { sky: ['#0a0f1a', '#2a2a4a', '#6a8a6a'], gc: '#c6ff6a', go: .5, far: '#1e2a3a', mid: '#141e2a', near: '#0a121a' })
    + glow(B, 84, 78, 14, '#c6ff6a', .35) + glow(B, 14, 84, 12, '#c6ff6a', .3)
    + mush(84, 90, 1.9, '#7a4ab0') + mush(72, 95, 1.1, '#b03a5a') + mush(14, 90, 1.6, '#b03a5a') + mush(27, 95, 1, '#e08a3a') + mush(8, 96, .9, '#7a4ab0')
    + spores(7, 16, '#c6ff6a')
    + person(B, { x: 46, y: 93, s: 1.1, head: 'hood', body: '#3d3060', hood: '#2e2450', trim: '#9be03d', cape: '#1e1838', eye: '#c6ff6a', wpn: ['stafftop'], orb: '#c6ff6a',
      extra: P('M-13,-59Q-12,-73 0,-75Q12,-73 13,-59Q0,-55 -13,-59Z', '#b03a5a') + C(-6, -66, 1.8, '#fff', 'opacity=".9"') + C(3, -70, 1.4, '#fff', 'opacity=".9"') + C(7, -63, 1.6, '#fff', 'opacity=".9"')
        + C(-10, -22, 3.2, '#8a6a2a') + C(-10, -22, 1.4, '#c6ff6a', 'opacity=".8"') })
    + plus(74, 48, 3, '#b8ffc4') + plus(82, 64, 2.2, '#b8ffc4') + plus(22, 50, 2.4, '#b8ffc4') + plus(64, 24, 2, '#b8ffc4', .7);

  SC.troll = (B) => backdrop(B, 'cave', { sky: ['#0e0a10', '#2a1a24', '#6a3a2a'], gc: '#ff8a3a', go: .55, gy: 70 })
    + flame(B, 12, 98, 7, 20) + flame(B, 90, 98, 6, 16) + embers(5, 10, 8, 40, 84, 50)
    + P('M14,98Q8,66 30,58L70,58Q92,66 86,98Z', '#5f6f50') + E(50, 82, 17, 15, '#7a8a64') + P('M30,90L70,90L74,98L26,98Z', '#5a3e2a')
    + S('M22,66Q6,52 24,32', '#5f6f50', 10) + S('M78,66Q94,52 76,32', '#5f6f50', 10)
    + P('M34,40L28,26L40,18L56,14L72,22L70,38L54,42Z', '#7c7870') + P('M40,18L56,14L52,26L42,28Z', '#9a968c') + P('M54,42L70,38L72,22L62,30Z', '#5a564e') + S('M46,30L52,36L48,40M60,22L62,30', '#3a3630', 1)
    + C(26, 32, 6, '#6a7a5a') + C(74, 32, 6, '#6a7a5a')
    + P('M38,52Q38,44 50,44Q62,44 62,52L60,60Q50,66 40,60Z', '#6f8060') + P('M42,50L48,52L42,53ZM58,50L52,52L58,53Z', '#1a1208') + P('M39,47L48,50L40,50ZM61,47L52,50L60,50Z', '#3a4a30')
    + C(45.4, 52, 1.2, '#ffcf3a') + C(54.6, 52, 1.2, '#ffcf3a') + glow(B, 45.4, 52, 4, '#ffcf3a', .5) + glow(B, 54.6, 52, 4, '#ffcf3a', .5)
    + P('M42,58Q50,62 58,58L58,61Q50,64 42,61Z', '#2a1a10') + pl([[43, 60], [44.6, 54], [46.2, 60.4]], '#efe8d0') + pl([[53.8, 60.4], [55.4, 54], [57, 60]], '#efe8d0')
    + C(40, 56, .9, '#4a5a3a') + C(60, 55, .8, '#4a5a3a') + P('M36,48L33,44L40,46ZM64,48L67,44L60,46Z', '#6f8060');

  SC.wyrm = (B) => backdrop(B, 'crag', { sky: ['#0e0808', '#3a2420', '#b0603a'], gc: '#ff6a2a', go: .7, far: '#3a2824', mid: '#241816', near: '#100a0a', gy: 60 })
    + sym(P('M12,60L46,4Q43,24 50,28Q40,32 36,46Q30,38 24,50Q18,40 12,62Z', '#3a2830'), S('M12,60L46,4M12,60L36,46M12,60L24,50', '#1a1014', 1.6), S('M16,56L44,10M16,58L34,44', '#ff7a2a', .6, 'opacity=".7"'), P('M12,60L46,4Q43,24 50,28', 'none', 'stroke="#c8a89a" stroke-width=".7" opacity=".5"'))
    + embers(11, 26, 4, 4, 92, 80, '#c8c0b8')
    + P('M38,96L36,62Q38,44 50,40Q62,44 64,62L62,96Z', '#4a3a40') + S('M42,58Q50,64 58,58M41,66Q50,72 59,66M40,74Q50,80 60,74M39,82Q50,88 61,82', '#c89a6a', 1.4, 'opacity=".75"')
    + pl([[47, 58], [50, 50], [53, 58]], '#2a1c20') + S('M44,62L46,74L42,86M58,62L55,74L59,86', '#ff7a2a', .9, 'opacity=".8"')
    + S('M38,20Q24,14 20,0', '#d8cfc0', 3.8) + S('M62,20Q76,14 80,0', '#d8cfc0', 3.8) + S('M36,28Q28,26 24,18M64,28Q72,26 76,18', '#d8cfc0', 2.2)
    + P('M34,34Q34,18 50,14Q66,18 66,34L60,46Q50,52 40,46Z', '#4a3a40') + P('M36,26Q50,22 64,26L62,30Q50,26 38,30Z', '#2a1c20')
    + P('M37,32L46,34L38,36ZM63,32L54,34L62,36Z', '#ffa02e') + glow(B, 42, 34, 6, '#ff8a2a', .8) + glow(B, 58, 34, 6, '#ff8a2a', .8)
    + P('M40,43Q50,58 60,43Q50,47 40,43Z', '#ff7a2a') + glow(B, 50, 50, 9, '#ffb04a', .8) + pl([[41, 44], [43, 49], [45, 45]], '#efe8d6') + pl([[55, 45], [57, 49], [59, 44]], '#efe8d6')
    + S('M45,41Q42,36 46,32M55,41Q58,36 54,32', '#8a7a7a', 1, 'opacity=".6"');

  // The Gilded Court
  SC.sergeant = (B) => hall(B, { hall: ['#241418', '#4a2a24'] })
    + person(B, { x: 18, y: 90, s: .82, head: 'kettle', metal: '#a8884a', body: '#7a7886', trim: '#a8884a', tabard: '#5a1428', cape: null, wpn: ['halberd'], blade: '#a8a4b0', legs: '#2a1a20' })
    + person(B, { x: 82, y: 90, s: .82, flip: true, head: 'kettle', metal: '#a8884a', body: '#7a7886', trim: '#a8884a', tabard: '#5a1428', cape: null, wpn: ['halberd'], blade: '#a8a4b0', legs: '#2a1a20' })
    + person(B, { x: 50, y: 94, s: 1.1, head: 'helm', plume: '#8a2342', metal: '#f0cd7a', body: '#d6d2dc', trim: '#f0cd7a', tabard: '#8a2342', cape: '#4e1126', wpn: [],
      extra: S('M-8,-42L-22,-52', '#d6d2dc', 5) + C(-22.6, -52.4, 2.4, '#d9b290') + S('M-5,-40L0,-37L5,-40M-5,-36L0,-33L5,-36', '#f0cd7a', 1.2)
        + P('M-9.5,-45L-4,-45L9,-16L3,-16Z', '#8a2342', 'opacity=".9"')
        + R(14.4, -66, 1.4, 68, '#5a3b1c') + P('M15,-66L15,-78L16,-80L17,-78L17,-66ZM16,-64Q29,-68 29,-54Q23,-52 16,-54Z', '#f2eed8') + R(13.4, -68, 5, 1.6, '#f0cd7a') })
    + waves(50, 40, [30, 38], '#f0cd7a', .35);

  SC.page = (B) => hall(B, { hall: ['#1a1018', '#4a2030'] })
    + [[20, 26, '#e04a4a'], [34, 14, '#4ac8e0'], [78, 22, '#f0cd7a'], [88, 40, '#e04a4a'], [14, 52, '#f0cd7a'], [70, 12, '#4ac8e0'], [90, 64, '#4ac8e0'], [10, 74, '#e04a4a']].map((c) => R(c[0], c[1], 2.4, 1.2, c[2], 0, `transform="rotate(${c[0] * 7} ${c[0]} ${c[1]})"`)).join('')
    + person(B, { x: 44, y: 94, s: .96, head: 'cap', hood: '#8a2342', feather: '#f0cd7a', body: '#c8a050', trim: '#8a2342', tabard: '#8a2342', cape: '#4e1126', legs: '#4e1126', wpn: [],
      extra: R(14.4, -80, 1.2, 82, '#6b4a26') + C(15, -81, 1.8, '#f0cd7a') + P('M15.6,-78L44,-72L37,-66.5L44,-61L15.6,-59Z', '#8a2342') + P('M15.6,-78L44,-72L37,-66.5L44,-61L15.6,-59', 'none', 'stroke="#f0cd7a" stroke-width="1"') + SP(26, -68.6, 4.4, '#f0cd7a')
        + S('M15,-81Q22,-90 30,-84', '#f0cd7a', .9, 'opacity=".8"') + S('M15,-81Q20,-76 26,-80', '#4ac8e0', .9, 'opacity=".8"') })
    + note(80, 62, '#f0cd7a') + SP(74, 40, 3, '#fff0b0', .9) + SP(86, 78, 2.4, '#fff0b0', .8);

  SC.seneschal = (B) => hall(B, { hall: ['#1a1226', '#3a2a4a'] })
    + R(70, 16, 26, 68, '#1c110c') + [0, 1, 2, 3].map((r) => R(70, 16 + r * 17, 26, 1.8, '#5a3a24') + Array.from({ length: 7 }, (_, j) => R(71 + j * 3.4, 19 + r * 17 + (j % 3), 2.6, 13 - (j % 3), ['#8a2342', '#c8a050', '#2c5aa8', '#4a7a4a', '#6a4a8a'][(r + j) % 5])).join('')).join('')
    + glow(B, 20, 36, 10, '#ffb45a', .5) + C(20, 36, 1.8, '#fff0b0')
    + person(B, { x: 42, y: 93, s: 1.12, head: 'bare', hair: '#d8d4dc', body: '#2e1a3a', trim: '#f0cd7a', cape: '#1a0e28', tabard: '#4e1a3a', collar: '#f0cd7a', wpn: ['staff'],
      top: C(15.8, -77, 3.6, 'none', 'stroke="#f0cd7a" stroke-width="1.6"') + R(15.2, -73.6, 1.2, 9, '#f0cd7a') + R(16.4, -68, 3, 1.2, '#f0cd7a') + R(16.4, -65.6, 2.2, 1.2, '#f0cd7a'),
      extra: S('M-8,-45Q0,-32 8,-45', '#f0cd7a', 1.4) + C(0, -35, 2.6, '#f0cd7a') + C(0, -35, 1, '#8a2342')
        + C(-9, -17, 2.4, 'none', 'stroke="#f0cd7a" stroke-width="1"') + R(-9.6, -15, 1.2, 7, '#f0cd7a') + R(-12, -15, 1.2, 6, '#e0b860') + R(-7, -15, 1.2, 8, '#d8a840')
        + glow(B, 14, -40, 13, '#ffe08a', .7) + G(T(14, -34, 1, -10), P('M-9,0L0,-2L9,0L9,-12L0,-14L-9,-12Z', '#efe5c8'), S('M0,-2L0,-14', '#8a6a40', .8), S('M-6,-5L-2,-6M-6,-8L-2,-9M2,-6L6,-5M2,-9L6,-8', '#b89a60', .7)) })
    + plus(60, 36, 2.6, '#ffe08a') + plus(66, 50, 2, '#ffe08a', .8) + plus(56, 24, 1.8, '#ffe08a', .7) + SP(52, 44, 2, '#fff0b0', .8);

  SC.double_agent = (B) => {
    const mk = (o) => person(B, Object.assign({ x: 50, y: 93, s: 1.14, head: 'hood' }, o));
    const left = mk({ flip: true, hood: '#8a2342', body: '#8a2342', trim: '#f0cd7a', cape: '#4e1126', tabard: '#f0cd7a', mask: '#efe5c8', eye: '#ffe9a6', wpn: ['scroll'] });
    const right = mk({ hood: '#1d2f55', body: '#2c5aa8', trim: '#aebfd6', cape: '#0e1a36', tabard: '#dfe9ff', mask: '#0e1018', eye: '#9fd6ff', wpn: ['dagger'] });
    return hall(B, { hall: ['#241018', '#4a2030'] })
      + R(50, 0, 50, 100, '#1d3f78', 0, 'opacity=".4"')
      + `<g clip-path="${B.clip(R(0, 0, 50, 100, '#000'))}">${left}</g><g clip-path="${B.clip(R(50, 0, 50, 100, '#000'))}">${right}</g>`
      + R(49.5, 0, 1, 100, '#f0cd7a', 0, 'opacity=".55"') + glow(B, 50, 40, 6, '#f0cd7a', .5);
  };

  SC.almeric = (B) => hall(B, { hall: ['#2a0e1a', '#6a2038'] })
    + [16, 84].map((x) => P(`M${x - 9},0L${x + 9},0L${x + 9},36L${x},29L${x - 9},36Z`, '#8a2342') + P(`M${x - 9},0L${x + 9},0L${x + 9},36L${x},29L${x - 9},36Z`, 'none', 'stroke="#f0cd7a" stroke-width="1"') + SP(x, 15, 5.6, '#f0cd7a')).join('')
    + person(B, { x: 48, y: 94, s: 1.14, head: 'crown', metal: '#f0cd7a', body: '#5a1230', trim: '#f0cd7a', cape: '#8a2342', tabard: '#f0cd7a', collar: '#f4efe6', legs: '#2a0a18', wpn: ['bow'],
      extra: S('M14,-64Q30,-38 14,-12', '#f0cd7a', 1, 'opacity=".85"') + S('M14,-38L40,-38', '#d8c8a0', .8) + pl([[40, -39.6], [45, -38], [40, -36.4]], '#e8f2ff') + glow(B, 42, -38, 5, '#ffe08a', .6)
        + P('M-5,-50Q0,-36 5,-50Q0,-46 -5,-50Z', '#d8d4dc') + P('M-12,-50L-8,-54L-3,-46L-8,-42Z', '#5a3a28') + pl([[-11, -54], [-10, -60], [-8.6, -54.4]], '#f0cd7a') + C(0, -34, 2.2, '#f0cd7a') + S('M-9,-45L9,-20', '#8a2342', 2.2, 'opacity=".9"') });

  // ---------------------------------------------------------------- procedural fallback
  // Any card without bespoke art gets a heraldic emblem driven by faction, row, ability and hero flag.
  const GLYPH = {
    melee: (B) => sword(50, 66, 24, -38, '#e6edf8', '#e8bd5a', 3) + sword(50, 66, 24, 38, '#e6edf8', '#e8bd5a', 3) + C(50, 66, 3, '#e8bd5a'),
    ranged: () => S('M40,28Q64,50 40,74', '#c89a5a', 3.4) + S('M40,28L40,74', '#eee', .6) + S('M34,51L70,51', '#d8c8a0', 1.8) + pl([[70, 48], [78, 51], [70, 54]], '#e6edf8') + pl([[34, 48.4], [30, 47], [34, 51]], '#e8bd5a') + pl([[34, 53.6], [30, 55], [34, 51]], '#e8bd5a'),
    siege: () => R(34, 58, 32, 7, '#6a4624', 1.5) + wheel(40, 68, 7) + wheel(60, 68, 7) + S('M38,58L58,36', '#8a6030', 4) + C(60, 33, 5, '#6a6068'),
    none: () => SP(50, 50, 14, '#e8bd5a'),
  };
  const MEDAL = {
    spy: () => E(0, 0, 8, 4.6, '#0a0e18') + C(0, 0, 3.2, '#e8bd5a') + C(0, 0, 1.2, '#0a0e18') + S('M-8,0Q0,-8 8,0Q0,8 -8,0', '#e8bd5a', .8),
    medic: () => P('M-2.4,-7h4.8v4.6h4.6v4.8h-4.6v4.6h-4.8v-4.6h-4.6v-4.8h4.6Z', '#f1f6ee'),
    bond: () => C(-3.2, 0, 4.6, 'none', 'stroke="#e8bd5a" stroke-width="1.8"') + C(3.2, 0, 4.6, 'none', 'stroke="#e8bd5a" stroke-width="1.8"'),
    morale: () => S('M-5,3L0,-2L5,3M-5,-3L0,-8L5,-3', '#e8bd5a', 2),
  };
  function fallbackBody(B, def) {
    const P_ = B.P, seed = hash(B.sid), r = rng(seed);
    let s = R(0, 0, 100, 100, B.lg([[0, P_.sky[0]], [.62, P_.sky[1]], [1, P_.sky[2]]])) + glow(B, 50, 60, 55, P_.glow, .5);
    s += stars(seed, 10 + (seed % 14), '#fff', 50);
    s += ridge(B, seed, 66, 16, P_.far, seed % 2 === 0, 14) + ridge(B, seed + 3, 78, 12, P_.mid, seed % 3 === 0, 10) + ridge(B, seed + 5, 90, 6, P_.near);
    if (B.hero) s += halo(B, 50, 46, 34);
    const kind = def.kind || 'unit';
    if (kind === 'unit') {
      const shield = 'M50,20L76,28L76,54Q76,72 50,84Q24,72 24,54L24,28Z';
      s += P(shield, B.lg([[0, P_.cloth], [1, P_.cloth2]]), 'stroke="' + P_.gold + '" stroke-width="2"');
      s += P(shield, 'none', `stroke="#000" stroke-width="5" opacity=".18" transform="translate(0 1.5)"`);
      const pat = seed % 3;
      if (pat === 0) s += P('M24,40L76,40L76,48L24,48Z', P_.accent, 'opacity=".22"');
      else if (pat === 1) s += P('M46,22L54,22L54,84L46,84Z', P_.accent, 'opacity=".22"');
      else s += P('M24,28L76,66L76,74L24,36Z', P_.accent, 'opacity=".22"');
      s += (GLYPH[def.row] || GLYPH.none)(B);
      if (def.hero) s += P('M32,24L32,10L41,18L50,5L59,18L68,10L68,24Z', P_.gold, `stroke="#fff6c0" stroke-width=".6"`) + C(50, 15, 1.8, '#fff6c0');
      if (def.ability && MEDAL[def.ability]) s += G(T(70, 76), C(0, 0, 11, '#0a0e18', `stroke="${P_.gold}" stroke-width="1.6"`), MEDAL[def.ability]());
    } else if (kind === 'weather') {
      s += [[30, 40, 14], [50, 34, 17], [70, 42, 14]].map((c) => C(c[0], c[1], c[2], '#b8c4d8')).join('') + R(18, 40, 64, 14, '#b8c4d8', 6) + S('M30,62L26,74M46,62L42,74M62,62L58,74M76,62L72,74', '#cfe6ff', 2);
    } else if (kind === 'horn') {
      s += glow(B, 50, 50, 30, '#ffe9a0', .6) + SP(50, 50, 26, '#ffd870') + C(50, 50, 8, '#e0a62c');
    } else if (kind === 'scorch') {
      s += glow(B, 50, 60, 36, '#ff7a2a', .7) + flame(B, 50, 82, 22, 56);
    } else {
      s += glow(B, 50, 50, 30, P_.glow, .6) + SP(50, 50, 26, P_.gold);
    }
    return s;
  }

  // ---------------------------------------------------------------- assemble
  const MON = new Set('gorrath hollow_king maw elder_oak ghoul imp brute werewolf griffin blight_maiden night_stalker harpy hag cockatrice bog_toad cave_spider fire_elem earth_elem'.split(' '));
  const defOf = (id) => { const C_ = getCards(); return (C_ && C_.DEFS && C_.DEFS[id]) || null; };
  function wrap(B, def, body) {
    let top = R(0, 0, 100, 100, B.rg([[.5, '#000', 0], [1, '#000', .5]], .5, .45, .72));
    if (B.hero) {
      const gl = B.lg([[0, '#fff1b0'], [.5, B.P.gold], [1, '#9a7020']], 0, 0, 1, 1);
      top += R(1.6, 1.6, 96.8, 96.8, 'none', 3, `stroke="${gl}" stroke-width="1.8"`) + R(4, 4, 92, 92, 'none', 2, `stroke="${B.P.gold}" stroke-width=".5" opacity=".6"`)
        + [[5, 5], [95, 5], [5, 95], [95, 95]].map((p) => P(`M${p[0]},${p[1] - 3.4}L${p[0] + 3.4},${p[1]}L${p[0]},${p[1] + 3.4}L${p[0] - 3.4},${p[1]}Z`, gl)).join('');
    }
    const name = def && def.name ? def.name : 'Card art';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(name)}" class="wyrd-art"><defs>${B.defs.join('')}</defs>${body}${top}</svg>`;
  }
  function build(id, def, bespoke) {
    const B = Ctx(id, def);
    B.P = palFor((def && def.faction) || (MON.has(id) ? 'monsters' : 'north'));
    return wrap(B, def, bespoke ? SC[id](B) : fallbackBody(B, def || { kind: 'unit', row: 'melee' }));
  }
  const has = (id) => Object.prototype.hasOwnProperty.call(SC, String(id));
  function fallback(def) {
    def = def || {};
    return build(String(def.id != null ? def.id : 'unknown'), def, false);
  }
  function svg(id) {
    const key = id == null || id === '' ? 'unknown' : String(id);
    const def = defOf(key);
    if (has(key)) { try { return build(key, def, true); } catch (e) { /* fall through to the procedural emblem */ } }
    try { return fallback(Object.assign({ id: key }, def || {})); } catch (e) {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" class="wyrd-art"><rect width="100" height="100" fill="#1a1410"/><circle cx="50" cy="50" r="22" fill="#e0b455"/></svg>`;
    }
  }
  return { svg, has, fallback, ids: () => Object.keys(SC) };
});
