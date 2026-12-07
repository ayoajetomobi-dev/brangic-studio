/* The hub's voice orb, live (a port of ../animation/story/voiceorb.js to the browser): a sphere of the
 * logo's marks, 0s (dots) and 1s (pills), denser at the poles, turning slowly and drifting. A live
 * loudness (0..1) makes the surface ripple and swell and the marks brighten; the bright caps bloom.
 * At rest it is white. As it reacts, the marks that move take on the brand gradient (blue, pink, yellow,
 * across the orb at 120deg like Sweep), blending in with the reaction and back to white as it settles.
 *
 *   const v = VoiceOrb(canvas, { x: 526, y: 540, size: 760, level: () => mic });   // in 1920x1080 stage units
 *   v.start() / v.stop()
 */
(function () {
  function VoiceOrb(canvas, opt = {}) {
    const o = Object.assign({ x: 526, y: 540, size: 760, count: 6000, loop: 8, level: () => 0, ink: '#fff', gradient: ['#0088F5', '#FA67A7', '#F5BD1A'] }, opt);
    const ctx = canvas.getContext('2d');
    const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), white = hex(o.ink.length === 4 ? '#ffffff' : o.ink);
    const G = o.gradient.map(hex), TL = 32, AL = 12;
    const ramp = (t) => { t = Math.max(0, Math.min(1, t)) * (G.length - 1); const i = Math.min(G.length - 2, Math.floor(t)), f = t - i; return G[i].map((v, k) => v + (G[i + 1][k] - v) * f); };
    const PAL = Array.from({ length: TL }, (_, ti) => { const c = ramp(ti / (TL - 1));
      return Array.from({ length: AL }, (_, ai) => { const a = ai / (AL - 1); return `rgb(${white.map((w, k) => Math.round(w + (c[k] - w) * a)).join(',')})`; }); });
    const DX = Math.sin(120 * Math.PI / 180), DY = -Math.cos(120 * Math.PI / 180);   // CSS 120deg: right and down
    const glowC = document.createElement('canvas'), gctx = glowC.getContext('2d');

    // particles, as in voiceorb.js (same seed, same distribution)
    let seed = 3; const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const P = [];
    while (P.length < o.count) {
      const y = 2 * rand() - 1, a = 2 * Math.PI * rand(), r = Math.sqrt(1 - y * y);
      if (rand() * 26 > 1 + 25 * Math.pow(Math.abs(y), 24)) continue;      // bright caps at the poles
      P.push({ x: r * Math.cos(a), y, z: r * Math.sin(a), shell: (rand() - 0.5) * 0.05, size: 0.85 + rand() * rand() * 1.4, light: 0.6 + 0.4 * rand(), ph: rand(), one: rand() < 0.45, wg: (rand() + rand() + rand() - 1.5) * 0.35 });
    }
    const hash3 = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1; };
    function noise(x, y, z) {
      const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
      const s = (t) => t * t * t * (t * (t * 6 - 15) + 10), u = s(xf), v = s(yf), w = s(zf), L = (a, b, t) => a + (b - a) * t;
      const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
      return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
    }

    const CAM = 4.5, TILT = 0.38, cT = Math.cos(TILT), sT = Math.sin(TILT);
    const U = o.size / 1080;                               // the original was drawn at 1080 and shown at 760
    let e = 0;
    function frame(t) {
      const W = canvas.width, H = canvas.height, k = W / 1920;
      const lv = Math.max(0, Math.min(1, o.level()));
      e += (lv - e) * (lv > e ? 0.55 : 0.12);              // fast attack, slow release, as the original envelope
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      const L = o.loop, ph = (2 * Math.PI * t) / L, c1 = Math.cos(ph), s1 = Math.sin(ph), c3 = Math.cos(3 * ph), s3 = Math.sin(3 * ph);
      const ct = Math.cos(ph), st = Math.sin(ph), R = 0.3 * o.size * (1 + 0.05 * e);
      ctx.fillStyle = ctx.strokeStyle = o.ink; ctx.lineCap = 'round';
      for (const p of P) {
        const drift = 0.018 * noise(p.x * 1.6 + 1.3 * c1, p.y * 1.6 + 1.3 * s1, p.z * 1.6 + 7);
        const rn = noise(p.x * 3.2 + 2 * c3 + 11, p.y * 3.2 + 2 * s3, p.z * 3.2 - 4), ripple = e * 0.13 * rn;
        const m = 1 + p.shell + drift + ripple;
        const x = (p.x * ct + p.z * st) * m, z = (-p.x * st + p.z * ct) * m, y = p.y * m;
        const y2 = y * cT - z * sT, z2 = y * sT + z * cT;
        const persp = CAM / (CAM - z2), sx = o.x + x * R * persp, sy = o.y - y2 * R * persp;
        // colour: where it sits across the orb (and how it is moving) picks the hue; how hard it reacts picks how much
        const along = 0.5 + 0.5 * ((sx - o.x) * DX + (sy - o.y) * DY) / (R * 1.05) + rn * 0.22;
        const amount = Math.min(1, e * 2.2) * (0.6 + 0.8 * Math.abs(rn));
        ctx.fillStyle = ctx.strokeStyle = amount < 0.04 ? o.ink : PAL[Math.round(Math.max(0, Math.min(1, along)) * (TL - 1))][Math.round(Math.min(1, amount) * (AL - 1))];
        const front = (z2 + 1) / 2, twinkle = 0.85 + 0.15 * Math.sin(2 * Math.PI * (p.ph + (3 * t) / L));
        ctx.globalAlpha = Math.min(1, p.light * (0.55 + 0.45 * front) * twinkle * (1.15 + 0.45 * e));
        const g = 2.2 * p.size * U * persp * (1 + 0.2 * e);
        if (!p.one) { ctx.beginPath(); ctx.arc(sx, sy, g / 2, 0, 2 * Math.PI); ctx.fill(); continue; }
        const facing = Math.max(0, z2 / Math.max(1e-6, Math.hypot(x, y2, z2))), half = Math.max(0, (1.9 * g * (1 - 0.4 * (1 - facing))) / 2 - 0.4 * g);
        const ang = Math.atan2(sy - o.y, sx - o.x) + p.wg, ux = Math.cos(ang) * half, uy = Math.sin(ang) * half;
        ctx.lineWidth = 0.8 * g; ctx.beginPath(); ctx.moveTo(sx - ux, sy - uy); ctx.lineTo(sx + ux, sy + uy); ctx.stroke();
      }
      // bloom: the marks, blurred at quarter size, added back (the caps glow)
      const gw = Math.ceil(W / 4), gh = Math.ceil(H / 4);
      if (glowC.width !== gw || glowC.height !== gh) { glowC.width = gw; glowC.height = gh; }
      gctx.clearRect(0, 0, gw, gh); gctx.filter = `blur(${(13 * U * k) / 4 * (1080 / 760)}px)`; gctx.drawImage(canvas, 0, 0, gw, gh); gctx.filter = 'none';
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, 0.75 + 0.45 * e);
      ctx.drawImage(glowC, 0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }
    let raf = 0, t0 = 0;
    const loop = (now) => { frame((now - t0) / 1000); raf = requestAnimationFrame(loop); };
    return { frame, start() { if (!raf) { t0 = performance.now(); raf = requestAnimationFrame(loop); } }, stop() { cancelAnimationFrame(raf); raf = 0; } };
  }
  window.VoiceOrb = VoiceOrb;
})();
