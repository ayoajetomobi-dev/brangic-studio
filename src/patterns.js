/* Round's six patterns, as shown in the brand presentation (same engine, same marks for the same seed).
 * A pattern is three fields over a 1920x1080 frame: how dense the marks are, which way the pills point, and
 * how many of them are 1s. Candidates sit on a jittered grid; each is kept by its density.
 */
const ComputPatterns = (() => {
const W = 1920, H = 1080;
function rng(s) { return () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// smooth value noise
function noise2(seed) {
  const R = rng(seed), P = new Float32Array(512 * 512).map(() => R());
  const at = (i, j) => P[((j & 511) << 9) | (i & 511)], sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = sm(x - i), v = sm(y - j);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v; };
}
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// marks: {x, y, a (pill angle), one (true = pill), s (size scale), p (density there)}
function field(R, { step = 5.6, jitter = 1, density, angle, ones = () => 0.6, size = () => 1 }) {
  const out = [];
  for (let y = -step; y < H + step; y += step) for (let x = -step; x < W + step; x += step) {
    const px = x + (R() - 0.5) * step * jitter, py = y + (R() - 0.5) * step * jitter;
    const d = density(px, py);
    if (R() < d) out.push({ x: px, y: py, a: angle(px, py, R), one: R() < ones(px, py), s: size(px, py), p: d });
  }
  return out;
}

// ---------- the set ----------
// The grammar (from the brand designer's pattern): one simple form; every band has one crisp edge and
// thins out away from it; the 1s all stand upright; one colour, lots of space.
const UP = () => Math.PI / 2;
const fade = (d, L, peak = 0.46, p = 1.75) => (d < 0 ? 0 : peak * Math.pow(clamp(1 - d / L), p));
const softAbs = (v, r) => Math.sqrt(v * v + r * r) - r;               // |v| with a rounded corner
const grammar = (R, N, dens) => field(R, { step: 3.9, jitter: 0.75,
  density: (x, y) => dens(x, y, (N(x / 5, y / 5) - 0.5) * 7),          // a slightly ragged crisp edge, like ink
  angle: (x, y, R) => UP() + (R() - 0.5) * 0.08, ones: () => 0.86, size: () => 0.62 });

const PATTERNS = [
  { key: 'chevron', name: 'Rise', note: 'Doing more with what you already have', make(R, N) {
    const cx = W / 2, sl = 0.58, rr = 110, edge = (x, a) => a + sl * softAbs(x - cx, rr);
    const k = (x) => { const dx = x - cx, g = sl * dx / Math.sqrt(dx * dx + rr * rr); return 1 / Math.sqrt(1 + g * g); };
    return grammar(R, N, (x, y, j) => Math.max(
      fade((edge(x, H * 0.36) - y) * k(x) + j, H * 0.42),                // a band above, crisp underneath
      fade((y - edge(x, H * 0.64)) * k(x) + j, H * 0.78, 0.5, 1.5)));   // a form below, crisp on top
  } },
  { key: 'horizon', name: 'Horizon', note: 'New possibilities coming into view', make(R, N) {
    const cx = W / 2, cy = H * 1.9, RA = cy - H * 0.34, RB = cy - H * 0.64;
    return grammar(R, N, (x, y, j) => { const r = Math.hypot(x - cx, y - cy);
      return Math.max(fade(r - RA + j, H * 0.4), fade(RB - r + j, H * 0.8, 0.5, 1.5)); });
  } },
  { key: 'orb', name: 'Within Reach', note: 'What you have and what is now within reach', make(R, N) {
    const cx = W * 0.6, cy = H * 0.5, RO = H * 0.36, RH = RO * 1.3;
    return grammar(R, N, (x, y, j) => { const r = Math.hypot(x - cx, y - cy);
      return Math.max(fade(RO - r + j, RO * 0.9, 0.5, 1.9), fade(r - RH + j, H * 0.5, 0.4, 1.8)); });
  } },
  { key: 'wave', name: 'Signal', note: 'Connection that works', make(R, N) {
    const A = H * 0.11, f = (Math.PI * 2) / (W * 1.15), ph = 0.9;
    const edge = (x, b) => b + A * Math.sin(x * f + ph), k = (x) => 1 / Math.sqrt(1 + Math.pow(A * f * Math.cos(x * f + ph), 2));
    return grammar(R, N, (x, y, j) => Math.max(
      fade((edge(x, H * 0.38) - y) * k(x) + j, H * 0.36),
      fade((y - edge(x, H * 0.66)) * k(x) + j, H * 0.7, 0.5, 1.5)));
  } },
  { key: 'steps', name: 'Progress', note: 'Advanced tech, made practical step by step', make(R, N) {
    const lv = [H * 0.8, H * 0.58, H * 0.36], w = 46;
    const edge = (x) => lv[0] - (lv[0] - lv[1]) * smooth(W * 0.34 - w, W * 0.34 + w, x) - (lv[1] - lv[2]) * smooth(W * 0.67 - w, W * 0.67 + w, x);
    return grammar(R, N, (x, y, j) => Math.max(fade(y - edge(x) + j, H * 0.62, 0.5, 1.5), fade(edge(x) - H * 0.2 - y + j, H * 0.34)));
  } },
  { key: 'action', name: 'Action', note: 'From understanding to useful action', make(R, N) {
    // scattered 0s on the left; on the right they become 1s, lined up into streams that move one way
    const lift = (x) => H * 0.16 * Math.sin((x / W) * Math.PI * 1.15 - 0.3);   // the streams' gentle curve
    const slope = (x) => Math.atan(H * 0.16 * Math.cos((x / W) * Math.PI * 1.15 - 0.3) * (Math.PI * 1.15 / W));
    const GAP = 24;
    return field(R, {
      step: 5,
      density: (x, y) => { const k = smooth(0.2, 0.72, x / W + (N(x / 120 + 40, y / 120) - 0.5) * 0.14);
        const v = (y - lift(x)) / GAP, line = Math.pow(Math.abs(Math.cos(v * Math.PI)), 18);
        return lerp(0.22 + 0.2 * N(x / 200, y / 200), 0.025 + line * 0.95, k); },
      angle: (x, y, R) => { const k = smooth(0.25, 0.7, x / W); return lerp(R() * Math.PI * 2, slope(x), k); },
      ones: (x, y) => smooth(0.15, 0.62, x / W) * 0.96 + 0.02,
    });
  } },
];

const DOT = 1.75, PILL_W = 2.6, PILL_HALF = 2.5;
const OFFICIAL_SEED = 7;   // the arrangement in the presentation and the pattern files
const _made = new Map();
// a pattern in the engine's own result format, at 1920x1080
function make(key, seed) {
  const id = key + '|' + seed; if (_made.has(id)) return _made.get(id);
  const p = PATTERNS.find((q) => q.key === key) || PATTERNS[0], M = p.make(rng(seed * 101 + p.key.length * 7), noise2(seed + 3));
  const n = M.length, s = n ? M[0].s : 1, peak = p.key === 'action' ? 0.72 : 0.5;   // the mark size is the same across a pattern
  const x = new Float64Array(n), y = new Float64Array(n), ux = new Float64Array(n), uy = new Float64Array(n), half = new Float64Array(n).fill(PILL_HALF * s);
  const shape = new Int8Array(n), dens = new Float32Array(n); let lines = 0;
  M.forEach((m, i) => { x[i] = m.x; y[i] = m.y; ux[i] = Math.cos(m.a); uy[i] = Math.sin(m.a); shape[i] = m.one ? 1 : 0; lines += shape[i]; dens[i] = m.p / peak; });
  const r = { kind: 'pattern', size: W, width: W, height: H, plan: { size: W, grain: 2 * DOT * s, radius: 0 }, grain: 2 * DOT * s, rad: DOT * s, lw: PILL_W * s,
    n, x, y, ux, uy, half, shape, dens, circles: n - lines, lines };
  _made.set(id, r); while (_made.size > 8) _made.delete(_made.keys().next().value);
  return r;
}
return { W, H, PATTERNS, OFFICIAL_SEED, make };
})();
