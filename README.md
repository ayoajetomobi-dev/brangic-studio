# Comput

Generator for the brand's 0/1 graphics: circles are 0s, pills are 1s. Five tabs: Logo, The Orb, Scene, Picture and Pattern.

- **Logo:** Comput opens here. The logo, locked to the designer's original settings; nothing changed in another tab reaches it. Exports as **PNG only, at 1K, 4K or 8K**. It is drawn at 1K, where the marks look right (477,867 marks, 1.06 px each), and 4K and 8K are that same logo scaled up. Colourways: Black, White, Black on white, White on black, Sweep, or any colour.
- **The Orb:** the logo's ball, open to change: centre diffusion (Cross, Hamburger, or Halo with its own centre, middle and edge density), light, marks and colour.
- **Scene:** illustrations from 3D shapes (sphere, cube, cylinder, ring, capsule, or your own drawn with the Pen), up to 24 layers. Layers can be hidden, renamed, reordered, melted together, or cut from the layers above. Start from a ready-made scene or save your own.
- **Picture:** any picture or 3D render turned into 0s and 1s. Dark areas pack tight, light areas stay sparse, and pills follow the shapes. Cut-out PNGs work best. **3D form** rounds a flat cut-out (Inflate) or follows a normal map from 3D software.
- **Pattern:** Round's six patterns (Rise, Horizon, Within Reach, Signal, Progress, Action), the same marks as in the presentation (seed 7). Shuffle gives a new arrangement; picking the pattern again brings the official one back.

**Size and export**
- The Orb, Scene, Picture and Pattern export as **PNG or SVG** at any size up to 8192 px wide. Size only changes the resolution: everything is drawn at 1K and scaled, so it looks the same at every size. (The Orb below 1K keeps its ~1 px grain and uses fewer marks.)
- SVGs keep separate, editable shapes up to 40,000 marks; above that the marks are joined into one light path per colour, so design software copes better.
- PNGs are drawn in strips, so 8K works in every browser. File names carry the colour.

**Look**
- One built-in look, **Round**: the globe from the presentation. Brand blue #0088F5 on paper #ECEDEA, 2 px marks, 60% density, contrast 1.8, detail 0.8, outline 0.4. Every setting can still be changed.
- **Save** keeps the current settings as your own look (in this browser). **Share** writes saved looks and scenes to `comput-library.json`; **Import** adds them on another computer.

**Colour**
- The official gradients, laid over the artwork: **Sweep** (the brand gradient, eased in OKLab), **Bloom** (the orb's light), **Depth** (blue where the form is thickest, warming to the edges) and **Bands** (hard stops at the brand's proportions).
- **Custom:** linear or radial, placed with handles on the canvas. Start and End pivot round the centre; Option/Alt moves one end only. Click the bar to add a stop. Click empty space or press Esc to hide the handles.

- **Halation:** the gradient glows at the edges only and the rest keeps the mark colour, chosen mark by mark so it dissolves through the 0s and 1s. Edge width and Blend set how far it reaches and how soft it is. Works with every gradient.

**Responsive** (every tab but Logo)
- One SVG holding several detail levels, 32 px to 4K. Wherever it is placed, it shows the level that suits its size, so small sizes get fewer, bigger marks.
- **Draw at** previews it at any width. Because the marks are bigger at small levels, it is also the clearest place to see what each setting does. The level on screen is drawn first; the others follow behind it.

**Motion** (every tab but Logo) plays in real time; nothing to render first.
- **Build up:** the marks arrive in a random order, then hold.
- **Alt density:** a wave of density crosses the artwork, left to right or top to bottom, and loops without a seam. Thinnest sets how sparse it gets. Alternate makes the 1s dense where the 0s are thin.
- **Diffusion** (The Orb): the centre thins out to its Centre density and fills back in, using the Centre diffusion shape.
- Exports as video at 30 fps, the size of the artwork up to 3840 px (square artwork up to what the browser's encoder takes). Chrome gives exact frames as MP4; browsers without an encoder record it as it plays. Space pauses.

**Scene controls:** drag a shape to edit it with the current tool; drag empty space to pan; right-drag or Option/Alt-drag to orbit; scroll or pinch to zoom. Keys: G move, R rotate, S scale, X/Y/Z axis, Esc free, F reset view, W wire or rendered, H hide, Delete remove, Shift+D duplicate, arrows nudge.
**Pen:** click for a corner, click and drag for a curve, click the first point or Enter to close, Backspace removes the last point, Esc cancels. Double-click a drawn layer to edit its points: click the outline to add one, double-click a point to switch between corner and curve, Option/Alt-drag a handle to break the pair.
**Undo / redo:** Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z, up to 150 steps.

- Live: https://brangic.studio/comput
- `src/engine.js` is the generator, ported from `sphere_logo_dense.py`, with a size-aware scaling law and centre diffusion, plus the image path (tone mapping, outline packing, a flow field for pill direction).
- `src/app.html` is the interface, `src/worker.js` runs the engine off the page, `src/gpu.js` is the live scene preview, `src/motion.js` plays the animations on the GPU, and `src/patterns.js` draws the six patterns.
- `src/build.sh` puts the engine into the page and writes `docs/comput/index.html` (served by GitHub Pages) and `comput.html` (the Claude artifact version).

After editing anything in `src/`, run `src/build.sh`, then commit and push. Pages republishes on its own.

# ROUND Motion

The ROUND orb reveal as a tool: a 1 and a 0 at the centre, the camera pulls back, the orb turns once and lands exactly on the logo.

- **Preview:** edit timing and easing curves (with After Effects-style graphs), with key-moment markers on the timeline.
- **Export:** transparent PNG sequences, MP4s and key frames (PNG and SVG), at 1080p, 4K, vertical or square.
- **Hidden from search:** not indexed, but anyone with the link can open it.

- Live: https://brangic.studio/roundmotion
- `src/roundmotion/orb.js` is the motion model, built on `src/engine.js`. `player.html` is the page; `render.js` is a command-line renderer that adds ProRes 4444 with alpha (`--alpha`). Its README explains the model.
- `src/build.sh` inlines the engine and `orb.js` into `docs/roundmotion/index.html`.
