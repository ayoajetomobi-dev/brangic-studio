#!/usr/bin/env node
/* Renders the orb reveal to MP4 (with motion blur), PNG stills or SVG frames, using orb.js.
 * Needs Node 18+ and ffmpeg on the PATH.
 *
 *   node render.js                          # the 60 fps MP4
 *   node render.js --fps 30 --svg --blur 1  # SVG frames (and a quick MP4 without blur)
 *   node render.js --still 3.5              # one frame as a PNG
 *   node render.js --alpha                  # transparent background: ProRes 4444 .mov for After Effects
 *   node render.js --timing timing.json     # with timing saved from player.html
 *   node render.js --table                  # the camera, zoom and turn over time, as numbers
 */
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const Comput = require(fs.existsSync(path.join(__dirname, 'engine.js')) ? './engine.js' : '../engine.js'), Orb = require('./orb.js');

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const W = +opt('w', 1920), H = +opt('h', 1080), FPS = +opt('fps', 60), ORB = +opt('orb', 0.5);
const TURN = opt('turn', 'globe'), INK = opt('ink', 'black'), SVG = !!opt('svg', false), BG = opt('bg', 'off') === 'on';
const STYLE = opt('intro', 'switch'), UNTIL = +opt('until', 0), BLUR = +opt('blur', 8), STILL = opt('still', null), OUT = path.resolve(opt('out', '.'));
// --alpha: a transparent background (ProRes 4444 .mov, PNG stills with alpha) for After Effects
const ALPHA = !!opt('alpha', false);
const FG = INK === 'white' ? [255, 255, 255] : [0, 0, 0], BGC = INK === 'white' ? [0, 0, 0] : [255, 255, 255];
const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
// timing from a JSON file: --timing timing.json, as saved by player.html ({ timeline, eases }),
// or just the timeline values to change, e.g. {"total": 7, "rot": [2.5, 6.8]}
const TJ = opt('timing', null) ? JSON.parse(fs.readFileSync(opt('timing'), 'utf8')) : {};
const TL = TJ.timeline || (TJ.eases ? {} : TJ), EA = TJ.eases || {};

async function logo() {
  const S = Orb.logoSize(ORB * H), cache = path.join(__dirname, `.logo-${S}.json`);
  if (fs.existsSync(cache)) return JSON.parse(fs.readFileSync(cache, 'utf8'));
  process.stdout.write(`generating the logo at ${S} px… `);
  const keep = setInterval(() => {}, 1000);
  const lg = await Orb.makeLogo(Comput, S);
  clearInterval(keep);
  fs.writeFileSync(cache, JSON.stringify(lg));
  console.log(lg.marks.length, 'marks');
  return lg;
}

// ---------- raster (Orb.coverage: 2x supersampled, then averaged) ----------
const SS = +(process.env.SS || 2);
function raster(list) {             // one frame, or several moments of it (motion blur), averaged
  const { acc, n } = Orb.coverage(list, W, H, SS);
  if (ALPHA) {                       // the ink colour everywhere, its coverage as alpha (straight)
    const out = Buffer.alloc(W * H * 4);
    for (let p = 0; p < W * H; p++) { const q = 4 * p; out[q] = FG[0]; out[q + 1] = FG[1]; out[q + 2] = FG[2]; out[q + 3] = Math.round(255 * Math.min(1, acc[p] / n)); }
    return out;
  }
  const out = Buffer.alloc(W * H * 3);
  for (let p = 0; p < W * H; p++) { const v = acc[p] / n, q = 3 * p; for (let c = 0; c < 3; c++) out[q + c] = Math.round(BGC[c] + (FG[c] - BGC[c]) * v); }
  return out;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const orb = Orb.create({ Comput, logo: await logo(), width: W, height: H, orb: ORB, turn: TURN, intro: STYLE, timeline: TL, eases: EA });
  console.log(`logo marks ${orb.logoCount}, extra ${orb.count - orb.logoCount}`);
  const T = orb.timeline, svg = (fr) => Orb.svg(fr, { width: W, height: H, ink: hex(FG), background: BG ? hex(BGC) : null });
  const blurred = (t) => orb.shutter(t, FPS, { min: BLUR });
  const ff = (args) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', ALPHA ? 'rgba' : 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-', ...args], { stdio: ['pipe', 'inherit', 'inherit'] });

  if (opt('motion', false)) {        // how fast the surface moves under fixed points of the screen (px per frame at 60 fps)
    for (let f = 6; f <= T.total * 60; f += 6) {
      const b = orb.state(f / 60), [avg, mx] = orb.flow((f - 1) / 60, 1 / 60);
      console.log((f / 60).toFixed(2), 'zoom', b.z.toFixed(1).padStart(6), 'avg', avg.toFixed(1).padStart(6), 'max', mx.toFixed(1).padStart(6), '#'.repeat(Math.min(70, Math.round(avg / 2))));
    }
    return;
  }
  if (opt('table', false)) {
    for (let t = 0; t <= T.total + 1e-9; t += 0.25) { const f = orb.state(t); console.log(t.toFixed(2), 'zoom', f.z.toFixed(1).padStart(6), 'turn', (f.a * 180 / Math.PI).toFixed(1).padStart(7), 'cam', (1 / Math.max(f.w, 1e-9) - 1).toFixed(3).padStart(8), 'settle', f.settle.toFixed(2)); }
    return;
  }
  if (STILL !== null) {
    for (const t of String(STILL).split(',').map(Number)) {
      const fr = orb.marks(t), p = ff(['-frames:v', '1', path.join(OUT, `still-${t.toFixed(2)}.png`)]);
      if (SVG) fs.writeFileSync(path.join(OUT, `still-${t.toFixed(2)}.svg`), svg(fr));
      p.stdin.end(raster(blurred(t))); await new Promise((r) => p.on('close', r));
      console.log(`t ${t}  zoom ${orb.state(t).z.toFixed(2)}  marks ${fr.dots.length + fr.pills.length}`);
    }
    return;
  }
  const frames = Math.round((UNTIL || T.total) * FPS), dir = path.join(OUT, UNTIL ? `frames-intro-${STYLE}` : 'frames');
  if (SVG) { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); }  // frames/round-0001.svg …
  const name = UNTIL ? `round-intro-${STYLE}-${FPS}fps` : `round-reveal-${STYLE}-${TURN}-${INK}${ALPHA ? '-alpha' : ''}-${FPS}fps`;
  const mp4 = path.join(OUT, name + (ALPHA ? '.mov' : '.mp4'));
  const p = ff(ALPHA
    ? ['-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', '-alpha_bits', '16', '-vendor', 'apl0', mp4]
    : ['-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
  let bytes = 0; const t0 = Date.now();
  for (let i = 0; i < frames; i++) {
    const t = i / FPS, fr = orb.marks(t);
    if (!p.stdin.write(raster(BLUR > 1 ? blurred(t) : fr))) await new Promise((r) => p.stdin.once('drain', r));
    if (SVG) { const s = svg(fr); bytes += s.length; fs.writeFileSync(path.join(dir, `round-${String(i + 1).padStart(4, '0')}.svg`), s); }
    if (i % 30 === 0) process.stdout.write(`\rframe ${i + 1}/${frames}`);
  }
  p.stdin.end(); await new Promise((r) => p.on('close', r));
  console.log(`\rdone: ${frames} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${mp4}` + (SVG ? `, SVG ${(bytes / 1e6).toFixed(0)} MB in ${dir}` : ''));
})().catch((e) => { console.error(e); process.exit(1); });
