# Comput

Generator for the brand's 0/1 graphics: circles are 0s, pills are 1s. Output is always SVG.

- **The Orb:** the sphere logomark, at any size, with centre diffusion (cross or hamburger).
- **Scene:** build illustrations from Comput's own 3D shapes (sphere, cube, cylinder, ring, capsule; each with its own width, height, depth and roundness, and any shape can cut into the layers above it; up to 24 layers). Layers can be shown or hidden (eye or H), renamed and reordered; hidden layers are left out of the preview, render and export with shapes that hide each other, cast shadows and an optional ground shadow. Drag shapes on the artboard, turn and tilt the camera, melt shapes together, start from ready-made scenes or save your own (saved in the browser).
- **Undo / redo:** buttons by Shuffle, or Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z (Ctrl+Y on Windows). Covers every setting and scene edit, up to 150 steps, for the current visit.
- **Tools under the canvas:** in Scene mode the dock under the artboard holds Move, Rotate and Scale, the shapes (sphere, cube, cylinder, ring, capsule), the Pen, and **Clear**, which removes every layer. In Picture mode it holds Choose image, Use sample and **Clear**, which removes the picture. Undo brings back anything cleared, and a cleared picture stays cleared after a reload.
- **Pen (draw your own shape):** in Scene mode, pick the **Pen** in the dock. Click for a corner point; click and drag to pull out handles for a curve (hold Option/Alt while dragging to move only the outgoing handle). Click the first point or press Enter to close; Backspace removes the last point, Esc cancels. The new layer has Depth and **Inflate** (0 = flat cut-out, higher = puffed up like a balloon) and works with every tool.
- **Edit points:** right after closing a shape, or by double-clicking a drawn layer (or **Edit points** in the Scene panel): drag points and handles, click the outline to add a point (the curve keeps its shape), double-click or Option/Alt-click a point to switch it between corner and curve, Option/Alt-drag a point to pull out new handles, Option/Alt-drag a handle to break the pair, Delete removes the selected point, arrows nudge it. Enter, Esc or **Done** finishes. Works from any camera angle. Older drawings convert to curves with exactly the same shape.
- **Wire / Rendered views (W):** Wire shows outlines, creases and a floor grid only, instant for moving around and drawing; Rendered shows the 0s and 1s. Exports always use the full render.
- **Scene controls:** drag a shape to edit it with the current tool (Move, Rotate, Scale; Free or X, Y, Z). Click empty space to deselect; drag empty space to pan. Right-drag or Option/Alt-drag to orbit. Scroll or pinch to zoom. Keys: G move, R rotate, S scale, X/Y/Z axis, Esc free, F reset view, Delete remove, Shift+D duplicate, arrows nudge.
- **Speed:** the engine runs in a background worker, so the page never waits on it. In Scene mode a GPU preview (`src/gpu.js`) draws the same lighting and 0/1 marks live at full frame rate while you work; the exact render replaces it a moment after you stop.
- **Logo tab (the logo generator):** Comput always opens here. The company's logo, locked to the designer's original settings; changes made in The Orb never reach it. It always looks like the designer's logo: fine particles, never visible pills. Up to 1K every mark is 1.06 px, the designer's own grain (at 96 px it is their 4,200-mark logo exactly). From 1K up, the 1K logo (477,867 marks) is scaled, so every big size is identical to it, the preview never shows a mark larger than about 1 px on screen, and the pills only show if you zoom right into a big file. The tone is the same at every size (PNG 30-34% ink from 96 px to 10K). The first size above 512 px takes a few seconds to draw; after that every size is instant. Pick a colourway (Black, White, Black on white, White on black, or any colours in the Colour panel) and export SVG (one light format: about 1.1 MB at 512 px, 4.5 MB from 1K up) or PNG at the full size (drawn in strips at 1024 px and up, so 10K works in every browser, about 22 MB; drawn large and averaged down below that). The tab is standardised: no Shuffle, Responsive or Motion, and the arrangement (seed 3) is fixed. The Orb still adds marks at bigger sizes, for exploring.
- **PNG export** in every tab, at the full size.
- **The Orb uses the same scaling as the Logo tab:** up to 1K every mark keeps its 1.06 px grain; above 1K the 1K render is scaled, so it always reads as fine particles. While a slider is dragged it previews at 256 px (scaled) and renders full detail on release (about 4 s at 512 px, 10 s at 1K). Motion follows the same rule (Light orbit is about 1.4 s per frame at 512 px). The **Original** look restores the default settings. Grain growth in More settings can still be raised for a coarser look.
- **Looks:** built-in looks (Original, Ink, Paper, Night, Fine, Bold, Photo, Metal) and your own. Export saved looks and scenes as one `comput-library.json` for the team, and import it on another computer.
- **Motion:** Build up, Light orbit, Diffusion (logo) and Turn (scenes). Frames start from the previous frame's marks so they drift smoothly. Export as video (MP4 or WebM, depending on the browser), a ZIP of SVG frames, or for Build up one animated SVG.
- **Describe a scene:** only in the Claude artifact, where it runs on the viewer's own Claude plan (no API credit). It is hidden on brangic.studio. Prompts live in `src/prompts.js`. Claude's most capable model builds the object from the shape library in real proportions; a fast, inexpensive model checks the render, and the capable model runs again only to fix what the check found. The public site has no AI connection.
- **Picture:** any picture or 3D render turned into 0s and 1s. Dark areas pack tight, light areas stay sparse, outlines get extra packing, and pills follow the shapes. Cut-out PNGs with transparent backgrounds work best.
  - **3D form** (optional): *Inflate* rounds out any flat cut-out shape, no 3D software needed; or load a *normal map* exported from 3D software. Pills then follow the surface (Burst, Follow, Rings, like the logo), shorten towards the edges, and Comput can light the object with The Orb's own light, shadow and rim model. Illustrations keep their own light, separate from the logo's.

- Live: https://brangic.studio/comput
- `src/engine.js` is the generator, ported from `sphere_logo_dense.py`, with a size-aware scaling law and centre diffusion, plus the image path (tone mapping, outline packing, a flow field for pill direction).
- `src/app.html` is the interface, `src/worker.js` runs the engine off the page, `src/gpu.js` is the live scene preview.
- `src/build.sh` puts the engine into the page and writes `docs/comput/index.html` (served by GitHub Pages) and `comput.html` (the Claude artifact version).

After editing anything in `src/`, run `src/build.sh`, then commit and push. Pages republishes on its own.

---

# Playlist Converter

Copies a YouTube (or YouTube Music) playlist into Apple Music: paste the link, sign in with your Apple ID, check the matches, save.

- Live: https://brangic.studio/playlist (`docs/playlist/`, no build step)
- **Finding songs:** each video title is cleaned up ("(Official Video)", "[Lyrics]", "ft. X", VEVO and "- Topic" channels) and searched on Apple Music. Results are scored on title, artist and length, and live, remix, acoustic or sped-up versions lose to the original unless the video is one. Rows are marked Found, Check or Not found. Each row has a preview button, other versions to pick from, and a Search box.
- **Listening through:** the bar at the bottom plays the Apple Music previews of the picked songs one after another, and the song playing is highlighted in the list. The waveform under the playlist cover fills in as songs are found: lime found, amber to check, red not found.
- **Saving:** a new library playlist, or add to one of yours. Repeats of the same song can be left out, and "Copy songs not found" copies the rest as text.
- **No YouTube key?** Use *Paste a list*: one `Artist - Song` per line.
- Private playlists can't be read with an API key, and neither can Liked, Watch later or YouTube's own mixes. Make the playlist Unlisted, or copy the songs into a normal playlist first.

## Setup (once)

1. **YouTube key** (free): in [Google Cloud](https://console.cloud.google.com/apis/library/youtube.googleapis.com) enable *YouTube Data API v3*, then go to Credentials, Create API key, and restrict it to *Websites* `https://brangic.studio/*`. The free quota covers about 3,000 playlist songs a day.
2. **Apple Music developer token:** this needs an Apple Developer Program membership. Under [Keys](https://developer.apple.com/account/resources/authkeys/list), create a key with *Media Services (MusicKit)* ticked, then download the `.p8` file and note the Key ID and your Team ID. Then run:
   ```
   node tools/playlist/make-apple-token.mjs --team TEAM_ID --key KEY_ID --p8 ~/Downloads/AuthKey_KEY_ID.p8
   ```
   The token lasts up to 180 days and only works on brangic.studio (add `--origin none` for local testing). Never commit the `.p8` file.
3. Put both values in **Settings** on the page (they stay in that browser), or in `docs/playlist/config.js` so every visitor can use the page without setup.

Whoever signs in needs an Apple Music subscription with Sync Library turned on.

`node tools/playlist/test-match.mjs` checks the title parsing and matching.
