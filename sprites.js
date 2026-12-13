'use strict';
// Pixel renderer, shaped-sprite drawing, the cast and the stage.
// Everything draws into a small indexed-size canvas (384×216) that the page scales up.

// ------------------------------------------------------------ basics
const lerp = (a, b, t) => a + (b - a) * t;
const C = h => { const n = parseInt(h.slice(1), 16); return ((255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0; };
const RP = (...h) => h.map(C);                       // colour ramp: [line, dark, base, light]
const INK = C('#120c10'), WHITE = C('#ffffff');
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const FONT = {
  A: '010101111101101', B: '110101110101110', C: '111100100100111', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '111100101101111', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '111101101101101', O: '111101101101111',
  P: '111101111100100', Q: '111101101111001', R: '110101110101101', S: '111100111001111', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111',
  4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111',
  9: '111101111001111', '!': '010010010000010', '-': '000000111000000', '.': '000000000000010', '<': '001010100010001',
  '>': '100010001010100', ':': '000010000010000', '+': '000010111010000', ' ': '000000000000000',
};

class Px {
  constructor(canvas, w, h) {
    canvas.width = w; canvas.height = h;
    this.ctx = canvas.getContext('2d'); this.img = this.ctx.createImageData(w, h);
    this.b = new Uint32Array(this.img.data.buffer); this.w = w; this.h = h;
  }
  set(x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.b[y * this.w + x] = c; }
  rect(x, y, w, h, c) { x = Math.round(x); y = Math.round(y); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  // level 0..16: how many of every 16 pixels get painted
  dith(x, y, w, h, c, level) {
    x = Math.round(x); y = Math.round(y);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (BAYER[((y + j) & 3) * 4 + ((x + i) & 3)] < level) this.set(x + i, y + j, c);
  }
  stamp(x, y, r, c) {
    x = Math.round(x); y = Math.round(y);
    const R = Math.ceil(r);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= r * r + r * 0.9) this.set(x + dx, y + dy, c);
  }
  line(a, b, r, c) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))));
    for (let i = 0; i <= n; i++) this.stamp(lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n), r, c);
  }
  textW(s, sc = 1) { return s.length * 4 * sc - sc; }
  text(s, x, y, c, sc = 1) {
    for (const ch of String(s).toUpperCase()) {
      const g = FONT[ch] || FONT[' '];
      for (let i = 0; i < 15; i++) if (g[i] === '1') this.rect(x + (i % 3) * sc, y + Math.floor(i / 3) * sc, sc, sc, c);
      x += 4 * sc;
    }
  }
  // text with a one-pixel drop shadow; align: 0 left, 0.5 centre, 1 right
  label(s, x, y, c, sc = 1, align = 0, shadow = INK) {
    x = Math.round(x - this.textW(s, sc) * align);
    if (shadow != null) this.text(s, x + 1, y + 1, shadow, sc);
    this.text(s, x, y, c, sc);
  }
  flush() { this.ctx.putImageData(this.img, 0, 0); }
}

// ------------------------------------------------------------ scenery helpers
function disc(px, cx, cy, r, c, lvl = 16) {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++)
    if (x * x + y * y <= r * r && BAYER[((cy + y) & 3) * 4 + ((cx + x) & 3)] < lvl) px.set(cx + x, cy + y, c);
}
function ridge(px, gy, w, base, a1, f1, a2, f2, c) {
  for (let x = 0; x < w; x++) { const top = Math.round(gy - base - a1 * Math.sin(x / f1 + 2) - a2 * Math.sin(x / f2)); px.rect(x, top, 1, gy - top, c); }
}
function bands(px, w, gy, cols) {
  const bh = Math.ceil(gy / cols.length);
  cols.forEach((c, i) => { px.rect(0, i * bh, w, bh, c); if (i) { px.dith(0, i * bh - 6, w, 3, c, 4); px.dith(0, i * bh - 3, w, 3, c, 10); } });
}
function bricks(px, w, y0, y1, rowH, bw, line) {
  for (let y = y0, r = 0; y < y1; y += rowH, r++) { px.rect(0, y, w, 1, line); for (let x = (r % 2) * (bw / 2); x < w; x += bw) px.rect(x, y, 1, Math.min(rowH, y1 - y), line); }
}
function flame(px, x, y, t, r = 3) {
  const j = Math.floor(t * 8 + x) % 3 - 1;
  disc(px, x, y, r * 5, C('#6c4428'), 3);
  disc(px, x + j, y, r, C('#f8a030')); disc(px, x, y + 1, r - 1, C('#f8e070')); px.rect(x + j, y - r - 2, 1, 2, C('#f8a030'));
}

// ------------------------------------------------------------ poses
// Relative to the point on the ground under the fighter: +x toward the opponent, y negative going up.
const POSES = {
  idle: { hip: [0, -90], neck: [5, -150], head: [8, -172], elbowF: [25, -125], handF: [40, -145], elbowB: [-5, -120], handB: [22, -135], kneeF: [18, -48], footF: [22, 0], kneeB: [-15, -45], footB: [-25, 0] },
  high: { hip: [10, -90], neck: [25, -148], head: [30, -170], elbowF: [62, -156], handF: [102, -162], elbowB: [5, -120], handB: [25, -135], kneeF: [35, -45], footF: [40, 0], kneeB: [-15, -48], footB: [-35, 0] },
  mid: { hip: [10, -86], neck: [24, -142], head: [30, -163], elbowF: [60, -124], handF: [102, -114], elbowB: [5, -118], handB: [22, -140], kneeF: [36, -42], footF: [40, 0], kneeB: [-15, -46], footB: [-35, 0] },
  // low attack is a ducked sweep: body dropped, back hand on the floor, lead leg scything out
  low: { hip: [-6, -40], neck: [-24, -84], head: [-30, -105], elbowF: [0, -64], handF: [16, -82], elbowB: [-38, -50], handB: [-46, -6], kneeF: [46, -26], footF: [100, -16], kneeB: [14, -30], footB: [-8, 0] },
  // approach and wind-ups
  dashA: { hip: [8, -80], neck: [34, -132], head: [44, -150], elbowF: [22, -108], handF: [46, -120], elbowB: [10, -112], handB: [-12, -104], kneeF: [38, -52], footF: [30, -6], kneeB: [-18, -40], footB: [-48, -22] },
  dashB: { hip: [8, -82], neck: [34, -134], head: [44, -152], elbowF: [8, -110], handF: [-10, -104], elbowB: [26, -110], handB: [48, -122], kneeF: [-6, -46], footF: [-36, -18], kneeB: [36, -54], footB: [34, -4] },
  windHigh: { hip: [2, -88], neck: [2, -148], head: [6, -170], elbowF: [-20, -136], handF: [0, -154], elbowB: [22, -125], handB: [42, -140], kneeF: [22, -46], footF: [28, 0], kneeB: [-18, -46], footB: [-30, 0] },
  windMid: { hip: [2, -80], neck: [8, -136], head: [14, -157], elbowF: [-22, -110], handF: [-2, -102], elbowB: [24, -116], handB: [42, -130], kneeF: [24, -44], footF: [28, 0], kneeB: [-20, -42], footB: [-32, 0] },
  windLow: { hip: [-4, -52], neck: [10, -98], head: [18, -117], elbowF: [26, -72], handF: [34, -46], elbowB: [0, -70], handB: [10, -46], kneeF: [26, -42], footF: [20, 0], kneeB: [-24, -34], footB: [-34, 0] },
  // reactions: gut shot folds forward, a sweep takes the lead leg away, a knockout goes airborne
  hurtMid: { hip: [-18, -84], neck: [-4, -128], head: [10, -141], elbowF: [4, -104], handF: [-6, -90], elbowB: [-12, -100], handB: [-14, -84], kneeF: [12, -44], footF: [20, 0], kneeB: [-28, -42], footB: [-36, 0] },
  hurtLow: { hip: [-12, -70], neck: [-8, -126], head: [0, -147], elbowF: [18, -106], handF: [36, -92], elbowB: [-26, -102], handB: [-40, -82], kneeF: [22, -32], footF: [46, -16], kneeB: [-22, -36], footB: [-34, 0] },
  koAir: { hip: [-20, -70], neck: [-60, -96], head: [-80, -102], elbowF: [-40, -112], handF: [-20, -128], elbowB: [-76, -80], handB: [-96, -64], kneeF: [10, -94], footF: [34, -112], kneeB: [0, -72], footB: [20, -84] },
  block: { hip: [-5, -90], neck: [-5, -150], head: [-6, -172], elbowF: [22, -128], handF: [26, -168], elbowB: [12, -122], handB: [20, -150], kneeF: [15, -48], footF: [20, 0], kneeB: [-20, -45], footB: [-28, 0] },
  // mid guard: forearms up in front of the chest and stomach, knees softened
  blockMid: { hip: [-6, -84], neck: [-6, -142], head: [-8, -164], elbowF: [22, -98], handF: [26, -126], elbowB: [12, -96], handB: [24, -112], kneeF: [16, -44], footF: [22, 0], kneeB: [-20, -42], footB: [-28, 0] },
  blockLow: { hip: [-8, -55], neck: [0, -105], head: [3, -127], elbowF: [25, -80], handF: [36, -48], elbowB: [14, -78], handB: [28, -22], kneeF: [25, -40], footF: [22, 0], kneeB: [-22, -35], footB: [-30, 0] },
  hurt: { hip: [-10, -88], neck: [-26, -140], head: [-38, -156], elbowF: [-5, -125], handF: [12, -104], elbowB: [-38, -120], handB: [-50, -98], kneeF: [14, -46], footF: [22, 0], kneeB: [-22, -44], footB: [-30, 0] },
  // flat on the back: the spine sits a torso-thickness above the floor, the near arm lies on the ground beside the
  // body (below the torso, not across it), the far arm is hidden behind, near knee up
  // Legs keep their depth through the whole fall and get-up: the far leg's knee and foot always stay
  // behind (smaller x than) the near leg's, so the legs never visibly trade places.
  ko: { hip: [-30, -22], neck: [-90, -24], head: [-114, -19], elbowF: [-64, -9], handF: [-38, -8], elbowB: [-66, -27], handB: [-44, -25], kneeF: [4, -46], footF: [28, -4], kneeB: [-6, -36], footB: [14, -4] },
  // getting up: prop up on the far hand with the far leg tucked under, then kneel on the far knee
  sitUp: { hip: [-30, -20], neck: [-8, -72], head: [0, -93], elbowF: [-4, -50], handF: [14, -48], elbowB: [-46, -34], handB: [-60, -6], kneeF: [4, -46], footF: [28, -4], kneeB: [-20, -28], footB: [-8, -4] },
  kneel: { hip: [-14, -44], neck: [2, -100], head: [8, -121], elbowF: [22, -80], handF: [34, -96], elbowB: [-6, -76], handB: [16, -90], kneeF: [16, -48], footF: [24, 0], kneeB: [-26, -8], footB: [-56, -8] },
};
const LEVEL_Y = { high: -160, mid: -115, low: -25 };
function mixPose(a, b, t) {
  const o = {};
  for (const k in a) o[k] = [lerp(a[k][0], b[k][0], t), lerp(a[k][1], b[k][1], t)];
  return o;
}

// ------------------------------------------------------------ shaped sprites
// Bodies are tapered, shaded volumes. Each figure is drawn twice: pass 0 collects its silhouette,
// which gets one dark outline; pass 1 paints the parts, each with its own dark line colour
// separating it from its neighbours inside the silhouette. Light comes from the upper left.
const G = { px: null, mask: null, pass: 0 };
const far = r => [r[0], r[1], r[1], r[2]];           // far-side limbs sit in shadow
const tone = (l, r) => l > 0.35 ? r[3] : l < -0.35 ? r[1] : r[2];
const add = (p, x, y) => [p[0] + x, p[1] + y];
const mid = (a, b, t = 0.5) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
const unit = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function emit(pts, line) {
  const { px, mask } = G, w = px.w, h = px.h;
  if (G.pass === 0) { for (const [x, y] of pts) if (x >= 0 && x < w && y >= 0 && y < h) mask[y * w + x] = 1; return; }
  for (const [x, y] of pts) for (const [ox, oy] of N4) {
    const X = x + ox, Y = y + oy;
    if (X >= 0 && X < w && Y >= 0 && Y < h && mask[Y * w + X]) px.set(X, Y, line);
  }
  for (const [x, y, c] of pts) px.set(x, y, c);
}
// tapered capsule from a (radius ra) to b (radius rb), with an optional muscle bulge in the middle
function limb(a, b, ra, rb, ramp, bulge = 0) {
  const pts = [], m = Math.max(ra, rb) + bulge + 1, vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1;
  for (let y = Math.floor(Math.min(a[1], b[1]) - m); y <= Math.ceil(Math.max(a[1], b[1]) + m); y++)
    for (let x = Math.floor(Math.min(a[0], b[0]) - m); x <= Math.ceil(Math.max(a[0], b[0]) + m); x++) {
      const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (y - a[1]) * vy) / L2));
      const r = lerp(ra, rb, t) + bulge * Math.sin(Math.PI * t), dx = x - (a[0] + vx * t), dy = y - (a[1] + vy * t);
      if (dx * dx + dy * dy <= r * r) pts.push([x, y, tone((dx * -0.6 + dy * -0.8) / r, ramp)]);
    }
  emit(pts, ramp[0]);
}
function blob(c, rx, ry, ramp) {
  const pts = [];
  for (let y = Math.floor(c[1] - ry); y <= Math.ceil(c[1] + ry); y++) for (let x = Math.floor(c[0] - rx); x <= Math.ceil(c[0] + rx); x++) {
    const nx = (x - c[0]) / rx, ny = (y - c[1]) / ry;
    if (nx * nx + ny * ny <= 1) pts.push([x, y, tone(nx * -0.6 + ny * -0.8, ramp)]);
  }
  emit(pts, ramp[0]);
}
const pix = (p, c) => { if (G.pass) G.px.set(p[0], p[1], c); };
const seg = (a, b, c) => { if (G.pass) G.px.line(a, b, 0, c); };
// local frame along a→b: f(distance along, distance across)
function fr(a, b) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  const f = (s, t) => [a[0] + ux * s - uy * t, a[1] + uy * s + ux * t];
  f.L = L; return f;
}
// The foot sits square to the shin, so it turns with the leg: flat when standing, toes up when lying or kicking.
function footShape(ft, kn, d, ramp, len = 7) {
  const v = unit(kn, ft), t = [d * v[1], -d * v[0]];
  limb([ft[0] - v[0] * 3.5 - t[0], ft[1] - v[1] * 3.5 - t[1]], [ft[0] - v[0] * 3 + t[0] * len, ft[1] - v[1] * 3 + t[1] * len], 3.5, 3, ramp);
}

// o: { u, f, h: ramps for upper arm, forearm, hand; ru, re, rw, rh: radii; bu, bf: bulges; cuff, joint: optional ramps }
function armShape(sh, el, hd, o, isFar) {
  const R = r => isFar ? far(r) : r;
  limb(sh, el, o.ru, o.re, R(o.u), o.bu || 0);
  limb(el, hd, o.re, o.rw, R(o.f), o.bf || 0);
  if (o.cuff) { const [c0, c1] = o.cuffAt || [0.4, 0.9]; limb(mid(el, hd, c0), mid(el, hd, c1), lerp(o.re, o.rw, c0) + 0.5, lerp(o.re, o.rw, c1) + 0.6, R(o.cuff)); }
  if (o.joint) blob(el, o.rj ?? o.re + 0.3, o.rj ?? o.re + 0.3, R(o.joint));
  blob(hd, o.rh, o.rh, R(o.h));
}
// o: { t, s, foot: ramps for thigh, shin, foot; rt, rk, ra: radii; boot, knee: optional ramps }
function legShape(hp, kn, ft, d, o, isFar) {
  const R = r => isFar ? far(r) : r, v = unit(kn, ft), an = [ft[0] - v[0] * 4, ft[1] - v[1] * 4];
  limb(hp, kn, o.rt, o.rk, R(o.t), o.bt || 0);
  limb(kn, an, o.rk, o.ra, R(o.s), o.bs || 0);
  if (o.boot) { const at = o.bootAt ?? 0.45; limb(mid(kn, an, at), an, o.rk, o.ra + 0.4, R(o.boot)); if (o.cuffBlob) blob(mid(kn, an, at), o.rk + 0.5, 3, R(o.boot)); }
  if (o.knee) blob(kn, o.rkn ?? o.rk, o.rkn ?? o.rk, R(o.knee));
  footShape(ft, kn, d, R(o.foot), o.footLen);
}
// the anchor points every rig starts from
function base(J, d) {
  const u = unit(J.neck, J.hip), fx = d * u[1], fy = -d * u[0];      // u: down the spine; (fx, fy): toward the fighter's front
  const top = [J.neck[0] + u[0] * 5, J.neck[1] + u[1] * 5], bot = [J.hip[0] - u[0] * 3, J.hip[1] - u[1] * 3];
  return { shF: [top[0] + fx, top[1] + fy], shB: [top[0] - fx * 4, top[1] - fy * 4], hpF: [J.hip[0] + fx * 2, J.hip[1] + fy * 2], hpB: [J.hip[0] - fx * 3, J.hip[1] - fy * 3],
    top, bot, H: J.head, f: fr(top, bot), F: v => -d * v, flat: Math.abs(u[0]) > Math.abs(u[1]) };
}

// ------------------------------------------------------------ materials
const TAN = RP('#4c2418', '#935634', '#cc8a58', '#f0b888'), FAIR = RP('#4c2c20', '#b07c5c', '#e4b490', '#fcd8b8'), RUDDY = RP('#4c2418', '#a0623c', '#d89868', '#f8c498');
const BROWN = RP('#2c1408', '#6c3c20', '#9c6038', '#c88858'), BRONZE = RP('#3c1c0c', '#8a5030', '#b87848', '#e4a870');
const CLOTH = RP('#3c3830', '#a09880', '#dcd4bc', '#fcf8e8'), BLACK = RP('#08080c', '#1c1c28', '#30303c', '#54546a'), GREY = RP('#1c1c24', '#5c6070', '#9498a8', '#d4d8e4');
const SAFF = RP('#4c1c08', '#a84c14', '#e07c20', '#f8b04c'), OCHRE = RP('#3c2008', '#84501c', '#b87c30', '#dca858'), TEAL = RP('#082428', '#145c60', '#20948c', '#5cd0c0');
const NAVY = RP('#10142c', '#1c2c5c', '#3050a0', '#6088dc'), MAROON = RP('#2c0808', '#641818', '#982c24', '#cc5440'), CRIM = RP('#2c0808', '#7c1418', '#c42c2c', '#f46c54');
const GOLD = RP('#4c3408', '#946c14', '#d8a428', '#f8e080'), LEA = RP('#1c100c', '#3c2418', '#6c4428', '#986838');
const HBLACK = RP('#040408', '#14141c', '#262630', '#44445a'), HBROWN = RP('#1c0c04', '#4c2810', '#7c4820', '#a87038'), HWHITE = RP('#3c4058', '#a0a8c0', '#e0e4f0', '#ffffff');

// ------------------------------------------------------------ the cast
// One human rig, dressed by a spec:
//   type: 'bare' | 'vest' | 'monk' (robe over one shoulder) | 'tunic' | 'long' (tunic with a long skirt) | 'gi'
//   sleeve: 'none' | 'short' | 'long';  hair: 'bald' | 'short' | 'braid' | 'topknot'
//   chest: [chest radius, waist radius];  arm: [shoulder, elbow, wrist, fist];  leg: [thigh, knee, ankle]
function drawHuman(J, d, s) {
  const { shF, shB, hpF, hpB, top, bot, H, f, F, flat } = base(J, d);
  // head frame: hd(forward, down) turns with the neck, so hair, face and beard stay put on the head when the body tips over
  const up = unit(J.neck, H), fw = [-d * up[1], d * up[0]], hflat = Math.abs(up[0]) > Math.abs(up[1]);
  const hd = (a, b) => [H[0] + fw[0] * a - up[0] * b, H[1] + fw[1] * a - up[1] * b];
  const hb = (a, b, rx, ry, ramp) => blob(hd(a, b), hflat ? ry : rx, hflat ? rx : ry, ramp);
  const [rc, rw] = s.chest, T = s.type, bareArm = s.sleeve === 'none', bareChest = T === 'bare' || T === 'vest' || T === 'monk';
  const A = {
    u: bareArm ? s.skin : s.top, f: s.sleeve === 'long' ? s.top : s.skin, h: s.skin, ru: s.arm[0], re: s.arm[1], rw: s.arm[2], rh: s.arm[3],
    bu: bareArm ? s.muscle || 0 : 0, bf: s.sleeve === 'long' ? 0 : (s.muscle || 0) * 0.6, cuff: s.cuff, cuffAt: s.sleeve === 'long' ? [0.74, 1] : [0.45, 0.92],
  };
  const L = { t: s.pants, s: s.pants, rt: s.leg[0], rk: s.leg[1], ra: s.leg[2], boot: s.shin, bootAt: 0.5, foot: s.shoe || s.skin, footLen: s.shoe ? 7 : 6.5 };
  armShape(shB, J.elbowB, J.handB, A, true); legShape(hpB, J.kneeB, J.footB, d, L, true);

  // hair and headband tails that hang behind the body
  if (s.hair === 'braid') {
    const m = f(8, F(-(rc + 1))), e = f(23, F(-(rc + 2)));          // down the back
    limb(hd(-5, -1), m, 2.6, 1.8, s.hairC); limb(m, e, 1.8, 1.2, s.hairC); blob(e, 1.8, 1.8, s.sash);
  }
  if (s.band) { limb(hd(-6, -3), hd(-14, 1), 1.4, 0.8, s.band); limb(hd(-6, -3), hd(-12, 5), 1.2, 0.7, s.band); }

  // hips and torso
  blob(J.hip, flat ? 6.8 : rw + 1.2, flat ? rw + 1.2 : 6.8, s.pants);
  limb(top, bot, rc, rw, bareChest ? s.skin : s.top);
  if (bareChest) {
    seg(f(6, F(rc * 0.85)), f(8, F(2)), s.skin[1]); seg(f(8, F(2)), f(7, F(-1)), s.skin[1]);                 // pec
    if (T === 'bare') for (const a of [13, 17]) { pix(f(a, F(rw * 0.55)), s.skin[1]); pix(f(a, F(rw * 0.55 + 1)), s.skin[1]); }
  }
  if (T === 'vest') { limb(f(0, F(-rc * 0.5)), f(f.L, F(-rw * 0.5)), rc * 0.56, rw * 0.58, s.top); seg(f(1, F(rc * 0.05)), f(f.L, F(rw * 0.08)), s.trim[2]); }
  if (T === 'monk') {
    limb(f(1, F(-rc * 0.5)), f(f.L, F(rw * 0.55)), rc * 0.56, rw * 0.8, s.top);                                 // robe across the chest
    seg(f(3, F(-rc * 0.2)), f(f.L - 2, F(rw * 0.7)), s.top[1]); seg(f(1, F(rc * 0.1)), f(f.L - 4, F(rw * 1.1)), s.top[3]);
    for (let i = 0; i < 9; i++) { const a = i / 8; pix(f(2 + Math.sin(a * Math.PI) * 8, F(-6 + a * 13)), s.trim[i % 2 ? 2 : 3]); }   // prayer beads
  }
  if (T === 'tunic' || T === 'long') {
    seg(f(1, F(rc * 0.35)), f(f.L + 3, F(rw * 0.4)), s.top[0]);                                                 // front fastening
    for (const a of [3, 8, 13]) { pix(f(a, F(rc * 0.35)), s.trim[3]); pix(f(a, F(rc * 0.35 + 1)), s.trim[2]); }
  }
  if (T === 'gi') {
    for (let a = 1; a < 8; a++) for (let b = 0; b < 8 - a; b++) pix(f(a, F(rc * 0.1 + b * 0.8)), s.skin[2]);    // open collar
    seg(f(0, F(-2)), f(10, F(rc * 0.45)), s.top[0]); seg(f(0, F(rc * 0.8)), f(10, F(rc * 0.45)), s.top[0]); seg(f(10, F(rc * 0.45)), f(f.L, F(rw * 0.5)), s.top[0]);
  }
  legShape(hpF, J.kneeF, J.footF, d, L);
  if (T === 'long' || T === 'monk') {                                                                           // skirt runs down the legs
    const km = mid(J.kneeF, J.kneeB), v = unit(J.hip, km), e = T === 'long' ? 9 : 5;
    if (km[1] < J.hip[1] - 4) limb(J.hip, J.kneeF, rw - 0.5, rw - 2, s.top);                                   // knees raised: drape over the near thigh
    else limb(J.hip, [km[0] + v[0] * e, km[1] + v[1] * e], flat ? rw - 1.5 : rw + 0.5, flat ? rw - 2.5 : rw + 2, s.top);
  }
  else if (!bareChest) limb(bot, f(f.L + 8, 0), rw, rw + 0.6, s.top);                                         // hem over the trousers
  { const k = f(f.L, F(rw * 0.6));                                                                              // sash, knot and tails
    limb(f(f.L, F(-(rw + 0.6))), f(f.L, F(rw + 0.6)), 2, 2, s.sash); limb(k, f(f.L + 11, F(rw * 0.6 + 2)), 1.8, 1, s.sash); limb(k, f(f.L + 9, F(rw * 0.6 - 1)), 1.6, 0.9, s.sash); blob(k, 2.6, 2.4, s.sash); }

  // head
  limb(J.neck, mid(J.neck, H, 0.5), s.arm[1] - 0.6, s.arm[1] - 0.9, s.skin);
  if (T === 'tunic' || T === 'long') blob(f(-3, F(1)), flat ? 2.4 : 4.4, flat ? 4.4 : 2.4, s.top);                                    // stand collar
  hb(0, 0, 6.8, 7.8, s.skin);
  hb(6.6, 1, 1.6, 1.8, s.skin);                                                                                  // nose
  pix(hd(-2, 0), s.skin[1]); pix(hd(-2, 1), s.skin[1]);                                                          // ear
  if (s.hair === 'knot') { hb(-3, -8.5, 3.2, 3, s.hairC); hb(-3.5, -11.5, 2.2, 2, s.hairC); pix(hd(-2.5, -6.5), s.sash[2]); pix(hd(-3.5, -6.5), s.sash[3]); }
  else if (s.hair !== 'bald') {
    hb(-1.5, -4.8, 7.3, s.hair === 'topknot' ? 3.8 : 4.6, s.hairC); hb(-5.2, -0.5, 2.6, 4.6, s.hairC);
    if (s.hair === 'braid') hb(3, -4.6, 3.6, 2.2, s.hairC);                                                      // fringe
    if (s.hair === 'topknot') { hb(-2, -10, 3, 2.8, s.hairC); pix(hd(-2, -7.5), s.sash[2]); }
  }
  const brow = (s.beardC || s.hairC || BLACK)[s.beardC ? 2 : 0];
  seg(hd(2, -3), hd(6, -3), brow); pix(hd(4, -1), INK); pix(hd(5, -1), WHITE); pix(hd(5, 4), s.skin[1]);
  if (s.beard === 'long') { hb(3.5, 6.5, 4, 3.6, s.beardC); limb(hd(3.5, 8), hd(4.5, 21), 3.2, 1, s.beardC); limb(hd(4, 3.5), hd(8, 8), 1.2, 0.6, s.beardC); }
  if (s.beard === 'moustache') limb(hd(3, 3.4), hd(7.6, 5), 1.3, 0.8, s.hairC);
  if (s.band) limb(hd(-6.5, -3), hd(6.5, -4), 1.3, 1.3, s.band);

  armShape(shF, J.elbowF, J.handF, A);
  if (!flat) blob(shF, s.arm[0] + 0.9, s.arm[0] + 0.4, bareArm ? s.skin : s.top);
}
const human = s => (J, d) => drawHuman(J, d, s);

// z: overall size; sy: vertical squash
const CAST = [
  { name: 'Shen', z: 1.2, sy: 1, draw: human({       // temple monk: saffron robe over one shoulder, prayer beads, bound shins
    type: 'monk', sleeve: 'none', hair: 'bald', skin: TAN, top: SAFF, pants: OCHRE, sash: OCHRE, trim: BROWN, shin: CLOTH, shoe: BLACK,
    chest: [10.5, 8.5], arm: [5.4, 4.3, 3.5, 4.4], leg: [6.6, 5.6, 4.2], muscle: 1 }) },
  { name: 'Mei', z: 1.14, sy: 1, draw: human({        // teal tunic, white cuffs, red sash, long braid
    type: 'tunic', sleeve: 'long', hair: 'braid', hairC: HBLACK, skin: FAIR, top: TEAL, pants: BLACK, sash: CRIM, trim: GOLD, cuff: CLOTH, shoe: BLACK,
    chest: [8.6, 6.6], arm: [4.2, 3.6, 3.2, 3.8], leg: [5.8, 4.8, 3.6] }) },
  { name: 'Tao', z: 1.2, sy: 1, draw: human({         // bare-chested, black trousers, white sash and wrist wraps
    type: 'bare', sleeve: 'none', hair: 'short', hairC: HBLACK, skin: TAN, pants: BLACK, sash: CLOTH, cuff: CLOTH, shoe: BLACK,
    chest: [10.6, 7.8], arm: [5.4, 4.2, 3.4, 4.4], leg: [6.6, 5.8, 4.4], muscle: 1.2 }) },
  { name: 'Master Bo', z: 1.1, sy: 1, draw: human({   // old master: long grey robe, white topknot and beard
    type: 'long', sleeve: 'long', hair: 'topknot', hairC: HWHITE, beard: 'long', beardC: HWHITE, skin: RUDDY, top: GREY, pants: CLOTH, sash: BLACK, trim: BLACK, cuff: CLOTH, shoe: BLACK,
    chest: [9.2, 8], arm: [4.6, 4.4, 4.6, 3.8], leg: [5.6, 4.8, 3.8] }) },
  { name: 'Jun', z: 1.2, sy: 1, draw: human({         // navy gi, black belt, red headband, barefoot
    type: 'gi', sleeve: 'long', hair: 'short', hairC: HBROWN, skin: FAIR, top: NAVY, pants: NAVY, sash: BLACK, band: CRIM,
    chest: [10.2, 8.2], arm: [5, 4.4, 4.2, 4.2], leg: [6.4, 5.6, 4.6] }) },
  { name: 'Big Hu', z: 1.3, sy: 1, draw: human({      // huge: open maroon vest, baggy ochre trousers, gold sash
    type: 'vest', sleeve: 'none', hair: 'knot', hairC: HBLACK, beard: 'moustache', skin: BRONZE, top: MAROON, pants: OCHRE, sash: GOLD, trim: GOLD, cuff: LEA, shoe: BLACK,
    chest: [12.6, 12.4], arm: [6.6, 5.4, 4.4, 5.4], leg: [7.6, 6.6, 5], muscle: 1.3 }) },
];

// Draw one fighter. x0: pixel x of the ground point; gy: ground y; d: +1 facing right, -1 facing left;
// k: pixels per pose unit; lift: pixels off the ground (the shadow stays on the floor and shrinks).
function drawRig(px, mask, who, x0, gy, d, pose, k, shadow, lift = 0) {
  const J = {}, sx = who.z * k, sy = who.z * who.sy * k, w = px.w, h = px.h;
  for (const n in pose) J[n] = [x0 + d * pose[n][0] * sx, gy - lift + pose[n][1] * sy];
  mask.fill(0); G.px = px; G.mask = mask;
  if (shadow != null) { const sw = Math.max(10, Math.round(26 - lift * 0.8)); px.dith(Math.round(J.hip[0]) - sw, gy + 1, sw * 2, 3, shadow, 9); }
  G.pass = 0; who.draw(J, d);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) {
    if (!mask[y * w + x + 1]) px.set(x + 1, y, INK); if (!mask[y * w + x - 1]) px.set(x - 1, y, INK);
    if (y + 1 >= h || !mask[(y + 1) * w + x]) px.set(x, y + 1, INK); if (y < 1 || !mask[(y - 1) * w + x]) px.set(x, y - 1, INK);
  }
  G.pass = 1; who.draw(J, d);
}

// A flat, dithered silhouette of a fighter (for afterimages). level 0..16: how dense the dither is.
function drawGhost(px, mask, who, x0, gy, d, pose, k, lift, color, level) {
  const J = {}, sx = who.z * k, sy = who.z * who.sy * k, w = px.w, h = px.h;
  for (const n in pose) J[n] = [x0 + d * pose[n][0] * sx, gy - lift + pose[n][1] * sy];
  mask.fill(0); G.px = px; G.mask = mask; G.pass = 0; who.draw(J, d);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] && BAYER[(y & 3) * 4 + (x & 3)] < level) px.set(x, y, color);
}

// ------------------------------------------------------------ the stage: temple courtyard at dusk
const SKY_DUSK = ['#2a1a4a', '#4a2260', '#7a2f6a', '#b0445e', '#dc6a4c', '#f29a4a', '#f8c660'].map(C);
function lantern(px, x, y, t) {
  const on = Math.floor(t * 6 + x) % 7 !== 0;
  disc(px, x, y + 5, 15, C('#c8642c'), on ? 3 : 2);
  px.rect(x, y - 6, 1, 4, C('#2c1c24')); px.rect(x - 2, y - 2, 5, 1, C('#d8a428'));
  px.rect(x - 4, y - 1, 9, 11, C('#c42c2c')); px.rect(x - 3, y, 2, 9, C(on ? '#f8a04c' : '#e0603c')); px.rect(x - 5, y + 1, 1, 7, C('#c42c2c')); px.rect(x + 5, y + 1, 1, 7, C('#c42c2c'));
  px.rect(x - 2, y + 10, 5, 1, C('#d8a428')); px.rect(x, y + 11, 1, 4, C('#d8a428'));
}
function drawStage(px, gy, t) {
  const w = px.w, h = px.h, hz = 120, DARKC = C('#24132e');
  bands(px, w, hz, SKY_DUSK);
  for (let y = -36; y <= 36; y++) { if (y > 4 && (y % 7) < 2) continue; const half = Math.floor(Math.sqrt(36 * 36 - y * y)); px.rect(192 - half, 84 + y, half * 2, 1, C('#ffe9a0')); }
  ridge(px, hz, w, 18, 14, 47, 6, 13, C('#5a2a55')); ridge(px, hz, w, 6, 6, 29, 3, 9, C('#3c1c44'));
  for (let tier = 0; tier < 5; tier++) {                       // distant pagoda
    const y = hz - 16 - tier * 15, half = 22 - tier * 4, cx = 64;
    px.rect(cx - half + 4, y, (half - 4) * 2, 14, DARKC); px.rect(cx - half - 4, y - 3, (half + 4) * 2, 3, DARKC);
    px.rect(cx - half - 6, y - 4, 3, 2, DARKC); px.rect(cx + half + 3, y - 4, 3, 2, DARKC); px.rect(cx - 1, y + 5, 3, 5, C('#f29a4a'));
  }
  px.rect(63, hz - 96, 2, 12, DARKC);
  // temple wall: tiled roof, plaster, red pillars
  px.rect(0, hz, w, gy - hz, C('#d8c8a8')); px.dith(0, hz + 30, w, gy - hz - 30, C('#b8a888'), 5);
  px.rect(0, hz - 8, w, 9, C('#2c2430')); px.rect(0, hz - 9, w, 1, C('#5c5068'));
  for (let x = 2; x < w; x += 6) px.rect(x, hz - 7, 1, 7, C('#443a4c'));
  px.rect(0, hz + 1, w, 2, C('#7c2420')); px.rect(0, gy - 14, w, 9, C('#7c6c5c')); px.rect(0, gy - 14, w, 1, C('#a49484'));
  for (const x of [24, 120, 250, 346]) { px.rect(x, hz + 1, 12, gy - hz - 6, C('#a8322c')); px.rect(x, hz + 1, 2, gy - hz - 6, C('#d85c48')); px.rect(x + 10, hz + 1, 2, gy - hz - 6, C('#6c1c1c')); px.rect(x - 2, gy - 9, 16, 4, C('#5c5058')); px.rect(x - 1, hz + 3, 14, 2, C('#d8a428')); }
  // round moon gate
  disc(px, 192, gy - 26, 25, C('#7c2420')); disc(px, 192, gy - 26, 22, C('#1c1420')); px.rect(168, gy - 12, 48, 7, C('#1c1420'));
  disc(px, 192, gy - 30, 12, C('#3c2440'), 5);
  for (const x of [84, 300]) lantern(px, x, hz + 12, t);
  // stone courtyard
  px.rect(0, gy - 5, w, h - gy + 5, C('#8c8078')); px.rect(0, gy - 5, w, 1, C('#b8aca0'));
  for (let y = gy + 2, n = 0; y < h; y += 6 + n * 2, n++) px.rect(0, y, w, 1, C('#665c5c'));
  for (let i = -9; i <= 9; i++) for (let y = gy - 4; y < h; y++) px.set(192 + i * (26 + (y - gy) * 1.2), y, C('#665c5c'));
  px.dith(0, gy + 8, w, h - gy - 8, C('#786c68'), 5);
}
