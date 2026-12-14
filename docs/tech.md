# Tech: how Kudowa-Zdrój was built, and how we build Trudering

Status: phase 1 (investigation), 2026-12-14. **Nothing here is implemented yet.**
Data sources are in [research.md](research.md).

**Sources for part A:**
- the blog post "I turned my hometown into a 144 km² open world by talking to an old Echo Dot" (Bartosz Kotrys, Quesma blog, 2026-12-10);
- the public game at https://kudowa-zdroj.kotrys.dev (ES modules served unbundled, so the source can be read in the browser);
- its sources page `/sources.html`.

Statements about the code are verified by reading the modules unless they are marked *(inferred)*.

---

## Part A: How the Kudowa-Zdrój game was made

### A0. Is the source code public? What is its licence?
Checked on 2026-12-14:

| Question | Finding |
|---|---|
| Public repository? | **No.** The author's GitHub account has no repository for the game (only unrelated "advent-of-slop" repos, none of them licensed). The game site serves no `LICENSE` and no source maps (`/LICENSE` and `app.js.map` return 404). |
| Licence of the game code | **None stated, so all rights are reserved by default.** The code can be *read* in the browser because it is served unbundled, but it may not be copied. |
| Site policy | `robots.txt` has `Content-Signal: search=yes, ai-train=no, use=reference`. |
| Third-party parts the game uses | Three.js r182 (**MIT**); the "Car Concept" model by Eric Chadwick / Darmstadt Graphics Group, © 2024, **CC BY 4.0** (a Khronos glTF sample); Poly Haven textures (**CC0**); freesound recordings (CC0 / CC BY); Kevin MacLeod music (CC BY 4.0). |
| Similar open project | `starrandy123/kudowa-spa-town` (**MIT**, created 2026-12-14). It is a 600 × 600 m walkable OSM slice of Kudowa in Three.js r185 with "blocky buildings", and states "Not his code". Useful as a minimal OSM-to-Three.js example; MIT is compatible with GPL-3.0-or-later. |

**Consequence for us:**
- Use the Kudowa game **only as a reference for ideas and architecture.** Ideas, algorithms and formulas are not protected; code text is.
- **Copy no code and no data files from it.**
- Write everything ourselves under GPL-3.0-or-later.
- We may use the same *third-party* assets under their own licences, for example the CC BY 4.0 Car Concept model with attribution.

### A1. Process (from the blog)
- **Author:** a hobbyist who rarely plays games and had never built a game or a 3D model before.
  - About **3 weeks of spare time**.
  - About **$100**: one month of an AI coding-agent subscription. The same token usage at list API prices would have cost about $2,800: 7.5 billion tokens, 98% of them cached input.
- **Voice workflow:** an old Echo Dot running a custom skill, Cloudflare Tunnel, and a Mac Studio running an orchestration harness. The harness:
  - keeps project state and decisions in **Markdown files**;
  - **delegates implementation to coding-agent sessions**;
  - drives its own browser through **Playwright MCP**;
  - speaks replies back through a local TTS model.
  - *We drop the voice part, but keep the structure: state in Markdown, small tasks delegated, the browser driven by automation.*
- **Iteration style:** walk around the game, notice what is missing or wrong, then ask for it.
  - Buildings were fixed against **photos**: "look for newer photos".
  - Missing features were found in unusual sources. For example, the fitness trail came from **public-procurement blueprints**.
- **Automated playtesting:** the agent played the game in Chrome for hours, testing stairs, stuck pedestrians, roads, textures and every travel mode. It switched locations hundreds of times and left screen recordings. The longest unattended runs were 4 h 40 min (playtest) and 7 h 51 min (reworking 26 buildings).
- **Tool choice:** "Blender and Three.js based on previous popular AI projects". The inspiration was Piotr Migdał's voxel map of Warsaw.
- **Data:** OSM (roads, buildings, park paths), Polish county lidar, orthophotos, and Python used heavily to stitch Polish and Czech sources across the border.
- **Hardest part:** natural character animation. Buildings can be fixed from a photo; "a weird walk" is hard to describe.
- **Result:** 144 km², about 1,000 players in week one, local press, multilingual (pl/cs/de/en), walk, bike, drive, paraglide and sailplane modes, seasons, weather, radio, NPC visitors.

### A2. Runtime architecture (verified from the served code)
| Aspect | What they do |
|---|---|
| Delivery | **Native ES modules, no bundler.** An import map maps `three` to a vendored `three.module.min.js` (Three.js **r182**). Hundreds of small single-purpose modules (`car-sculpt.js`, `follow-camera.js`, `forest-stands.js`, …), most opening with a "why" comment. |
| Versioning / cache | Every asset lives under `/_game/<build-hash>/{src,vendor,data}/` with `Cache-Control: public, max-age=31536000, immutable`. HTML is `no-cache`. Hosted behind Cloudflare. |
| Renderer | `WebGLRenderer` on WebGL2, ACES Filmic tone mapping, `PerspectiveCamera(59°, near 0.12, far 31 km)`. It retries without the high-performance GPU on failure. |
| Mobile | Phones are redirected to a trailer page. The game is desktop-only, with a `?quality=low` tier for weak laptops. |
| Coordinates | Local metres, x = east, y = north, mapped to Three.js as `(x, height, -y)`. Regional origin in the national grid. |
| World data | gzip-compressed typed arrays (`Uint16` height grids in dm, packed trees `[x, y, h, type]` at 0.1 m), JSON(.gz) for vectors, **`.glb.gz`** meshes decompressed in JS with `DecompressionStream("gzip")` and parsed by `GLTFLoader.parseAsync`, WebP orthophoto tiles. No Draco, Meshopt or KTX2. |
| Streaming / LOD | Tiles of 1536 m, cells of 256–384 m. A distance-sorted priority queue loads at most 2–3 assets at a time, with **hysteresis** on every threshold, exponential retry backoff and disposal when far. Low-LOD sector meshes stay one draw call: when a fine cell loads, **its triangles are removed from the low mesh's index buffer** instead of adding meshes. Terrain rebuilds are time-sliced (2.5 ms per frame budget, generator functions). |
| Terrain | Height grids (4 m municipal, about 6 m regional, 0.5–1 m in hotspots). The CPU builds meshes with skirts. **Height queries use the same triangle split as the rendered mesh**, so feet and tyres never float. Orthophoto draped as `map`, patched by `onBeforeCompile` with detail textures, seasonal tint and shadow correction. |
| Buildings | Bulk buildings are **offline-baked GLBs** (footprints from cadastre and OSM, roof heights fitted to lidar) whose materials are swapped **by material name** at load. Landmarks are **hand-authored Blender models** with photo-derived facade atlases. |
| Roads | OSM plus cadastre polylines with per-section widths (class defaults: primary 7.4 m, residential 4.9 m, footway 1.55 m). Road polygons are **clipped to the terrain triangles** (draped) with 1.2 cm clearance, and materials depend on OSM `surface`. |
| Trees | Packed root files per tile. Far trees are instanced billboards; near trees are instanced meshes. They **cross-fade on the GPU** with alpha-to-coverage or dithering. A 72 m spatial hash serves the near forest. |
| Vehicles | A **kinematic bicycle model** with slip angle. Steering lock shrinks with speed and is capped by a lateral-grip limit (`atan(grip·L/v²)`). Longitudinal force = throttle·accel·(1 − falloff·(v/top)²), minus drag, rolling and grade. Each surface has a grip table. Suspension is **visual only** (damped spring on the average of 4 tyre contacts). No physics engine. |
| Car models | Most cars are **procedurally sculpted from "blueprint" tables**: body and cabin profiles as `[t, height, widthRatio]` rows, interpolated with monotone cubic Hermite. Parts are merged per material, giving one mesh per material. Construction is spread over frames with generators. A few authored GLBs exist, and distant cars use a single-material merged LOD. |
| Collision | **2D**: a spatial hash (64 m cells) of building, wall and fence polygons. The car is an oriented box, and swept hulls catch thin barriers. Steps taller than about 1.2 × wheel radius count as solid. |
| Camera | The follow camera ray-marches the boom against walls, barriers and terrain, forecasts the next arc positions, and uses asymmetric smoothing. **Dynamic near plane:** it moves from 0.12 to 0.4–0.48 m when the view is clear, which saves depth precision. |
| Characters | Skinned GLBs with procedural pose and motion. NPC "visitor parties" follow polyline routes. There is a dog companion. Contact shadows for the whole crowd are drawn as one instanced draw. **No navmesh**: walkability comes from 2D map polygons plus height functions. |
| Environment | A global season uniform patched into every material, 5 artistic weather presets, `FogExp2`, rain particles masked under roofs, and cheap wet-street reflections. |
| Audio | One Web Audio graph. Engines are recorded loops whose playback rate comes from a **virtual gearbox**, plus synthetic wind and tyre noise and footstep banks per surface. Radio is a shuffled music "bag" with crossfading `<audio>` decks. All assets are CC0/CC BY and credited. |
| Performance | Static nodes have `matrixAutoUpdate=false`. Hidden vehicles skip matrix updates. Images are decoded with `createImageBitmap` off the main thread, and at most **1 texture upload per frame**. `compileAsync` runs before the first frame. Shadow camera snapped to texels, shadow refresh throttled. Adaptive render scale [1, .85, .72, .62]. Profiler behind `?profile=1`, with GPU timer queries. |
| UX | Deep links: `?mode=walk|cycle|drive|fly&place=<osm-id>&entry=…&vehicle=…&lang=…&quality=…`. i18n via `data-copy` attributes. A sources and attribution page lists every dataset and photo. |

### A3. What made it work (lessons)
1. **Plain static web stack.** No build step, view-source debuggable, trivially hostable.
2. **Do the heavy geometry offline in Python and Blender.** The browser only streams compact binaries.
3. **One coordinate frame and one height function** shared by rendering, physics and camera.
4. **Arcade physics, no engine:** a bicycle model, 2D collision and a visual-only suspension. That is cheap, stable and good enough.
5. **Procedural, data-driven content:** cars from blueprint tables, buildings from footprints and heights, trees from packed points. Adding "more cars" means adding a table.
6. **Strict streaming discipline:** priority queues, concurrency caps, hysteresis, per-frame time budgets.
7. **Deep links plus automated browser playtests** make the iteration loop fast and let an agent verify its own work.
8. **Provenance as a feature:** a sources page with every licence; locals love "that's my house".

---

## Part B: Trudering, the derived technical plan

### B1. Goals for v1
- Browser, desktop first; Chrome, Firefox and Safari with WebGL2.
- **Real buildings** from LDBV LoD2, with real roof shapes and heights, real roof colours from the orthophoto, and plausible procedural facades.
- **Nice forests:** the Truderinger Wald from LDBV single-tree positions, mostly spruce, with mixed edges, wind sway and a forest-floor ground texture.
- Vehicles: **one car + one motorbike**, both data-driven, so more cars later only need new blueprint entries.
- On foot, with two **walking companions: a chubby red (ginger) cat and a skinny white cat.**
- Hosting: **GitHub repo + GitHub Pages**, built and deployed by **GitHub Actions**.

### B2. Stack decisions
| Concern | Decision | Why |
|---|---|---|
| Rendering | **Three.js** (pin the exact version; current npm release is **r187**, MIT), vendored and mapped with an import map | Same as Kudowa: mature, small, huge ecosystem |
| Language / modules | Plain **ES modules, no bundler** for the game; JSDoc types checked with `tsc --checkJs` | Static Pages hosting, zero build step, easy debugging. **JavaScript is not one of the declared project languages (Shell, Python; see AGENTS.md).** It is used because browsers run only JavaScript/WebAssembly. GLSL is used for shaders because WebGL requires it. |
| Offline pipeline | **Python 3.14** (not earlier), with numpy, shapely, pyproj, lxml for CityGML and rasterio for GeoTIFF (all verified on this slice), plus mapbox-earcut and pygltflib | Declared project language; geodata tooling lives in Python; Kudowa did the same |
| Hand-made models | **Blender**, run headless with `bpy` scripts for repeatable exports | Landmarks, car and motorbike details, cats |
| Physics | **Own arcade physics** (bicycle model + 2D collision), no engine | Proven in Kudowa; deterministic and testable |
| Tests | `node:test` for pure modules (physics, packing, math); `pytest` for the pipeline; **Playwright** (headless Chromium + SwiftShader) for smoke and screenshot playtests | Runs in Actions; mirrors Kudowa's agent playtests |
| Lint / format | Python: **Ruff** (lint) + **Black** (format). JS: ESLint (lint) + Prettier (format). Markdown: pymarkdownlnt. YAML: yamllint. Shell: shellcheck + shfmt. Workflows: actionlint. | One formatter per language, as AGENTS.md requires. The Python-based tools are pinned in a requirements file; the JS tools in `package-lock.json`. |
| Containers | **None.** No Docker image. | Static site; nothing needs a server runtime (visions W-06) |

**Licence compatibility with GPL-3.0-or-later** (checked before adding any dependency):

| Dependency type | Licence | Compatible? |
|---|---|---|
| Three.js, EZ-Tree, cannon-es | MIT | yes |
| Rapier (`@dimforge/rapier3d-compat`) | Apache-2.0 | yes (GPLv3 accepts Apache-2.0) |
| Kenney, Quaternius, Poly Haven, ambientCG, Vuena cat | CC0 | yes |
| Car Concept model | CC BY 4.0 | yes for assets, with attribution |
| OSM-derived data | ODbL | data, not code. The shipped database stays ODbL and is credited. |
| LDBV data | CC BY 4.0 | data, credited |
| Mixamo characters (incl. three.js `Soldier.glb`, `Xbot.glb`) | Adobe terms: raw files may not be redistributed | **no, do not use** |

WebGPU is not needed for v1. Three.js's WebGPURenderer remains an option later.

### B3. Coordinate system
- Source CRS is **EPSG:25832 (UTM 32N)**, which is already metric. No projection math is needed at runtime.
- Game frame: `x = E − 698000`, `y = N − 5332000` (metres). Height is DHHN2016 minus about 520 m, so the ground sits near y = 10–25 m.
- Three.js mapping: `(x, h, −y)`, like Kudowa.
- OSM (WGS84) is projected to EPSG:25832 **in the pipeline** with pyproj.
- Constants live in one shared `world.json` that both the pipeline and the runtime read.

### B4. Repository layout (proposal)
```
web/                     static game, deployed as-is
  index.html             import map, boot
  src/                   ES modules (world/, vehicles/, actors/, ui/, audio/, core/)
  vendor/three/          pinned Three.js build (copied by a script, not hand-edited)
  assets/                small authored GLBs, textures, sounds (CC0/CC BY)
pipeline/                Python package: fetch, buildings, terrain, trees, roads, pack
tools/                   research helpers (fetch_osm.py, osm_inventory.py)
data/raw/                downloads (gitignored)
data/build/              pipeline output (gitignored; shipped via release asset)
tests/                   js (node:test), py (pytest), e2e (Playwright)
docs/                    research.md, tech.md, later landmarks/, decisions/
.github/workflows/       ci.yml, world-data.yml, pages.yml
```

### B5. Data pipeline (offline, Python)
| Stage | Input | Output |
|---|---|---|
| 1. fetch | LDBV tiles (LoD2, DGM1, DOP40, Einzelbäume), Geofabrik PBF or Overpass, GTFS | `data/raw/`, checksums recorded in `data/raw/manifest.json` |
| 2. terrain | DGM1 mosaic → 2 m grid (flat area; 1 m along cuttings optional) | `terrain/<i>_<j>.bin.gz` (Uint16, cm or dm) per 512 m tile |
| 3. ground | DOP40 resampled to 0.5 m, colour-graded, WebP | `ortho/<i>_<j>.webp` (+ low-res overview for the minimap) |
| 4. roads | OSM highways → widths by class (OSM `width` where tagged) → **shapely buffer + union** into clean carriageway and sidewalk polygons → triangulated, plus centre-line graph for AI and minimap | `roads/<cell>.glb.gz`, `network.json.gz` |
| 5. buildings | LoD2 CityGML: Wall/Roof/GroundSurface polygons → triangulate → per-vertex roof colour sampled from DOP → facade UVs (u = distance along wall, v = height; one window tile per storey) → material by function code (house, apartment, garage, commercial, church) | `buildings/<cell>.glb.gz` per 256 m cell, plus `buildings-low/<sector>.glb.gz` per 1 km |
| 6. collision | building ground polygons, walls and fences (OSM `barrier`), tree trunks | `collision/<cell>.bin.gz` (packed rings) |
| 7. trees | Einzelbäume points clipped to area → height (attribute or nDSM) → species class by rule (forest core = spruce/pine; edges = beech/oak/birch; streets = lime/maple; gardens = fruit/birch) | `trees/<tile>.bin.gz` (Uint16 `[x, y, h, type]` at 0.1 m, like Kudowa) |
| 8. features | OSM landuse/leisure (grass, gardens, pitches), water, hedges, POIs, place names, landmarks | `features.json.gz`, `places.json` |
| 9. pack | index of all cells with byte sizes and content hashes | `world/index.json` |

- **Cells:** 256 m for detail and 1024 m sectors for low LOD. The area is about 6 × 5 km, so roughly 24 × 20 detail cells.
- **Precompress** binaries as `.gz` and decompress with `DecompressionStream`. That is Kudowa's approach, and it works on GitHub Pages, which cannot be configured to send `Content-Encoding` for custom files.
- **Determinism:** pin input versions (OSM date, LDBV tile dates, GTFS version) in `world.lock.json`, so CI builds are reproducible.

### B6. Runtime modules (first cut)
- **core/:** boot, loop (fixed 60 Hz physics step, variable render), input (keyboard, gamepad), quality tiers (`?quality=low|high`), URL deep links (`?place=&mode=&vehicle=`), profiler (`?profile=1`).
- **world/:**
  - `streamer.js`: priority queue, concurrency 2–3, hysteresis, backoff, dispose.
  - `terrain.js`: grid meshes; `heightAt(x, y)` uses the same triangle split.
  - `ground.js`: orthophoto drape plus detail textures.
  - `roads.js`, `buildings.js`: material swap by name, facade shader.
  - `trees.js`: instanced near meshes plus billboard far field, cross-fade, wind.
  - `collision.js`: spatial hash.
  - `sky.js`: sun, sky, fog, day time.
- **vehicles/:**
  - `vehicle-specs.js`: data tables.
  - `car-physics.js`, `bike-physics.js`.
  - `car-sculpt.js`: blueprint tables, as in Kudowa.
  - `motorbike.js`, `follow-camera.js`.
- **actors/:** `player.js` (walk, run, enter and exit vehicle), `cats.js` (companions), later `traffic.js` and `pedestrians.js`.
- **ui/:** HUD (speed, gear), minimap (from the orthophoto overview and road graph), places panel (landmarks from research.md §10), settings, sources page.
- **audio/:** Web Audio engine (synth layer plus CC0 loops with virtual gearbox), wind, footsteps, cat sounds, radio later.

### B7. Buildings: making them look "real"
1. **Geometry:** LoD2 gives correct footprints, eave and ridge heights and roof types (gabled, hipped, half-hipped, flat), which is exactly the Waldtrudering look.
2. **Roof colour:** sample the DOP orthophoto inside each roof polygon (median colour) and bake it into vertex colours. Red, brown and grey roofs then match reality. Tiled roof normal and roughness detail comes from a small texture.
3. **Facades:** a procedural shader with a texture atlas, chosen by LoD2 function code and storey count:
   - houses: plaster in Bavarian off-whites and pastels, windows with shutters and sills;
   - apartments: balcony bands;
   - garages: doors;
   - commercial: shopfront ground floor.
   - Deterministic per-building variation (hash of the building ID) for colour, window rhythm and shutters.
4. **Landmarks:** Blender models (station, St. Peter und Paul, Christi Himmelfahrt, Waldwirtschaft, Mariengrotte) replace the LoD2 shell by building ID, with references from Wikimedia Commons and Panoramax (licences credited).
5. **Garden-city feel:** hedges (OSM, 44 km), fences along parcel lines (ALKIS Parzellarkarte), garden trees, parked cars in driveways.

### B8. Forests and greenery
- **Truderinger Wald:** roughly 150k–250k trees *(estimate: 397 ha × 400–600 trees/ha)*.
- **Near (< 150 m):** instanced low-poly meshes per species, 4–6 types:
  - spruce: stacked cones and branch cards;
  - pine: tall bare trunk with an umbrella crown;
  - beech, oak, birch, lime: clustered leaf cards.
  - Wind sway in the vertex shader; seasonal tint like Kudowa's season uniform.
- **Far:** one billboard (impostor) instance per tree, with a GPU cross-fade by distance (dither when MSAA is off).
- **Ground:** forest-floor detail texture (needles, moss), scattered instanced undergrowth (ferns, bushes) near the camera, and path textures for forest tracks (OSM `track`/`path`, 203 km of paths).
- **Light:** denser fog and darker ambient under the canopy for atmosphere. Optional sunbeams later.

### B9. Vehicles
- **Shared core** (from Kudowa, verified formulas):
  - steer = input × min(lock / (1 + 0.014·|v|), atan(grip·traction·L / v²));
  - yaw rate = v·tan(δ)/L (with slip angle);
  - longitudinal force = throttle·accel·traction·(1 − falloff·(v/top)²), minus drag (a + b·v + c·v²), minus grade and rolling resistance (surface table: asphalt 1.0, setts about 0.86, gravel about 0.69, grass about 0.62).
- **Car (v1):** one generic compact hatchback. It is an original design, no real brand.
  - Built procedurally from a blueprint table (length, width, wheelbase, body and cabin profiles), so more cars later are data only.
  - Visual suspension from 4 tyre contacts; virtual-gearbox engine sound.
- **Motorbike (v1):** new compared with Kudowa (they had bicycles).
  - Same longitudinal model.
  - Lateral dynamics as a **lean model**: target lean = atan(v·ω / g), clamped at about 45°, smoothed. The steering input sets the target yaw rate, and the rider and bike roll to the lean.
  - Low-speed balance assist below about 3 m/s.
  - Optional wheelie when the throttle is pressed hard at low speed.
  - Single-track collision: a capsule.
  - Rider and bike are Blender GLBs (or procedural first, Blender later).
- **More cars later:** add blueprint entries, colours and a garage menu; AI traffic on the OSM graph (right-hand lanes, junction gap acceptance), parked cars on driveways and along kerbs.
- **Enter and exit:** walk up to the vehicle and press **F**, as in typical open-world games. The URL can start directly in a vehicle (`?mode=drive&vehicle=hatchback`).

### B10. The cats (walking companions)
| | Red cat | White cat |
|---|---|---|
| Look | chubby ginger tabby, round body, short legs, fluffy tail | skinny, long-legged, white, pink nose and ears |
| Movement | slower trot, waddle, catches up with little bursts | fast and agile, darts ahead, jumps on walls, fences and benches |
| Idle | sits and grooms, naps in sunny spots, begs at the beer garden | explores, chases butterflies and leaves, sits on car roofs |

- **Behaviour:** steering behaviours (follow with offset slots left and right behind the player, arrive, separation, avoidance via the same 2D collision grid), plus a small state machine (follow, explore, idle, sit, catch-up teleport when too far or stuck).
- **In vehicles:** the cats hop into the car's back seat (visible). For the motorbike, they wait at the parking spot and run to you when you return. *(Proposal; to confirm.)*
- **Models and animation:** low-poly cats from Blender with a small skeleton (walk, trot, run, sit, jump, groom). Procedural tail and head look-at on top. Purr and meow sounds (CC0).
- **Deep link:** `?cats=0` to hide them for performance tests.

### B11. Hosting and CI/CD (GitHub)
**GitHub Pages limits** (from GitHub's docs):
- published site at most **1 GB**;
- soft bandwidth **100 GB per month**;
- deployment timeout 10 min;
- the 10 builds/hour soft limit does not apply to custom Actions workflows;
- files over 100 MB are rejected by git.

Pages sets a short cache lifetime and allows no custom headers. Mitigations:
- content-hashed file names under `/world/<hash>/`;
- a small **service worker** that caches world cells in Cache Storage for repeat visits;
- keep the initial download small.

**Budget:**
- total site under 400 MB (target);
- first view under 25 MB;
- per 256 m cell: buildings under 400 KB, trees under 30 KB, roads under 100 KB gzipped.

**Workflows:**
1. **`ci.yml`** (push and PR):
   - lint;
   - `node --test`;
   - `pytest`;
   - Playwright smoke test: serve `web/` with a tiny world fixture, open `?place=trudering-station&mode=drive`, wait for `window.__ready`, fail on console errors, upload screenshots as artifacts.
2. **`world-data.yml`** (`workflow_dispatch` + monthly schedule):
   - download inputs (cached with `actions/cache` keyed by `world.lock.json`);
   - run the pipeline;
   - publish `data/build` as a **GitHub Release asset** (`world-YYYYMMDD.tar`) to keep the git history small.
   - Keep raw inputs small enough for hosted runners: skip the LAZ point clouds and DOP20 and use DOP40.
3. **`pages.yml`** (push to `main`):
   - assemble `web/` plus the pinned world release;
   - add the build hash;
   - `actions/upload-pages-artifact` and `actions/deploy-pages`.
   - PR builds can upload a preview artifact.

**Branching:** `main` deploys. Feature branches carry **atomic commits with Conventional Commit messages** (`feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `perf:`, `test:`).

### B11a. Architecture (C4)
**System context.** Level 1; scope: the whole game and its outside world. Purpose: show who uses the system and which external systems it depends on.

```mermaid
C4Context
  title System context: Trudering open world
  Person(player, "Player", "Plays in a desktop browser")
  Person(dev, "Developer", "Runs the pipeline, reviews, releases")
  System(game, "Trudering open world", "Static browser game plus offline data pipeline")
  System_Ext(ldbv, "LDBV OpenData", "LoD2, DGM1, DOP40, single trees (CC BY 4.0)")
  System_Ext(osm, "OpenStreetMap / Geofabrik", "Roads, POIs, forest outlines (ODbL)")
  System_Ext(gh, "GitHub", "Repo, Actions, Pages, Releases")
  Rel(player, game, "plays via HTTPS")
  Rel(dev, gh, "pushes commits to")
  Rel(game, ldbv, "pipeline downloads tiles from")
  Rel(game, osm, "pipeline downloads extract from")
  Rel(gh, game, "builds and hosts")
```

**Containers.** Level 2; scope: inside the system boundary. Purpose: show the deployable parts and data stores.

```mermaid
C4Container
  title Containers: Trudering open world
  Person(player, "Player")
  System_Boundary(sys, "Trudering open world") {
    Container(pipeline, "Data pipeline", "Python 3.14", "Turns raw geodata into compact world files")
    ContainerDb(world, "World files", "GLB, WebP, packed binaries", "Buildings, ground, trees, collision, roads")
    Container(web, "Game client", "ES modules, Three.js, GLSL", "Renders the world; walking and car control")
    Container(ci, "Pipeline scripts", "localPipeline.sh, GitHub Actions", "Lint, test, build, deploy")
  }
  System_Ext(pages, "GitHub Pages", "Static hosting")
  Rel(pipeline, world, "writes")
  Rel(ci, pipeline, "runs")
  Rel(ci, pages, "deploys web client and world files to")
  Rel(pages, player, "serves files to")
  Rel(web, world, "loads over HTTP")
```

Both diagrams use Mermaid C4 syntax. To check: they must render on GitHub's Markdown viewer once pushed (open docs/tech.md on GitHub). Update them whenever the architecture changes.

### B12. Development loop (adapted from Kudowa)
- **Markdown as project memory:** `docs/` holds decisions (`docs/decisions/NNN-*.md`), landmark briefs with reference photo links, and a backlog.
- **Walk, notice, fix:** every bug or wish is tied to a deep link (`?place=…&mode=…`) so it can be reproduced and screenshotted.
- **Automated playtests:** Playwright scripts teleport through the landmark list, drive a scripted route with the car and the motorbike, and check FPS, console errors, "stuck" detection and screenshots. They run locally and in CI.
- **Profiling:** `?profile=1` overlay with frame-time percentiles, draw calls, triangles and memory.

### B13. Performance targets
- 60 fps on a mid-range laptop iGPU at 1080p, quality "high"; 30+ fps on "low".
- Draw calls under 400: merged building cells (one draw per material per cell), instanced trees and cars, one ground mesh per tile.
- One shadow-casting directional light, with a texel-snapped shadow camera following the player and a throttled update. Trees and buildings cast; the ground receives.
- Decode with `createImageBitmap`; at most one texture upload per frame; `compileAsync` before the first frame.

### B14. Roadmap
| Phase | Scope | Exit criteria |
|---|---|---|
| **1. Investigation** (now) | research.md, tech.md, OSM inventory | docs reviewed and accepted |
| 2. First prototype | **1 km radius around the Turnerschule** (V-07): terrain, ortho ground, LoD2 buildings, trees, walking mode and one car (V-08), Pages deploy via Actions | playable link on GitHub Pages, `localPipeline.sh` and CI green |
| 3. Companions + area | both cats, motorbike, then the whole area incl. Truderinger Wald with streaming/LOD | 60 fps target met, playtest script passes |
| 4. Polish | landmarks (Blender), facades, audio, minimap, places panel, day time and seasons, sources page | local "recognisability" check against photos |
| 5. Life | more cars (blueprints), AI traffic, parked cars, S-Bahn trains from GTFS (S4/S6), pedestrians | |

### B15. Feasibility of the first prototype: walking mode + one car on the Turnerschule slice
**Verdict: feasible with the simplest setup.** Evidence: research.md §14 (measured data) and the asset research below.

| Question | Answer | Evidence |
|---|---|---|
| Is there building geometry with roofs? | Yes: 7,343 LoD2 buildings with roof surfaces, about 0.3 M triangles estimated | research.md §14.2 |
| Is the terrain hard? | No: 532–541 m within the slice, slope p95 7.5° | §14.3 |
| Does a forest exist in the data? | Yes: 12,062 trees with heights; 122 trees/ha in the forest lobe | §14.5 |
| Does the ground look real? | Yes: DOP40 at 0.4 m, 5.9 MB WebP for 2 × 2 km | §14.4 |
| Drivable network? | Yes: 30.7 km residential, 3.9 km tertiary, 3.8 km primary, 14.4 km service | §14.6 |
| Will it fit GitHub Pages? | Yes: estimated under 15 MB for the slice against the 1 GB limit | §14.7, B11 |
| Do we need streaming / LOD? | **No, not for 1 km.** Everything fits in memory; merge per material. | triangle and size estimates |
| Do we need a physics engine? | **No.** Kinematic controllers suffice, as in Kudowa: a capsule versus 2D footprints for walking, a bicycle model versus 2D footprints for the car. Rapier (Apache-2.0) is the fallback if we later want real suspension or crashes. | A2, asset research |
| Are free assets available? | Yes, all CC0 (table below) | asset research, 2026-12-14 |

**Simplest setup** (proposal; to be approved before implementation):
1. **Pipeline (Python 3.14):** produce, for the slice:
   - one buildings GLB, triangulated LoD2 with walls and roofs as two materials, roof colour sampled from DOP40;
   - one ground mesh with the DOP40 WebP drape (0.8 m to start);
   - one tree file, packed `[x, y, h, type]`;
   - one collision file (building footprints and tree trunks);
   - one roads JSON (for spawn points and the minimap only; the roads are already visible in the orthophoto).
2. **Runtime (plain ES modules + Three.js r187):** one scene, sky, sun with shadows, fog, and `InstancedMesh` trees (two species: conifer and broadleaf).
3. **Walking mode:**
   - third-person camera, WASD and mouse;
   - capsule (radius 0.3 m) pushed out of building footprints;
   - height from the DGM grid;
   - character: Kenney Mini Characters or Quaternius base character with an idle/walk/run clip cross-fade.
4. **One car:**
   - Kenney Car Kit sedan, which has separate `wheel-*` nodes;
   - Kudowa-style bicycle model (top speed, acceleration, lock, grip, brakes);
   - oriented box against building footprints;
   - chase camera;
   - press **F** near the car to enter or leave it.
5. **Sounds:** footsteps (Kenney Impact Sounds), engine loop pitched by speed (freesound CC0), car door. Optional for the prototype.
6. **Cats:** not in the first prototype (vision V-06 comes next). The asset exists: the Vuena low-poly cat, CC0, with 12 clips including walk, run and sit. It can be tinted ginger or white and scaled chubby or slim.

**Minimal asset set** (all CC0; licences verified on the source pages on 2026-12-14):

| Role | Asset | Source |
|---|---|---|
| Player | Kenney Mini Characters (or Quaternius Universal Base Characters + Universal Animation Library) | kenney.nl / quaternius.com |
| Car | Kenney Car Kit (`sedan`), separate wheel nodes | https://kenney.nl/assets/car-kit |
| Cats (next) | Vuena low-poly cat (GitHub copy is CC0; the Sketchfab copy is CC BY) | https://github.com/Vuena/free-low-poly-animals-cc0 |
| Trees | Kenney Nature Kit pine and deciduous; EZ-Tree (MIT) as an upgrade | kenney.nl / github.com/dgreenheck/ez-tree |
| Textures | Poly Haven `asphalt_02`, `brick_pavement_02`, `plastered_wall_02`, `clay_roof_tiles`, `forest_floor` | polyhaven.com (CC0) |
| Sounds | Kenney Impact Sounds (footsteps); freesound 349171 (engine idle), 208695 (car door), 723913 (forest birds) | kenney.nl / freesound.org (CC0) |

**Open points to check during phase 2** (unverified until then):
- the clip names inside the chosen character and car GLBs;
- the real gzipped size of the buildings GLB;
- LoD2 polygons that fail to triangulate (fallback: extrude the footprint to `measuredHeight`).

### B16. Risks
- **LoD2 conversion complexity:** CityGML variants, broken polygons. Start with a robust triangulator plus a fallback to OSM extrusion per building.
- **Data size versus Pages limits:** orthophoto resolution is the main lever.
- **Licences:**
  - ODbL share-alike for OSM-derived tiles;
  - CC BY-SA for photo-derived textures;
  - BLfD CC BY-ND for monument data (reference only);
  - city historical aerials unconfirmed.
- **Asset quality:** characters and cats are the hardest part to make look natural (the Kudowa author said the same). Budget time for animation.
- **Browser differences:** Safari WebGL2 quirks; `DecompressionStream` is supported in all current engines.

### B17. Decisions needed before phase 2
1. Final play-area bounds: Riemer Park / See in or out? See research.md §13.
2. Ground look: real orthophoto drape (photo-realistic, Kudowa style) or stylised procedural ground?
3. Car style: generic original hatchback (recommended), or a local touch such as a taxi or a typical Munich model look?
4. Cats in vehicles: back seat in the car, waiting with the motorbike, OK?
5. Language(s): German and English from the start?
6. Repo name and visibility on GitHub; the Pages URL.
