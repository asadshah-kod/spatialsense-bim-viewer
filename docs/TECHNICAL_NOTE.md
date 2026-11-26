# Technical note: rendering integration

Splat Studio wraps **Spark 2.0.0** (`SparkRenderer` + `SplatMesh`) on **Three.js 0.180 / WebGL 2**, matching the SpatialSense production stack. The engine (`src/engine/`) has no React dependency. The UI talks to it through methods and a few coarse events, and per-frame state never passes through React.

The design follows the findings of the SuperSplat audit (`../research/supersplat-3dgs-audit/`). Each item below says what was implemented and what was measured.

## 1. Render on demand

`SplatStudioEngine.tick` draws a frame only when something changed:
- camera input, or the damping/inertia tail;
- `SparkRenderer({ onDirty })`, Spark's own signal when a sort or LoD update has finished;
- loading or streaming in progress;
- a setting change;
- a short keep-alive while Spark's active-splat count is still settling, because LoD selection runs per rendered frame.

When nothing qualifies, the loop stops scheduling `requestAnimationFrame` entirely. While a paged scene refines on its own, rendering is throttled to about 15 fps, which is enough to keep Spark's pager and LoD driven.

**Measured:** 0 frames rendered during 1.5 s of idle after load, for every scene. Unattended RAD refinement ran at 23–26 frames per 1.5 s instead of 90.

## 2. Loading pipeline (real signals only)

| Phase | Driven by |
|---|---|
| `reading` | `SplatMesh({ onProgress })` byte progress (blob URL for local files, so Spark's own fetch reports progress), or a streamed `File.stream()` read for local RAD |
| `decoding` | bytes complete; Spark decodes in its worker (and builds the LoD tree for large files) |
| `framing` | `mesh.initialized` resolved; bounds sampled and camera placed |
| `first-light` | waiting for the first rendered frame with `spark.activeSplats > 0`; the veil stays up until then |
| `refining` | paged RAD only: visible and interactive while pages stream |
| `ready` | active-splat count stable for 2.5 s **and** Spark's pager has no fetchers or uploads queued |

The veil is driven by these phases, not by `initialized`. The audit found that keying on `initialized` leaves a ~7 s black canvas for RAD. Reopening a scene from the session library shows its captured thumbnail, blurred, behind the progress card.

**Non-LoD files** (`.splat`, `.ply`, `.spz`, `.ksplat`, `.sog`) are created with `SplatMesh({ lod: true, lodAbove: 400_000 })`. Spark then builds a "Tiny" LoD tree **inside its worker** at load time.
- **Measured:** `hk.splat` went from 710,479 splats to 977,140 LoD nodes in 1.4–1.7 s, with no main-thread long tasks during the build.
- This removes the all-splats-every-frame path behind the 35-long-tasks-per-orbit stalls in the audit.

**RAD from a URL** uses `new PagedSplats({ rootUrl })`: Spark reads the header, then streams pages coarse → fine by range request.

**RAD from disk** uses `new PagedSplats({ fileBytes })`. Single-file RAD only, because Spark rejects chunked RAD with `fileBytes`; the app explains this.

## 3. Framing, clip planes and picking

- **Bounds without floaters.** About 60K splat centres are sampled with strided `unpackSplat` reads over the packed array, or over `packedSplats.lodSplats` when a browser LoD was built.
  - Paged scenes expose no bounds and no splat array, so the engine wraps `PagedSplats.fetchDecodeChunk` and samples the **first chunk Spark itself streams**, which is the root of the LoD tree. There is no extra fetch.
  - An earlier version decoded that chunk separately, which delayed first splats from about 4 s to 24 s.
- **Two boxes.**
  - The 2–98% quantile box drives clip planes.
  - A "core" box drives framing: the interquartile box widened by 1×IQR and clamped to the outer box.
  - Real captures often have a dense 40 m core inside a 350 m floater tail; framing the tail put the camera behind a shell of blurry floaters.
- **Opening view.** A 3/4 view that fits the core sphere in the narrower of the vertical and horizontal FOV. The camera starts 45% further out and glides in once the first splats appear.
- **Clip planes fitted every frame** (the SuperSplat approach). `far` sits just past the scene. `near` is as far forward as the scene allows, capped at 25% of the orbit distance, so the focus point is never clipped.
- **Double-click focus.**
  1. Spark's `SplatMesh.raycast()` is tried first.
  2. With a browser-built LoD, Spark keeps no packed array to raycast against. The fallback picks against the sampled centres: it finds the smallest angular offset from the ray, then the nearest sample within 1.5× of it, up to about 2°.
  3. If nothing is within that limit, focus falls back to the view plane and a toast says so.

## 4. Camera

`OrbitRig` is a small custom controller, not OrbitControls.

- **Goal/current split.** Input moves a goal pose, and `update(dt)` eases toward it with `1 − 0.95^(dt·1000)`, the SuperSplat constant.
  - Unit tests check that 30, 60, 120 and 240 Hz land on identical values.
  - Distance is damped in log space, so zoom feels uniform at every scale.
- **Inertia.** Release velocity carries over with a 110 ms half-life, also frame-rate independent.
- **Zoom toward the cursor.**
  - Mouse wheel: ×0.0011 per pixel of delta.
  - macOS trackpad pinch (`wheel` + synthetic `ctrlKey`): finer, proportional steps.
  - Touch: one finger orbits; two fingers pinch-zoom and pan.
- **Tweens** (fit, reset, focus, dock nudges) glide the goal with ease-out and take the short way round in yaw.
- **Fly mode:** WASD/QE/arrows, with speed scaled by orbit distance.

## 5. Quality

Every preset field maps to a runtime Spark or Three.js control, so switching never reloads the scene.

| Field | Control |
|---|---|
| Pixel ratio | `renderer.setPixelRatio`, capped so the screen's short side is ≤ 2160 px (≤ 1080 px on mobile) |
| Splat budget | `SparkRenderer.lodSplatScale` (× Spark's platform base: 2.5 M desktop, 1–1.5 M mobile) |
| Minimum LoD splat size | `lodRenderScale` |
| Kernel extent | `maxStdDev` |
| Spherical-harmonics bands | `SplatSource.setMaxSh` + `updateGenerator()` |

- **Defaults:** Quality on GPUs classified as high (Apple M-series, NVIDIA, Radeon RX/Pro, by WebGL renderer string); Balanced elsewhere.
- **Adaptive resolution.** While the camera moves, if back-to-back frames average more than about 19.6 ms, the pixel ratio steps down (to 55% at minimum). It is restored to full as soon as the camera stops, so still images are always crisp.

**Measured:**
- Performance → Quality changed the pixel ratio from 1 to 2 with the same scene instance.
- `hk.splat` at Performance: 60 fps with 0 long tasks.
- `hk.splat` at Quality, close-up: p95 up to 33 ms, with up to 12 long tasks of at most 101 ms.

Those long tasks are attributed, by inference rather than a trace, to GPU-bound frames stalling Spark's depth readback.

## 6. Resource lifetime

- **One engine per viewer session.** Scenes swap inside it: `scene.remove(mesh)`, `mesh.dispose()`, and `URL.revokeObjectURL` for local files.
- **Load tokens** make superseded loads drop their results, for example when dropping a second file mid-load.
- **Spark keeps renderer-wide resources and reuses them:** accumulators, the ordering texture, and a shared page pool created the first time a RAD scene is opened.
- **Leak check (e2e):** the closed-state texture count was 10 → 10 → 10 over three open/close cycles.
- **Full teardown:** `dispose()` also releases the renderer and forces context loss.

## 7. Large scenes: floater crop and splat budgets

Measured on `celestia.splat` (8 M splats, 256 MB), Apple M3, 2880×1800.

**Before:** 9.4 fps at Quality. Spark's `readbackDepth` took about 808 ms per sort.
- The readback time was nearly independent of splat count (0.5 M: 786 ms; 2.5 M: 866 ms) but scaled with resolution.
- So the cost was GPU fill, caused by a shell of large translucent sky/haze splats around the camera.

**Fixes:**
- **Floater crop.** A single, engine-lifetime `SplatEdit` (MULTIPLY, inverted BOX SDF, opacity 0) covers the core box ×1.35 plus a margin. Spark's vertex stage returns early for `alpha < minAlpha`, so cropped splats emit no quad.
  - *Gotcha:* while any `SplatEdit` exists, Spark 2.0 allocates per-mesh `rgbaDisplaceEdits` textures that `SplatMesh.dispose()` does not free. The engine frees them on unload; the e2e leak check confirms the texture count stays flat.
- **Explicit `lodSplatCount` budgets.** With the crop on, the budget sweep at DPR 2 gave 50 fps at 0.8 M, 47 at 1.2 M, 37 at 1.6 M, and 10–17 fps at ≥ 2.2 M.
- **Adaptive budget.** While moving, the budget is trimmed first (down to 35%), then resolution (down to 70%). Both reset when the camera stops.

**After:** 51 fps at Quality and 60 fps at Balanced (0 long tasks). With the crop off it is still about 9 fps, because that capture is fill-bound.

## 8. Known limitations

- **No GPU timer queries yet.** Frame times are rAF-based, so they're capped at 60 Hz, and GPU memory is not exposed by browsers. The overlay shows Three.js texture and geometry counts and the JS heap instead.
- **Formats tested only through Spark:** PLY, KSPLAT and SOG load through Spark's decoders but were not exercised with real files here, because none were available in the workspace.
- **No local chunked RAD:** Spark limitation, explained in the UI.
- **In-browser LoD costs load time:** about 1.5 s per 700K splats, run in the worker.
- **The floater crop is a heuristic box.** It can hide genuine far-away content (distant skyline, very long corridors); the inspector toggle shows everything.
- **In-browser LoD for 8 M splats takes about 17 s.** Pre-built RAD avoids it entirely.
