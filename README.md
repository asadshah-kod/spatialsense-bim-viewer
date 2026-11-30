# SpatialSense BIM Viewer

A local-first IFC viewer. Open an `.ifc` file from your computer; it is converted to That Open Fragments in your browser, shown in seconds, and explored with smooth, damped camera controls. It is built on **@thatopen/fragments 3.3.7 + web-ifc 0.0.77 + Three.js 0.180**, the versions the SpatialSense platform uses (`kodifly-platform/packages/viewer-adapter-fragments`). It is a standalone app and does not import or modify any platform package.

The site and viewer chrome are the SpatialSense Splat Studio design, unchanged: only words, data and the 3D engine differ.

![Home](docs/screenshots/10-home-hero.png)
![Scene report](docs/screenshots/17-viewer-scene-report.png)

## Run it

Requirements: Node 18+ (tested with Node 24.16) and a browser with WebGL 2 and WebAssembly (Chrome, Edge, Safari 17+ or Firefox).

```sh
npm install          # also copies the fragments worker and web-ifc.wasm into public/engine/
npm run dev          # → http://127.0.0.1:5200
```

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with hot reload, port 5200 |
| `npm run build` | Typecheck + production build into `dist/` + prerendered HTML for every route, `sitemap.xml`, `robots.txt` |
| `npm run preview` | Serve the production build |
| `npm test` | Unit tests (Vitest): IFC sniffing, size cap, damping, framing, clip planes, quality mapping, analytics, SEO, gates, blog |
| `npm run e2e` | Real-browser viewer test against real IFC files (see [Testing](#testing)) |
| `npm run e2e:growth` | Real-browser test of the site and growth experience |
| `npm run samples` | Convert the gallery IFCs to `.frag` (see [Samples](#samples)) |
| `npm run posters` | Render gallery posters from the real models (dev server running) |

Add `?perf` to the URL to open the performance overlay on start, or `?debug` to expose the engine as `window.__bimViewer` in production builds (it is always exposed in dev).

The site origin used in canonical URLs, Open Graph tags, JSON-LD and the sitemap comes from `VITE_SITE_URL` at build time. The default, `https://bim.spatialsense.app`, is a **placeholder** until the production domain is chosen.

## Site and growth experience

| Route | What it is |
|---|---|
| `/` | Home: hero with a slowly turning sphere of BIM pieces (the Splat Viewer's hero, ported), featured gallery, architecture-vs-structure compare slider, product truths, SpatialSense workflow bridge |
| `/explore` | Gallery with category filters (only categories that have models) |
| `/explore/:id` | A sample in the viewer, opened from its pre-converted `.frag` |
| `/view` | Local file viewer (files never leave the device); without a file it offers to open one |
| `/get-a-walkthrough` | Offer-led lead form |
| `/credits` | Author, licence, source and IFC schema for every model |
| `/blog`, `/blog/:slug` | Blog: three guides (what an IFC file is, BIM file formats, BIM on site), as on the Splat Viewer |

**Growth features:**
- **Scene report:** measured facts only (file size, IFC schema, elements, storeys, IFC classes, conversion time, first frame, fps while moving at a resolution on this GPU), plus advice leading to SpatialSense: server-side conversion and streaming for large IFCs, IFC over site captures, issues and progress.
- **Sample → product prompt** after about 20 s of exploring; one panel at a time.
- **Share pill** in the viewer's top bar, as on the Splat Viewer: it opens the Share gate ("Try it in SpatialSense").
- **SpatialSense tool gates:** Share, then the BIM tools SpatialSense's own Fragments viewer has (see [Tools](#tools)).
- **Blog:** posts are Markdown files in `src/content/blog/` with a small frontmatter block (title, description, date, author, tags, image, sample, cta), rendered with `marked`; each is prerendered with `BlogPosting` JSON-LD and listed in the sitemap.
- **PNG export** with an optional SpatialSense mark.
- **Lead hand-off** to `spatialsense.app/free-trial` with answers prefilled. Nothing is stored or sent from this app.

Every outbound link is UTM-tagged (`utm_source=bim_viewer`, `utm_medium=<placement>`).

**Analytics.** `src/growth/events.ts` defines the funnel, using names that match the SpatialSense free viewer. Properties are allow-listed and bucketed; file names, paths, emails and free text are rejected, and unit tests prove it. No analytics service is connected yet: events stay in memory (`window.__growthEvents`) until `setAnalyticsSink()` is wired to consent-gated PostHog.

**SEO.** Every static route and every `/explore/:id` is prerendered at build into its own `index.html` with its title, meta description, canonical, Open Graph and Twitter tags, JSON-LD (`WebSite`, `BreadcrumbList`, `SoftwareApplication` on `/` and `/view`, `CollectionPage` + `3DModel` with licence and author for samples) and the page's real heading, intro and links. There is no 3D in the static HTML; the app mounts on top. The metadata lives in one module, `src/content/seo.ts`, shared by the app and `scripts/prerender.ts`. `vercel.json` serves the prerendered files first and falls back to the SPA.

## Samples

17 openly licensed IFC models, each verified at source on 2026-11-26 and pinned to an exact commit. Author, licence, source URL and schema are in `src/content/sampleData.json`, on each sample's page and on `/credits`; licence texts are in `docs/licenses/`.

| Source | Licence | Models |
|---|---|---|
| [buildingSMART Sample-Test-Files](https://github.com/buildingSMART/Sample-Test-Files) (now `Certification-datasets`), © buildingSMART International Ltd. | CC BY 4.0 | IFC4 Simple-Scene: Building-Architecture, -Structural, -Hvac, -Landscaping; Infra-Bridge, -Road, -Rail, -Plumbing, -Electrical, -Landscaping. IFC4.3: Infra-Bridge |
| [BIM Whale IFC samples](https://github.com/andrewisen/bim-whale-ifc-samples), André Wisén ("Feel free to use these files however you like") | MIT | LargeBuilding, TallBuilding, ManySimpleWalls, SimpleWall (IFC2X3), and the large BasicHouse (53 MB) and AdvancedProject (44 MB) |

`scripts/build-samples.mjs` converts each IFC to `.frag` in Node with the same `IfcImporter` and versions the browser uses, checks each source against the sha256 recorded when its licence was checked, and writes the measured facts back into the manifest (see `docs/sample-build-report.json`). Gallery models therefore open without converting in the browser.

**Keeping the repo small:** source IFCs up to 10 MB are kept in `public/samples/ifc/` (served unchanged for download). BasicHouse and AdvancedProject are not: the script downloads them from their pinned `raw.githubusercontent.com` URL, and their "Original IFC" links point there. GitHub's raw host sends `Access-Control-Allow-Origin: *`, so a browser can also fetch them directly. **Before launch, mirror both to Kodifly's CDN** and update their `originalUrl`/`downloadUrl`.

**Posters** are real renders from this viewer at Ultra quality: `npm run posters` (dev server running) writes `public/posters/*.jpg`, including the compare-slider pair rendered from the same viewpoint in the IFC's own coordinates.

## Supported formats

| Format | Extension | How it opens | Verified here |
|---|---|---|---|
| IFC2X3, IFC4, IFC4X3 (STEP, ISO 10303-21) | `.ifc` | Read in chunks with byte progress → converted to Fragments by `IfcImporter` (web-ifc WASM) in a module worker, with progress → loaded by the Fragments worker | ✅ 17 samples; local IFC2X3 (44 MB, 53 MB), IFC4, IFC4X3_ADD2 |

- **Size cap: 300 MB**, the unified viewer's anonymous limit, checked before a byte is read. Larger files get a message pointing to server-side conversion in SpatialSense.
- **Content sniffing:** a file named `.ifc` must start with `ISO-10303-21;` and name an IFC `FILE_SCHEMA`; otherwise it is rejected with the reason before conversion.
- **Everything else** (`.rvt`, `.dwg`, `.nwd`, `.ifczip`, `.glb`, `.las`, `.e57`, splats …) gets the base app's unsupported-format message with a one-line, true explanation of what the file is and what to do.
- The fragments worker and `web-ifc.wasm` are served from this app (`public/engine/`), never from a CDN.

## Using it

- **Open a model:** drop a `.ifc` anywhere, use **Open your file**, or pick a sample. Dropping a file onto the viewer replaces the current model.
- **Leave a load:** **Cancel** (or Esc) stops loading and returns to where the file was opened; **Back** stops it and goes back a page. Either one stops the conversion at once.
- **Library:** files that opened this session (with a captured thumbnail) are listed under "Your files" in the gallery. Files that failed or were cancelled are not. Nothing is persisted.
- **Navigate:**
  - left-drag to orbit;
  - right-drag or Shift-drag to pan;
  - scroll or pinch to zoom toward the cursor;
  - double-click to focus on the surface under the cursor;
  - WASD/QE or the arrow keys to fly (hold Shift for speed).
- **Measure distance:** View options (…) → Distance, or **M**. Click two points on the model; each snaps to the nearest corner, edge or face. The length shows in metres on the line and in the inspector. Esc drops a half-finished measurement, then leaves the tool; "Clear measurements" removes them.

### Tools

Distance is the one BIM tool that works here, as in the SpatialSense unified viewer's IFC rules (`IFC_DISTANCE_ONLY_XEOKIT_TOOLS`). The gated tools are the ones SpatialSense's BIM viewer really has (`kodifly-platform/packages/viewer-fragments-ui`: toolbar, view mode switch, storeys menu, objects panel, selection pill):
- **Working:** orbit, pan and zoom tools, fit, reset, focus, double-click focus, fly keys, fullscreen, background, PNG export, inspector, performance overlay, scene report, help, and **distance measurement**.
- **In SpatialSense (gate card, nothing else happens):** Share (as in Splat Studio), Model tree, 2D / 3D, Storeys, First person, Select. Each card names the tool, says in one line what it does in SpatialSense, and offers **Sign up for free today** (UTM-tagged free-trial link) or **Not now**.

### Shortcuts

| Key | Action |
|---|---|
| F | Fit model |
| R | Reset camera |
| C | Focus centre |
| O / G / Z | Orbit / pan / zoom tool |
| M | Distance measurement |
| 1–4 | Quality |
| B | Background |
| P | Performance overlay |
| I | Model info |
| Shift F | Fullscreen |
| ? | Help |
| Backspace | Gallery |
| Esc | Close panels / stop measuring |

## Testing

Unit tests run in Node:

```sh
npm test    # 55 tests
```

The e2e scripts drive the real app in Chrome and write screenshots plus JSON reports:

```sh
npm run dev                                         # terminal 1
npm run e2e -- --ifc path/to/AdvancedProject.ifc    # terminal 2 (default: the LargeBuilding sample)
npm run e2e:growth
```

Playwright is **not** a dependency of this app. The scripts use `PLAYWRIGHT_MODULE` if set, otherwise the Playwright install in the SpatialSense monorepo next to this repo. On Linux they launch Chrome with ANGLE on Vulkan, which reaches the real GPU in headless mode (ANGLE on GL falls back to SwiftShader).

`e2e.mjs` checks: landing; unsupported `.rvt`/`.las`/`.glb`/`.splat`/`.dwg` messages; a renamed non-IFC rejected before conversion; a damaged IFC (body cut mid-entity) failing within 3 s with plain words, an allow-listed analytics reason and no library entry; Cancel, Esc and Back during a conversion (back to `/view` or the previous page, conversion worker terminated, no page errors, no library entry); local IFC conversion with real progress and phases in order; framing and fitted clip planes; render on demand (0 frames idle, before and after moving); orbit/zoom smoothness and long tasks; double-click focus; quality change without reload; inspector; fullscreen; distance measurement with a metre label; every locked tool opening its gate; a second (IFC4.3) model; GPU geometry/texture counts across repeated open/close; canvas removal on leaving; opened files listed in the session library; no uncaught page errors.

`e2e-growth.mjs` checks: hero field drawing and moving, no model loaded for it, its CTAs and "By SpatialSense" link, no scroll trap, the field stopping off-screen, compare slider, lead validation and hand-off, gallery filters, credits, a deep-linked sample with per-page SEO meta and JSON-LD, the scene report and its advice, the Share pill and the tools menu gates, PNG export, the use-case prompt, the blog index and a post (metadata, in-article links), analytics privacy, `/view` without a file, mobile.

### Results on 2026-11-26

Intel UHD Graphics (Comet Lake GT2, Mesa driver, ANGLE on Vulkan), Chrome 156.0.8078.47 on Linux, 1440×900 @2×; from [docs/e2e-report.json](docs/e2e-report.json) and [docs/e2e-growth-report.json](docs/e2e-growth-report.json). **Viewer: 32/32 checks passed. Site: 29/29 checks passed** (re-run on 2026-11-27 after the Share pill and blog were added: 37/37). Re-run on 2026-11-30 after the damaged-file, Cancel/Back and warm-up changes: **viewer 42/42, site 39/39**.

| Model | Conversion (this browser) | First frame | Orbit/zoom (Quality, 2880×1800) | Notes |
|---|---|---|---|---|
| AdvancedProject.ifc (local, 44 MB, IFC2X3, 1,775 elements, 10 storeys) | 7.0 s, real progress throughout | 7.8 s | 55 fps, p95 16.8 ms, 2 long tasks (max 93 ms) | Balanced (2160×1350): 60 fps, 0 long tasks; Performance: 58 fps |
| Infra-Bridge IFC4.3 (local, 1.7 MB, 48 elements) | 0.46 s | 0.79 s | 60 fps, 0 long tasks | |
| Advanced Project sample (3.3 MB `.frag`) | — (converted at build: 7.1 s in Node) | 0.78 s | — | Gallery path: no conversion in the browser |
| Idle, after load and after moving | — | — | **0 frames rendered** | Render on demand; converged models frozen |
| Repeated open/close (one engine) | — | — | closed-state textures/geometries 0/0 → 0/0 → 0/0 | No leak |

**Lighthouse** was not run: installing it from npm stalled on this machine's network. Its SEO and accessibility items were checked by hand on the production build of `/` and `/explore`: `lang`, title, meta description, viewport, indexable, canonical, one `h1`, every image has `alt`, every visible button and link has a name, crawlable hrefs, no generic link text, unique ids, labelled inputs, no focusable content under `aria-hidden`, radios inside radiogroups, JSON-LD present. One item to watch: gallery card titles are `h3` directly under the page `h1` (unchanged base markup), which Lighthouse's heading-order audit may flag.

BasicHouse (53 MB) converted in 4.3 s in the browser (126 elements, 574 K triangles). Frame timings come from requestAnimationFrame and are capped by the 60 Hz display, so they show dropped frames, not GPU headroom.

## Project layout

```
src/
  engine/                  ← no React in here
    fragments/BimViewerEngine.ts  renderer, Fragments runtime, loading pipeline, on-demand loop, disposal
    fragments/ifcConvert.worker.ts IFC → Fragments in a module worker (IfcImporter + web-ifc)
    fragments/warmup.ts            idle-time warm-up of the converter worker, web-ifc.wasm and the Fragments worker
    fragments/DistanceMeasure.ts   snapped point-to-point distance, markers, labels
    fragments/edges/               feature-edge outlines (from the platform adapter)
    fragments/lighting.ts          hemisphere light + camera headlight
    loaders/formats.ts             IFC registry, header sniffing, size cap, friendly errors
    loaders/sceneSource.ts         File/URL reading with progress, error mapping
    loaders/stepCheck.ts           one-pass check for a truncated STEP body (fails damaged files fast)
    loaders/prefetch.ts            gallery models fetched on hover/focus/touch
    camera/OrbitRig.ts             damped orbit/pan/zoom/fly with inertia, touch, trackpad pinch
    camera/framing.ts              box framing, framing box without far markers, clip planes
    camera/damping.ts              frame-rate-independent smoothing
    rendering/quality.ts           presets → runtime controls, GPU tiering, adaptive resolution
    rendering/FrameStats.ts        rendered-frame statistics
  content/     samples (data in sampleData.json), seo.ts (meta + JSON-LD, shared with prerender)
  components/  site · viewer · toolbar · inspector · loading · performance · common
  growth/      analytics allow-list, scene report, UTM links
  hooks/       engine events, throttled stats, file drop, session library
scripts/       build-samples · posters · prerender · copy-assets · e2e · e2e-growth · fixtures (test IFCs and their generator)
docs/          technical note, screenshots, e2e reports, sample build report, licences
```

See [docs/TECHNICAL_NOTE.md](docs/TECHNICAL_NOTE.md) for how the rendering integration works.
