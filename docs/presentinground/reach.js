/* Within reach: the designer's two hands exactly as drawn, dots and dashes in blue, standing still.
 * Only their density moves: soft bands of thinning flow in from the left and right edges at the
 * same time, towards the reaching fingers, over and over.
 *
 *   const r = Reach(canvas, window.HANDS);  r.stop();
 *
 * The canvas covers the 1920x1080 stage; it is drawn in stage units, scaled to its pixel size.
 * HANDS (media/hands/hands-data.js) is the frame's marks: dots [x, y] and dashes [x1, y1, x2, y2].
 */
(function () {
  const W = 1920, BLUE = '#0088F5';
  const PERIOD = 5;          // seconds for a band to travel from an edge to the middle
  const BANDS = 1.15;        // bands across each half of the screen
  const MID = 0.62, SWING = 0.38;                              // density runs between MID-SWING and MID+SWING
  const SOFT = 0.14;         // how gradually a mark fades as the density passes it
  const LEVELS = 6;          // opacity steps
  const TAU = 2 * Math.PI;

  function prepare(H) {
    let seed = 11; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const n = H.dots.length + H.pills.length;
    const u = new Float32Array(n), rank = new Float32Array(n);  // distance in from the nearest side (0 edge, 1 middle); each mark's place in the thinning
    H.dots.forEach(([x], i) => { u[i] = Math.min(x, W - x) / (W / 2); rank[i] = rnd(); });
    H.pills.forEach(([a, , c], j) => { const i = H.dots.length + j, x = (a + c) / 2; u[i] = Math.min(x, W - x) / (W / 2); rank[i] = rnd(); });
    return { H, n, u, rank, level: new Uint8Array(n) };
  }

  let cache = null;
  window.Reach = function (canvas, H) {
    if (!cache) cache = prepare(H);
    const ctx = canvas.getContext('2d'), P = cache, D = H.dots, Q = H.pills, nd = D.length, t0 = performance.now();
    let raf;
    const frame = (now) => {
      const t = (now - t0) / 1000, k = canvas.width / W;
      // each mark's opacity: the local density, against the mark's rank
      for (let i = 0; i < P.n; i++) {
        const density = MID + SWING * Math.cos(TAU * (BANDS * P.u[i] - t / PERIOD));
        const a = Math.min(1, Math.max(0, (density - P.rank[i]) / SOFT + 0.5));
        P.level[i] = Math.round(a * LEVELS);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.fillStyle = ctx.strokeStyle = BLUE; ctx.lineCap = 'round'; ctx.lineWidth = H.sw;
      for (let L = 1; L <= LEVELS; L++) {
        ctx.globalAlpha = L / LEVELS;
        ctx.beginPath();
        for (let i = 0; i < nd; i++) if (P.level[i] === L) { const x = D[i][0], y = D[i][1]; ctx.moveTo(x + H.r, y); ctx.arc(x, y, H.r, 0, 6.2832); }
        ctx.fill();
        ctx.beginPath();
        for (let j = 0; j < Q.length; j++) if (P.level[nd + j] === L) { const q = Q[j]; ctx.moveTo(q[0], q[1]); ctx.lineTo(q[2], q[3]); }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return { stop() { cancelAnimationFrame(raf); } };
  };
})();
