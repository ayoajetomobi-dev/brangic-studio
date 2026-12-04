# Orb kit

The ROUND orb reveal as source code: the motion model, a renderer and a live player. Everything is generated, so instead of shipping heavy frames you can change the motion and render, or draw it live in your own tool.

| File | What it is |
|---|---|
| `orb.js` | The motion model. Give it a time and it returns every mark to draw. No dependencies, no DOM, so it runs in Node or the browser. |
| `render.js` | A command-line renderer: MP4 (with motion blur), PNG stills, SVG frames. |
| `player.html` | The tool: preview, edit timing and easing curves, and export PNG sequences, MP4s and key frames. |
| `engine.js` | The Comput engine, which generates the flat logo the animation lands on. |

## Quick start

You need Node 18+, plus ffmpeg for `render.js`.

```bash
python3 -m http.server 8000      # then open http://localhost:8000/player.html
node render.js                   # the 60 fps master MP4
node render.js --still 3.5       # one frame as a PNG
node render.js --timing timing.json   # render with timing saved from the player
node render.js --alpha           # transparent background, for After Effects
```

The player must be served over HTTP. Opened as a file, the browser blocks its scripts. It generates the logo when it opens, which takes about 5 s (longer at 4K).

## The player

- **Timeline.** Play/Pause with Space. Arrow keys step one frame (with Shift, one second). Home and End jump to the start and the end.
  - The diamonds under the timeline are the key moments: the 1, the 0, the pull-back, the speed-up, the turn, the landing, the logo, the end of the turn and the end.
  - Click a diamond to jump to it. J and K jump to the previous and next key moment.
- **Easing.** Each ease is a graph like After Effects' value graph. Drag the two handles. Values above 1 or below 0 overshoot.
- **Exports.** Everything is rendered at the chosen Size and Frame rate, with Motion blur if it's ticked. Exports are exactly what `render.js` makes, pixel for pixel. A paused frame in the preview is the exact render too; while playing, the preview is a faster approximation.
  - **PNG sequence**: transparent PNGs (ink colour plus alpha). In After Effects, import the first file with "PNG Sequence" ticked.
  - **MP4**: on the background, for sharing. It can't be transparent. Needs Chrome or Edge, and loads `mp4-muxer` from jsDelivr the first time.
  - **Key frames**: a transparent PNG and an SVG of each key moment.
  - **Frame SVG**: the current frame as an SVG.
  - Files go into a folder you choose (Chrome, Edge), or download as one .zip (other browsers).
  - Cancel or Esc stops an export.
- **Speed.** At 1080p with motion blur, the full 9.4 s takes about 8 minutes at 30 fps and about 12 at 60 fps. Without blur it takes under a minute. 4K takes about 4 times as long.
- **Save timing** writes `timing.json` for `node render.js --timing timing.json`. Use that for ProRes 4444 with alpha (`--alpha`), which a browser can't encode.

`render.js` options:

- `--w 1920 --h 1080`
- `--fps 60`
- `--orb 0.5`: the orb's height as a share of the frame.
- `--turn globe|spin|light`
- `--intro switch|snap|smooth`
- `--ink black|white`
- `--alpha`: a transparent background. Video is ProRes 4444 `.mov` with alpha (MP4 can't carry transparency), and stills are PNGs with alpha.
- `--blur 8`: the fewest motion-blur samples. `--blur 1` turns blur off.
- `--svg`: also writes SVG frames.
- `--bg on`: puts a background in the SVGs.
- `--until 2.2`: renders only the first 2.2 s.
- `--out dir`
- `--table`: prints zoom, turn and camera over time.
- `--motion`: prints how fast the picture moves, frame by frame.

The first run at a new size caches the logo in `.logo-<size>.json`.

## Using orb.js

```js
const orb = Orb.create({
  Comput,                     // the engine (require('./engine.js'), or the global from <script src="engine.js">)
  logo,                       // await Orb.makeLogo(Comput, Orb.logoSize(0.5 * 1080)), cached as JSON
  width: 1920, height: 1080, orb: 0.5,
  turn: 'globe', intro: 'switch',
  timeline: { total: 7, rot: [2.5, 6.8] },   // any of Orb.TIMELINE, merged over the defaults
  eases: { rot: [0.55, 0, 0.2, 1] },          // CSS cubic-bezier control points, any of Orb.EASES
});

const { dots, pills } = orb.marks(t);   // dots [x, y, r, alpha, id], pills [ax, ay, bx, by, r, alpha, id], in px
orb.shutter(t, fps)                     // the same for each moment of a 180° shutter: average them for motion blur
orb.state(t)                            // camera, turn and landing values at t
Orb.coverage(frames, width, height)     // exact antialiased ink coverage: { acc, n }, a pixel is acc[i] / n
Orb.svg(frame, { width, height, ink })  // one frame as compact SVG
```

**Every particle keeps its id from frame to frame.** The id is its index in `orb.particles`; the opening 1 is `-1` and the 0 is `-2`. Build is deterministic (seed 41), so ids are the same on every run and every machine.

## How the animation works

The logo is a flat picture of a ball: about 172,000 0s and 1s, denser where the ball is in shadow. To turn it in 3D:

1. **Particles.** Each of the logo's marks is placed on the front of a unit sphere at its spot. About 682,000 extra particles cover the whole sphere evenly, including the back. All of them are built once (`orb.particles`), with these fields per particle:
   - `X Y Z`: position on the sphere.
   - `U`: its own random threshold.
   - `SH`: shape (0 is a dot, 1 is a line).
   - `WG`: angle offset.
   - `LH`: how high it floats before landing.
   - `RW`, `ST`, `HS`: the rim hand-over.
   - `LG`: set for the logo's own marks.
2. **Shading decides what's visible.** The light is fixed to the camera. It's a 64×64 table of mark density, measured from the logo itself. A particle is drawn only when the shading where it currently sits is darker than its own threshold `U`. As the ball turns, particles move with the surface but the shading stays still, so the ball reads as 3D. At rest, exactly the logo's own marks pass and the extras don't, so **the last frame is the logo, mark for mark**.
3. **Camera.** It's a real perspective camera that starts just above the 1 0 at the centre and pulls straight back. Each point projects as `s = Rs·mag / (1 − z·w)`:
   - `mag` is the zoom.
   - `w` is 1 / the camera's distance from the centre of the orb.
   - By the end of the pull-back `w` is 0, which gives the flat logo.
4. **Turn.** The ball rotates about an axis that's tilted a little, like a globe, by `−turns·360°·(1 − ease(t))`, so it ends at 0.
5. **Lift and landing.** Near the 1 0, particles start floating above the surface (`LH`) and out to the side (`spread`), and land as `settle` goes from 0 to 1. The camera flies back through them.
6. **Rim hand-over.** The flat logo piles marks up at its edge. Once the ball turns, those hand over to evenly spaced stand-ins, or the logo's edge would show as a line across the ball.
7. **The 1 0.** These are two separate marks (ids −1 and −2) drawn on the surface at the centre, with the intro's flick or pop.

## Timeline (`Orb.TIMELINE`, seconds)

| Key | Default | What it does |
|---|---|---|
| `total` | 9.4 | Length. |
| `Z0` | 140 | The starting zoom: how much closer than the logo the camera starts. |
| `slow`, `slowShare` | [0.9, 4.4], 0.35 | The gentle first pull-back, and how much of the zoom it covers. The first particles read as 1s and 0s here. |
| `zoom` | [2.6, 7.0] | The rest of the pull-back, to the logo. |
| `cam` | [0.03, 8] | The camera's height above the 1 0 at the start and at the end of the pull-back, in orb radii. |
| `rot`, `turns` | [3.2, 8.8], 1 | When the orb turns, and how many times. |
| `settle` | [1.0, 5.8] | When the floating particles land. |
| `lift` | [0.034, 0.55] | How high particles float at the start, from lowest to highest, in orb radii. |
| `spread` | 0.35 | How far they also sit out to the side, as a share of their height. |

Eases (`Orb.EASES`) are CSS cubic-bezier control points:

| Ease | Control points |
|---|---|
| `rot` | 0.55, 0, 0.2, 1 |
| `zoom` | 0.3, 0, 0.25, 1 |
| `settle` | 0.35, 0, 0.25, 1 |
| `slow` | 0.42, 0, 0.5, 1 |

**To land exactly on the logo:**

- `turns` must be a whole number.
- `zoom`, `rot` and `settle` must all finish by `total`.

## About the SVG frames

The delivered SVGs are heavy and change structure from frame to frame for two reasons.

**Every frame is redrawn from scratch.** A frame holds up to about 170,000 marks. To keep files small, they're grouped by thickness and sorted by position each frame. So a path in one frame isn't the same particles in the next, and an SVG frame has no particle ids.

**Particles switch on and off.** They switch as they cross the shading, which is what makes the turn read as 3D. The count of marks therefore changes every frame.

The SVG frames also have no motion blur; the MP4 does. For a tool, use `orb.js` directly rather than baked frames. Its ids are stable, so you can follow particles across frames.

## Building a faster tool

All the per-particle work in `marksAt()` is independent, so it maps straight onto the GPU:

1. Upload `orb.particles` once, as instanced attributes.
2. Pass these per frame as uniforms:
   - from `orb.state(t)`: `M` (a 3×3 rotation), `w`, `mag`, `settle`, `hand`, and the light angle;
   - `Rs`;
   - the 64×64 shading table, as a texture.
3. Do the rest in a vertex shader:
   - rotate;
   - lift;
   - project;
   - test `tone < U` and discard;
   - for a line, orient it along the surface.

The 1 0 are two extra quads. Done this way, it runs in real time at 4K.

`Orb.coverage()` is the exact antialiased raster that `render.js` and the player's exports share.
