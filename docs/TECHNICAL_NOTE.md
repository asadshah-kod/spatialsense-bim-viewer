# Technical note: rendering integration

The BIM Viewer wraps **That Open Fragments 3.3.7** (`FragmentsModels` + its worker) and **web-ifc 0.0.77** (through `IfcImporter`) on **Three.js 0.180 / WebGL 2**, the versions the SpatialSense platform pins. The engine (`src/engine/`) has no React dependency. The UI talks to it through methods and a few coarse events, and per-frame state never passes through React.

The approach is adapted from the platform's `packages/viewer-adapter-fragments` (`FragmentsEngine`, `lighting`, `renderQuality`, `edges/`, `LengthMeasure`, `measureSnap`, `measureGraphics`) and `packages/viewer-engines` (the IFC conversion worker). Code was copied and adapted; there is no dependency on platform workspaces. Each item below says what was implemented and what was measured.

## 1. Render on demand

`BimViewerEngine.tick` draws a frame only when something changed:
- camera input, or the damping/inertia tail, plus a 250 ms settle after motion;
- the Fragments worker delivering changed tiles (`model.onViewUpdated`, filtered to real changes);
- loading in its last phases (`framing`, `first-light`);
- a setting change (quality, background, measurement graphics).

When nothing qualifies, the loop stops scheduling `requestAnimationFrame` entirely.

**The Fragments catch.** `FragmentsModels` re-checks the view about every 100 ms forever, and each check fires `onViewUpdated`. Rendering on every callback would keep the page at ~10 fps while idle. As in the platform engine, the engine compares each tile geometry's `groups` array (Fragments replaces it whenever a tile changes) and the tile count; after three no-op updates with the camera still it sets `model.frozen = true`, and thaws on the next camera move.

**Measured:** 0 frames rendered in 1.5 s of idle, both after load and after orbiting (e2e, every model).

## 2. Loading pipeline (real signals only)

| Phase | Driven by |
|---|---|
| `reading` | `File.stream()` chunks for local files; streamed `fetch` body for URLs. Byte progress |
| `converting` | IFC → Fragments in a module worker (`ifcConvert.worker.ts`): `IfcImporter.process({ progressCallback })` reports 0–1; the veil shows the percent. Gallery samples skip this phase (converted at build) |
| `loading-fragments` | `FragmentsModels.load()` resolving: the fragments worker has parsed the model and planned its tiles |
| `framing` | facts read from the model (items with geometry, classes, storeys), element boxes fetched, camera placed |
| `first-light` | waiting for the first rendered frame with triangles; the veil stays up until then (8 s cap) |
| `ready` | first frame on screen; the camera glides in from 45% further out |

- **Size before bytes:** the 300 MB cap is checked from `File.size` before anything is read; then the first 64 KB are sniffed for `ISO-10303-21;` and an IFC `FILE_SCHEMA`.
- **Load tokens:** every await checks a token, so a superseded load (a second file dropped mid-load) drops its result, terminates its conversion worker and releases its model.
- **In-flight worker calls:** model calls (`load`, facts, boxes, LoD, raycasts, snapping) are tracked; a model is released, and the Fragments worker disposed, only after they answer. Releasing earlier made the worker log "Model not found" (found by the e2e).
- **Model ids are unique per page,** not per engine, so two viewers mounted in turn never share an id.
- **Damaged files fail fast** (`loaders/stepCheck.ts`). Given a STEP body that ends mid-entity, or a string that never closes, web-ifc's `OpenModel` runs on for 10–11 s and then calls `abort()`; QA saw 6–36 s on "Converting · 0%". One pass over the bytes (strings, comments, `;` terminators, the `END-ISO-10303-21` marker) finds both before the converter starts: on the main thread up to 32 MB (≈40 ms at that size), and again in the worker for any size. Files cut at a line boundary, or with dangling references, are left to the converter, which reads them. A model that converts to nothing at all is reported as unreadable; one with entities but no shapes as "no 3D geometry".
- **Errors in plain words.** The person sees a title and a hint ("This IFC file couldn't be read / The file looks damaged or incomplete…"), never a library name or a raw message. The cause travels as an allow-listed code (`ifc_truncated`, `parser_abort`, `empty_model`, `no_geometry`, `out_of_memory`, `network`, …) to the `file_load_failed` event's `reason_code`; the worker sends only that code.
- **Cancel, Back, Esc.** While loading, the veil offers Cancel (also Esc: back to `/view` or the gallery) and Back (previous page; the gallery when the page was opened directly). Both close the scene first: the load token moves on, the conversion worker is terminated (its wasm with it), any partial model is released.
- **Session library:** a file is listed only once it is on screen; a failed file is removed, a cancelled one never added.
- **Warm-up** (`fragments/warmup.ts`). On `/`, `/explore` and `/view`, after the `load` event and in an idle callback, a converter worker is started (its 4 MB module, then `web-ifc.wasm` fetched and compiled) and the Fragments worker script fetched; the first conversion takes that worker. Skipped on Save-Data and 2G/3G; a spare nobody takes is terminated after 3 minutes; leaving a landing page cancels a warm-up that hasn't started. A gallery model needs no converter, so when one starts downloading (opened, or prefetched on hover) a warm-up still downloading is terminated: on a 4 Mbps link the two downloads shared the bandwidth and the sample opened 2 s later. Fragments creates its worker inside `load()` and accepts only a URL, so that worker can be pre-fetched but not pre-started.
- **Gallery prefetch** (`loaders/prefetch.ts`): hovering, focusing or touching a gallery card starts its `.frag` download; the viewer takes the bytes and the progress so far. The Fragments worker script is fetched alongside the model, not after it.

**Measured, warm-up and fail-fast (2026-11-30, this machine, fresh Chrome profile per run, 3 s on the page before acting, median of 3 runs; 2 for the unthrottled "before" rows).** Unthrottled the cold costs barely show, so QA's numbers were reproduced behind a proxy capping the link at 4 Mbps with 60 ms latency (production build): there the 7 KB file took 5.18 s and AdvancedProject from the gallery 7.80 s, against QA's 5.34 s and 8.10 s.

| First frame | Before | After |
|---|---|---|
| 7 KB IFC, first of the session, 4 Mbps | 5.18 s | 2.52 s (0.68 s after 8 s on the page; 5.47 s when opened at once, as before) |
| AdvancedProject from the gallery, 4 Mbps | 7.80 s | 7.28 s (6.75 s with 0.4 s hover before the click) |
| AdvancedProject local IFC, 4 Mbps | 12.71 s | 10.04 s |
| 7 KB IFC, preview build / dev server | 0.66 / 0.66 s | 0.44 / 0.44 s |
| AdvancedProject gallery, preview / dev | 1.02 / 0.83 s | 0.92 / 0.85 s |
| AdvancedProject local, preview / dev | 8.97 / 8.29 s | 8.49 / 8.52 s |
| Damaged 3 KB IFC (body cut mid-entity) to the error card | 11.8 s | 0.15 s |

The gallery sample is bound by its 3.3 MB `.frag`: 6.4 s of the 7.3 s at 4 Mbps is the download itself.

**Measured (Intel UHD, Chrome 156):** AdvancedProject.ifc (44 MB, IFC2X3, 1,775 elements): reading → converting (7.0 s, with importer progress throughout) → loading-fragments → framing → first-light → ready, first frame at 7.8 s. The same model from its pre-converted 3.3 MB `.frag`: first frame 0.78 s.

## 3. Framing, clip planes and picking

- **Two boxes.**
  - `bounds`, the whole model box from Fragments, drives clip planes and the zoom-out limit, so nothing is ever clipped.
  - `frame`, what the camera frames. IFC files often carry small markers far from the building: the buildingSMART Simple-Scene house has a flat proxy 35 m away, and AdvancedProject sits in a large site plane. `framingBox()` takes the union of regular elements, plus marker-class items (`IfcBuildingElementProxy`, `IfcSpace`, `IfcSite`, `IfcAnnotation`, …) only when they lie inside that union padded by a quarter of its size. Above 100,000 elements it falls back to the model box instead of fetching every element's box.
- **Opening view: a box fit, not a sphere fit** (`framePoseForBox`). The longer horizontal side runs across the screen; flat models (height < 12% of the plan) are seen from 45° instead of 24°, towers from 17°; the distance fits the box's eight corners into the frustum with an 8% margin. A bounding sphere leaves long or flat models (roads, sites) small. Unit-tested: every corner lands on screen and fills at least 85% of the half-FOV, for towers, roads and long models, in landscape and portrait.
- **The home hero** loads no model. `HeroField` is the Splat Viewer's hero field ported to BIM: on a 2D canvas, 480 pieces generated in code (wireframe boxes and beam/column lines on a Fibonacci sphere; 300 on small or ≤4-core devices), each over a faint glow, turn slowly, lean toward the pointer and gather in on load. It caps the pixel ratio at 1.5, halves the pieces on a slow device, and draws nothing while off-screen, in a hidden tab or under reduced motion (one still frame). Measured at 1925×967 against the live hero: 2.2–2.3 ms of main-thread time per frame (live: 2.6–2.8 ms in the same run), 0 ms off-screen.
- **Clip planes fitted every frame** (`fitClipPlanes`, unchanged from the base): `far` just past the model, `near` as far forward as the model allows, capped at 25% of the orbit distance.
- **Double-click focus** raycasts the Fragments model (`model.raycast`, in its worker) and orbits around the hit; with no hit it falls back to the view plane and says so.

## 4. Camera

`OrbitRig` is the base app's controller, unchanged: goal/current split with `1 − 0.95^(dt·1000)` damping (frame-rate independent, unit-tested at 30–240 Hz), log-space zoom toward the cursor, inertia with a 110 ms half-life, touch and trackpad pinch, tweens for fit/reset/focus, fly keys scaled by orbit distance.

## 5. Quality

Every preset field maps to a runtime control, so switching never reloads the model.

| Field | Control | Performance / Balanced / Quality / Ultra |
|---|---|---|
| Pixel ratio | `renderer.setPixelRatio`, capped so the short side is ≤ 2160 px (≤ 1080 px on mobile) | 1 / 1.5 / 2 / 3 |
| Edges | feature-edge overlay (`FragmentsEdges`), always shown, also while moving | off / on / on / on |
| Small items | `model.graphicsQuality` from a 0–100 detail level (Fragments scales its cull thresholds by 2 − 1.5 × quality) | 0 / 25 / 60 / 100 |
| Distant items | `model.setLodMode(ALL_GEOMETRY)` instead of the worker's simplified far geometry | simplified / simplified / full / full |
| While moving | `graphicsQuality −1` (small items drop out), adaptive resolution down to 70% | yes / yes / yes / no |

- **Defaults:** Quality on GPUs classified as high (Apple M-series, NVIDIA, Radeon RX/Pro), Balanced elsewhere.
- Shadows and ambient occlusion are not implemented; the presets change only the controls above.

**Measured (AdvancedProject, Intel UHD):** Performance → Ultra changed the pixel ratio 1 → 2 (device pixel ratio caps it) with the same model instance. Orbit/zoom: Balanced 60 fps (p95 16.7 ms, 0 long tasks); Performance 58 fps; Quality at 2880×1800 55 fps (p95 16.8 ms, 2 long tasks, max 93 ms).

## 6. Distance measurement

Ported from the platform's `LengthMeasure` / `measureSnap` / `measureGraphics`:
- A click (pointer travel ≤ 4 px, so orbit drags don't pick) asks the Fragments worker for `raycastWithSnapping` with point, line and face classes, falling back to a plain raycast.
- Hovering shows a ghost marker and a live length from the first point.
- Markers are constant-pixel-size spheres and the segment is a `Line2`, both in the app's accent colour (`--cyan`), drawn over the model.
- The length label is the viewer's existing toast pill (`.toast.glass`), positioned over the segment's midpoint each frame. It reads in metres: the IFC importer normalises model units to metres.
- Esc drops a half-finished measurement, then leaves the tool. Measurements are cleared when the model changes.

**Measured:** the e2e picks two points on AdvancedProject; the label ("353.75 m") matches the engine's measured length to 0.01 m.

## 7. Resource lifetime

- **One engine per viewer session.** Models swap inside it: `scene.remove(model.object)`, `fragments.disposeModel(id)` after in-flight calls answer, conversion worker terminated.
- **Full teardown:** `dispose()` removes listeners and the canvas, disposes edges and measurement graphics, disposes `FragmentsModels` (its worker and every model's geometry and materials), then the renderer, and forces context loss.
- **Leak check (e2e):** closed-state textures/geometries were 0/0 → 0/0 → 0/0 over three open/close cycles of the same IFC in one engine; leaving the viewer removes its canvas.

## 8. Known limitations

- **No GPU timer queries.** Frame times are rAF-based, so they're capped at 60 Hz, and browsers don't expose GPU memory. The overlay shows Three.js texture/geometry counts, draw calls, triangles and the JS heap.
- **Conversion holds the whole file in memory** (the importer takes bytes), so very large IFCs near the 300 MB cap need a machine with several GB free. SpatialSense converts such files once on the server; the scene report says so for files over 25 MB or conversions over 10 s.
- **IFC geometry support is web-ifc's.** Files using geometry it doesn't read convert with those elements missing; a model with no geometry at all is reported as such.
- **Units:** distances assume the importer's metre normalisation; no unit is read back from the file for display.
- **Measured on one machine** (Intel UHD, Linux). The base app's numbers were from an Apple M3; numbers here are not directly comparable.
