# SpatialSense Splat Studio

A local-first Gaussian Splat viewer. Open a splat file from your computer, see it rendered immediately, and explore it with smooth, damped camera controls. It is built on **Spark 2.0 + Three.js 0.180**, the same renderer and versions the SpatialSense frontend uses (`kodifly-platform/packages/viewer-3dgs`). It is a standalone prototype and does not import or modify any production package.

![Home](docs/screenshots/10-home-hero.png)
![Scene report](docs/screenshots/17-viewer-scene-report.png)

## Run it

Requirements: Node 18+ (tested with Node 22.3) and a browser with WebGL 2 (Chrome, Edge, Safari 17+ or Firefox).

```sh
cd splat-viewer/app
npm install
npm run dev          # → http://127.0.0.1:5199
```

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | Typecheck + production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Unit tests (Vitest): formats, damping, framing, clip planes, quality |
| `npm run e2e` | Real-browser viewer test against real scene files (see [Testing](#testing)) |
| `node scripts/e2e-growth.mjs` | Real-browser test of the site and growth experience (23 checks) |
| `node scripts/posters.mjs` | Render gallery posters from the real scenes |

Add `?perf` to the URL to open the performance overlay on start, or `?debug` to expose the engine as `window.__splatStudio` in production builds (it is always exposed in dev).

## Site and growth experience

| Route | What it is |
|---|---|
| `/` | Home: live hero scene (a 12 MB preview of the cleared construction capture, drag to look around), featured gallery, preview-vs-full compare slider, product truths, SpatialSense workflow bridge, lead form |
| `/explore` | Gallery with category filters (only categories that have scenes) |
| `/explore/:id` | A sample in the viewer. Opens the fast preview in seconds, streams the full scene behind it, then swaps it in without moving the camera |
| `/view` | Local file viewer (files never leave the device) |
| `/get-a-walkthrough` | Offer-led lead form |
| `/credits` | Author, licence and source for every scene |

**Growth features:**
- **Scene report:** measured facts only, plus format-driven advice leading to SpatialSense Processing.
- **Sample → product prompt:** after about 20 s of exploring; one panel at a time.
- **SpatialSense tool gates:** Share, Compare, BIM, Measure.
- **PNG export** with an optional SpatialSense mark.
- **Lead hand-off** to `spatialsense.app/free-trial` with answers prefilled. Nothing is stored or sent from this app.

Every outbound link is UTM-tagged (`utm_source=splat_studio`, `utm_medium=<placement>`).

**Gallery.** 15 public scenes across Objects, Art, Architecture, Vehicles, Nature, Urban, Experimental and Construction, each verified to render in this viewer and shown with author and licence (on the card, in the viewer, and on `/credits`). Rights tiers:
- **A:** attribution verified at source.
- **B:** licence declared by the Hugging Face uploader, without provenance.
- **Internal:** no licence; `?internal=1` only.

The full inventory, including rejected candidates and why, is in [`../docs/research/plg-landing/07-sample-inventory.md`](../docs/research/plg-landing/07-sample-inventory.md). Third-party scenes currently load from their public source; **mirror them to Kodifly's CDN before launch.**

**Analytics.** `src/growth/events.ts` defines the funnel, using names that match the existing SpatialSense free viewer. Properties are allow-listed and bucketed; file names, paths, emails and free text are rejected, and unit tests prove it. No analytics service is connected yet. Events stay in memory (`window.__growthEvents`) until `setAnalyticsSink()` is wired to consent-gated PostHog.

**Samples in production.** The Kodifly sample bucket (`spatialsense-kodifly/website-media`) sends no CORS headers. In dev/preview, Vite proxies `/samples/kodifly/*` to it (Range requests pass through). For production, add a CORS rule to the bucket:

```sh
echo '[{"origin":["https://YOUR-DOMAIN"],"method":["GET","HEAD"],"responseHeader":["Range","Content-Range","Content-Length"],"maxAgeSeconds":3600}]' > cors.json
gsutil cors set cors.json gs://spatialsense-kodifly
```

**Posters** are real renders from this viewer: `node scripts/posters.mjs [--internal]` (dev server running) writes `public/posters/*.jpg`.

## Supported formats

Every format below is decoded by Spark 2.0.0 itself. Nothing is converted on a server, and files never leave the browser.

| Format | Extension | Loading behaviour | Spherical harmonics | Verified here |
|---|---|---|---|---|
| Spark RAD (LoD) | `.rad` | **Paged LoD:** coarse scene first, then refines by HTTP range requests (URL) or from memory (local single-file RAD) | yes | ✅ streamed URL (Hobbiton sample, 35 M splats) |
| Antimatter `.splat` | `.splat` | Full download, decoded in a worker; LoD tree **built in the browser worker** for files > 400 K splats | no (format has none) | ✅ local file (`hk.splat`, 710 K splats) |
| Niantic SPZ | `.spz` | Full download, worker decode (+ browser LoD > 400 K **without SH**) | yes | ✅ local file and URL (`butterfly.spz` SH 3; `snow-street.spz` 982 K, SH 2) |
| PLY (3DGS) | `.ply` | Same as above | yes | ⚠️ path implemented; validation tested; no real Gaussian PLY was available in the workspace |
| KSPLAT | `.ksplat` | Same as above | yes | ⚠️ implemented via Spark; not tested with a real file |
| PlayCanvas SOG bundle | `.sog` | Same as above (`pcsogszip`) | yes | ⚠️ implemented via Spark; not tested with a real file |

**Spark 2.0.0 gap found in testing:** its in-browser LoD builders (Tiny and Bhatt) never finished on a 982 K-splat SH-2 SPZ. The app therefore reads the SH degree from the PLY/SPZ header and skips the browser LoD build for SH files. A watchdog reloads the scene without the build if one ever runs far past its time budget.

These limitations are explained in the app rather than failing silently:

- **Chunked RAD from disk** (`.rad` header plus `.radc` chunks) is not supported by Spark when loading from bytes ("Chunked RAD file not supported with fileBytes"). Open it from its hosted URL instead.
- **Point clouds and models** (`.las`, `.laz`, `.e57`, `.pcd`, `.ifc`, `.glb`, `.obj`) get a message that explains what the file is and where to open it.
- **Renamed or invalid files** are caught by content sniffing before Spark sees them. Examples: a PLY with no Gaussian properties, a PLY renamed to `.splat`, and an SPZ that isn't gzip-compressed.

## Using it

- **Open a scene:** drop a file anywhere, use **Browse your computer**, or pick a sample. Dropping a file onto the viewer replaces the current scene.
- **Library:** scenes opened this session (including their File objects and a captured thumbnail) are listed on the landing screen. Nothing is persisted.
- **Navigate:**
  - left-drag to orbit;
  - right-drag or Shift-drag to pan;
  - scroll or pinch to zoom toward the cursor;
  - double-click to focus on the surface under the cursor;
  - WASD/QE or the arrow keys to fly (hold Shift for speed).
- **Shortcuts:**

  | Key | Action |
  |---|---|
  | F | Fit scene |
  | R | Reset camera |
  | C | Focus centre |
  | O / G / Z | Orbit / pan / zoom tool |
  | 1–4 | Quality |
  | B | Background |
  | P | Performance overlay |
  | I | Inspector |
  | Shift F | Fullscreen |
  | ? | Help |
  | Backspace | Library |
  | Esc | Close panels |

## Testing

Unit tests run in Node:

```sh
npm test    # 32 tests
```

The e2e script drives the real app in Chrome (GPU) with real scene files and writes screenshots plus a JSON report:

```sh
npm run dev                        # terminal 1
npm run e2e -- --splat ~/Downloads/hk.splat --spz path/to/butterfly.spz   # terminal 2
```

Playwright is **not** a dependency of this app. The script uses `PLAYWRIGHT_MODULE` if set, otherwise the Playwright install already in the SpatialSense monorepo. Add `--no-rad` to skip the 35 M-splat streamed sample.

It verifies:
- landing and unsupported-format messages;
- `.splat` load, framing and fitted clip planes;
- render-on-demand (0 frames while idle);
- orbit and zoom smoothness, plus main-thread long tasks;
- double-click focus;
- quality change without reload;
- fullscreen;
- a second scene (`.spz`);
- streamed RAD with progressive refinement and throttled unattended rendering;
- GPU texture counts across repeated open/close (leak check);
- no uncaught page errors.

### Results on 2026-11-06

Apple M3, Chrome stable, 1440×900 @2×, from [docs/e2e-report.json](docs/e2e-report.json); **17/17 checks passed.**

| Scene | First splats | Orbit/zoom (Quality) | Notes |
|---|---|---|---|
| `hk.splat` (local, 710 K) | 1.6–1.7 s | 53–57 fps, p95 16.8–33 ms, 4–12 long tasks (max 70–101 ms) | Browser LoD built in the worker in ~1.5 s (710 K → 977 K LoD nodes). Floater-heavy capture; at Performance: 60 fps, 0 long tasks |
| `butterfly.spz` (local, 177 K, SH 3) | 0.3 s | ~58 fps, p95 16.8 ms, 0 long tasks | |
| Hobbiton RAD (streamed URL, 35 M) | 3.8–11 s (network-bound) | ~58 fps, p95 16.7 ms, 0 long tasks | Refines from 49 K to 1.5 M active splats over ~45 s on this connection |
| Idle (any scene, after load) | — | **0 frames rendered** | Render on demand |
| `celestia.splat` (local, 256 MB, 8 M splats) | ~21 s (17 s of it building the LoD tree in the worker) | **51 fps at Quality, 60 fps at Balanced** (0 long tasks) | Was 9 fps before the floater crop and splat budgets; 9 fps with "Hide floaters" off |
| Repeated open/close | — | closed-state textures flat (e.g. 11 → 11 → 11) | No leak (Spark keeps its shared pools) |

Frame timings come from requestAnimationFrame and are capped by the 60 Hz display, so they show dropped frames, not GPU headroom. The first-splat times for streamed scenes depend on the network.

## Large files (why they were slow and what fixed it)

Profiling an 8 M-splat, 256 MB drone scan showed it was neither drawing nor sorting in isolation:
1. **Fill rate from a floater shell.** The capture wraps the camera in huge, translucent sky and haze splats, so every pixel blends hundreds of layers. Spark's per-sort depth readback waits for that GPU work, which put 800 ms long tasks on the main thread.
   - **Fix: Hide floaters (on by default, toggle in the inspector).** A Spark `SplatEdit` zeroes opacity outside a generous box around the scene's dense core. Spark drops zero-alpha splats before they reach the rasteriser, so hidden splats cost no fill: **9 → 51 fps**.
2. **Too many splats per sort.** Quality allowed ~3.75 M splats, and sort cost collapses beyond about 2 M on WebGL.
   - **Fix: explicit budgets** of 0.5 / 1.0 / 1.6 / 3.0 M per level, plus an **adaptive budget** that trims splats (then resolution) while the camera moves and restores full detail the moment it stops.
3. **Load time.** Spark's in-browser LoD build costs about 2.1 s per million splats (17 s for 8 M) in its worker. The loading card shows that estimate.
   - **The real fix is converting big scenes to `.rad`** (Spark `build-lod`). RAD streams coarse-first and shows splats in seconds regardless of size.

## Project layout

```
src/
  engine/                  ← no React in here
    spark/SplatStudioEngine.ts   renderer, Spark, loading pipeline, on-demand loop, disposal
    spark/sampleCenters.ts       strided splat-centre sampling for framing and picking
    loaders/formats.ts           format registry, content sniffing, friendly errors
    loaders/sceneSource.ts       File/URL handling, progress reading, error mapping
    camera/OrbitRig.ts           damped orbit/pan/zoom/fly with inertia, touch, trackpad pinch
    camera/framing.ts            robust/core bounds, framing pose, per-frame clip planes
    camera/damping.ts            frame-rate-independent smoothing
    rendering/quality.ts         presets, GPU tiering, adaptive resolution
    rendering/FrameStats.ts      rendered-frame statistics
  components/  landing · viewer · toolbar · inspector · loading · performance · common
  hooks/       engine events, throttled stats, file drop, session library
  types/
scripts/e2e.mjs            real-browser test
docs/                      technical note, screenshots, e2e report
```

See [docs/TECHNICAL_NOTE.md](docs/TECHNICAL_NOTE.md) for how the rendering integration works.
