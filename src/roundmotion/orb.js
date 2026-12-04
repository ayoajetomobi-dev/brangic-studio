/* orb.js — the ROUND orb reveal as a reusable motion model.
 *
 * No files, no ffmpeg, no DOM: give it the Comput engine and a time, get back the marks to
 * draw. Works in Node (require) and in the browser (<script>, then window.Orb).
 *
 *   const orb = Orb.create({ Comput, logo, width: 1920, height: 1080 });
 *   const frame = orb.marks(3.5);          // { dots: [[x, y, r, alpha, id]…], pills: [[ax, ay, bx, by, r, alpha, id]…] }
 *
 * Every particle has a stable id (its index; the 1 is -1, the 0 is -2), so a tool can follow
 * one particle from frame to frame. See README.md for the model.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Orb = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- default timeline (seconds) ----------
  const TIMELINE = {
    total: 9.4,
    Z0: 140,                                   // the camera starts 140x closer than the logo
    slow: [0.9, 4.4], slowShare: 0.35,         // first a gentle pull-back, so the first particles read as 1s and 0s…
    zoom: [2.6, 7.0],                          // …then the rest of the way to the logo, faster
    rot: [3.2, 8.8], turns: 1,                 // one full turn, fastest mid-way, a long soft landing
    cam: [0.03, 8],                            // camera height above the 1 0 (orb radii): just above it, then far back
    spread: 0.35,                              // floating particles also sit out sideways by this share of their height
    lift: [0.034, 0.55], settle: [1.0, 5.8],   // around the 1 0, particles start floating this high (above the camera) and land
  };
  // CSS cubic-bezier control points of each ease
  const EASES = { zoom: [0.3, 0, 0.25, 1], rot: [0.55, 0, 0.2, 1], settle: [0.35, 0, 0.25, 1], slow: [0.42, 0, 0.5, 1] };
  // when the 1 (or the 0) appears, for each intro style
  const INTRO = { smooth: { one: 0.2, zero: 0.35 }, snap: { one: 0.3, zero: 0.55 }, switch: { one: 0.3, zero: 0.62 } };
  // the axis the orb turns about
  const AXES = { globe: [0.22, 1, 0.12], spin: [0, 0, 1] };

  // CSS-style cubic-bezier easing
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t, dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (s) => {
      if (s <= 0) return 0; if (s >= 1) return 1;
      let t = s; for (let i = 0; i < 8; i++) { const e = X(t) - s, d = dX(t); if (Math.abs(e) < 1e-7 || !d) break; t -= e / d; }
      t = Math.min(1, Math.max(0, t)); let lo = 0, hi = 1;
      for (let i = 0; i < 30 && Math.abs(X(t) - s) > 1e-7; i++) { if (X(t) < s) lo = t; else hi = t; t = (lo + hi) / 2; }
      return Y(t);
    };
  }
  const span = (t, [a, b]) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // ---------- the logo ----------
  // The logo's size in px for an orb `orbPx` tall (the logo's orb fills 88% of it).
  const logoSize = (orbPx) => Math.round(orbPx / 0.88);
  // Generates the flat logo with the Comput engine: its 0s and 1s in orb units (-1…1, y up).
  // Takes a few seconds; cache the result (it's plain JSON).
  async function makeLogo(Comput, size) {
    const P = { ...Comput.DEFAULTS, source: 'sphere', growth: 0, minGrain: 0.5, maxMarks: 600000 };
    const r = await Comput.generate(P, size, {});
    const R = r.plan.radius, m = [];
    for (let i = 0; i < r.n; i++) if (r.shape[i] === 0 || r.shape[i] === 1)
      m.push([r.shape[i], (r.x[i] - size / 2) / R, -(r.y[i] - size / 2) / R, Math.atan2(r.uy[i], r.ux[i])]);
    return { S: size, R, grain: r.grain / R, lw: r.lw / R, rad: r.rad / R, marks: m };
  }

  // ---------- the model ----------
  function create(o) {
    const Comput = o.Comput, lg = o.logo, D = Comput.DEFAULTS;
    const W = o.width || 1920, H = o.height || 1080, ORB = o.orb || 0.5;
    const TURN = o.turn || 'globe', STYLE = o.intro || 'switch', SEED = o.seed ?? 41;
    const T = { ...TIMELINE, ...(o.timeline || {}) };
    const E = { ...EASES, ...(o.eases || {}) };
    const easeZoom = bezier(...E.zoom), easeRot = bezier(...E.rot), easeSettle = bezier(...E.settle), easeSlow = bezier(...E.slow);
    const easeIn = (s) => 1 - Math.pow(1 - s, 5);
    const Rs = (ORB * H) / 2;                    // orb radius in px when the camera is home

    function intro(t, which) {
      const t0 = (INTRO[STYLE] || INTRO.snap)[which], u = t - t0;
      if (u <= 0) return 0;
      const back = (x) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };   // a quick overshoot
      if (STYLE === 'smooth') return easeIn(Math.min(1, u / 0.75));
      if (STYLE === 'switch') {                  // flicks on, off, on: a bit being switched
        if (u < 0.05) return 1;
        if (u < 0.1) return 0;
        return u < 0.18 ? back((u - 0.1) / 0.08) : 1;
      }
      return u < 0.2 ? back(u / 0.2) : 1;        // snap: pops in, overshoots a touch, settles
    }

    // ---- shading: measured from the logo itself, fixed to the camera ----
    // marks per unit of ball surface at each point of the view, read off the logo's own marks
    // (so the extra particles match it exactly). With the light moving, the pattern turns with it.
    const TG = 64, TT = new Float64Array(TG * TG);
    (function measure(marks) {
      const C = new Float64Array(TG * TG), A = new Float64Array(TG * TG), cs = 2 / TG;
      for (const [, x, y] of marks) { const i = Math.min(TG - 1, Math.floor((x + 1) / cs)), j = Math.min(TG - 1, Math.floor((y + 1) / cs)); C[j * TG + i]++; }
      for (let j = 0; j < TG; j++) for (let i = 0; i < TG; i++) {        // share of each cell inside the disc
        let inside = 0; for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { const x = -1 + (i + (u + 0.5) / 8) * cs, y = -1 + (j + (v + 0.5) / 8) * cs; if (x * x + y * y < 1) inside++; }
        A[j * TG + i] = (inside / 64) * cs * cs;
      }
      const blur = (G) => {                                                // gaussian, sigma 1 cell
        const k = [0.054, 0.242, 0.399, 0.242, 0.054], ob = new Float64Array(G.length), q = new Float64Array(G.length);
        for (let j = 0; j < TG; j++) for (let i = 0; i < TG; i++) { let s = 0; for (let d = -2; d <= 2; d++) { const ii = i + d; if (ii >= 0 && ii < TG) s += k[d + 2] * G[j * TG + ii]; } ob[j * TG + i] = s; }
        for (let j = 0; j < TG; j++) for (let i = 0; i < TG; i++) { let s = 0; for (let d = -2; d <= 2; d++) { const jj = j + d; if (jj >= 0 && jj < TG) s += k[d + 2] * ob[jj * TG + i]; } q[j * TG + i] = s; }
        return q;
      };
      const Cb = blur(C), Ab = blur(A);
      for (let n = 0; n < TT.length; n++) TT[n] = Ab[n] > 1e-9 ? Cb[n] / Ab[n] : 0;
    })(lg.marks);
    function tone(x, y, nz, lc = 1, ls = 0) {
      const X = x * lc + y * ls, Y = -x * ls + y * lc;                     // view point, turned back with the light
      const fx = Math.min(TG - 1.001, Math.max(0, (X + 1) * TG / 2 - 0.5)), fy = Math.min(TG - 1.001, Math.max(0, (Y + 1) * TG / 2 - 0.5));
      const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * TG + i;
      return ((TT[k] * (1 - u) + TT[k + 1] * u) * (1 - v) + (TT[k + TG] * (1 - u) + TT[k + TG + 1] * u) * v) * nz;
    }

    // ---- the particles (built once) ----
    const B = (function build() {
      const g = lg.grain, lw = lg.lw, rand = Comput.rng(SEED);
      let Tmax = 0; const n = 600;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = -1 + (2 * (i + 0.5)) / n, y = -1 + (2 * (j + 0.5)) / n, r2 = x * x + y * y; if (r2 >= 1) continue;
        const t = tone(x, y, Math.sqrt(1 - r2)); if (t > Tmax) Tmax = t;
      }
      // the 1 and the 0, side by side at the centre
      const pair = { one: { x: -0.7 * g, h: (1.9 * g - lw) / 2, r: lw / 2 }, zero: { x: 0.7 * g, r: g / 2 } };
      const clear = (x, y, half, a, r) => {   // does a mark come too close to the pair?
        const ax = x - Math.cos(a) * half, ay = y + Math.sin(a) * half, bx = x + Math.cos(a) * half, by = y - Math.sin(a) * half;
        const segPt = (px, py) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1e-12; let t = ((px - ax) * dx + (py - ay) * dy) / L; t = Math.max(0, Math.min(1, t)); return Math.hypot(ax + t * dx - px, ay + t * dy - py); };
        const air = 0.35 * g;
        let dOne = Infinity; for (const k of [-1, -0.5, 0, 0.5, 1]) dOne = Math.min(dOne, segPt(pair.one.x, k * pair.one.h));
        return dOne < r + pair.one.r + air || segPt(pair.zero.x, 0) < r + pair.zero.r + air;
      };
      const halfOf = (shape, nz) => (shape === 1 ? Math.max((g * D.lineLength * (1 - D.foreshorten * (1 - nz))) / 2 - lw / 2, 0) : 0);

      // body-frame particles: x, y, z, u (shading threshold), shape, wiggle, fixed angle flag, reveal jitter
      // RW: logo marks at the very rim, which pile up at the edge of the flat logo. Once the ball turns
      // they hand over to stand-ins (ST), or the edge of the flat logo shows as a line across the ball.
      const X = [], Y = [], Z = [], U = [], SH = [], WG = [], FX = [], JT = [], RW = [], ST = [], LG = [];
      const rimW = (nz) => (TURN === 'globe' ? 1 - smooth(0.15, 0.45, nz) : 0);
      let lines = 0, kept = 0;
      for (const [s, x, y, a] of lg.marks) {
        const nz = Math.sqrt(Math.max(0, 1 - x * x - y * y));
        if (Math.hypot(x, y) < 6 * g && clear(x, y, halfOf(s, nz), a, s === 1 ? lw / 2 : g / 2)) continue;
        const rr = Math.hypot(x, y), radial = Math.atan2(-y, x);
        X.push(x); Y.push(y); Z.push(nz); U.push(rand() * tone(x, y, nz) / Tmax); SH.push(s);
        if (rr > 0.03) { WG.push(a - radial); FX.push(0); } else { WG.push(a); FX.push(1); }
        JT.push(rand()); RW.push(rimW(nz)); ST.push(0); LG.push(1); if (s === 1) lines++; kept++;
      }
      const NL = kept, lineShare = lines / kept;
      // the extra particles: an even spread over the whole ball (front only when it never turns away)
      const NF = Math.round(Tmax * 4 * Math.PI), golden = Math.PI * (3 - Math.sqrt(5));
      const sp = Math.sqrt((4 * Math.PI) / NF), backToo = TURN === 'globe';
      for (let i = 0; i < NF; i++) {
        let z = 1 - (2 * (i + 0.5)) / NF, r = Math.sqrt(1 - z * z), ph = i * golden;
        let x = r * Math.cos(ph), y = r * Math.sin(ph);
        x += (rand() - 0.5) * 0.7 * sp; y += (rand() - 0.5) * 0.7 * sp; z += (rand() - 0.5) * 0.7 * sp;
        const k = Math.hypot(x, y, z); x /= k; y /= k; z /= k;
        if (z < 0 && !backToo) continue;
        const u = rand();
        let st = 0;
        if (z > 0 && u < tone(x, y, z) / Tmax) {                  // the logo's own marks are here…
          if (rand() >= rimW(z)) continue; st = 1;                // …except at the rim, once the ball turns
        }
        if (Math.hypot(x, y) < 1.4 * g && z > 0) continue;        // leave the pair room
        X.push(x); Y.push(y); Z.push(z); U.push(u); SH.push(rand() < lineShare ? 1 : 0);
        WG.push((rand() + rand() + rand() - 1.5) * 2 * (D.wiggle * Math.PI / 180)); FX.push(0); JT.push(rand()); RW.push(0); ST.push(st); LG.push(0);
      }
      const N = X.length, f = (a) => Float64Array.from(a);
      const HS = new Float64Array(N); for (let i = 0; i < N; i++) HS[i] = rand();
      const LH = new Float64Array(N); for (let i = 0; i < N; i++) LH[i] = (T.lift[0] + (T.lift[1] - T.lift[0]) * Math.pow(rand(), 1.5)) * (1 - smooth(0.2, 0.75, Math.acos(Math.min(1, Z[i]))));
      return { N, NL, X: f(X), Y: f(Y), Z: f(Z), U: f(U), SH: Uint8Array.from(SH), WG: f(WG), FX: Uint8Array.from(FX), JT: f(JT), RW: f(RW), ST: Uint8Array.from(ST), LG: Uint8Array.from(LG), HS, LH, Tmax, g, lw, pair, halfOf };
    })();

    // ---- camera and motion at time t ----
    function rotation(t) {
      const a = -2 * Math.PI * T.turns * (1 - easeRot(span(t, T.rot)));
      if (TURN === 'light') return { M: [1, 0, 0, 0, 1, 0, 0, 0, 1], light: a, a };
      let [ax, ay, az] = o.axis || AXES[TURN] || AXES.spin;
      const n = Math.hypot(ax, ay, az); ax /= n; ay /= n; az /= n;
      const c = Math.cos(a), s = Math.sin(a), C = 1 - c;
      return { M: [c + ax * ax * C, ax * ay * C - az * s, ax * az * C + ay * s,
        ay * ax * C + az * s, c + ay * ay * C, ay * az * C - ax * s,
        az * ax * C - ay * s, az * ay * C + ax * s, c + az * az * C], light: 0, a };
    }
    function state(t) {
      // a real camera: it starts just above the 1 0 and pulls straight back. z is how much the 1 0 is
      // magnified; w is 1 / the camera's distance from the orb's centre (0 at the end: the flat logo)
      const ez = T.slowShare * easeSlow(span(t, T.slow)) + (1 - T.slowShare) * easeZoom(span(t, T.zoom)), z = Math.exp(Math.log(T.Z0) * (1 - ez));
      const c = Math.exp(Math.log(T.cam[0]) + (Math.log(T.cam[1]) - Math.log(T.cam[0])) * ez);
      const w = (1 / (1 + c)) * (1 - smooth(T.zoom[1] - 1.4, T.zoom[1], t)), mag = z * (1 - w);
      const { M, light, a } = rotation(t);
      const settle = easeSettle(span(t, T.settle));
      const hand = smooth(0.02, 0.35, Math.abs(a));               // rim hand-over (see build)
      return { t, z, w, mag, a, M, settle, hand, lx: Math.cos(light), ly: Math.sin(light), tx: 0, ty: 0, one: intro(t, 'one'), zero: intro(t, 'zero') };
    }
    // a point in front of the camera -> [screen x, screen y, px per orb radius], or null behind it
    function project(st, x, y, z) {
      const den = 1 - z * st.w; if (den < 2e-3) return null;
      const s = (Rs * st.mag) / den;
      return [W / 2 + (x - st.tx) * s, H / 2 - (y - st.ty) * s, s];
    }

    // marks for one moment, in px: dots [x, y, r, alpha, id] and pills [ax, ay, bx, by, r, alpha, id]
    function marksAt(st) {
      const { M, w, settle, hand, lx, ly } = st, dots = [], pills = [], BIG = 0.05 * H;
      const pr = (bx, by) => {          // a point of the ball's surface on screen
        const bz = Math.sqrt(Math.max(0, 1 - bx * bx - by * by));
        return project(st, M[0] * bx + M[1] * by + M[2] * bz, M[3] * bx + M[4] * by + M[5] * bz, M[6] * bx + M[7] * by + M[8] * bz);
      };
      const big = [];                   // particles right in front of the lens, drawn last
      const put = (to, i, ax, ay, bx, by, r) => to.push(B.SH[i] === 0 ? [ax, ay, r, 1, i] : [ax, ay, bx, by, r, 1, i]);
      for (let i = 0; i < B.N; i++) {
        const x = B.X[i], y = B.Y[i], zz = B.Z[i];
        const rz = M[6] * x + M[7] * y + M[8] * zz; if (rz <= w) continue;      // the far side of the ball
        const rx = M[0] * x + M[1] * y + M[2] * zz, ry = M[3] * x + M[4] * y + M[5] * zz;
        // floating above its place on the ball until it lands; the camera flies back through them
        const hh = B.LH[i] * (1 - settle), lift = 1 + hh;
        let fx = rx * lift, fy = ry * lift, fz = rz * lift;
        if (hh > 0) {                  // and out sideways, away from the 1 0
          const q = Math.hypot(x, y) || 1, ox = (x / q) * hh * T.spread, oy = (y / q) * hh * T.spread;
          fx += M[0] * ox + M[1] * oy; fy += M[3] * ox + M[4] * oy; fz += M[6] * ox + M[7] * oy;
        }
        const P = project(st, fx, fy, fz); if (!P) continue;
        const [sx, sy, s] = P, mg = 4 * B.g * s + 2;
        if (sx < -mg || sx > W + mg || sy < -mg || sy > H + mg) continue;
        // shading: drawn where the ball is darker than the particle's own number
        if (tone(rx, ry, rz, lx, ly) / B.Tmax < B.U[i]) continue;
        // the rim hand-over
        if (B.RW[i] > 0 ? B.HS[i] < hand * B.RW[i] : B.ST[i] && B.HS[i] >= hand) continue;
        // right in front of the lens a particle would be huge: it stops growing and flies out of frame
        const cap = Math.min(1, BIG / ((B.g / 2) * s)), rr = (B.g / 2) * s * cap;
        const to = cap < 1 ? big : null;
        if (B.SH[i] === 0) { (to || dots).push([sx, sy, rr, 1, i]); continue; }
        const ang = B.FX[i] ? B.WG[i] : Math.atan2(-ry, rx) + B.WG[i];
        const half = B.halfOf(1, rz) * s * cap, ux = Math.cos(ang) * half, uy = Math.sin(ang) * half;
        (to || pills).push([sx - ux, sy - uy, sx + ux, sy + uy, (B.lw / 2) * s * cap, 1, i]);
      }
      for (const c of big) (c.length === 5 ? dots : pills).push(c);
      // the 1 and the 0, upright on the surface
      const P = B.pair;
      if (st.one > 0) {
        const s = st.one, a = pr(P.one.x, -P.one.h * s), b = pr(P.one.x, P.one.h * s);
        if (a && b) pills.push([a[0], a[1], b[0], b[1], P.one.r * a[2] * s, 1, -1]);
      }
      if (st.zero > 0) { const c = pr(P.zero.x, 0); if (c) dots.push([c[0], c[1], P.zero.r * c[2] * st.zero, 1, -2]); }
      return { dots, pills };
    }
    const marks = (t) => marksAt(state(t));

    // how fast the ball's surface moves under fixed points of the screen, px over dt: [average, max]
    function flow(t, dt) {
      const probes = [[0, 0], [-500, 0], [500, 0], [0, -350], [0, 350], [-350, -250], [350, 250]];
      const hit = (st, sx, sy) => {     // the ball's surface under a screen point, in ball coordinates
        const u = (sx - W / 2) / (Rs * st.mag), v = -(sy - H / 2) / (Rs * st.mag);
        let z = 1, x = 0, y = 0;
        for (let k = 0; k < 30; k++) { x = st.tx + u * (1 - z * st.w); y = st.ty + v * (1 - z * st.w); const r2 = x * x + y * y; if (r2 >= 1) return null; z = Math.sqrt(1 - r2); }
        const M = st.M; return [M[0] * x + M[3] * y + M[6] * z, M[1] * x + M[4] * y + M[7] * z, M[2] * x + M[5] * y + M[8] * z];
      };
      const a = state(t), b = state(t + dt); let mx = 0, n = 0, sum = 0;
      for (const [dx, dy] of probes) {
        const p = hit(a, W / 2 + dx, H / 2 + dy); if (!p) continue;
        const M = b.M, q = project(b, M[0] * p[0] + M[1] * p[1] + M[2] * p[2], M[3] * p[0] + M[4] * p[1] + M[5] * p[2], M[6] * p[0] + M[7] * p[1] + M[8] * p[2]);
        if (!q) continue; const d = Math.hypot(q[0] - W / 2 - dx, q[1] - H / 2 - dy); mx = Math.max(mx, d); sum += d; n++;
      }
      return [n ? sum / n : 0, mx];
    }
    // the moments a frame's shutter is open for, as a list of mark sets: centred on t, `shutter`
    // of a frame long (0.5 = 180°), enough moments that a particle moves about 1.5 px between them
    function shutter(t, fps, { min = 8, max = 48, angle = 0.5 } = {}) {
      if (min <= 1) return [marks(t)];
      const sh = angle / fps, n = Math.max(min, Math.min(max, Math.ceil(flow(t - sh / 2, sh)[1] * 1.2)));
      const out = [];
      for (let k = 0; k < n; k++) {
        const st = state(t + ((k + 0.5) / n - 0.5) * sh);
        if (STYLE === 'switch') { st.one = intro(t, 'one'); st.zero = intro(t, 'zero'); }   // the switch stays crisp: on or off, never grey
        out.push(marksAt(st));
      }
      return out;
    }

    return { width: W, height: H, Rs, timeline: T, particles: B, count: B.N, logoCount: B.NL,
      state, project, marksAt, marks, flow, shutter, tone: (x, y, nz, lc, ls) => tone(x, y, nz, lc, ls) / B.Tmax };
  }

  // ---------- raster ----------
  // Ink coverage of one frame, or of several moments of it (motion blur): 2x supersampled, then
  // averaged. Returns { acc, n }: a pixel's coverage (0…1) is acc[y * width + x] / n.
  let buf = null;
  function coverage(list, width, height, ss = 2) {
    if (!Array.isArray(list)) list = [list];
    const RW = width * ss, RH = height * ss;
    if (!buf || buf.w !== width || buf.h !== height || buf.ss !== ss) buf = { w: width, h: height, ss, ink: new Float32Array(RW * RH), acc: new Float32Array(width * height) };
    const { ink, acc } = buf;
    acc.fill(0);
    for (const { dots, pills } of list) {
      ink.fill(0);
      const cap = (ax, ay, bx, by, r, al) => {
        ax *= ss; ay *= ss; bx *= ss; by *= ss; r *= ss;
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r - 1)), x1 = Math.min(RW - 1, Math.ceil(Math.max(ax, bx) + r + 1));
        const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r - 1)), y1 = Math.min(RH - 1, Math.ceil(Math.max(ay, by) + r + 1));
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const px = x + 0.5 - ax, py = y + 0.5 - ay; let t = L ? (px * dx + py * dy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const d = Math.hypot(px - t * dx, py - t * dy), cov = r - d + 0.5;
          if (cov <= 0) continue; const v = (cov > 1 ? 1 : cov) * al, o = y * RW + x; if (v > ink[o]) ink[o] = v;
        }
      };
      for (const [x, y, r, a] of dots) cap(x, y, x, y, r, a);
      for (const [ax, ay, bx, by, r, a] of pills) cap(ax, ay, bx, by, r, a);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        let v = 0; for (let b = 0; b < ss; b++) for (let a = 0; a < ss; a++) v += ink[(ss * y + b) * RW + ss * x + a];
        acc[y * width + x] += v / (ss * ss);
      }
    }
    return { acc, n: list.length };
  }

  // ---------- SVG of one frame ----------
  // Whole numbers in tenths of a px, marks grouped by size and ordered in bands across the frame,
  // each written relative to the last: the same picture in far fewer bytes.
  function svg({ dots, pills }, { width, height, ink = '#000000', background = null } = {}) {
    const groups = new Map(), q = (v) => Math.round(v * 10);
    const key = (kind, r, a) => `${kind}|${Math.max(0.01, Math.round(r * 200) / 100).toFixed(2)}|${Math.round(a * 10) / 10}`;   // diameter to 0.01 px
    const add = (k, m) => { let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(m); };
    for (const [x, y, r, a] of dots) if (a >= 0.05) add(key('d', r, a), [q(x), q(y)]);
    for (const [ax, ay, bx, by, r, a] of pills) if (a >= 0.05) add(key('p', r, a), [q(ax), q(ay), q(bx), q(by)]);
    const num = (v, first) => (v < 0 || first ? '' + v : ' ' + v), band = 60;
    let body = '';
    for (const [k, list] of groups) {
      const [kind, dia, a] = k.split('|');
      list.sort((m, n) => { const bm = Math.floor(m[1] / band), bn = Math.floor(n[1] / band); return bm - bn || (bm % 2 ? n[0] - m[0] : m[0] - n[0]); });
      let d = '', cx = 0, cy = 0;
      for (const m of list) {
        d += (d ? 'm' : 'M') + num(m[0] - cx, true) + num(m[1] - cy);
        if (kind === 'd') { d += 'h1'; cx = m[0] + 1; cy = m[1]; }
        else { d += 'l' + num(m[2] - m[0], true) + num(m[3] - m[1]); cx = m[2]; cy = m[3]; }
      }
      body += `<path stroke-width="${+(10 * dia).toFixed(1)}"${+a < 1 ? ` stroke-opacity="${a}"` : ''} d="${d}"/>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
      (background ? `<rect width="${width}" height="${height}" fill="${background}"/>` : '') +
      `<g transform="scale(.1)" fill="none" stroke="${ink}" stroke-linecap="round">${body}</g></svg>`;
  }

  return { TIMELINE, EASES, INTRO, AXES, bezier, logoSize, makeLogo, create, coverage, svg };
});
