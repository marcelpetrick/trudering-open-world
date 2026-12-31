# Tech: inspiration from Kudowa-Zdrój, and how we build Trudering

Status: written in phase 1 (investigation), 2026-12-14. Most of part B is built: the data pipeline in `pipeline/` and the game client in `src/`. Sections marked "proposal", "first cut" or "planned" show the plan of phase 1; each says next to it what is there today. The [README](../README.md#current-state) says what works today.
Data sources are in [research.md](research.md).

**Sources for part A:** the public blog post (Quesma blog, 2026-12-10), the public game page and its sources page. **Part A is a high-level summary for inspiration only (clean-room rule, visions W-13).**

---

## Part A: Inspiration from the Kudowa-Zdrój game

### A0. Is the source code public? What is its licence?

Checked on 2026-12-14:

| Question | Finding |
|---|---|
| Public repository? | **No** (re-checked 2026-12-14). The author's GitHub account `bkotrys` (Quesma, links to kotrys.dev) has 36 public repos: 12 unlicensed "advent-of-slop" demos and forks of curated lists, none of them the game. GitHub code search for three unique identifiers from the served modules finds nothing, and a web search finds no source link. The site serves no `LICENSE` and no source maps (`/LICENSE` and `app.js.map` return 404). |
| Licence of the game code | **None stated, so all rights are reserved by default.** The code can be *read* in the browser because it is served unbundled, but it may not be copied. |
| Site policy | `robots.txt` has `Content-Signal: search=yes, ai-train=no, use=reference`. |
| Third-party parts the game uses | Three.js r182 (**MIT**); the "Car Concept" Khronos glTF sample model, © 2024 Darmstadt Graphics Group GmbH (model: Eric Chadwick), **CC BY 4.0**, whose Khronos logos are separate trademarks (`LicenseRef-LegalMark-Khronos`) and must be removed before any reuse; Poly Haven textures (**CC0**); freesound recordings (CC0 / CC BY); Kevin MacLeod music (CC BY 4.0). |
| Similar open project | `starrandy123/kudowa-spa-town` (**MIT**, created 2026-12-14). It is a 600 × 600 m walkable OSM slice of Kudowa in Three.js r185 with "blocky buildings", and states "Not his code". Useful as a minimal OSM-to-Three.js example; MIT is compatible with GPL-3.0-or-later. |

**Consequence for us (clean room, visions W-13):**

- Use the Kudowa game **only as a reference for general ideas and architecture.** General ideas and well-known techniques are not protected; code text, data files and specific tuning are.
- **Copy no code, no data files, no models or textures, and no tuning values from it.**
- No local copies of its files are kept. The analysis copies used for reading were deleted on 2026-12-14.
- Write everything ourselves under GPL-3.0-or-later.
- We may use the same *third-party* assets under their own licences, for example the CC BY 4.0 Car Concept model with attribution and with the Khronos logos removed.
- Whoever writes runtime code does not consult the game's code. Our names, data formats and parameters are chosen independently.

### A1. How it was made (from the public blog post)

- One person built it, a hobbyist with no game or 3D background. It took about three weeks of spare time and cost about $100 for an AI coding-agent subscription.
- Voice workflow: an old smart speaker drove an assistant on a desktop computer. The assistant kept the project notes in Markdown and handed small tasks to coding-agent sessions. *We drop the voice part.*
- Iteration: walk around the game, notice what is wrong or missing, and ask for a fix. Buildings were checked against photos. Missing features were found in unusual public sources, such as public tender documents.
- Automated playtesting: the agent played the game in a browser for hours, switching locations and travel modes, and recorded videos for review.
- Tools named in the post: Three.js in the browser, Blender for models, Python for the data work, OpenStreetMap plus national geodata (lidar, orthophotos).
- Hardest part according to the author: natural character animation.
- Reception: about 1,000 players in the first week, and local press coverage.

### A2. Ideas we take as inspiration (general techniques, not code)

These are general, well-known techniques. We observed them in the public game and will implement them ourselves, from scratch:

1. A **static web app**: ES modules and Three.js from a plain web host, with versioned asset paths.
2. **Offline data pipeline** for the heavy geodata work; the browser only loads compact, pre-built files.
3. **One local metric coordinate frame** and one ground-height function shared by rendering, movement and camera.
4. **Arcade vehicle physics** (a textbook bicycle model) and **2D collision** against building footprints instead of a full physics engine.
5. **Data-driven content:** buildings from footprints and heights, trees from point lists, vehicles from spec tables.
6. **Distance-based streaming with level of detail** (only needed once the map is larger than our first slice).
7. **Instancing** for trees and other repeated objects.
8. **Deep links** (URL parameters for place and mode) that make bugs reproducible and enable automated playtests.
9. **Quality tiers** for weaker hardware.
10. A **sources and credits page** listing every dataset, photo, model and sound with its licence.

### A3. What we do differently

- Our own code under GPL-3.0-or-later, with tests and a pipeline from day one ([AGENTS.md](../AGENTS.md)).
- Bavarian open data (LDBV LoD2 buildings with real roofs, single trees with heights) instead of the Polish and Czech sources.
- Touch controls exist (REQ-015). See the [post-MVP targets in B18](#b18-performance-devices-and-look-research-2026-12-14).
- Two cats follow the player on foot ([B10](#b10-the-cats-walking-companions)). The motorbike is deferred (D-003).

## Part B: Trudering, the derived technical plan

### B1. Goals for v1

- The MVP targets desktop Chrome and Firefox with WebGL2. See [A-2](requirements.md#assumptions-to-confirm) for scope and [B18](#b18-performance-devices-and-look-research-2026-12-14) for performance targets.
- **Real buildings** from LDBV LoD2, with real roof shapes and heights, real roof colours from the orthophoto, and plausible procedural facades.
- **Nice forests:** the Truderinger Wald from LDBV single-tree positions, mostly spruce, with mixed edges, wind sway and a forest-floor ground texture.
- Vehicles: **one simple car** in the first prototype (V-08). The motorbike is left out for now (owner decision D-003, REQ-007 deferred). Vehicles are data-driven, so more cars later only need a new vehicle spec entry.
- On foot, with two **walking companions: a chubby red (ginger) cat and a skinny white cat.**
- Hosting: **GitHub repo + GitHub Pages**, built and deployed by **GitHub Actions**.

### B2. Stack decisions

| Concern | Decision | Why |
|---|---|---|
| Rendering | Pin **Three.js r188** (MIT) in the npm lockfile. Bundle with Vite and use the WebGL2 `WebGLRenderer`. | Supports glTF, compressed textures and instancing. |
| Language / modules | **TypeScript + Three.js, built by Vite** (decision D-001, [B19](#b19-runtime-technology-decision-d-001-w-12)). | TypeScript checks types before runtime. Vite serves the client during development and builds static files with hashed names for GitHub Pages. GLSL supplies WebGL shaders. |
| Offline pipeline | **Python 3.14** (not earlier), with numpy, shapely (polygons and roof triangulation), rasterio (GeoTIFF and CRS transforms) and Pillow (WebP). CityGML is read with the standard library XML parser, and the GLB writer is our own code. Exact versions are in `requirements-pipeline.txt`. | Declared project language; geodata tooling lives in Python; Kudowa did the same |
| Hand-made models | **Made in code** in the game client. Blender was the plan at first; nothing uses it. | The vehicles, the traffic cars, the people and the cats need no model file |
| Physics | **Own arcade physics** (bicycle model + 2D collision), no engine | Proven in Kudowa; deterministic and testable |
| Tests | **Vitest** for TypeScript unit tests, `tsc --noEmit` for types, `pytest` for the pipeline and **Playwright** for browser smoke tests and screenshots (headless Chromium + SwiftShader). | Runs in GitHub Actions. |
| Lint / format | Python: **Ruff** (lint) + **Black** (format) + mypy (types). TypeScript: ESLint (lint) + Prettier (format). Markdown: markdownlint-cli2. YAML: yamllint. Shell: ShellCheck (lint) + shfmt (format). Workflows: actionlint and zizmor. Spelling: typos. Known weak spots in dependencies: pip-audit and `npm audit`. | One formatter per language, as [AGENTS.md](../AGENTS.md) requires. The Python-based tools are pinned in a requirements file; the TypeScript tools in `package-lock.json`. |
| Charts | **Matplotlib 3.11.2** draws the history chart that the README links to (`scripts/history_chart.py`). See [B22](#b22-history-chart-matplotlib-2026-12-15). | Writes a static PNG without a browser. Pinned in `requirements-pipeline.txt`. |
| Containers | **None.** No Docker image. | Static site; nothing needs a server runtime (visions W-06) |

**Licence compatibility with GPL-3.0-or-later** (checked before adding any dependency):

| Dependency type | Licence | Compatible? |
|---|---|---|
| Three.js, EZ-Tree, cannon-es | MIT | yes |
| Rapier (`@dimforge/rapier3d-compat`) | Apache-2.0 | yes (GPLv3 accepts Apache-2.0) |
| Kenney, Quaternius, Poly Haven, ambientCG, Vuena cat | CC0 | yes |
| Car Concept model | CC BY 4.0 (logos excluded: Khronos trademarks) | yes for assets, with attribution and logos removed. Not needed for now: the prototype uses the CC0 Kenney sedan. |
| OSM-derived data | ODbL | data, not code. Keep OSM-derived outputs (roads, features, places, hedges) in **separate files** from LDBV-only outputs, because a file mixing both falls under ODbL as a whole. Ship an ODbL notice and point to the pipeline that rebuilds the derived database. |
| LDBV data | CC BY 4.0 | data, credited |
| Matplotlib and its dependencies (contourpy, cycler, fonttools, kiwisolver, python-dateutil, tzdata) | Matplotlib License (PSF-based), BSD-3-Clause, MIT, Apache-2.0 | yes. The Matplotlib License is a permissive PSF-style licence and GPL-compatible. |
| Mixamo characters (incl. three.js `Soldier.glb`, `Xbot.glb`) | Adobe terms: raw files may not be redistributed | **no, do not use** |

Format 2 includes `tree-landclass.bin` (manifest key `treeClasses`) and
`landclass.png` under the [ODbL notice for OpenStreetMap](https://www.openstreetmap.org/copyright).
Run `python -m pipeline build --raw <raw-directory> --out <output-directory>`
to reconstruct them. [pipeline/osm.py](../pipeline/osm.py) extracts the forest
extent from `osm.json`; [pipeline/trees.py](../pipeline/trees.py) classifies each
tree in the same order as `trees.bin`. That file is from LDBV, but the roads of
OpenStreetMap moved or dropped some trees, so ODbL covers it too. The class file stores one
byte per tree (0 inside the forest interior, 1 outside).
[pipeline/landclass.py](../pipeline/landclass.py) rebuilds the land-class mask.

WebGPU is not needed for v1. Three.js's WebGPURenderer remains an option later.

### B3. Coordinate system

- Source CRS is **EPSG:25832 (UTM 32N)**, which is already metric. No projection math is needed at runtime.
- Game frame: `x = E − 698000`, `y = N − 5332000` (metres). Height is `h` = DHHN2016 − 520 m, so the ground sits near h ≈ 9–23 m (measured 528.9–542.7 m in the slice).
- Three.js mapping: `(x, h, −y)` (Y-up, north = −z).
- OSM (WGS84) is projected to EPSG:25832 **in the pipeline** with `rasterio.warp.transform`.
- Constants live in one shared `world.json` that both the pipeline and the runtime read. *Today:* the pipeline writes the origin of the world (E 700606, N 5332274, 523 m) into `manifest.json`, and there is no `world.json`.

### B4. Repository layout (proposal)

**Layout today:** `index.html` and the TypeScript client in `src/` sit in the repository root, with Vite settings in `vite.config.ts`. The world files are committed under `web/public/world/` (D-005 in [plan.md](plan.md)). The Python pipeline is in `pipeline/`, the helper scripts are in `tools/`, the history chart is in `scripts/`, and the tests are in `tests/` (`unit/`, `e2e/`, `pipeline/`, `tools/`, `perf/`). The workflows are `ci.yml` and `release.yml`. The block below shows the proposed layout for the larger map.

```text
web/                     Vite project, built to static files
  index.html             Vite entry point
  src/                   TypeScript (world/, vehicles/, actors/, ui/, audio/, core/)
  package-lock.json      pinned browser and build dependencies
  assets/                small authored GLBs, textures, sounds (CC0/CC BY)
pipeline/                Python package: fetch, buildings, terrain, trees, roads, pack
tools/                   research helpers (fetch_osm.py, osm_inventory.py)
data/raw/                downloads (gitignored)
data/build/              pipeline output (gitignored; shipped via release asset)
tests/                   TypeScript (Vitest), Python (pytest), e2e (Playwright)
docs/                    research.md, tech.md, requirements.md, workflow.md, reviews/, img/
.github/workflows/       ci.yml, world-data.yml, release.yml
```

### B5. Data pipeline (offline, Python)

| Stage | Input | Output |
|---|---|---|
| 1. fetch | LDBV tiles (LoD2, DGM1, DOP40, Einzelbäume), Geofabrik PBF or Overpass, GTFS | `data/raw/`, checksums recorded in `data/raw/manifest.json` |
| 2. terrain | DGM1 mosaic → 2 m grid (flat area; 1 m along cuttings optional) | `terrain/<i>_<j>.bin.gz` (Uint16, cm or dm) per 512 m tile |
| 3. ground | DOP40, colour-graded and resampled per [B18](#b18-performance-devices-and-look-research-2026-12-14) | `ortho/<i>_<j>.ktx2` (+ low-res WebP overview for the minimap) |
| 4. roads | Cut carriageways, sidewalk bands and rounded junctions from ALKIS street areas. Use the OSM width rules outside mapped stretches. Triangulate in 200 m tiles. | `roads.bin.gz` for surfaces and `roadgraph.json` for traffic and pedestrians |
| 5. buildings | LoD2 CityGML: Wall/Roof/GroundSurface polygons → triangulate → per-vertex roof colour sampled from DOP → facade UVs (u = distance along wall, v = height; one window tile per storey) → material by function code (house, apartment, garage, commercial, church) | `buildings/<cell>.glb.gz` per 250 m cell, plus `buildings-low/<sector>.glb.gz` per 1 km |
| 6. collision | building ground polygons, walls and fences (OSM `barrier`), tree trunks | `collision/<cell>.bin.gz` (packed rings) |
| 7. trees | Einzelbäume points clipped to area → height (attribute or nDSM) → species class by rule (forest core = spruce/pine; edges = beech/oak/birch; streets = lime/maple; gardens = fruit/birch) | `trees/<tile>.bin.gz` (our own compact binary format: position, height, species) |
| 8. features | OSM landuse/leisure (grass, gardens, pitches), water, hedges, POIs, place names, landmarks | `features.json.gz`, `places.json` |
| 9. pack | index of all cells with byte sizes and content hashes | `world/index.json` |

- **Cells:** 250 m for detail and 1 km sectors for low LOD. The area is about 6 × 5 km, so roughly 24 × 20 detail cells.
- **Precompress** binaries as `.gz` and decompress with the standard `DecompressionStream` API. This works on GitHub Pages, which cannot be configured to send `Content-Encoding` for custom files.
- **Determinism:** pin input versions (OSM date, LDBV tile dates, GTFS version) in `world.lock.json`, so CI builds are reproducible.

### B6. Runtime modules (first cut)

**Modules today.** Each folder of `src/` holds one part of the game. Rules and maths are pure functions with unit tests; files that need WebGL or the page are in the [list of exclusions](testing.md#coverage-exclusions). [A test](../tests/unit/moduleTable.test.ts) checks that the table names every folder and file of `src/`.

| Module | What it does |
|---|---|
| `main.ts`, `loadWorld.ts`, `loadBeside.ts`, `world.ts`, `terrain.ts`, `shadows.ts`, `viewport.ts`, `version.ts`, `unpack.ts`, `worldPositions.ts`, `uploadSlots.ts`, `cullSquares.ts`, `deltas.ts`, `takeAway.ts`, `rng.ts` | start, loading and building the world, reading packed numbers, uploading only what changed, squares of the map for what is in view, freeing what goes, random numbers from a seed |
| `game/` | the order of the parts in a step of 1/60 s and in a picture ([frame.ts](../src/game/frame.ts), [B11a](#b11a-architecture-c4)), keys, modes (on foot, driving, flying), walker, collision, everything solid that moves, camera, options, choice of the vehicle, calling the car and the nearest free place for a vehicle ([B47](#b47-leaving-the-airplane-and-calling-the-car-req-071)). [actionTable.ts](../src/game/actionTable.ts) is the one table of all keys and touch buttons, and [actions.ts](../src/game/actions.ts) says what they do now. [play.ts](../src/game/play.ts) holds the state that all parts share, [debug.ts](../src/game/debug.ts) the test view `window.__game`, [late.ts](../src/game/late.ts) what loads after the first picture, [menuTraffic.ts](../src/game/menuTraffic.ts) one of these parts ([B68](#b68-vehicles-of-the-menu-in-the-traffic-req-103)), and [features.ts](../src/game/features.ts) the list of the features ([B11a](#b11a-architecture-c4)). [dangers.ts](../src/game/dangers.ts) lists what animals run away from. What parts share that do not import from each other lies here, too: [eyeWay.ts](../src/game/eyeWay.ts) tells how far the eye of a camera gets before a wall, for the airplane and the vehicles, and [mood.ts](../src/game/mood.ts) how much time the pictures leave, for the crowd and the animals ([test](../tests/unit/moduleBorders.test.ts)) |
| `players/` | one person at the keyboard with all that is theirs, the list of them, and whose vehicle it is ([the interfaces](#the-interfaces-req-104)) |
| `views/` | one rectangle of the canvas with its camera and its display ([the interfaces](#the-interfaces-req-104)). [open.ts](../src/views/open.ts) makes the scene, the camera, the look, the night and the red flash, and sets the size of the canvas. [picture.ts](../src/views/picture.ts) draws one picture: effects, pose of the figure, contact shade, world. [meadow.ts](../src/views/meadow.ts) loads and shows the grass |
| `character/`, `character.ts`, `picnic/`, `pogo/` | the player figure, its walk, the picnic and the pogo stick |
| `cats/` | the two cats that follow, and the grey one on the rack of the bicycle ([B10](#b10-the-cats-walking-companions)) |
| `car/`, `fx/` | the red car, the buggy, the tank, the [school bus](#school-bus-req-090) and the [bicycle](#riding-the-bicycle-req-093): physics, damage, repair; the boost on Shift ([boost.ts](../src/car/boost.ts) has its rules, [boostFeature.ts](../src/car/boostFeature.ts) its key, its bar and its button, REQ-085); sparks, smoke and explosion ([B9](#b9-vehicles)) |
| `plane/` | the toy airplane ([B42](#b42-toy-airplane-req-057)) and the parachute with its landing ([B47](#b47-leaving-the-airplane-and-calling-the-car-req-071)) |
| `throws/` | water balloons and paint shots: flight, first contact, burst, reload, marks and the drawn balloons ([B59](#b59-balloons-and-marks-of-paint-req-096-and-req-097)) |
| `race/` | the races: the table of the tracks, the rules of a round, the gates, the best times, the box and the result ([B65](#b65-races-req-099)) |
| `meadow/` | the blades of grass and the flowers near the player ([B62](#b62-grass-flowers-bark-and-crowns-req-079)) |
| `wildlife/` | the fawns and wolves in the woods: where they live, what they do and how they look ([B58](#b58-the-animals-of-the-woods-req-092)) |
| `cars/` | what the traffic, the parked cars and the police cars share: bodies ([B54](#b54-bodies-of-the-traffic-cars-req-077)), damage ([B55](#b55-cars-that-crumple-and-get-pressed-flat-req-082)), flight after a crash ([B31](#b31-thrown-traffic-cars-req-039)), the menu's vehicles in the traffic ([B68](#b68-vehicles-of-the-menu-in-the-traffic-req-103)); and the contact of boxes, which the vehicles and the people use too |
| `npc/` | traffic cars and pedestrians ([B23](#b23-npc-reactions-small-state-machines-req-028-2026-12-16)), and why drivers honk ([B56](#b56-horns-with-a-reason-req-078)). `npc/street/` has the rules of who speaks about a near miss, a crash or damage ([B23](#reactions-in-the-street-req-088)) and, with `dogWalkers.ts`, the [dogs on a leash](#dogs-on-a-leash-req-087) |
| `police/` | the chase ([B39](#b39-police-chase-req-051)), the officer who runs to a [standing tank](#an-officer-at-a-standing-tank-req-095), and in `police/checks/` the [speed checks](#speed-checks-req-094) |
| `missions/` | errands, points, paint shops ([B40](#b40-missions-places-and-rules-req-050)) |
| `border/` | the red line before the edge of the map, and the throw back into it ([B66](#b66-the-edge-of-the-map-req-102)) |
| `city/` | the town for everybody. [open.ts](../src/city/open.ts) makes what stands in the streets and breaks, the people, the police and the list of the lamps. [step.ts](../src/city/step.ts) moves the lights, the people and the traffic, and gets the players as an argument. `city/garage/` is the tank garage, its door, and the tank that rolls out ([B69](#b69-the-tank-garage-req-105)) |
| `inside/` | doors, and the rooms behind them ([B48](#b48-walk-in-houses-req-065)) |
| `riders/` | who waits at the bus stops, boards the school bus and gets off ([B60](#b60-guests-of-the-school-bus-req-090)) |
| `sport/` | the sports ground of the Feldbergschule and the yards of the three schools; the road worker lays them on the terrain ([B34a](#b34a-the-sports-ground-and-the-school-req-069)) |
| `crows/` | the crows there, and the peanuts ([B49](#b49-the-crows-of-the-sports-ground-req-070)) |
| `input/` | the keys of a player alone and of the two racers, those that the player chose and where the browser keeps them, and their names; the dialog to change them is in `ui/` ([B71](#b71-own-keys-req-106)) |
| `guard/` | keeps an error inside one part of the game ([B51](#b51-the-game-does-not-crash-req-080)) |
| `map/` | the shortest way over the streets, and the pictures, marks and names of the big map ([B44](#b44-big-map-and-route-req-063)) |
| `roads/`, `signs/`, `street/`, `trees/`, `look/` | roads, street-name signs, street furniture and what breaks, trees, houses, ground, sky and light |
| `modes/` | the rules of a mode, the way to the race for two and back ([twoPlayers.ts](../src/modes/twoPlayers.ts), [goTo.ts](../src/modes/goTo.ts)), and the ground that the bicycles leave free ([bikeGrounds.ts](../src/modes/bikeGrounds.ts)). `modes/cityRace/` has the split-screen race without a picture: course, gates, countdown, laps, clock, results and best times ([B70](#b70-the-race-for-two-req-104), [REQ-104](requirements.md#requirements)). Its [view/](../src/modes/cityRace/view/contract.ts) is the picture: the arches and the arrows, the display of each half, the start screen and the result, from plain values and callbacks |
| `night/` | the switch between day and night, the sky of the night with the moon and the stars where they stand over Trudering, the light of the moon, and the light of the lamps ([REQ-075](#day-and-night-req-075)) |
| `audio/` | sound ([B20](#b20-sound-procedural-web-audio-2026-12-15)); some of it loads after the start ([the later sounds](#the-later-sounds-req-086)) |
| `text/` | all texts of the game by key, in four languages, and in `spoken/` the subtitle of each spoken line ([B61](#b61-languages-and-subtitles-req-084)) |
| `touch/`, `ui/` | touch controls; HUD, dialogs and maps, joined by [menus.ts](../src/ui/menus.ts) |
| `perf/` | the profile run, which loads only with `?profile` ([profileHooks.ts](../src/perf/profileHooks.ts)), and the hooks of the scene tests, which the released game does not have ([hooks.ts](../src/perf/hooks.ts)) |

**What is solid now.** `bodiesNow` from [bodies.ts](../src/game/bodies.ts) gives the one list of everything solid that is no house, wall or tree: traffic, thrown cars, the own vehicle, parked cars with the railings of bridges, police cars, people, the player's figure and the picnic blanket. A car that the tank has pressed flat is not in it, because it stops nobody ([B55](#b55-cars-that-crumple-and-get-pressed-flat-req-082)). Whoever asks names what does not count: `bodiesNow({ without: ["people"] })`. To add a kind, add it to `BodySources`. It then counts everywhere, until a caller leaves it out ([test](../tests/unit/game/bodies.test.ts)). Do not put such a list together by hand.

Three questions have lists of their own. `roofs` tells on which cars a vehicle can come down, with their IDs. The traffic gets its obstacles by kind, because it treats each kind in its own way. The drivers of hit cars get theirs inside the traffic simulation.

**Where the walker goes.** `placeWalker` in `main.ts` puts the player on their feet at a place. The walker, their last step and the drawn figure move together ([walkerPlace.ts](../src/game/walkerPlace.ts)). `createWalkerWorld` there reads the own vehicle in each step, so nobody has to tell the walker that it has moved ([test](../tests/unit/game/walkerPlace.test.ts)). A car can push the player, but never into a house (REQ-080): when the push ends in a wall, or in a corner that has no way out, they stand at the nearest free place that has one. The straight way there crosses no house. Only when there is no such place does it cross one. It never crosses a railing or a fence, so nobody falls from a bridge or lands behind a fence. The same frees a player who is already in a house. The search runs only while something touches the player, and only once while the player and the cars near them stand still. Out of a house `stepOut` finds a place that is in no car, in no person and in no fence.

The list below is the plan of phase 1. It shows ideas for the larger map, such as the streamer.

- **core/:** boot, loop (fixed 60 Hz physics step, variable render), input (keyboard, gamepad), quality tiers (see [B18](#b18-performance-devices-and-look-research-2026-12-14)), URL deep links (`?at=&as=&car=`, not built; `?view=` sets a fixed camera), profiler (built as `?profile`).
- **world/:**
  - `streamer.ts`: priority queue, concurrency 2–3, hysteresis, backoff, dispose.
  - `terrain.ts`: grid meshes; `heightAt(x, y)` uses the same triangle split.
  - `ground.ts`: orthophoto drape plus detail textures.
  - `roads.ts`, `buildings.ts`: material swap by name, facade shader.
  - `trees.ts`: instanced near meshes plus billboard far field, cross-fade, wind.
  - `collision.ts`: spatial hash.
  - `sky.ts`: sun, sky, fog, day time.
- **vehicles/:**
  - vehicle specs (data only; fields such as `maxSpeed`, `maxSteerAngle`, `wheelBase`, `brakeDecel`, from textbook vehicle dynamics);
  - car physics;
  - optional later: a procedural car generator (our own design, see a decision note first);
  - chase camera.
- **actors/:** `player.ts` (walk, run, enter and exit vehicle), later `traffic.ts` and `pedestrians.ts`.
- **cats/:** procedural companions for walking mode. See [B10](#b10-the-cats-walking-companions).
- **ui/:** HUD (speed, gear), minimap (from the orthophoto overview and road graph), places panel (landmarks from [research.md §10](research.md#10-landmarks-worth-modelling-by-hand-osm-20-m)), settings, sources page.
- **audio/:** sound made in the browser with the Web Audio API: brakes, skid, wind and footsteps from code; the car's engine, gear lever and handbrake, the police siren and the crows from short recordings, and one line of a driver from synthetic speech ([assets.md](assets.md#sounds), [B20](#b20-sound-procedural-web-audio-2026-12-15)). Cat sounds and radio come later.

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

- **Truderinger Wald:** about **48k detected crowns**. Estimate: the measured 122 crowns/ha ([research.md §14.5](research.md#145-trees-ldbv-einzelbäume)) × 397 ha. The real stem count is higher (often quoted at 400–600 stems/ha), but the game only needs the visible crowns.
- **Near (< 150 m):** instanced low-poly meshes per species, 4–6 types:
  - spruce: stacked cones and branch cards;
  - pine: tall bare trunk with an umbrella crown;
  - beech, oak, birch, lime: clustered leaf cards.
  - Wind sway in the vertex shader; seasonal tint through a shared shader uniform.
- **Far:** one billboard (impostor) instance per tree, with a GPU cross-fade by distance (dither when MSAA is off).
- **Ground:** forest-floor detail texture (needles, moss), scattered instanced undergrowth (ferns, bushes) near the camera, and path textures for forest tracks (OSM `track`/`path`; the 203 km of `path` are for the whole extract, not only the forest).
- **Light:** denser fog and darker ambient under the canopy for atmosphere. Optional sunbeams later.

**Turnerschule trees and bushes ([REQ-024](requirements.md#requirements), [REQ-040](requirements.md#requirements)).** Thirteen tree types keep the measured LDBV positions and heights. Broadleaf: beech, oak, lime, birch, maple, chestnut and fruit tree. Needle: spruce, blue spruce, fir, pine, larch and thuja. Broadleaf types share the broadleaf atlas, needle types the conifer atlas. [pipeline/species.py](../pipeline/species.py) picks the type of each tree: an OSM `species`, `genus` or `leaf_type` within 3 m decides; otherwise a stable seeded choice from the mix of its place (forest, 25 m forest edge, within 4 m of a road, garden, small garden tree below 9 m), as A-37 states. The class byte goes to `tree-landclass.bin` (2 + type index). Position seeds vary the lean, turn, width and tint of each tree. About 30 % of the trees within 300 m of the start are needle trees, 73 % in the forest.

Short, multi-stem bushes grow near a seeded sample of tree positions. Placement checks the terrain extent, building footprints, wall and trunk clearance, and the carriageway and sidewalk surfaces. The bushes are decorative. The tree data and trunk colliders contain 31,102 records in the three circles: 11,964 within 1,000 m of the Turnerschule, 14,065 only in the Markgrafenschule circle ([REQ-049](requirements.md#requirements)) and 5,073 only in the Feldbergschule circle ([REQ-069](requirements.md#requirements)). Before REQ-049 they held 11,963: the 12,062 surveyed trees less the 99 dropped from the road ([REQ-037](requirements.md#requirements)).

The renderer uses full branch and leaf geometry below 30 m, simpler geometry below 80 m, and clump cards below 250 m. Above that distance, a quad shows one of 64 baked views of its variant, and only the quads in view are drawn ([B46](#b46-work-only-for-what-changes-req-073)). The view selection also covers steep flyover angles. The three mesh levels and shadow meshes use the same wind time. Load both leaf atlases and bake the views before the first frame so tree shadows are present on the initial static map.

**Rebuild the leaf atlases.** The inputs are [LeafSet014](https://ambientcg.com/a/LeafSet014), [LeafSet019](https://ambientcg.com/a/LeafSet019) and [LeafSet024](https://ambientcg.com/a/LeafSet024), all 1K JPG scans by ambientCG under [CC0 1.0](https://docs.ambientcg.com/license/). The game's Sources dialog lists each scan.

1. Install the pinned Python dependencies and ImageMagick with WebP support. The recorded build uses ImageMagick 7.1.2-35, and 7.1.2-38 for the last step.
2. Run `python3 tools/build_tree_atlases.py --download`. The script reads the colour and opacity maps and builds both 1024 × 1024 WebP files in [web/public/textures/trees](../web/public/textures/trees/). It draws the bark from seeded noise. Then it makes loose pieces of needles invisible: a piece of fewer than 1000 pixels that touches no twig would float in the air. Only the opacity changes.
3. Run `sha256sum web/public/textures/trees/*.webp`. The broadleaf hash is `cdeee681d2065bb16ce7af73b31e5d9bfa591629389f3fbe0deb419a5f199ef1`. The conifer hash is `25c42958d129279617b79af8931fb918df3d4216c08f1cb7606a7838eeaffb48`.

Run the [atlas tests](../tests/tools/test_build_tree_atlases.py) to check the build recipe and a synthetic image build. Run the [world tests](../tests/unit/world.test.ts) to check surveyed tree placement and bush clearance. The [browser checks](../tests/e2e/trees.spec.ts) verify atlas loading, first-frame shadows, impostor orientation and the frame budget.

### B9. Vehicles

The first version of the car was a kinematic bicycle. The review for [REQ-042](requirements.md#requirements) replaced it with tyres that slide. A second review on 2026-12-22 measured how the car handles and tuned it again ([A-54](requirements.md#assumptions-to-confirm)).

- [Car physics](../src/car/physics.ts) runs at 60 Hz with four tyre steps in each tick. The dynamic single-track model computes the side force of the front and rear axle from their slip angles. Each tyre curve rises to a peak and falls to 80 % of it in a long slide. The front axle has 90 % of the grip of the rear one, so the car pushes wide before its tail lets go.
- One grip budget: a tyre that brakes or drives has less side grip left. Under full braking the front tyres keep 44 % of it, so the car still steers. Traction control keeps 75 % for steering on the gas. Braking moves up to 20 % of the weight to the front axle. In a deep slide the braked wheels lock: from 11° of slip at the rear tyres step by step, from 23° on fully. A locked tyre does not steer. It brakes against the whole sliding speed, so **S** stops a car that slides sideways too.
- Below 2 m/s the wheels roll exactly where they point. The turn rate and the slip angle go on without a jump when the tyre model takes over.
- A slide costs speed, also on the gas. In a slide the front wheels follow the path of the car by themselves, at most twice as fast as the driver steers, and stability control brakes the swing of the tail. The handbrake switches both off. A spin can turn past 90° and slide on backwards.
- The full steering lock shrinks with the speed. It asks for a little more than the front tyres can give, so a key held down drives at the grip limit.
- The carriageway has full side grip. The sidewalk and other ground have half. Press **Space** in a turn to lock the rear axle. Release it, and the car catches itself; steer against the turn to catch it sooner. Steering has enough travel to cancel the pull of a dangling wheel at any driving speed.
- The hatchback has six gears and a 200 km/h limit. Full throttle shifts down below 3500 rpm. The service brake gives 9.7 m/s² at every speed and on every ground.
- The wheels follow the four ground contacts. Damped springs move the body over kerbs and bumps. Acceleration lifts the nose, braking dips it, and cornering rolls the body outward, by 0.34° and 0.46° for each m/s². The acceleration-driven pitch and roll stay within 5° and 7°. The engine and tyre sounds follow the measured car state ([procedural audio](#b20-sound-procedural-web-audio-2026-12-15)).
- The [chase camera](../src/car/camera.ts) lets the car draw away half as far as before. In a slide it looks between the heading and the path, so the road ahead stays in view. In a jump it rises half as high as the car. A [look around](../src/car/look.ts) turns only its finished view, so the camera itself goes on behind the car.
- The handbrake at speed starts [a drift](#drift-with-the-handbrake-req-066). A ramp or a crest starts [a jump](#jumps-and-ramps-req-067).

**One object per vehicle.** Every number that makes a vehicle drive differently is in one `VehicleSpec` object in [spec.ts](../src/car/spec.ts): size, mass, engine, gears, tyres, grip and drive force for each ground, brakes, steering, body springs, camera, sound and whether it crushes posts and cars. What it breaks follows from its mass ([REQ-059](#only-houses-hold-req-059)). There are five: the red hatchback, the buggy, the tank, the school bus and the bicycle. To add another vehicle:

1. Write a `VehicleSpec` and add it to `VEHICLES`. Keep `rearPeakSlip` below `frontPeakSlip` and `frontGrip` below 1. Otherwise the car becomes unstable at speed.
2. Write its model as a `VehicleModel` ([vehicleModel.ts](../src/car/vehicleModel.ts)) and add it to [lateVehicles.ts](../src/car/lateVehicles.ts). Only the red car is in the start code. The menu, the camera, the collisions, the sound and the map take the rest from the spec.
3. Run the [vehicle tests](../tests/unit/car/vehicles.test.ts) and add its row to the table below.

**Measured handling of the red car.** The values come from the 60 Hz simulation on flat asphalt. The real values are estimates for a compact car of about 190 PS on dry asphalt, not measurements from a source. The last column is what the [handling](../tests/unit/car/handling.test.ts), [car](../tests/unit/car/physics.test.ts) and [camera](../tests/unit/car/camera.test.ts) tests accept. Change a limit in both places.

| Property | Real car (estimate) | Before | Now | Pass limit in the tests |
|---|---|---|---|---|
| 0–50 and 0–100 km/h | 3.2 s and 7.5 s | 3.5 s and 7.7 s | unchanged | 3–4 s and 7.6–8.4 s |
| Top speed | 230 km/h | 200 km/h ([D-013](decisions.md#decisions)) | unchanged | 200 km/h |
| Braking from 50 and 100 km/h | 10 m and 38 m | 12.9 m and 41.4 m | 9.9 m and 39.8 m | 9.9 m and 39.8 m, ±0.05 m |
| Side grip, steady circle at 50 and 100 km/h | 0.85–0.95 g | 0.47 g and 0.21 g | 0.85 g and 0.85 g | 0.78–0.92 g |
| Tightest circle at 30, 50 and 100 km/h (radius) | 8, 22 and 88 m | 16, 43 and 381 m | 9, 23 and 90 m | 7–10, 20–26 and 80–105 m |
| Full lock at 30, 50 and 100 km/h: time to 90 % of the turn rate | 0.2–0.4 s | 0.30, 0.12 and 0.02 s (at 50 and 100 it then faded) | 0.38, 0.25 and 0.17 s | at most 0.45 s |
| Turn after a 0.3 s tap at 50 and 100 km/h, once the key is up | under 8° | 12° and 92° | 7° and 5° | under 8° (under 9° at 30 km/h) |
| Largest slip angle, A and D in turn at 80 km/h | under 5° | 19° | 3° | under 5°, also at 50 and 120 km/h |
| Turning circle, outer front wheel | 10.9 m | 11.7 m | unchanged | the circle that the wheels point at |
| Lifting off: 50 to 30 km/h in 4th gear | 8–14 s | 18.8 s | 13.2 s | 8–14 s |
| Jump of the turn rate from rolling to the tyre model | none | 50°/s in one tick at 14.5 km/h | 0.3°/s | under 1°/s in one tick |
| 60° slide at 60 km/h with full throttle | slows down | ends at 121 km/h | caught at 63 km/h | never above 60.5 km/h while it slides |
| Full brake (**S**) in an 80° slide at 80 km/h | about as long as straight on | 5.8 s and 39 m (0.21.0) | 2.6 s and 29 m | 1.35 times the stop straight on (2.3 s and 25 m), for slides of 20° to 120° |
| Slide of 26° after the handbrake, steering against it | caught in 1–2 s | not caught in 5 s | caught in 1.4 s | under 10° of slip within 2 s |
| Handbrake and full lock at 60 km/h for 3 s | half a turn | 253°, stuck at 90° of slip | half a turn, then it slides on backwards | more than 110° in 2.5 s, and never faster |
| Load on the front axle under full braking | +20 % of the weight | none | +20 % | +20 % |
| Camera distance at 100 and 200 km/h (6 m at rest) | – | 9.7 and 13.5 m | 7.8 and 9.6 m | 7.8 m, and under 11 m |

**Checked and left as it is.**

- *Slopes:* half of the street samples are flatter than 0.5 %, and 99 % are flatter than 2.2 % (0.2 m/s²). Up to a slope of 4 % the car feels nothing, so it drives on the streets as before. From 8 % the whole weight pulls, and the pull fades in between. A vehicle that cannot climb stands; it does not roll back.
- *Traction on the driven wheels:* in first gear a real car of this kind would spin its wheels. Limiting the force there would break the factor of two of [REQ-027](requirements.md#requirements), so on a straight line the full drive force always reaches the road.
- *Braking off the road:* a real car needs about twice the distance on grass. REQ-027 asks for the same braking on every ground, so it stays the same.
- *Kerbs:* a kerb moves the body and can bend a wheel ([A-40](requirements.md#assumptions-to-confirm)). It does not slow the car. The buggy jumps: from 30 km/h a kerb throws its body up on its long springs, and kerbs bend nothing on the buggy and the tank.
- *Frame rate:* the car moves in fixed steps, so the drive is the same at any frame rate. It is drawn at its last step. On screens faster than 60 Hz it moves in 60 Hz steps.

- **Motorbike (deferred, D-003):** proposed design for later.
  - Same longitudinal model.
  - Lateral dynamics as a **lean model**: target lean = atan(v·ω / g), clamped at about 45°, smoothed. The steering input sets the target yaw rate, and the rider and bike roll to the lean.
  - Low-speed balance assist below about 3 m/s.
  - Optional wheelie when the throttle is pressed hard at low speed.
  - Single-track collision: a capsule.
  - Rider and bike are Blender GLBs (or procedural first, Blender later).
- **More cars:** traffic on the street graph ([B23](#b23-npc-reactions-small-state-machines-req-028-2026-12-16)) and parked cars along kerbs and on parking lanes ([B33](#b33-rich-city-street-objects-req-018)).
- **Enter and exit:** walk up to the vehicle and press **F**, as in typical open-world games.

#### Red car, buggy and tank (REQ-056 and REQ-058)

Press **G** to open the [vehicle menu](../src/ui/vehicleOverlay.ts). A choice counts at once: the new vehicle stands where the old one stood ([rules](../src/game/vehicleChoice.ts), [A-58](requirements.md#assumptions-to-confirm)). Without room there, it stands on [the nearest free place](#b47-leaving-the-airplane-and-calling-the-car-req-071). The browser keeps the vehicle, the colour and the decal of each vehicle.

**Measured driving.** The values come from the 60 Hz simulation on a flat plane, from rest with the pedal held down. The [vehicle tests](../tests/unit/car/vehicles.test.ts) check them within limits.

| Property | Red car | Buggy | Tank |
|---|---:|---:|---:|
| Mass | 1,250 kg | 760 kg | 60,000 kg |
| Length × width | 4.1 × 1.8 m | 3.5 × 1.9 m | 7.7 × 3.7 m |
| Top speed on the street | 200 km/h | 110 km/h | 60 km/h |
| Top speed on grass | 185 km/h | 110 km/h | 60 km/h |
| 0–30 km/h, street and grass | 2.3 and 4.8 s | 2.1 and 2.2 s | 6.5 and 7.3 s |
| 0–50 km/h, street and grass | 3.5 and 7.3 s | 3.5 and 3.7 s | 17.3 and 20.1 s |
| 0–100 km/h, street and grass | 7.7 and 15.8 s | 10.3 and 10.9 s | – |
| Side grip in a steady circle at 50 km/h, street and grass | 0.83 and 0.41 g | 0.73 and 0.62 g | tracks, no slide |
| Turning circle of the vehicle's middle | 9.2 m | 7.4 m | on the spot, once round in 9.8 s |
| Steepest slope from rest, street and grass | 38 and 17 % | 67 and 62 % | 62 and 53 % |
| Braking from 50 km/h | 9.9 m | 11.8 m | 16.1 m |
| A kerb of 12 cm | bends a wheel from 40 km/h | the body jumps: 0.34 m up at 30 km/h, 0.47 m at 60 km/h | no effect |
| Share of the crash damage | 100 % | 100 % | 15 % |

On grass the buggy is ahead of the red car for the first 20 s. After that the red car is faster, because its own top speed stays as it was.

**Jump of the buggy.** Each wheel that climbs a kerb gives the body one kick. A kerb is a rise of more than 2 cm within 1 cm; in the world every kerb is a wall of 12 or 15 cm. So a slope is no kerb at any speed. Kick and springs run in the fixed 60 Hz step ([rideGround](../src/car/model.ts)), so the jump is the same at 15, 30 and 60 frames per second. On the [14 steep banks of the map with free ground](../tests/unit/car/kerbHop.real.test.ts) the wheels stay down on the way up. Over the crest the buggy still flies up to 0.9 m high at 67 km/h, from its springs alone.

**Tank.** One track runs faster than the other, so the hull turns at rest. The turn gets slower with the speed and costs speed. Fences, hedges, trees and street furniture break by [the one table](#only-houses-hold-req-059), as for every vehicle; at 60 t that takes 0.3 to 7.2 km/h. A fence costs the tank 0.1 % of its speed and a big tree 4 %. Only the tank also [rolls over](../src/car/crush.ts) posts (80 kg, 0.1 %) and parked cars (1,300 kg, 2 %), at any speed: the post falls and the car is [pressed down where the tank is over it](#b55-cars-that-crumple-and-get-pressed-flat-req-082). Each thing leaves the collision grid, so it breaks once. Slower than its limit a thing holds the tank at first. [After 1.5 s at full throttle](../src/car/crush.ts) it gives way as at the limit of a big tree, so a tree tips over slowly. Houses stop the tank, also when it pushes, and a police car does while the police hold the player. People jump aside as with the car (REQ-031).

**Gun.** The gun reaches 3.1 m over the bow and has no collision shape. The [turret](../src/car/turret.ts) looks 1.1 s ahead on the way of the tank and turns the gun aside before a house or a tree, at most 86° per second, and back again behind it. Only houses and trees count; the gun passes over everything else. Where that is too slow or a wall is beside the turret, the gun slides back until its muzzle is at the bow. There it is inside the collision box, which never enters a house. For a shot (REQ-097), `muzzle()` of [tankModel.ts](../src/car/tankModel.ts) gives the place of the drawn muzzle and the compass direction of the gun, and `kick()` throws the gun back by 0.35 m, never farther than to the bow. It is out again after 0.14 s.

**Models.** Every shape is made in code. The counts are for the whole vehicle at the closest view.

| Vehicle | Draw calls | Triangles | Code |
|---|---:|---:|---|
| Red car | 11 | 38,556 | [model.ts](../src/car/model.ts), drawn by [carDrawing.ts](../src/car/carDrawing.ts) |
| Buggy: tubular frame, roll cage, springs, coarse tyres, roof lights, driver | 30 | 29,958 | [buggy.ts](../src/car/buggy.ts) |
| Tank: hull, turret, gun, 14 road wheels, tracks with single links | 10 | 38,354 | [tankModel.ts](../src/car/tankModel.ts), its paint in [tank.ts](../src/car/tank.ts) |

Only the chosen model is in the scene. The damage of the new vehicles is simpler: the buggy dents and the armour of the tank does not; both show soot, smoke and fire. The nose, the doors, the front mudguards and the mirrors of the buggy hang loose and fly off by the rules of the red car (REQ-036); no part of the tank comes off. A new vehicle from the menu has no damage; [during a police chase](../src/car/swap.ts) it takes over the health of the old one.

**Decals (REQ-083).** The player puts racing stripes, hearts or a number 7 on the vehicle where they choose the colour: in the vehicle menu and at a paint shop. "None" is the default; only the red-car model in blue starts with two white stripes and stores a choice of its own ([A-80](requirements.md#assumptions-to-confirm)).

| File | Job |
|---|---|
| [decalChoice.ts](../src/car/decalChoice.ts) | The kinds, and the stored choice of each vehicle. |
| [decals.ts](../src/car/decals.ts) | Where each decal lies on each vehicle, the plan of the body, and the shader code (GLSL) in the paint. |
| [colourChoice.ts](../src/ui/colourChoice.ts) | The lists of colours and decals in both dialogs. |

- *Plan.* When a body is built, `unfold` gives each corner of the painted sheet its place in a flat plan of the vehicle, in metres. The place comes from the whole shape and stays in the body. So a dent bends the decal, and a door or bonnet that falls off takes its part along. Glass, lamps, tyres, chrome and number plates have other materials and stay free.
- *Drawing.* The paint finds the distance to the edge of the stripe, heart or disc for each pixel. The edge is one pixel wide, so it is smooth near and far, also at low quality. There is no picture file. Dirt, scratches, soot and reflections lie over the decal as over the paint.
- *Cost.* No draw call and no triangle more. All paint has this shader from the start, also with "none", so a new choice only sets a few numbers and compiles nothing. [The scene test](../tests/e2e/scenes/decals.spec.ts) compares the counts with and without decals. The start code grows by 5,239 bytes to 1,413,406 (2026-12-26); the names and small pictures are in the menus, which load later.
- *Colours.* White is dark blue on yellow, white and silver. The red hearts have a white edge; on red paint they are all white.
- *Storage.* `trudering-open-world.decal.` with the id of the vehicle at its end, such as `.buggy`, holds the choice: `none`, `stripes`, `hearts` or `number`. A missing, unknown or blocked value gives "none".
- *A new decal.* Add its id to `DECAL_IDS`, its places to `DECAL_PLACES`, its shape to the shader, and its name and small picture to `colourChoice.ts`. A vehicle has room for 24 marks (`MOST_MARKS`). Never change an id.

**Sound.** The pitch of the engine follows its number of cylinders: four in the red car, two in the buggy, twelve in the tank. The [tracks](../src/audio/tracks.ts) rattle with the speed of the links.

#### Drift with the handbrake (REQ-066)

Drive faster than 25 km/h, steer a little and hold **Space**. The tail breaks loose. Hold **W** and steer against the slide to keep the drift. Straighten the wheels to end it. The choices are in [A-65](requirements.md#assumptions-to-confirm).

- [physics.ts](../src/car/physics.ts) keeps one more number while the tail is loose: `loose`, from 1 (held) down to 0 (grip is back). A car that grips does not have it, so normal driving runs through the same code as before. The top speeds and the circles at 30, 50 and 100 km/h are the same to the last digit.
- A loose rear axle has 80 % of its side grip. A torque turns the car towards a slip angle that depends on the steering: `deep` without and `shallow` with full steering against the slide. The front wheels follow the path, so the picture shows them turned against the slide.
- Full steering with **Space** has no limit on the turn. After 1.5 to 3 s the car spins.
- The numbers of each vehicle are in `drift` in [spec.ts](../src/car/spec.ts), those of the cars of the street in [takenSpecs.ts](../src/car/takenSpecs.ts). A vehicle without them, like the tank, never drifts.

**Measured drift.** 90 km/h, 30 % steering, 1 s of **Space**, then full gas and half steering against the slide, on a flat plane in the 60 Hz simulation.

| | Before, red car | Red car, street | Red car, grass | Buggy, street | Buggy, grass |
|---|---:|---:|---:|---:|---:|
| Slip angle and speed when **Space** goes up | 62° | 37°, 72 km/h | 22°, 81 km/h | 40°, 73 km/h | 36°, 75 km/h |
| Largest slip angle | 76° | 41° | 38° | 42° | 44° |
| Held 3 s later | not held | 28°, 68 km/h | 36°, 78 km/h | 18°, 71 km/h | 36°, 67 km/h |
| Smallest radius of the path | – | 55 m | 145 m | 59 m | 68 m |
| With gas and straight wheels: grip after | – | 1 s | 1 s | 1 s | 1 s |

**What shows it.** [skid.ts](../src/car/skid.ts) turns the slip of each axle into a share from 0 to 1. [stunts.ts](../src/car/stunts.ts) uses it for the [marks](../src/fx/tyreMarks.ts) (one draw call, shared with the [tracks on grass](#b53-tracks-on-grass-req-081); on the street gone after 24 s), the [smoke](../src/fx/tyreSmoke.ts) (26 puffs a second from each rear wheel, in the particle draw call of the engine smoke) and the [squeal](#b20-sound-procedural-web-audio-2026-12-15).

#### Jumps and ramps (REQ-067)

Drive over one of the ten wooden ramps at 60 km/h or more. The HUD shows the length and the time of the jump. The choices are in [A-66](requirements.md#assumptions-to-confirm).

- [flight.ts](../src/car/flight.ts) looks one step ahead. When the ground falls away faster than gravity and the springs can follow, the car leaves it. In the air it keeps its speed and direction, falls with 9.81 m/s², and turns its nose along its path. It lands when the wheels touch the ground.
- A kerb, a bump of the 2 m terrain grid and a slow crest stay within the travel of the springs (`air.droop` in [spec.ts](../src/car/spec.ts)). On the shipped map [no car takes off on any of the 6,136 lanes](../tests/unit/car/flight.real.test.ts) at the speed limit. At 20 km/h more, the red car lifts off on or 3 m beside 25 of them, the buggy on 10 and the tank on 9. What stays beside the lanes is listed in [B34b](#b34b-bridges-and-pits-below-the-streets-req-067-req-069).
- The landing presses the springs by its speed. Above `air.hard` it is a crash from below, with the damage of [A-32](requirements.md#assumptions-to-confirm).
- An obstacle in the car grid can have a height (`top`). A car higher than that passes over it. Houses, trees and posts have none, so they always stop it.
- [roof.ts](../src/car/roof.ts) holds a car that comes down on a parked car, a traffic car, a wreck or a police car at the height of that body ([carShapes.ts](../src/cars/carShapes.ts)): 1.42 m for a saloon, 2.25 m for a delivery van, 2.95 m for a box van. It slides on by its own speed until the other car is no longer under it, and then falls to the ground. So no step is longer than its speed allows. The first touch is one hit from above: the crash of the player's car and the `roof` event, which dents the other car (`landOn` in [npc/index.ts](../src/npc/index.ts), `press` in [shoved.ts](../src/street/shoved.ts)). A car that the tank has pressed flat is no roof. The vehicle comes down over it to the ground and drives on (`wrecksInWay` in [simulation.ts](../src/npc/simulation.ts)).
- In the air the tyres roll on nothing, so their rolling noise is silent.
- [ramps.ts](../src/street/ramps.ts) finds the places when the game loads. It searches from the start of the car outwards, in squares of 32 m and at 12 headings, for:
  - open ground with 40 m to run up, 225 m to land and 9 m of width, no slope over 3 % and no path within 9 m of the ramp. The last look is at every metre, because a lane of 3 m fits between two coarser steps;
  - nothing solid in the flight of a car that crosses the edge up to 10° off the way;
  - even ground under the deck, because a bump there lifts a car before the edge;
  - 130 m to the next ramp, and no other ramp in the way or in the landing.
- The search needs as much computing time as before (about 0.32 s in Node on a desktop); in a browser it is not measured. When the map changes, the ramps move with it.
- **Shape.** The ramps are 7, 8 and 9 m long and 1.55, 1.70 and 1.85 m high, one size after the other, and 4.6 m wide. The deck begins flat and gets steeper evenly up to 29 %. The next 1.7 m go on to 36 %, and the last 0.7 m, the lip, curl up to 59 % (31°) at the edge.
- **Why the middle is nearly straight.** The car takes off with the slope that the deck has 0.6 to 2.2 m before the edge, and that depends on where its last step ends. On a plain curve of this steepness the same speed gave jumps between 5.4 and 7.6 m high. Now they differ by less than a tenth. On an exactly straight part a dip of the meadow lifted the car before the edge, so it still bends up a little.
- A ramp is solid from its back and sides, from where the deck is 13 cm high. From the low end a car drives over it ([installRamps.ts](../src/street/installRamps.ts)); vehicles up to 12 m long get on and off. Where a hole before a ramp or under it is deeper than 0.1 m, earth fills it: from 12 m before the low end to the edge, thinning out over 1.5 m at its sides and its beginning. Today no ramp needs earth. All ramps are [one mesh](../src/street/rampMesh.ts) and one draw call, plus one for the shadow.

**Measured jumps, before and now (2026-12-29).** [The test](../tests/unit/street/ramps.real.test.ts) drives each vehicle over each ramp of the shipped map, and over a ramp of the shape until 0.38 in the same place. Each value is the mean of four starts within one step of the way; the health is the worst of the four.

- The red car at 100 km/h flies 1.8 to 1.9 times as high as before and a third farther. No place gives less than 1.7 times.
- At 200 km/h it flies 190 to 215 m, lands inside the free way, and meets nothing.
- A landing at 60 km/h costs nothing, at 100 km/h 5 to 9 %. A fall from more than 5 m is faster than the 8 m/s that the springs of the red car take (`air.hard`), so a higher jump costs some health on any ramp.

To measure the table again, run `RAMP_TABLE=/tmp/ramp npx vitest run tests/unit/street/ramps.real.test.ts`. It is done when `/tmp/ramp0.txt` to `/tmp/ramp9.txt` exist. These files and the test count the ramps from 0, the table counts from 1.

| Ramp | Length, height | Place x, z | Red car, 60 km/h | Red car, 100 km/h | Red car, 140 km/h | Red car, 200 km/h |
|---|---|---|---|---|---|---|
| 1 | 7 m, 1.55 m | 372, -700 | 1.8 → 3.3 m, 19 → 25 m, 0 → 0 % | 3.2 → 5.9 m, 41 → 56 m, 0 → 8 % | 5.3 → 10.0 m, 77 → 106 m, 7 → 25 % | 9.5 → 19.4 m, 150 → 214 m, 27 → 63 % |
| 2 | 8 m, 1.70 m | -300, 676 | 1.8 → 3.3 m, 18 → 24 m, 0 → 0 % | 3.0 → 5.5 m, 39 → 53 m, 0 → 6 % | 4.6 → 9.1 m, 71 → 101 m, 3 → 22 % | 8.0 → 16.8 m, 137 → 198 m, 16 → 52 % |
| 3 | 9 m, 1.85 m | 596, -636 | 1.9 → 3.5 m, 19 → 25 m, 0 → 0 % | 3.2 → 6.0 m, 41 → 56 m, 0 → 9 % | 5.3 → 10.2 m, 76 → 105 m, 7 → 25 % | 9.9 → 18.2 m, 153 → 206 m, 29 → 57 % |
| 4 | 7 m, 1.55 m | 404, -828 | 1.7 → 3.2 m, 18 → 24 m, 0 → 0 % | 3.0 → 5.5 m, 40 → 54 m, 0 → 7 % | 4.9 → 9.4 m, 75 → 102 m, 7 → 22 % | 8.9 → 18.1 m, 144 → 206 m, 23 → 58 % |
| 5 | 8 m, 1.70 m | -812, 452 | 1.8 → 3.3 m, 18 → 24 m, 0 → 0 % | 3.0 → 5.6 m, 39 → 53 m, 0 → 5 % | 4.6 → 9.3 m, 70 → 100 m, 7 → 24 % | 7.8 → 16.5 m, 134 → 196 m, 18 → 54 % |
| 6 | 9 m, 1.85 m | 724, -604 | 2.0 → 3.5 m, 19 → 25 m, 0 → 0 % | 3.3 → 5.9 m, 41 → 55 m, 0 → 7 % | 5.3 → 9.7 m, 76 → 103 m, 7 → 24 % | 9.8 → 17.2 m, 151 → 200 m, 22 → 53 % |
| 7 | 7 m, 1.55 m | 564, -796 | 1.7 → 3.2 m, 18 → 24 m, 0 → 0 % | 3.0 → 5.4 m, 39 → 53 m, 0 → 6 % | 4.7 → 8.9 m, 72 → 99 m, 6 → 19 % | 8.2 → 16.8 m, 139 → 200 m, 23 → 56 % |
| 8 | 8 m, 1.70 m | -940, 484 | 1.8 → 3.3 m, 18 → 24 m, 0 → 0 % | 3.1 → 5.7 m, 40 → 55 m, 0 → 7 % | 4.9 → 9.7 m, 74 → 103 m, 5 → 24 % | 8.5 → 17.6 m, 141 → 202 m, 23 → 58 % |
| 9 | 9 m, 1.85 m | -1068, 324 | 1.9 → 3.4 m, 18 → 24 m, 0 → 0 % | 3.1 → 5.6 m, 40 → 54 m, 0 → 8 % | 5.0 → 9.2 m, 74 → 99 m, 5 → 23 % | 9.2 → 15.8 m, 146 → 190 m, 22 → 51 % |
| 10 | 7 m, 1.55 m | -1036, 580 | 1.7 → 3.2 m, 18 → 24 m, 0 → 0 % | 2.9 → 5.6 m, 40 → 55 m, 0 → 8 % | 4.8 → 9.6 m, 74 → 103 m, 6 → 21 % | 8.7 → 18.4 m, 143 → 207 m, 25 → 63 % |

Each cell: greatest height, length, health lost, each before → now.

| Vehicle | Speed | Height | Length | Health lost |
|---|---|---|---|---|
| Buggy | 100 km/h | 3.0–3.3 → 5.5–6.1 m | 38–42 → 53–56 m | none |
| Tank | 55 km/h | 0.9–1.2 → 1.7–2.0 m | 8–10 → 12–13 m | none |
| School bus | 80 km/h | 0.9–1.3 → 1.9–2.4 m | 14–16 → 21–22 m | none |
| Bicycle | 22 km/h | 0.8–1.1 → 1.6–1.9 m | 3 → 3 m | none |

At 10 km/h the red car, the buggy, the tank and the bus still get over every ramp. The bicycle needs a run-up of 15 m from rest; from 10 m it stops on the deck of four of the ramps.

#### School bus (REQ-090)

The player chooses the bus in the vehicle menu and drives it. People ride in it from stop to stop ([B60](#b60-guests-of-the-school-bus-req-090)). The choices are in [A-90](requirements.md#assumptions-to-confirm).

| File | Job |
|---|---|
| [bus.ts](../src/car/bus.ts) | The model: body, doors, seats, riders, places of the decals. |
| [busSpec.ts](../src/car/busSpec.ts) | The numbers for the physics of the car. |
| [busRide.ts](../src/car/busRide.ts) | The bus in the game: the front door opens for the driver, and the air brake hisses at a full stop. |

- **Body.** The body is one skin around a rounded box. Windows, doors, stripe and bumpers are areas on this skin, so a dent bends them together. It has no picture, no writing and no brand.
- **Doors.** Two doors on the right have two leaves each. `doors(1)` swings them out by 85°, `doors(0)` shuts them.
- **Riders.** `riders()` takes the colours of up to 12 people, one for each seat. An empty place in the list is an empty seat.
- **Cost.** 20 meshes and 25,596 triangles with 12 riders; 11 meshes cast a shadow.
- **Driving.** 80 km/h at most, 10 km/h in reverse. From rest it needs 4.3 s to 30 km/h and 9.9 s to 50 km/h. From 50 km/h it stops in 16 m. It turns in a circle of 11.3 m and climbs 10 % at 47 km/h.
- **Numbers.** `busSpec.ts` and `bicycleSpec.ts` write out every value and import only types from `spec.ts`, else the files would import each other in a circle. A test compares the shared values with those of the red car.

**Check it.** Run `npx vitest run tests/unit/car/bus.test.ts tests/unit/car/busSpec.test.ts`. All tests pass.

#### Riding the bicycle (REQ-093)

The player chooses the bicycle in the vehicle menu and rides it, with the grey cat on the rack. It moves no car, breaks only hedges ([REQ-059](requirements.md#requirements)) and takes no damage. B rings the bell ([REQ-086](requirements.md#requirements)).

| File | Job |
|---|---|
| [bicycle.ts](../src/car/bicycle.ts) | The model: frame, wheels, basket, bell, rack, and the places of the rider and the cat. |
| [bicycleSpec.ts](../src/car/bicycleSpec.ts) | The numbers for the physics of the car. |
| [pedal.ts](../src/car/pedal.ts) | The pure riding rules: pedals, lean, bump and the pose of the rider. |
| [bicycleRide.ts](../src/car/bicycleRide.ts) | The bicycle in the game: joins the model, the rules, the rider and the cat. |
| [honk.ts](../src/game/honk.ts) | One press of B: the horn of the vehicle, or the bell and the ears of the cat. |

The choices are in [A-93](requirements.md#assumptions-to-confirm), the tests of the rules in [pedal.test.ts](../tests/unit/car/pedal.test.ts).

- **Model.** The saddle, the grips, the pedals and the seat of the cat are empty places that move with their parts. The bicycle has two contact points, one below each wheel, so it has placing code of its own: the code of the cars needs a track wider than 0. It takes no dents and no soot. It has 10 meshes and 8,374 triangles without the cat.
- **Driving.** 22 km/h at most, 4 km/h backwards. From rest it needs 2.3 s to 10 km/h and 6.0 s to 20 km/h. From 20 km/h it stops within 4 m. It climbs 12 % at 8 km/h; at 15 % it stands.
- **Boost** (REQ-085). `boostSpeed` in the spec is 35 km/h; no other vehicle has one. Above `maxSpeed` only the boost drives, with the push that the rider has at 22 km/h, five times the acceleration as below it. From rest it needs 1.5 s to 22 km/h and 4.8 s to 35 km/h. After the boost there is no drive above 22 km/h, so it rolls back, at first by 0.45 m/s², in about 11 s. A full steer at 35 km/h holds on the street and on grass, with less than 4° of slip.
- **Step.** Call `stepPedal` once per step of 1/60 s, with the speed of the step before. Give `before = 0` after a jump of the place (reset, call, change of the vehicle), or the jump counts as a bump.
- **Feet.** With gas above 0.2 m/s the feet turn the crank, on opposite sides. The wheel turns 2.4 times for one turn of the crank, up to 120 turns of the crank a minute (27 km/h); faster, the wheels run ahead of the legs. When the bicycle rolls, the crank goes on to level in at most 0.3 s and the wheels turn on. Below 0.3 m/s without gas the left foot stands on the ground. Rolling back, both feet walk.
- **Lean.** The rider leans into a turn by at most 25°, and by 4° to the left while standing. From about 0.7 to 4 km/h the bicycle wobbles by up to 2°. With reduced motion it leans 60 % as far and does not wobble.
- **Bump.** A loss of more than 1.5 m/s in one step is a bump: the bicycle hops 0.06 m and stands for 1 s with both feet down. `rideInput` takes the gas away and holds the brake for that time. Nobody falls.
- **Pose.** `ridePose` writes the pose of the rider for the skeleton of [B28](#b28-the-player-figure-and-its-gait-req-043). `BICYCLE` holds the sizes that the rider, the model and the numbers of the vehicle share.

#### Cars of the street (REQ-098)

The player can drive each car of the traffic and the police car. A taken car is the drawn car of the traffic, with its body, paint and number plate. It is not in the vehicle menu, and the stored vehicle stays the last one from the menu.

**Measured driving.** The values come from the 60 Hz simulation on a flat street, from rest with the pedal held down. [takenSpecs.test.ts](../tests/unit/car/takenSpecs.test.ts) drives each car and checks the order. The number is the place in `CAR_SHAPES` ([carShapes.ts](../src/cars/carShapes.ts)).

| Type | 0–100 km/h | Top speed | Braking from 100 km/h | Mass | Good at |
|---|---:|---:|---:|---:|---|
| 0 Hatchback | 8.2 s | 185 km/h | 39.0 m | 1,200 kg | Bends: 0.98 g at 50 km/h |
| 1 Saloon | 7.5 s | 225 km/h | 40.2 m | 1,500 kg | Top speed |
| 2 Estate | 8.3 s | 205 km/h | 40.6 m | 1,550 kg | A bit of everything, with wide drifts |
| 3 Van | 11.5 s | 160 km/h | 45.9 m | 1,950 kg | Pushing cars aside |
| 4 Small car | 8.7 s | 165 km/h | 41.0 m | 1,050 kg | Light and nimble |
| 5 SUV | 7.9 s | 190 km/h | 42.9 m | 1,650 kg | Grass: 0–50 km/h in 3.8 s |
| 6 Delivery van | 13.2 s | 145 km/h | 48.8 m | 2,100 kg | Slow, but rams well |
| 7 Taxi | 5.1 s | 195 km/h | 40.6 m | 1,700 kg | The start |
| 9 High-roof van | 14.6 s | 140 km/h | 51.4 m | 2,600 kg | Slow, leans in bends, hardly minds a crash |
| 10 Box van | 16.8 s | 125 km/h | 55.1 m | 3,200 kg | The slowest and heaviest: leans most and rams best |
| 11 Tiny car | 9.8 s | 162 km/h | 41.9 m | 900 kg | The smallest turning circle; slow on a fast road |
| Police car | 4.5 s | 250 km/h | 36.4 m | 1,500 kg | Start, top speed and brakes |
| Red car, to compare | 7.7 s | 200 km/h | 39.8 m | 1,250 kg | – |

**Hands off the wheel.** Full steering for 1 s, then neither steering nor gas for 24 s. The table shows how far the car still turns by itself from 2 s on: the most of 60, 100, 140 km/h and the top speed, on the street and on grass.

| Type | Before 2026-12-29 | Now |
|---|---:|---:|
| 1 Saloon | 93° | 13° |
| 2 Estate | 86° | 9° |
| 3 Van | 69° | 5° |
| 6 Delivery van | 65° | 10° |
| 9 High-roof van | – | 3° |
| 10 Box van | – | 2° |

The engine brakes the driven wheels, and at the rear alone that takes their side grip. So these cars brake with 30 % of the engine of the red car, and roll out farther. After 1 s of **Space** with full steering on the street, the vans turn by at most 31° more without gas; before it was 121°. They now have `drift` numbers for a short, shallow slide.

| File | Job |
|---|---|
| [takenSpecs.ts](../src/car/takenSpecs.ts) | How each type drives and sounds. Size, mass and wheels come from the tables of the traffic. |
| [taken.ts](../src/car/taken.ts) | `takenSpec(type)` and `createTakenModel(car)`: the drawn car. |
| [ownSiren.ts](../src/car/ownSiren.ts) | The siren of the player's police car. `seat(false)` of its model ends it and turns the blue lights off at once, because a left car is not drawn anew. The touch button says "Siren" there ([honk.ts](../src/game/honk.ts)). |
| [hornTones.ts](../src/audio/hornTones.ts) | The horn of each type, for the traffic and for the player. |

- **Take one.** Call `changeVehicle.take(createTakenModel(car), car.health)`. The car stands where the old vehicle stood. The old model of a taken car is freed.
- **Id.** `spec.id` stays `hatchback`, so keys, seats and texts work as in the red car. `spec.taken` has the type. Ask for it where a taken car must differ.
- **Drawing.** The car is one mesh of [wrecks.ts](../src/cars/wrecks.ts), so it is one draw call; the police car has two more for its lights. The shader turns the wheels, leans the body and shows the driver. Dents, broken glass and soot show, and **R** repairs them. No bumper or door comes off.
- **Shadow.** All taken cars share one shadow material that is never freed. The first picture of the game draws it once out of sight. So taking a car compiles no shader ([REQ-073](requirements.md#requirements)); [car_taken.spec.ts](../tests/e2e/car_taken.spec.ts) checks it.
- **Decals.** The shader of the traffic draws none, so a taken car has none.
- **Horn and siren.** **B** sounds the horn of the type. In the police car it switches the siren and the blue lights on and off. The siren ends when the player gets out, is arrested or wrecks the car.
- **Engine.** `sound` in the spec names the kind of engine and sets its pitch, brightness and level ([table](#b20-sound-procedural-web-audio-2026-12-15)). The taxi is the electric car of the street. Its driving is as before, so the dial still shows gears.

**Check it.** Open the game with `?teleport` and run `__game.takeCar("police")` in the console of the browser, or a number from 0 to 7 or from 9 to 11. The player sits in that car.

#### Damage and repair (REQ-020, REQ-036 and REQ-038)

- Hit a tree, building, fence, post or car. Damage uses the speed into the contact normal and the closing speed for traffic. Wait one second clear of contact before a new hit can cost health. Under 8 km/h, contact costs no health. From 5 to 8 km/h, a bump leaves a scratch. A-32 rounds the loss to the nearest point using `100 × (speed / 180)^1.5`, with speed in km/h and a cap of 100 points.
- Check the bonnet and bumpers after a crash. A-33 adds up to 0.45 m of dent at 0.006 m per km/h and caps the total vertex shift at 0.60 m. The bumper and bonnet also fold. A panel becomes loose at 40 km/h or when its dents reach 0.25 m. A second hit of at least 40 km/h or one hit of at least 80 km/h tears it off. A panel bounces and stays for 30 s. The oldest piece leaves early if the scene reaches 12 pieces.
- Look through the tinted glass to see the seats, dashboard, gear lever and driver at the turning steering wheel. A pane cracks at 15 km/h and shatters at 35 km/h or on its second cracking hit. Shards fall and the pane stays empty. Traffic wrecks dent and lose the hit pane too. Sliding along a wall, fence or raised kerb grows the scratch along the contacted panel.
- A wheel bends after a nearby side impact of 30 km/h or a kerb impact of 40 km/h. A-34 bends the outer rear wheel after more than 1.5 s of drifting above 60 km/h and 25° on the handbrake or in a spin; a drift held with the gas bends nothing (A-65). A kerb can scratch the body while sliding. It costs no health, leaves panels and glass intact, and counts as clear time for the crash cooldown (A-40). Look for camber wobble and steering pull. Each wheel revolution can trigger a thump. Crushed front panels reduce drive force to as low as 40 %.
- Drive with a loose bumper to see it drag (REQ-038). Its low corner rests on the road; when the nose dips under braking, the bumper turns up so the corner stays on the road. Faster than 10 km/h on the asphalt carriageway, sparks fly back from that corner: 9 per second for each km/h above 10, hot yellow cooling to orange, with gravity and bounces. The corner also scratches a light line into the asphalt. The scene keeps the newest 400 marks and removes the oldest first; repair does not wipe marks already on the road. On other ground the bumper only scrapes. The scrape sound rises with speed up to 60 km/h. It stops below 1 km/h, at tear-off and once repair has lifted the bumper. The sparks use a seeded random generator, so a scene test sees the same sparks in every run.
- Watch a bent wheel start to dangle after a second bending hit or one side hit of 60 km/h at the wheel (A-35). Wheel wear is 0 for straight, 1 for bent and 2 for dangling. Repair scales it down, so a dangling wheel turns bent and then straight in step with health. A drift bends a wheel but never makes it dangle. A dangling wheel hangs at 12° of camber and swings by 5° with each turn. The body sags 1.5° at that corner and sways by 2° of roll and 1° of yaw at the pace of the wheel. The pull doubles to 6°. Counter-steering cancels the 6° pull at 30, 60, 100 and 150 km/h in the [tyre tests](../tests/unit/car/tyres.test.ts).
- Watch a torn-off door fly. It keeps the car's velocity from just before the crash and flies out from its side at a quarter of the impact speed, at least 4 m/s and at most 8 m/s. The hit pushes it along the car too. It rises at 2.5 m/s plus 4 % of the impact speed and spins at 6 rad/s plus a fifth of the impact speed. Even the weakest tearing hit (a second 40 km/h hit) puts it more than 2 m from the parked car.
- Read the state in the test hook. `window.__game.car` reports `wheelStages`, `sparks`, `scrapeMarks` and `debris` (name, centre and rest of each torn-off panel). `window.__game.audio.lastScrapeGain` is the scrape level.
- Look for grey smoke below 60 % health, dark smoke below 30 % and fire below 15 %. At 0 %, the car explodes. A fresh car appears at the spawn point after 8 s when the spot is free.
- Hold **R** to restore 10 health points each second. Watch the torn panels come back, the glass fill in and the dents and scratches fade. At 100 %, the wheels run true and the engine delivers full force. Hold **R** to clear wheel bends and scratches that occur at full health. The HUD shows “Repairing” while the key is held within reach.

The [damage scenes](../tests/e2e/scenes/car_damage.spec.ts) drive into a real tree and use repeatable traffic impacts for the panel and repair sequence. The scene reads component state from `window.__game.car`. For visual review, open the [high-quality damage close-up](img/car-damage.png).

The [scrape scenes](../tests/e2e/scenes/car_scrape.spec.ts) drag a loose bumper along Turnerstraße, coast with a dangling wheel and tear off a door. The sparks and their streaks add two draw calls while any spark lives. The road marks add one more from the first mark on, because they stay on the road. The high-quality spark close-up used 152 calls and 1,263,515 triangles. The door shot used 149 calls and the dangling-wheel shot 145 calls.

On Chromium with software WebGL, the default start view used 133 draw calls and 1,252,041 triangles. The peak over the measured start frames was 145 calls and 1,356,482 triangles. The high-quality driver-side damage close-up used 123 calls and 1,254,306 triangles. Both views stayed below the D-025 reporting budget.

The [look scene](../tests/e2e/scenes/look.spec.ts) rendered 160 calls and 1,263,488 triangles in its high-quality overhead view. The [parked-car scene](../tests/e2e/scenes/street.spec.ts) rendered 180 calls and 1,338,886 triangles. D-025 allows 10 % headroom for views that exceed 150 calls. Their checks use 176 and 198 calls respectively and keep the 1.5 million triangle limit.

#### Posts that can be knocked over (REQ-041)

- Drive into a street-name post, traffic light, street lamp, traffic sign or bollard. All 4,396 posts of the world are thin circles in the car grid ([posts.ts](../src/street/posts.ts)). A hit below 15 km/h only scratches the car (A-38). Faster hits cost health and dent the car by the A-32 curve.
- Watch the first hit of 15 km/h or more bend the post away from the car. It swings past 20° on a damped spring and settles at 20°. The second such hit, or one hit of 70 km/h or more, breaks it.
- Watch a broken post fall along the car's travel. It turns about its foot under gravity, slides on with 30 % of the hit speed, bounces at 30 % of its turn rate and then lies still. A lamp arm or a signal head turns across the fall and a sign face along it, so they lie flat. Sparks fly at the hit and where the top strikes the ground, and dust rises there.
- The car keeps 60 % of its speed at a post. A broken post leaves the car grid, so the car rolls on over it.
- Posts less than 0.25 m apart stand on one pole, such as a traffic sign mapped 4 cm from a name post or a lamp on a signal mast. A hit bends or breaks all of them together.
- A bent or broken signal or lamp goes dark. Traffic then treats its whole junction as one without lights ([lights.ts](../src/npc/lights.ts)). A junction is a group of nodes with lights whose centres are less than 30 m apart. A node's centre is the mean end of the lanes that reach it. On the shipped map this gives 29 junctions, and each of the 372 signals belongs to one. A dark junction is dark for people on foot too.
- A thrown traffic car knocks posts over by the same rules ([B31](#b31-thrown-traffic-cars-req-039)).
- Reload the page to stand every post up again. Nothing is saved.
- One matrix per post moves all of its parts. Lamps, signals, bollards and name posts stay instanced: only the matrix of that instance and its lenses change. Traffic signs are batched in two meshes, so the vertices of that sign move. Bending and falling add no draw call; the sparks and dust use the existing spark and particle draws while they live.
- A street-name post has two plates for each street, one on each side of the pole, 10 cm apart. The name is on the outer side only, and the inner side is bare aluminium ([shader.ts](../src/signs/shader.ts)). So it reads from both sides of the street, and nobody sees two names of one street stand inside each other.
- Read the state in the test hook: `window.__game.posts` gives `total`, `bent`, `broken` and each knocked post with its stage, tilt and whether it still blocks the car.

The [post scenes](../tests/e2e/scenes/posts.spec.ts) knock over the Reiherweg name post with two hits (29 km/h costs 7 points, 20 km/h costs 4) and fell a traffic light with one hit from a 75 km/h start (26 points). The start view used 153 calls and 1,306,161 triangles; the peak over the start frames was 174 calls and 1,409,542 triangles. The high-quality bent-post close-up used 148 calls and 1,285,620 triangles; the fallen-light view used 145 calls and 1,314,995 triangles.

#### Only houses hold (REQ-059)

Every obstacle of the car that is no house and no ground gives way when it is hit hard enough ([A-57](requirements.md#assumptions-to-confirm)). This list holds everything in the car grid of the shipped world. [A test](../tests/unit/street/breakables.real.test.ts) checks the counts of what breaks and of the outlines.

| Obstacle | What breaks it (red car) | Count | In the car grid | Drawn as |
|---|---|---:|---|---|
| Fence | a bump from 2 km/h, or a push from standing; not at an [open gate](#fences-and-hedges-that-look-real-req-059) | 112 lines, 404 straight pieces, 10.2 km | thin box per stretch | one box per piece in the street mesh, [boards, pickets or wires](#fences-and-hedges-that-look-real-req-059) |
| Hedge | a bump from 2 km/h, or a push from standing; not at an open gate | 598 lines, 1,410 straight pieces, 14.3 km | 0.8 m wide box per stretch | one box per piece in the street mesh, [with leaves](#fences-and-hedges-that-look-real-req-059) |
| Tree, 9 m or higher | a hit from 50 km/h, or [slower hits that add up](#trees-with-wounds-in-the-bark-req-076) | 23,017 | trunk circle | instance |
| Tree below 9 m | a hit from 35 km/h, or slower hits that add up | 8,085 | trunk circle | instance |
| Bench | a hit from 15 km/h | 290 (56 at bus stops) | box | instance |
| Bin | a hit from 10 km/h | 177 (74 at bus stops) | circle | instance |
| Bus shelter | a hit from 35 km/h | 42 | box | instance |
| Bicycle stand | a hit from 25 km/h | 74 | box | instance |
| [Bicycle to borrow](#b64-bicycles-to-borrow-req-101) | a hit from 8 km/h | 1,491, after the start; those within 285 m of a player or their own vehicle are solid | box | instance |
| Post box | a hit from 25 km/h | 19 | box | instance |
| Speed camera | a hit from 35 km/h | 2 | circle | instance |
| Goal | a hit from 25 km/h | 24 | box | instance |
| Floodlight mast | a hit from 50 km/h | 8 | circle | instance |
| Basketball hoop | a hit from 35 km/h | 11 | circle | instance |
| Table tennis table | a hit from 35 km/h | 3 | box | instance |
| Play equipment (tower with slide, climbing frame, beam) | a hit from 35 km/h | 11 | box; climbing frame: circle | instance |
| High-jump mat | a hit from 10 km/h | 2 | box | instance |
| Posts (lamps, signs, signals, name posts, bollards) | two hits from 15 km/h or one from 70 km/h ([REQ-041](#posts-that-can-be-knocked-over-req-041)) | 4,396 | circle | [rules of REQ-041](#posts-that-can-be-knocked-over-req-041) |
| Parked car | shoved and dented from 25 km/h | 84 | box | instance; a mesh of its own while it is one of the [nearest damaged ones](#b55-cars-that-crumple-and-get-pressed-flat-req-082); the tank presses it flat |
| Railing of a bridge | a hit from 15 km/h, by a rule of its own | in the fences | thin box per stretch | a fence of wire mesh |
| Wooden ramp | **nothing: it is ground.** A vehicle drives over it from its low end ([REQ-067](#jumps-and-ramps-req-067)) | 10 | box with an open low end | one mesh |
| Houses, garages and other buildings | **nothing: it holds** | 17,493 outlines | outline | holds |
| Garden wall | a hit from 35 km/h | 0 | – | the map data has them, but the pipeline does not export them yet |

Benches, bins, shelters, stands, post boxes and cameras did not stop the car before. Bushes and shop signs on house walls still have no collision.

What moves is solid too, but it is not in this grid. A traffic car is [thrown](#b31-thrown-traffic-cars-req-039). A police car holds, and a hit at it costs no health ([B39](#b39-police-chase-req-051)). People jump aside.
**The one table.** [breakRules.ts](../src/street/breakRules.ts) holds every number. *Keeps* is the share of the speed that the car keeps. *Harm* is the share of the health that the same speed costs at a house wall ([A-32](requirements.md#assumptions-to-confirm)).

| Obstacle | Breaks from | Keeps | Harm | Sound |
|---|---:|---:|---:|---|
| Fence | 2 km/h | 97 % | 20 %, at most a scratch | wood |
| Hedge | 2 km/h | 97 % | 0 % | leaves |
| Railing of a bridge | 15 km/h | 95 % | 20 % | wood |
| Garden wall | 35 km/h | 60 % | 100 % | thud |
| Tree below 9 m | 35 km/h | 60 % | 80 % | wood |
| Tree, 9 m or higher | 50 km/h | 35 % | 100 % | wood |
| Bench | 15 km/h | 90 % | 40 % | wood |
| Bin | 10 km/h | 95 % | 20 % | metal |
| Bus shelter | 35 km/h | 75 % | 80 % | glass |
| Bicycle stand | 25 km/h | 85 % | 60 % | metal |
| Bicycle to borrow | 8 km/h | 97 % | 15 % | metal |
| Post box | 25 km/h | 80 % | 60 % | metal |
| Speed camera | 35 km/h | 75 % | 80 % | metal |
| Goal | 25 km/h | 85 % | 40 % | metal |
| Basketball hoop | 35 km/h | 75 % | 80 % | metal |
| Table tennis table | 35 km/h | 60 % | 100 % | thud |
| Floodlight mast | 50 km/h | 35 % | 100 % | metal |
| Play equipment | 35 km/h | 70 % | 80 % | metal |
| High-jump mat | 10 km/h | 60 % | 0 % | thud |
| Parked car | 25 km/h | 35 % in the middle, more at its edge | 60 % | metal |

**Limits per vehicle.** The table above holds for the red car. The energy to break a thing is fixed, so the limit falls with the root of the mass. Hedges and fences are the exception: no car of 500 kg or more needs more than 2 km/h there ([CR-14](change-requests-2026-12-26.md), owner 2026-12-31), so every car passes at 3 km/h, also at 45°. Below 500 kg, which is the bicycle, only a hedge gives way, from 2 km/h. The [rules test](../tests/unit/street/breakRules.test.ts) checks these numbers.

| Obstacle | Red car (1,250 kg) | Buggy (760 kg) | Tank (60 t) |
|---|---:|---:|---:|
| Bicycle to borrow | 8 km/h | 10.3 km/h | 1.2 km/h |
| Bin, high-jump mat | 10 km/h | 12.8 km/h | 1.4 km/h |
| Hedge, fence | 2 km/h | 2 km/h | 0.3 km/h |
| Bench, railing of a bridge | 15 km/h | 19.2 km/h | 2.2 km/h |
| Bicycle stand, post box | 25 km/h | 32.1 km/h | 3.6 km/h |
| Parked car | shoved from 25 km/h | shoved from 32.1 km/h | pressed down at any speed |
| Tree below 9 m, garden wall, bus shelter, speed camera, play equipment | 35 km/h | 44.9 km/h | 5.1 km/h |
| Tree, 9 m or higher | 50 km/h | 64.1 km/h | 7.2 km/h |
| Post ([REQ-041](#posts-that-can-be-knocked-over-req-041)) | bends at 15, breaks at 70 km/h | bends at 15, breaks at 70 km/h | any speed |
| House, garage | holds | holds | holds |

- **Speed and harm.** A heavier vehicle keeps more of its speed. The harm follows the speed that the vehicle loses, so the buggy takes more than the red car, and the tank none. The mass and the width come from the `VehicleSpec` of the vehicle that drives: [breakThrough.ts](../src/car/breakThrough.ts) hands it on with each contact, so another vehicle needs no other change.
- **A small push** (owner, 2026-12-31). A car that is slower than 2 km/h stops at a hedge or fence. When it pushes on for 3 steps of 1/60 s in a row, the stretch gives way. So it also falls from standing, forwards and in reverse, and a car that grazes it at 30 km/h keeps at least 90 % of its speed. `strike` in [breakables.ts](../src/street/breakables.ts) counts the steps. A car that only rolls against it and stops breaks nothing.
- **How a small bump looks.** The pieces of a fence and the leaves of a hedge fly by the speed of the hit. From 30 km/h they fly as those of all other things. At walking pace they only drop ([flyingPieces.ts](../src/street/flyingPieces.ts)).
- **What is mixed.** The map has one line for each barrier, with one kind. A low wall with a fence on it is mapped as a fence, so it falls as one. A mapped garden wall would hold up to 35 km/h, also with a fence on it. The leaves of an open gate are pieces of their fence. A fence beside a railway has no mark in the map data, so it falls as every other fence. Only the railings of the bridge over the railway have a mark (`rail`), and they keep their 15 km/h. The edge of the map is no fence ([REQ-102](requirements.md#requirements)).
- **The bicycle.** It rides through a hedge and keeps 86 % of its speed. With less, its rider would stop with a bump ([pedal.ts](../src/car/pedal.ts)). A fence stops it: boards and posts are too heavy for 90 kg, and a fence that stops people on foot stops a child on a bicycle, too.
- **Standing on things.** A tank that is put on a hedge, a tree or a bench by the menu breaks it by its weight at once, also while nobody drives it. Where a house is in the way, the new vehicle stands on the [nearest free place](#b47-leaving-the-airplane-and-calling-the-car-req-071). A tank that drives slower than the limit is held at first: keep the throttle fully down, and the thing gives way after about 1.5 s.
- **In the step.** [breakThrough.ts](../src/car/breakThrough.ts) decides at the contact, inside the 60 Hz step. The car drives on in the same step, so a house right behind a hedge still counts. At most six things break in one step.
- **A stretch.** The vehicle tears a piece out of a fence or hedge: its width and 0.8 m. At an angle the piece is longer, up to 3.5 m; for the tank it is always 4.5 m. On a square hit that is 2.6 m for the red car and 2.7 m for the buggy. The 0.8 m let the police car follow through each gap. A rest below 0.5 m on each side goes too, so at most 4.5 m open at once, and 5.5 m for the tank. Along one mapped line only the first stretch scratches the car. A second fence behind the first scratches it again. Along a railing only the first stretch costs health, until the car was clear of it for 1 s. After a car tears a hedge or a fence, the whole mapped line gives way at any speed for 3 s and costs no speed and no health. Else the end of the opening would stop a slow car that comes at an angle. A fence up to 1.5 m from a hedge is torn with it as one line, so only the first of the two costs speed.
- **Falling.** The way of the car is its real motion: the heading less the slip angle. Furniture slides on and falls that way, up to 25° to the side on which it stands, by the rules of a post. Play equipment falls on its side, never on its end. A high-jump mat does not fall: it slides away flat.
- **Play equipment** ([play.ts](../src/street/play.ts), REQ-018). Five simple shapes made in code: a tower with a slide (172 triangles), a climbing frame (156), a beam (36) and two mats (10 each). Each kind is one instanced mesh, and only while the world files have one of that kind.
- **A felled tree** ([trunk.ts](../src/street/trunk.ts)). It falls 50° off the way of the car when it stands in its middle and 70° when it stands at its edge, to its own side. Its foot moves out of the track with the speed of the car, at least 3 m/s. A car that touches the trunk pushes it away. So the trunk is in the body of the car for at most 3 steps, also when the car stops right behind the stump. Before this rule it was up to 350 steps. Only the lower 80 % of the tree count, and only what is lower than 2.2 m. Each step looks only at the trunks that still move and those near the vehicle, so [the cost of this step stays flat](perf.md#many-felled-trees) over a long drive. People look only at the pieces around them, from a grid with cells of 8 m that each step fills anew. That still costs a little for each piece within 200 m: about 0.4 ms in all with 500 trees.
- **A trunk on a street.** Traffic waits behind it for 3 s and [goes round it](../src/npc/traffic.ts) when the way is free, else it stays; new cars keep 25 m away and people walk round it. It gets the lower 65 % of the tree as short boxes. After 30 s it is taken away when no part of it is in view. The time starts when it first lies on a street. Beside the street it stays.
- **A shoved car** ([shoved.ts](../src/street/shoved.ts)). The push is the older rule for two equal cars, with a bounce of 0.3 (`pushBody` in [flight.ts](../src/cars/flight.ts)). What the vehicle loses counts along its way and not along its nose, so a car that drifts into it is slowed like one that drives straight; a heavier or lighter vehicle counts as a faster or slower one (`closingFor` in [collision.ts](../src/cars/collision.ts)). Traffic cars follow the real masses instead ([impact.ts](../src/cars/impact.ts), [B31](#b31-thrown-traffic-cars-req-039)). The parked car stays on its wheels. While it slides it is out of the grid: the player's vehicle pushes it on, but not while it flies over it, and it stops at whatever is in the grid. A car that turns beside a wall is moved off it, and without room to turn it stops as it was. Then it is an obstacle again at its new place, for the player, thrown cars, the police, the traffic and the walker. If it would pin the vehicle against a house, it stays out of the grid until the vehicle has left. A moving traffic car that it slides into is thrown; at a standing or slow one it stops. On a street it is towed away by the rule of the trunk. A flat car is no obstacle for traffic.
- **The way round.** A traffic car moves aside only as far as it must, on the smaller free side: to the left at most 0.5 m over the middle of the opposite lane, but 1.4 m also where the lanes lie closer together, and to the right at most 0.5 m. When this is not enough, it creeps round farther out, or takes another street ([blocked streets](#blocked-streets-req-028)). It first checks for people, other cars and walls beside the thing. Traffic that comes towards it stops for it, so 40 m are enough. The player and the police car may not stop. So they must be farther away than they drive while the car goes round and back: about 120 m at 50 km/h and 220 m at 100 km/h when the thing lies in the middle of the lane, and more where the limit is low. The distance is the straight line, whatever the street, because the route of the car reaches only about 70 m ahead and may turn off before them. Only a vehicle within 8 m of the line of the car that heads less than 15° off the straight way from it counts as driving away. A player who turns round at a dead end, or drives through a loop road at 150 km/h, can still meet the car. [The test](../tests/unit/npc/oncoming.real.test.ts) meets the player at about 50 places of the shipped map. It may start on a junction or cross one, and claims it first. A car that is stuck does not hold up those whose way is clear. It does not wait for an oncoming car that stands where the two would meet as close on their own lanes. So a car that moves aside can overlap a standing one by up to 0.4 m more than its lane already does.
- **Where traffic still waits.** This is a sample, because the result depends on the other traffic. Each of the 46 parked cars of that day was shoved from behind at 30 and 60 km/h, which gives 92 cases. Traffic ran for 240 s in view of the player, with the random seeds 1, 2, 3, 4, 5, 7, 8 and 11. A car waited for 60 s or more in 4 to 10 of the 92 cases, 54 of 736 in all; before cars went round, it was 17 to 19 in three other runs. In 16 cases a car cut a corner of the shoved car on a turn link (A-57).
  - With all eight seeds: cars 11, 17, 21 and 44 at 60 km/h. Cars 21 and 44 lie in the middle of a junction, and the way is too narrow for all arms or shut by the queue across. Cars 11 and 17 lie on a turning place, where the turning car would touch them.
  - With some seeds: car 33 at 30 km/h (6 of 8); cars 0, 15 and 22 at 30 km/h and car 43 at 60 km/h (2 or 3 of 8); car 2 at 60 km/h (2 of 8); cars 14, 20 and 44 at 30 km/h (1 of 8). The longest of these waits was 231 s, at car 33.
- **Drawing.** An opening shortens the box of its piece and moves the rest into a spare box of the same mesh ([barrierMesh.ts](../src/street/barrierMesh.ts)). There are 1,000 spare boxes; when all are used, the shorter rest falls too where a cut would need one more. The mesh is drawn in squares of 192 m ([B46](#b46-work-only-for-what-changes-req-073)). A piece is never divided between squares, and an opening stays inside the box of its piece, so a crash changes no square. Used spare boxes and the poles of the signs are drawn in every picture, because they can stand or lie anywhere. A fallen thing keeps its instance and gets a new matrix. No broken thing adds a draw call; only a shoved car adds one. All flying pieces share one ([pieces.ts](../src/street/pieces.ts)): at most 240, gone after 30 s. The empty mesh is there from the start, so the first break needs no new shader. The [code that throws them](../src/street/flyingPieces.ts) loads after the first picture. What breaks before that keeps its pieces until the code is there. A torn hedge and a felled tree lose [leaves and small twigs](#trees-with-wounds-in-the-bark-req-076).
- **After the break.** The thing leaves the one grid that the player's car, thrown cars and the police share. A felled trunk also leaves the grid of the walker and the cats. Everything stands again when the page loads again.
- **Police and options.** Only a parked car, held or shoved, counts for a [police chase](#b39-police-chase-req-051). A hedge or a fence never counts, so its lower limit makes nobody wanted sooner. With car damage off, things break and the car stays whole.
- **The airplane and the cameras.** Their own shapes ([B42](#b42-toy-airplane-req-057)) lose a felled tree too, so nothing meets it where it stood. A broken fence or hedge was never in them.
- Read `window.__game.broken` for the pieces and everything broken so far.

**Cost.** Measured on 2026-12-23 with SwiftShader and a load average of about 100 on 20 threads, so the times are high. The script time of one 60 Hz step was 0.6 to 0.8 ms on a free road. With a break it was 4 to 10 ms (median of a run). Driving along a fence tore 27 stretches on 87 m; the longest step took 95 ms. That was the first dent of the car, which takes as long at a tree that holds (100 ms). The longest later step with a break took 31 ms. Frame times on a real graphics card are not measured.

The [browser test](../tests/e2e/scenes/breakables.spec.ts) drives through a fence, a hedge and a tree on the real map, shoves a parked car, and drives into a house at 200 km/h.

##### Fences stop people on foot (REQ-018)

A whole fence stops everybody on foot (owner, 2026-12-28). Open gates and torn openings let them through. Hedges and lines that are too low for a car stop no walker. The choices and the numbers of the shipped map are in [A-7](requirements.md#assumptions-to-confirm).

| Who | What asks | Rule |
|---|---|---|
| The player | `fencesNear` in [breakables.ts](../src/street/breakables.ts), used by [walkerPlace.ts](../src/game/walkerPlace.ts) | A stretch of a fence is a box without a width, like the railing of a bridge. The walker stops 0.3 m before it and slides along it. |
| The pogo stick | the same, with the height of the tip above the ground | A fence that is lower than the tip does not count. |
| Wherever the player is put | `createFooting` in [walkerPlace.ts](../src/game/walkerPlace.ts) | Out of a vehicle, a house or an arrest, and beside a new vehicle: a free place with no fence and no railing on the straight way there. The parachute and the airplane take only a place that touches none. |
| People in the street | [fenceBetween.ts](../src/street/fenceBetween.ts) and `createClosedPaths` in [dogWalkers.ts](../src/npc/dogWalkers.ts) | Nobody takes a closed path. At the end of each step a way through a fence does not count, whatever pushed them. |
| Drivers who get out | `fencesNear` in [simulation.ts](../src/npc/simulation.ts) | Fences near hit cars and drivers count as railings. |
| Guests of the bus | [crew.ts](../src/riders/crew.ts) | A push ends before the fence. |
| Officers on foot | [scene.ts](../src/police/scene.ts) | Their way goes round the fence. |

- **Only what is near.** The map has 404 pieces, so nobody goes through a list of all. `fencesNear` reads the squares of the car grid around the place. What a car has torn is no longer in them.
- **The traffic is the same.** The people draw their numbers apart from the cars. With the same seed the cars are the same as before while nobody is in their way ([test](../tests/unit/npc/crowdSimulation.test.ts)). Cars still stop for people, who now take other ways.
- **Scenes of the tests.** In a scene with fixed steps the crowd gets no fences, so the reference pictures stay. The fences stop the player there, too.

**Check it.** Run `npx vitest run tests/unit/game/fences.real.test.ts tests/unit/game/walkerFences.test.ts tests/unit/npc/fences.test.ts tests/unit/pogo/fences.test.ts`. All tests pass. The first one searches the shipped map from the start in squares of 0.5 m: every shop, school, errand stop and door is reached.

##### Fences and hedges that look real (REQ-059)

Every piece of a fence or hedge is still one box in the one mesh of the street furniture. A small shader (GLSL, the language of WebGL, as for the walls and the ground) draws the pattern on it. So nothing is downloaded, and it costs no draw call and no triangle more ([numbers](perf.md#fences-hedges-and-shoved-cars-req-059)).

- **Which kind.** The map gives the line and the height, and for some fences the kind: `mesh`, `pickets`, `boards` or `bars` (pickets of metal, in a colour of the wire). For the others, [barrierLook.ts](../src/street/barrierLook.ts) makes a number from 0 to 1 out of the first point of the mapped line. Below 0.4 the fence has boards, below 0.75 pickets, else wire mesh. The same number picks one of three colours, or the green of a hedge between fresh and dark. So a line looks the same after each load.
- **What the shader draws.** Boards, pickets and wires with real gaps, posts and rails; wood with grain; hedges with two layers of leaves, an uneven top and darker gaps between the leaves. It counts in metres along the piece and up from the ground, from the vertex attribute `barrier`. Far away the pattern fades into its mean cover, so that it does not flicker. The gaps use the multisampling of the canvas (`alphaToCoverage`), so the material stays opaque and needs no sorting.
- **Torn ends.** An end that was torn shows broken boards and pickets with fresh wood, rods of uneven length, or a ragged edge of leaves with the dark inside of the hedge. An end of the mapped line stays clean. [barrierMesh.ts](../src/street/barrierMesh.ts) writes a torn piece with the same function as a whole one.
- **Open gates (REQ-018).** A line can have openings, each with its middle along the line, its width and the side of its open leaves. [barriers.ts](../src/street/barriers.ts) leaves them out of the drawn pieces and of the car grid, so a vehicle drives through. A gate up to 2.5 m wide has one leaf, a wider one two; they stand open at 90°. A rest shorter than 0.5 m beside a gate goes too. The rules that find the gates are in [gates.py](../pipeline/gates.py) and [yards.py](../pipeline/yards.py). The shipped world has 30 openings in 23 fences and 4 in 3 hedges.
- **People on foot.** A fence stops them, too: [how](#fences-stop-people-on-foot-req-018).
- **Limit.** A piece follows the ground only between its two ends, and its foot goes 0.3 m into the ground. In the measurement of an older world with 1,448 pieces, that hid the rest at all but 9, which float by up to 0.52 m over a dip. Over a rise a piece can sink: two fences near (240, -700) and (248, -698) vanish in the middle. Splitting each piece that leaves the ground line by more than 0.25 m would add at least 2.1 % more boxes, so it is not done.

##### Trees with wounds in the bark (REQ-076)

A hit that a tree survives tears its bark. The damage of all hits adds up, and at 100 % the tree falls ([A-78](requirements.md#assumptions-to-confirm)).

**One record per tree.** [breakTrees.ts](../src/street/breakTrees.ts) keeps the damage, the wounds and the lean of each tree that was hit. The car grid writes the record and decides by it when the tree falls. The drawing reads the same record at every level of detail. Every record stays until the page loads again.

**Damage of one hit.** It is (speed / limit of this vehicle)², because it follows the energy of the hit. The limits are those of [the one table](#only-houses-hold-req-059). `hitDamage` in [breakRules.ts](../src/street/breakRules.ts) holds the rule.

| Hit at a tree of 9 m or more | Red car | Buggy | Tank |
|---|---:|---:|---:|
| No mark below | 10 km/h | 10 km/h | 3.6 km/h |
| 20 km/h | 16 % | 10 % | falls |
| 30 km/h | 36 % | 22 % | falls |
| 40 km/h | 64 % | 39 % | falls |
| Falls at once from | 50 km/h | 64.1 km/h | 7.2 km/h |

- **No mark.** A hit below 10 km/h, or below half the limit of the vehicle when that is lower, does nothing.
- **One hit.** A vehicle that pushes on stays in the same hit, until it has not touched the trunk for 1 s. The hardest moment of the hit counts. Each vehicle has its own hit, known by its mass. So a wreck that lies at the trunk does not swallow the hit of the player.
- **Who.** The player's vehicle, and thrown traffic cars, which break trees by the same rules. Traffic in its lane and the police car break no trees, so they do not mark them.
- **The wound.** It sits on the side of the hit, at the height of the bumper: 0.5 m for the red car, 1 m for the tank, higher after a jump. A traffic car that is thrown through the air tears the bark at the height at which it flies. Hits within 40° and 0.4 m of a wound make it larger. Others tear a new one.
- **From 60 %** the trunk splinters and the tree leans away from the hit: 1.5° at first, 4° just before it falls. The fall goes on from the lean. Crows fly up from a tree that leans and do not land on it, because [their perches](../src/crows/open.ts) are places on the upright tree.
- **The hit itself.** Chips of bark and wood fly, leaves come down from the crown, and the wood sound of the table plays. While a push gets stronger, this comes again only after 15 % more damage, not in every step.
- **The leaves.** They are 6 to 10 cm long and have no thickness ([leafForms.ts](../src/street/leafForms.ts)). Every third one is a twig with three leaves; a fir, a pine or a spruce loses twigs with needles, up to 12 cm long. Each has a slightly different green near the colour of its crown or hedge. The air holds them: they sink with 1 to 2 m/s, sway and rock, and come to rest flat on the ground.

**Drawing.** [woundShape.ts](../src/trees/woundShape.ts) builds torn bark, bright wood, cracks and splinters on the drawn trunk of that level of detail. [wounds.ts](../src/trees/wounds.ts) puts the nearest 24 wounds into one mesh: one draw call for all of them, and none while no tree is hurt. The other wounds stay in their records and show when the player comes near. From 250 m a tree is a flat picture and shows no wound. The mesh is written only when a hit or the way of the eye changes the choice. While a tree leans or falls, only its own corners are written. A trunk that was cleared away gives its place to the next wound. The wood grain is [made by code](../src/trees/woundTexture.ts), so no picture is downloaded. The [empty mesh](../src/trees/woundMesh.ts) is there from the start, so the first wound needs no new shader. The code that fills it is a small script that loads in idle time after the first picture, as the menus do. So the first wound shows at once, also when a newer release has replaced the script since. When it cannot load, the tree still takes its damage, and the next hit tries again. The [cost](perf.md#wounds-in-the-bark-req-076) is small. On a thuja and a blue spruce the low branches hide a part of the wound.

**Still open.** Benches, bins and post boxes have no damaged look. They stand whole until they fall.

Read `window.__game.broken.trees` for the records. The [scene](../tests/e2e/scenes/bark.spec.ts) hits one tree three times and takes a picture after each hit. The [game test](../tests/e2e/bark.spec.ts) holds the car against a tree.

### B10. The cats (walking companions)

[REQ-008](requirements.md) covers two companions in walk mode.

- [Steering](../src/cats/steering.ts) looks for distinct slots behind the
  player, then beside and in front. Each 60 Hz step slows the cat as it approaches its
  slot and uses the world collider to slide along walls. Clearance covers both coats in
  walking and sitting poses. The cat sits within 4.5 cm of its slot. At more than 15 m
  from the player or after 120 blocked ticks, it moves directly to a clear slot if one
  is available.
- [Models](../src/cats/model.ts) use one vertex-coloured skinned mesh per cat, in three coats: red, white and grey. The red cat's torso is 1.5 times as wide as the white cat's. The legs and tail swing as the cat moves and fold into a sit pose when it arrives. `perk` turns the ears, the tail and the nose on top of the pose; the two cats that follow do not use it.
- **Soft cats (REQ-079).** Every round part has 12 × 8 fields and smooth light. The tail bends up in a curve. The colours of the corners make the coat pattern, so there is no texture: stripes over the back, the legs and the tail, marks on the brow, a light belly and light paws. `OVAL` and `CONE` say how many corners a part has. The sitting cat on the bicycle ([rider.ts](../src/cats/rider.ts)) finds the parts with them.
- [The grey cat](../src/cats/rider.ts) sits on the rear rack of the bicycle (REQ-093); [bicycleRide.ts](../src/car/bicycleRide.ts) puts it there. `createRiderCat()` gives its mesh: add it to the `cat` seat of the bicycle, which has the size 0.6. It sits and looks ahead past the rider, with its tail around the left side. When the bicycle leans, its paws stay in their places and its back leans half as far. The tail bobs over bumps as a spring of 3 Hz. At a ring of the bell the ears go up in 0.08 s, stay up for 0.9 s and sink in 0.35 s. In a bump the cat ducks in 0.1 s and gets up in 0.4 s. Give `ring` only in the step in which the bell rings, and `lift: 0` with reduced motion.
- Create the [companion group](../src/cats/index.ts) with `createCats(scene, world.collider,
  world.heightAt, MAX_FRAME)`. Call `update(seconds, walkerFrame, view)` once per frame
  with the elapsed frame time in seconds, the current walker frame and the current mode.
  The internal accumulator runs whole 60 Hz steps and keeps the remaining fraction
  for the next frame. It caps catch-up at the same 0.5 s as the walker (30 steps).
  The group hides in car and fly modes and clears the accumulator. It looks for clear
  slots again when walking resumes.
- Run `npx vitest run tests/unit/cats` to check spacing, recovery, appearance and mode changes.
  Browse the [tests](../tests/unit/cats/) for fixtures and exact assertions.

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

*Today:* the address of each world file ends with the start of its hash (`signs.json?v=0123abcd`, [worldFetch.ts](../src/guard/worldFetch.ts)). There is no service worker and no `/world/<hash>/` folder.

**Budget:**

- total site under 400 MB (target);
- first view under 25 MB;
- per 250 m cell: buildings under 400 KB, trees under 30 KB, roads under 100 KB gzipped.

**Workflows today:**

- `ci.yml` runs `./localPipeline.sh` on every push to a branch and every pull request, split into twelve parallel jobs ([D-026](decisions.md#decisions)): `PIPELINE_PART=checks` (every step except the browser tests), `PIPELINE_PART=e2e` with `PW_SHARD=1/3`, `2/3` and `3/3` (the full-game tests), `PIPELINE_PART=drive` with `PW_SHARD=1/4` to `4/4` (the full-game tests about vehicles, errands and the police), and with `PW_SHARD=1/2` and `2/2` each `PIPELINE_PART=touch` (the browser tests on touch devices, and the driving and movement scenes) and `PIPELINE_PART=scenes` (the other scenes and the production check). The shares follow the time of the tests ([testing.md](testing.md#share-the-tests-between-the-ci-jobs)). Together they run every step of one local run. A newer push to the same branch cancels a run that is still going.
- `release.yml` runs on a `v*` tag that matches `VERSION`. It runs the same twelve jobs as `ci.yml` and beside them one build without a cache. When all are green, it publishes the build zip, `SHA256SUMS`, an SBOM in SPDX 2.3 and in CycloneDX 1.7 format ([B52](#b52-the-software-bill-of-materials-req-060)) and a changelog, and deploys the same `dist/` to GitHub Pages. The release stays a draft until every file is there ([publish_release.sh](../tools/publish_release.sh)). See [Release and deploy](workflow.md#release-and-deploy).
- `.github/dependabot.yml` checks npm, pip and GitHub Actions weekly, with one pull request for the small updates of each.

**The first plan of the workflows** (2026-12-14). It is kept for its reasons; the list above is what runs. `world-data.yml` was not built: the world files are in git ([D-005](plan.md#decisions-made-in-this-plan)).

1. **`ci.yml`** (push and PR):
   - lint;
   - Vitest and `tsc --noEmit`;
   - `pytest`;
   - Playwright smoke test: serve the Vite build with a tiny world fixture, open `?at=trudering-station&as=car`, wait for `window.__ready`, fail on console errors, upload screenshots as artifacts.
2. **`world-data.yml`** (`workflow_dispatch` + monthly schedule):
   - download inputs (cached with `actions/cache` keyed by `world.lock.json`);
   - run the pipeline;
   - publish `data/build` as a **GitHub Release asset** (`world-YYYYMMDD.tar`) to keep the git history small.
   - Keep raw inputs small enough for hosted runners: skip the LAZ point clouds and DOP20. Use DOP40 (0.4 m) as the finest orthophoto source for every tier.
3. **`release.yml`** (push a version tag):
   - build the client with Vite and add the pinned world release;
   - add the build hash;
   - `actions/upload-pages-artifact` and `actions/deploy-pages`.
   - PR builds can upload a preview artifact.

**Branching:** work on a `wip/<task>` branch; `main` moves to it when CI is green ([docs/workflow.md](workflow.md)). Use **atomic commits and Conventional Commit messages** (`feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `perf:`, `test:`). Every commit must pass `localPipeline.sh` before it is pushed.

### B11a. Architecture (C4)

**System context.** Level 1; scope: the whole game and its outside world. Purpose: show who uses the system and which external systems it depends on.

```mermaid
flowchart TB
  player(["<b>Player</b><br/>[Person]<br/>Plays in a browser on a computer or phone"])
  dev(["<b>Developer</b><br/>[Person]<br/>Runs the pipeline, reviews, releases"])
  game["<b>Trudering open world</b><br/>[Software system]<br/>Static browser game plus offline data pipeline"]
  gh["<b>GitHub</b><br/>[External system]<br/>Repo, Actions, Pages, Releases"]
  ldbv["<b>LDBV OpenData</b><br/>[External system]<br/>LoD2, DGM1, DOP40, single trees (CC BY 4.0)"]
  osm["<b>OpenStreetMap, Overpass API</b><br/>[External system]<br/>Roads, POIs, forest outlines (ODbL)"]
  player -->|plays via HTTPS| game
  dev -->|pushes commits to| gh
  gh -->|builds and hosts| game
  game -->|pipeline reads downloaded tiles of| ldbv
  game -->|pipeline downloads extract from| osm
  classDef person fill:#08427b,stroke:#052e56,color:#fff
  classDef system fill:#1168bd,stroke:#0b4884,color:#fff
  classDef external fill:#686868,stroke:#4d4d4d,color:#fff
  class player,dev person
  class game system
  class gh,ldbv,osm external
```

**Containers.** Level 2; scope: inside the system boundary. Purpose: show the deployable parts and data stores.

```mermaid
flowchart TB
  subgraph sys["Trudering open world [Software system]"]
    ci["<b>Pipeline scripts</b><br/>[Container: localPipeline.sh, GitHub Actions]<br/>Lint, test, build, deploy"]
    pipeline["<b>Data pipeline</b><br/>[Container: Python 3.14]<br/>Turns raw geodata into compact world files"]
    world[("<b>World files</b><br/>[Container: GLB, WebP, PNG, JSON, packed binaries]<br/>Buildings, ground, trees, collision, roads, signs, shops")]
    web["<b>Game client</b><br/>[Container: TypeScript, Three.js, Vite, GLSL]<br/>Renders the world; walking, driving, flying, traffic, errands"]
  end
  pages["<b>GitHub Pages</b><br/>[External system]<br/>Static hosting"]
  player(["<b>Player</b><br/>[Person]"])
  ci -->|tests| pipeline
  pipeline -->|writes| world
  web -->|loads over HTTP| world
  ci -->|deploys web client and world files to| pages
  pages -->|serves files to| player
  classDef person fill:#08427b,stroke:#052e56,color:#fff
  classDef container fill:#23699f,stroke:#174a72,color:#fff
  classDef external fill:#686868,stroke:#4d4d4d,color:#fff
  class player person
  class ci,pipeline,world,web container
  class pages external
```

**Components of the frame.** Level 3; scope: the part of the game client that makes one step and one picture. Purpose: show who decides the order, who does the work and where an error stops.

```mermaid
flowchart TB
  browser["<b>Browser</b><br/>[External system]<br/>Asks for each picture"]
  subgraph client["Game client [Container]"]
    main["<b>Start</b><br/>[Component: main.ts]<br/>Makes the parts of the game and joins them"]
    frame["<b>Frame</b><br/>[Component: game/frame.ts]<br/>The order of the parts in a step and in a picture"]
    guard["<b>Guards</b><br/>[Component: guard/parts.ts]<br/>One for each optional part"]
    core["<b>Core parts</b><br/>[Components: game/, car/, cars/, look/, roads/, street/, trees/]<br/>Walking, driving, crashes, ground, picture"]
    optional["<b>Optional parts</b><br/>[Components: npc/, police/, missions/, cats/, crows/, inside/, meadow/, night/, audio/, fx/, ui/, city/garage/]<br/>People, errands, grass, lamps at night, sound, maps, tank garage"]
    menus["<b>Menus and maps</b><br/>[Component: ui/menus.ts]<br/>One dialog at a time"]
    play["<b>Shared state</b><br/>[Component: game/play.ts]<br/>Mode, vehicle, walker, flight"]
    people["<b>Players, views, rules</b><br/>[Components: players/, views/, modes/]<br/>Who plays, what they see, what is allowed"]
    beside["<b>Beside the world</b><br/>[Components: loadBeside.ts, picnic/load.ts, police/lateSquad.ts]<br/>The contact shade, the picnic and the driving of the police cars, which load while the world loads"]
    late["<b>Late parts</b><br/>[Component: game/late.ts]<br/>What loads after the first picture, one after the other"]
    features["<b>Features</b><br/>[Component: game/features.ts]<br/>Street life, speed checks, the question after a catch, animals, balloons, subtitles, crowd at the ramps, size of the crowd, boost, horn, guests of the school bus, races, bicycles to borrow, the edge of the map, tank garage, race for two"]
    hooks["<b>Hooks of the tests</b><br/>[Components: perf/hooks.ts, perf/profileHooks.ts]<br/>Scenes and profile run"]
  end
  browser -->|"calls the loop once per picture"| frame
  main -->|"gives the work for each name"| frame
  main -->|"passes the choices and the answers"| menus
  main -->|"passes what a scene may read and set"| hooks
  main -->|"makes, and reads and changes"| play
  main -->|"makes the lists of"| people
  people -->|"each player has"| play
  frame -->|"runs parts for each of"| people
  features -->|"ask"| people
  main -->|"waits before the first picture for"| beside
  main -->|"adds the menus, the torn bark, the grass and the vehicles to"| late
  main -->|"gives the whole game as one object to"| features
  features -->|"add what loads late to"| late
  frame -->|"runs with no guard"| core
  frame -->|"runs through"| guard
  guard -->|"runs, logs an error, starts again or leaves out"| optional
  frame -->|"draws the maps, through their guard"| menus
  hooks -->|"runs single steps and pictures of"| frame
  classDef component fill:#85bbf0,stroke:#5d82a8,color:#000
  classDef external fill:#686868,stroke:#4d4d4d,color:#fff
  class main,frame,guard,core,optional,menus,hooks,play,people,beside,late,features component
  class browser external
```

- **The order stands in one place:** the lists `BEGIN`, `STEP_ORDER` and `PICTURE_ORDER` in [frame.ts](../src/game/frame.ts). A comment there gives the reason where the order matters. Each entry also says when its part runs: outside or in a house, in which view, for whom (the city, each player or each view), in each step or once for each picture, and whether the scenes of the tests have it. More: [the interfaces](#the-interfaces-req-104).
- **To add a part:** put its name into a list, then give its work under this name to `createFrame` in [main.ts](../src/main.ts). The type check fails until both are there. Give it a guard if the game can go on without it ([B51](#b51-the-game-does-not-crash-req-080)).
- **To add a feature:** write it in files of its own and add one line to `FEATURES` in [features.ts](../src/game/features.ts) ([D-045](decisions.md#decisions)). It gets the whole game as one object, `Game`, with the list of the players. `frame.give` fills an open slot of the frame, also late, and returns a function that empties it. `view.add` adds a value to `window.__game`. `late.add` loads a part after the first picture, and `join` adds a mesh when its shaders are built.
- **Beside the start** loads what is not in the start code but is wanted early. [loadBeside.ts](../src/loadBeside.ts) brings the contact shade (on high quality only), the picnic and the driving of the police cars ([lateSquad.ts](../src/police/lateSquad.ts)) with the world. [lateParking.ts](../src/game/lateParking.ts) loads the search for a free place and the drive of the called car. When one of them does not load, the game starts without it; a call and a chase ask for theirs again.
- **Late parts** load one after the other, each in an idle turn of its own. A part that fails does not stop the next one, and one that hangs holds it for 10 s at most ([test](../tests/unit/game/late.test.ts)). Long work goes `beside` them: the crowd and the size of the picture adapt while it runs.
- **Parts of the game with a file of their own:** the town ([city/open.ts](../src/city/open.ts), [city/step.ts](../src/city/step.ts)), the camera ([views/open.ts](../src/views/open.ts)) and what a picture draws ([views/picture.ts](../src/views/picture.ts)), the people and their listeners ([npc/scene.ts](../src/npc/scene.ts)), the chase and the arrest ([police/scene.ts](../src/police/scene.ts)), paint and change of the vehicle ([car/change.ts](../src/car/change.ts)), what each event of the car does ([car/events.ts](../src/car/events.ts)), the posts that are knocked over ([game/postScene.ts](../src/game/postScene.ts)), the drive of the vehicle ([game/driving.ts](../src/game/driving.ts)), the called car ([game/carCall.ts](../src/game/carCall.ts)) and the flight ([plane/scene.ts](../src/plane/scene.ts)). A late part attaches to the people with `onPeople`, which calls it for each new layer.
- **Inside the vehicles** the order is not in the lists. `move` in [driving.ts](../src/game/driving.ts) moves the vehicle of one player in each fixed step of 1/60 s. Then `step` in [vehicles.ts](../src/game/vehicles.ts) plays what they all share: the traffic and the police that they meet, the things that break, the tracks and the police cars ([the vehicles of the players](#the-interfaces-req-104)). On foot, `walk` in [onFoot.ts](../src/players/onFoot.ts) moves the player.
- **Check it:** run `npx vitest run tests/unit/game/frame.test.ts`. All tests pass.

**Components of a ground.** Level 3; scope: the part of the game client that brings the sports ground and the school yards into the picture. Purpose: show why the page does not stop when the player comes near one.

```mermaid
flowchart TB
  world[("<b>World files</b><br/>[Container]<br/>sports.bin and three yard files")]
  subgraph near["Game client [Container]"]
    ground["<b>Grounds</b><br/>[Component: sport/ground.ts]<br/>Loads within 750 m, shows within 600 m"]
    load["<b>Load a ground</b><br/>[Component: roads/load.ts]<br/>Starts a worker for one file and ends it"]
    worker["<b>Road worker</b><br/>[Component: roads/roadViewWorker.ts]<br/>Lays the shapes on the terrain, beside the page"]
    shaders["<b>Renderer</b><br/>[Component: Three.js]<br/>Builds the shaders and draws the scene"]
  end
  ground -->|"reads one file at a time from"| world
  ground -->|"asks for the shapes of a ground"| load
  load -->|"sends the file and the heights to"| worker
  worker -->|"sends the finished shapes back to"| load
  ground -->|"adds the shapes only when the shaders are built by"| shaders
  classDef component fill:#85bbf0,stroke:#5d82a8,color:#000
  classDef container fill:#23699f,stroke:#174a72,color:#fff
  class ground,load,worker,shaders component
  class world container
```

The rules and the check are in [B34a](#b34a-the-sports-ground-and-the-school-req-069), the times in [perf.md](perf.md#yards-without-a-stop).

**Components of vehicles, races and the edge.** Level 3; scope: the parts of the game client that give the player another vehicle, take it away, or move it. Purpose: show who changes the shared state, so that two of them never do it at once.

```mermaid
flowchart TB
  subgraph vehicles["Game client [Container]"]
    main["<b>Start</b><br/>[Component: main.ts]<br/>Hands the keys on and joins the parts"]
    person["<b>Player</b><br/>[Components: players/open.ts, players/onFoot.ts]<br/>Walking, getting in and out"]
    garage["<b>Tank garage</b><br/>[Component: city/garage/open.ts]<br/>Door, and the tank that rolls out once"]
    swap["<b>Vehicle menu</b><br/>[Component: car/change.ts]<br/>Another vehicle in place of this one"]
    called["<b>Called car</b><br/>[Components: game/carCall.ts, game/callRules.ts, game/call.ts]<br/>The car drives up by itself"]
    place["<b>Free place</b><br/>[Components: game/lateParking.ts, places.ts, parking.ts, freePlace.ts, keepOff.ts]<br/>The nearest room for a vehicle; no pond, no railway"]
    home["<b>Way home</b><br/>[Component: police/sendHome.ts]<br/>Back to the start, the vehicle to the pound"]
    take["<b>Taking cars</b><br/>[Component: game/takeCar.ts]<br/>F, the driver who gets out, the left cars"]
    borrow["<b>Bicycles to borrow</b><br/>[Components: game/borrowBike.ts, game/standingBikes.ts, street/bikes.ts, street/bikeWays.ts, street/cells.ts, street/bikeMesh.ts, modes/bikeGrounds.ts]<br/>Places, getting on and off"]
    race["<b>Races</b><br/>[Component: race/]<br/>Tracks, gates, clock, best times"]
    border["<b>Edge of the map</b><br/>[Component: border/]<br/>Red line, place to land, flight back"]
    quiz["<b>Question after a catch</b><br/>[Component: police/quizScene.ts]<br/>Window, pound, way to the start"]
    police["<b>Police</b><br/>[Component: police/scene.ts]<br/>Chase, catch, empty police cars"]
    people["<b>Traffic</b><br/>[Component: npc/]<br/>Cars on the lanes and their drivers"]
    parked["<b>Parked cars</b><br/>[Component: street/breakables.ts]<br/>What stands in the street and breaks"]
    driving["<b>Driving</b><br/>[Components: game/driving.ts, game/vehicles.ts, car/events.ts]<br/>The steps of the vehicle, what it meets, and their events"]
    play["<b>Shared state</b><br/>[Component: game/play.ts]<br/>Mode, vehicle, own vehicle, walker, race, flight back"]
  end
  main -->|"passes the keys to"| person
  main -->|"asks when E is pressed"| garage
  garage -->|"hands its tank over to"| take
  garage -->|"puts its walls, its door and the tank on its way into"| parked
  person -->|"asks first when F is pressed, and has it give a borrowed bicycle back"| take
  main -->|"passes the choice in the menu to"| swap
  person -->|"sets the mode and the walker in, and asks for the flight back"| play
  take -->|"takes a standing car from"| people
  take -->|"takes a parked car from"| parked
  take -->|"takes an empty car from, and reports a theft to"| police
  take -->|"sets the vehicle and the own vehicle in"| play
  take -->|"puts the left vehicles into the grid of"| parked
  take -->|"cancels"| called
  swap -->|"sets the vehicle in"| play
  swap -->|"puts the new vehicle in place through"| driving
  swap -->|"cancels, or calls after the pound"| called
  swap -->|"without room, asks for another place"| place
  called -->|"without a way to the player, asks for a place"| place
  place -->|"asks what is solid in the grid of"| parked
  place -->|"keeps the ground free before"| garage
  borrow -->|"asks for the ponds and the railway"| place
  borrow -->|"reads the places of the gates from"| race
  border -->|"asks for the ponds"| place
  swap -->|"moves the walker aside through"| person
  called -->|"moves the car in"| play
  driving -->|"asks for the steps of"| called
  driving -->|"puts the player beside a burnt car through"| person
  borrow -->|"gets on through, which parks the own vehicle"| take
  borrow -->|"after an error, gets the player off through"| person
  take -->|"gets the player in through"| person
  borrow -->|"puts its bicycles into the grid of"| parked
  police -->|"asks after a catch"| quiz
  police -->|"sets the mode and the walker through, around an arrest"| person
  police -->|"ends a picnic and turns the camera in"| play
  quiz -->|"after a wrong answer, calls"| home
  home -->|"puts the vehicle into the pound through"| driving
  home -->|"sets the mode and puts the walker at the start through"| person
  home -->|"ends the picnic and the parachute, and turns the camera in"| play
  race -->|"puts its desk into, and the car onto the start line"| play
  border -->|"puts the flights into, and moves the vehicle and the pogo stick in"| play
  border -->|"moves the flying figure through"| person
  main -->|"asks the race for E in"| play
  driving -->|"writes the car and its damage, asks for countdown and flight"| play
  classDef component fill:#85bbf0,stroke:#5d82a8,color:#000
  class main,person,garage,swap,called,place,home,take,borrow,race,border,quiz,police,people,parked,driving,play component
```

How each part works: [the called car and the free place](#b47-leaving-the-airplane-and-calling-the-car-req-071), [taking cars](#b63-taking-a-car-of-the-street-req-098), [bicycles](#b64-bicycles-to-borrow-req-101), [races](#b65-races-req-099), [the edge](#b66-the-edge-of-the-map-req-102), [the tank garage](#b69-the-tank-garage-req-105) and [the question](#the-question-after-a-catch-req-100). Races, bicycles, the edge, the garage and the question are [features](#b11a-architecture-c4): they load after the first picture, and without one of them the game goes on.

**Components of the race for two and of the keys.** Level 3; scope: the parts of the game client that make two players out of one, and those that turn a key into an action. Purpose: show what loads only with the race, and what the browser keeps.

```mermaid
flowchart TB
  people(["<b>Red and Blue</b><br/>[Persons]<br/>Two players at one keyboard"])
  local[("<b>Local storage</b><br/>[Browser]<br/>Own keys, ten best times")]
  session[("<b>Session storage</b><br/>[Browser]<br/>The wish for a race")]
  subgraph two["Game client [Container]"]
    options["<b>Options</b><br/>[Component: ui/optionsOverlay.ts]<br/>The buttons for the race and for the keys"]
    dialog["<b>Own keys</b><br/>[Component: ui/keysDialog.ts]<br/>Shows the keys and changes them"]
    store["<b>Keys of now</b><br/>[Components: input/keyStore.ts, keyTable.ts]<br/>Three sets: alone, red and blue"]
    goto["<b>Way to the race</b><br/>[Component: modes/goTo.ts]<br/>Loads the page anew"]
    entry["<b>Entry</b><br/>[Component: modes/twoPlayers.ts]<br/>In the start code; loads the race when it is wanted"]
    open["<b>City race</b><br/>[Component: modes/cityRace/open.ts]<br/>From the start screen to the results"]
    keys["<b>Keys of the race</b><br/>[Component: input/raceKeys.ts]<br/>Reads the keyboard before all others"]
    run["<b>Race in the game</b><br/>[Components: modes/cityRace/run.ts, race.ts]<br/>Countdown, gates, laps, clock, pause"]
    pages["<b>Pages and halves</b><br/>[Components: modes/cityRace/view/]<br/>Start screen, displays, results"]
    cast["<b>Cast</b><br/>[Component: modes/cityRace/view/cast.ts]<br/>Both cars, the second player, arches and arrows"]
    second["<b>Second player</b><br/>[Component: game/secondPlayer.ts]<br/>Figure, driving, view and frame slots"]
    law["<b>Second police case</b><br/>[Component: police/joinCase.ts]<br/>Police cars and officers of their own"]
    frame["<b>Frame</b><br/>[Component: game/frame.ts]<br/>Runs the slots for each player and view"]
  end
  people -->|"press keys, read by"| keys
  options -->|"opens"| dialog
  dialog -->|"changes the keys through"| store
  store -->|"reads and writes the keys in"| local
  options -->|"starts the race through"| goto
  goto -->|"leaves the wish in"| session
  entry -->|"takes the wish out of"| session
  entry -->|"loads"| open
  keys -->|"asks which action a key has"| store
  keys -->|"tells of each key"| open
  open -->|"shows"| pages
  open -->|"loads"| cast
  open -->|"passes the keys and the pause to"| run
  open -->|"keeps the best times in"| local
  open -->|"goes back or races again through"| goto
  open -->|"puts a step and a picture of the race into"| frame
  cast -->|"makes"| second
  cast -->|"joins"| law
  second -->|"says which slots run for the second player in"| frame
  classDef person fill:#08427b,stroke:#052e56,color:#fff
  classDef component fill:#85bbf0,stroke:#5d82a8,color:#000
  classDef store fill:#23699f,stroke:#174a72,color:#fff
  class people person
  class local,session store
  class options,dialog,store,goto,entry,open,keys,run,pages,cast,second,law,frame component
```

How they work: [the race for two](#b70-the-race-for-two-req-104) and [own keys](#b71-own-keys-req-106).

**Components of the night and the grass.** Level 3; scope: the parts of the game client that draw the night and the plants near the player. Purpose: show what loads late, and where the lamps get their places from.

```mermaid
flowchart TB
  stars[("<b>Stars</b><br/>[File: stars/stars.bin]<br/>Places and brightness")]
  world[("<b>World files</b><br/>[Container]<br/>Map of the land, aerial photo, sports ground, yards")]
  subgraph look["Game client [Container]"]
    main["<b>Start</b><br/>[Component: main.ts]<br/>Joins the parts"]
    time["<b>Time of day</b><br/>[Component: night/timeOfDay.ts]<br/>Day or night, as the options say"]
    night["<b>Night</b><br/>[Components: night/open.ts, dome.ts, starField.ts]<br/>Sky, moon, stars; loads when it is chosen"]
    lamps["<b>Lamps</b><br/>[Component: night/lamps.ts]<br/>Map of the light, cones and halos"]
    sources["<b>What has lamps</b><br/>[Components: street/, npc/, police/, car/]<br/>Street lamps, cars, blue lights"]
    picture["<b>Look</b><br/>[Component: look/install.ts]<br/>Sky, light and the picture of the streets"]
    meadow["<b>Grass and flowers</b><br/>[Component: meadow/]<br/>One draw call near the player, on high only"]
    worker["<b>Lawn worker</b><br/>[Component: meadow/lawnWorker.ts]<br/>Finds the lawns beside the page"]
  end
  main -->|"makes"| time
  time -->|"loads"| night
  night -->|"reads"| stars
  night -->|"makes"| lamps
  lamps -->|"ask for places and strength"| sources
  time -->|"puts the sky and the lamps in place of the day in"| picture
  picture -->|"switches on before its picture and off after it"| lamps
  main -->|"loads after the first picture"| meadow
  meadow -->|"reads the map of the land, the photo and the courts from"| world
  meadow -->|"gives the map and the photo to"| worker
  classDef component fill:#85bbf0,stroke:#5d82a8,color:#000
  classDef container fill:#23699f,stroke:#174a72,color:#fff
  class main,time,night,lamps,sources,picture,meadow,worker component
  class stars,world container
```

How they work: [day and night](#day-and-night-req-075) and [grass](#b62-grass-flowers-bark-and-crowns-req-079).

The diagrams are Mermaid flowcharts with the C4 level in the text above and the kind of each element in brackets. The C4 syntax of Mermaid put labels over the boxes on GitHub. After each change, look at them on GitHub: every label must be readable. Update them whenever the architecture changes.

- **World files** come from a run by hand, not from CI: a developer downloads the LDBV tiles, gets the OpenStreetMap extract with `tools/fetch_osm.py`, runs the [world build](../README.md#world-data) and commits the result.
- **The browser** keeps the options, the own keys, the vehicle, its colour and decal, the best results, the best times of the race for two with their names, the quality and the sound setting in its local storage. The session storage holds one word while the page changes to the race for two. No server stores anything about a player.

#### The interfaces (REQ-104)

**Purpose.** The game has a list of players. One player is a list with one entry. This section says what the parts of the game ask each other for ([design](split-screen-design.md#33-borders), [D-058](decisions.md#decisions)).

| Type | File | What it is |
|---|---|---|
| `Player` | [player.ts](../src/players/player.ts) | One person: `actions` (their keys), `play` (their state), `place()`, `seat()`, `held()`, `called()`, `placeWalker()`, `notes`, `gauges`. `id` is a name for a map or a file. Never compare it with a number. |
| `View` | [view.ts](../src/views/view.ts) | One rectangle of the canvas: `player` (whom it follows), `camera`, `rectangle` (shares of the canvas), `page` (the box of its display), `setFov()`, `shake()`, `steady()`. |
| `Rules` | [rules.ts](../src/modes/rules.ts) | What the mode of now allows: `repair`, `newCarAfterWreck`, `boostInVehicle` (the charge of the boost belongs to the vehicle and not to the player), `clearsCars`, `races`, `police`, `question`, `seats`, `actions`, and `chase` (how the camera behind a vehicle stands). `FREE_ROAM` allows everything. `game.mode.enter(rules)` changes the values of the one object `game.rules`, and `game.mode.paused` stops all steps while the pictures go on. |
| owner | [owner.ts](../src/players/owner.ts) | `ownerOf(players, vehicle)` gives the player whose vehicle it is, and `mayTake(players, vehicle, player)` says who may get in. A vehicle belongs to who sits in it. The one in `play.keeps` is theirs also when it stands empty. |

**How a feature asks.** Each example stands in a function that gets `game: Game`.

1. The nearest player. Ask in each step, because they move:

   ```ts
   const player = nearestPlayer(game.players, dog); // src/players/player.ts
   if (player.seat() === "tank") runAway();
   ```

2. Something for each player. `onPlayer` calls you for everybody of now, and for each one who joins later. A slot with the word `player` runs once for each player:

   ```ts
   game.onPlayer((player) => player.actions.give("honk", { press: () => honk(player) }));
   game.frame.give("step", "boost", { run: ({ steps }, player) => charge(player, steps) });
   ```

3. Something in a view. A slot with the word `view` runs once for each view, and `view.player` is whom it follows:

   ```ts
   game.frame.give("picture", "subtitles", { run: (now, view) => write(view.page, view.camera) });
   ```

4. A rule. Ask when you need it, and do not keep it, because the mode may change. Never ask which mode runs:

   ```ts
   if (!game.rules.repair) return;
   ```

5. The police and the keys. Both take the player as an argument. `of` gives the case of this player: their stars, chase, arrest and flash. It does not change when the police do something to another player:

   ```ts
   if (game.police.of(player).busy) return; // src/police/case.ts, PoliceCase
   const wish = moveInput(player); // src/game/input.ts
   ```

**The parts of one player.** [main.ts](../src/main.ts) makes each of them with a call, and a second player is a second call. The parts that a race does not need ask the rules, and their place takes [`NO_PASTIMES`](../src/players/noPastimes.ts):

| Call | File | What it makes |
|---|---|---|
| `createPerson` | [open.ts](../src/players/open.ts) | The `Player` with their walker: `walkerWorld`, `walkerFrame`, `pogoFrame` and `drawn()` |
| `openFigure` | [open.ts](../src/players/open.ts) | Their figure in the scene |
| `createSeats` | [open.ts](../src/players/open.ts) | The way into a vehicle and out of it, and the key F |
| `createOnFoot` | [onFoot.ts](../src/players/onFoot.ts) | Their steps on foot and in a house, and the view around them |
| `openPastimes` | [pastimes.ts](../src/players/pastimes.ts) | The cats, the picnic, the pogo stick and the airplane; `addToys` puts the models into the scene |
| `openDisplay`, `openControls`, `openMenus` | [page.ts](../src/ui/page.ts) | The mode, the health and the dial; the touch controls and the key help; the menus and the maps |

**One more player** ([secondPlayer.ts](../src/game/secondPlayer.ts), loads with the race). `createSecondPlayer(game.crew, options)` calls the functions of this table for them, and gives `{ person, figure, driving, seats, taking, view }`:

- **`game.crew`** is what [main.ts](../src/main.ts) hands over: what the players share, and the first player with their driving.
- **`seatFirst(game.crew, made)`** puts the first player into a vehicle of [ownModels.ts](../src/car/ownModels.ts).
- **`game.frame.own(player, { step, picture })`** says what runs for this player in the slots of a player or a view. A function is work of their own, `true` is the work of the game, and a text says why they do without this part. Every slot needs an answer, or the type check fails: so no part can be forgotten for the second player. Call it before `players.join`.
- **The others are solid.** `crew.bodies.others` gives each player the vehicles and figures of the others ([others.ts](../src/game/others.ts)).
- **Sound.** They have an engine, tyres, crashes and steps of their own: their parts get `audio.of(person)` ([the sound of two players](#two-players-one-pair-of-speakers-req-104)).
- **The police** know them by a case of their own, which `joinPolice` makes ([a case for each player](#a-case-for-each-player-req-104)).

**The race for two** has [a section of its own](#b70-the-race-for-two-req-104). Its files that touch the players and the city are in `src/modes/cityRace/`:

| File | What it does |
|---|---|
| [open.ts](../src/modes/cityRace/open.ts) | The way from the start screen to the results |
| [run.ts](../src/modes/cityRace/run.ts) | The race in each step: keys, holds, pause, free start, and what each half shows. Without a picture |
| [view/cast.ts](../src/modes/cityRace/view/cast.ts) | Both cars, both players and the arches in the city. It is the one late part that draws: several of them would make the start code larger |
| [view/halves.ts](../src/modes/cityRace/view/halves.ts) | The display of each half on the page |
| [roadside.ts](../src/modes/cityRace/roadside.ts) | Where the car goes of who is done |

"Race again" and the way back load the page anew ([goTo.ts](../src/modes/goTo.ts)), so each race has a new city. The keys of both come from [raceKeys.ts](../src/input/raceKeys.ts), which stands before every other reader of keys while the race is there.

**The words of a slot** in [frame.ts](../src/game/frame.ts). The lists write `...CITY`, `...PLAYER` or `...VIEW` for the scope, which keeps the start code small:

| Word | The slot runs | Its work gets |
|---|---|---|
| `scope: "city"` | once | `(now: Moment)` |
| `scope: "player"` | once for each player | `(now: PlayerMoment, player)` |
| `scope: "view"` | once for each view | `(now: PlayerMoment, view)` |
| `block: true` | in a view: neighbours with this word run together for one view, then for the next one, because they fill the same buffers | `(now: PlayerMoment, view)` |
| `once: true` | once for each picture: in `BEGIN` before the first step, in `STEP_ORDER` after the last one | all steps and seconds of the picture |

- **A step slot without `once` runs in each step.** `now.steps` is 1 then, and `now.seconds` is its share. A picture without a step has one pass all the same, with `now.steps` 0. So write `for (let i = 0; i < steps; i++)`, and it is right in both kinds of slot.
- **`now.view` and `now.indoors`** are those of the player for whom the slot runs. A slot of the city does not have them: one player drives while another one is in a house. `where: "outside"` on such a slot means that one player at least is outside, and `where: "house"` that all are inside.
- **To change the order or the scope,** edit the list. The type check then shows each work that does not fit.
- **The cats** still get the seconds of a whole picture, after its last step.

**The traffic and the people for two players** ([step.ts](../src/city/step.ts), [index.ts](../src/npc/index.ts)). They live once for the whole city:

- **`step(seconds, view, cameras)`** moves them by one fixed step. `view.players` lists each player with `who`, their place, and their walker or vehicle. The cameras say where nobody may appear or go.
- **`show({ camera, seconds, share })`** draws them for one camera between the last two steps: `share` 0 is the step before, 1 the last one. All views share the same meshes. So call `show` for a view right before you render this view.
- **The limits** are those of one city ([share.ts](../src/npc/share.ts)). Two players share them by halves when they are more than 360 m apart. A car or a person goes only when they are far from every player and no camera sees them, so the numbers change one by one.
- **Who did it** is the last argument of `collideCar`, `landOn`, `rob` and `letGo`. The event `traffic-crash` and `harm` name it as `who`. `rob` gives `false` when another player gets this driver out already.

**The sound of two players** ([facade.ts](../src/audio/facade.ts), [ears.ts](../src/audio/ears.ts)). There is one sound for the whole page:

- **`audio.of(player)`** gives all sounds of this player: engine, tyres, wind, squeal, scrape, tracks, propeller, horn, siren, steps and crashes. A call without `of`, such as `audio.update()`, is that of the first player. So give the parts of a second player `audio.of(player)` as their `game.audio`, and they need no other change.
- **`setMode("walk")`** ends the engine of a player. Call it when they leave.
- **`audio.crash(kind, gain, true, who)`** is the crash of a car that this player hit. `flush()` plays one hit for each player and step.
- **`ears.distance(x, z)`** in [main.ts](../src/main.ts) is the way to the nearer player, and `ears.all()` gives the ears of all. A source of the city asks there, and never one player.

**How a second view comes.** [list.ts](../src/views/list.ts) keeps the views:

1. Call `views.join({ player, page })`. The canvas is cut across, and each view gets its part. The call returns the `View`.
2. Call `views.leave(view)` at the end. The first view has the whole canvas again. It never leaves, because its camera is that of the game.

**What a part does for two views:**

- **Lens.** Ask for the field of view of the whole canvas with `view.setFov(fov)`. A half shows as much to the side as the whole canvas, and less above and below.
- **Drawing.** `createPort` in [port.ts](../src/views/port.ts) draws into the part of a view. With one view it sets nothing.
- **Shadows.** The lights are there once, so the number of shader programs stays the same. Each view has its own shadow maps: call `use(index)` of [shadows.ts](../src/shadows.ts) before `follow` and before the picture.
- **Detail.** Tiles, trees, houses and streets are there once. They take the places of the `others` and go by the nearest eye ([eyes.ts](../src/look/eyes.ts)).
- **A choice that is kept.** A part that remembers what it drew last keeps a memory for each view, or makes one choice for all views. The rule and examples are at the top of [view.ts](../src/views/view.ts). The street has a memory for each view ([packing.ts](../src/street/packing.ts)), and the signs have one choice for all.
- **Light at night.** The lamps near each eye shine in its view. The vehicle of the other player gets the light of a car in the traffic ([lamps.ts](../src/night/lamps.ts)).
- **Shake.** `effects.bump(strength, whom)` shakes only the view of the player `whom`. `effects.explode(origin, groundAt, whom)` shakes that view in full, and each other one less the farther its camera is away: from 40 m on not at all. Without `whom` both shake every view. Only the number of a player counts, so `{ id }` is enough ([shake.ts](../src/fx/shake.ts)). For a vehicle in which nobody sits, give `emptyOf(player)` as `whom`: a blast then counts by distance for everybody, and a bump for nobody. [events.ts](../src/car/events.ts) does so when there is more than one player.
- **Smoke and fire.** `picture.drawEffects(players)` runs once for each picture and gives `effects.update(seconds, ...sources)` one source for the vehicle of each player ([picture.ts](../src/views/picture.ts)). With two players the vehicles that they have left smoke and burn on too, up to 300 m from a camera. Both views show the same particles.
- **Red flash.** Each view has a flash of its own over its part of the canvas: that of its player ([open.ts](../src/views/open.ts)).
- **Points that count pixels.** Ask for the height of the view with `renderer.getCurrentViewport`, not for that of the canvas ([steam.ts](../src/npc/steam.ts)). Else they are twice as large in a half.
- **What is off.** With two views there is no grass and no dark contact shade under things. The shadows of the sun stay.
- **To look at it.** The browser tests show a second view with `capture.second(look)` and close it with `capture.second()` ([two_views.spec.ts](../tests/e2e/scenes/two_views.spec.ts)).

**Where the members of `Game` went:**

| Before | Now |
|---|---|
| `game.play`, `actions`, `seat()`, `held()`, `called()`, `placeWalker()`, `notes`, `gauges` | the same name on a `Player` |
| `game.player()` | `player.place()` |
| `game.camera` | `view.camera` of a `View` |
| `game.ear()` | `game.ear(from)`: where the player nearest to the place `from` hears |
| `frame.now.view`, `frame.now.indoors` | `currentMode(player.play.mode)`, `player.place().state === "inside"` |

`game.view` keeps its name and is something else: it adds values to `window.__game` for the browser tests. `game.views` are the pictures.

**A part that knows one player still** calls `soloPlayer(game)` or `soloView(game)`. They give the first of the list. [The border test](../tests/unit/moduleBorders.test.ts) lists these files. When you make a part ready for two players, take the call away and its file out of the list. Do not add a file.

**The vehicles of the players.** Each step has two slots, one after the other:

1. `car`, once for each player: [driving.ts](../src/game/driving.ts) moves the vehicle of this player, and nothing else.
2. `vehicles`, once for the city: [vehicles.ts](../src/game/vehicles.ts) steps the flying pieces and sparks. Then each vehicle meets the traffic and the police, and the vehicles meet each other. Then come fences, trees and shoved cars, the tracks and the police. At the end each vehicle is drawn where it is.

To add the vehicle of a second player:

1. Load [ownModels.ts](../src/car/ownModels.ts) and [contact.ts](../src/car/contact.ts) with `import()`, so that the start code does not grow.
2. Make the vehicle. The answer has the `vehicle`, `session` and `keeps` for `createPlay`:

   ```ts
   const models = createOwnModels({ group: garage.group, compile, heightAt });
   const own = await models.make(player.id, "hatchback", "blue", { x, z, heading });
   ```

3. Give the player a driving with a number of their own, and let it join:

   ```ts
   vehicles.join(createDriving(hostOfPlayer, { ...options, id: player.id }));
   vehicles.meet(createContacts({ grid: () => breakables.grid, contains }));
   ```

**The contact of two vehicles of players** ([contact.ts](../src/car/contact.ts), [test](../tests/unit/car/contact.test.ts)). Both are solved at once from the same state, so the order of the players changes nothing.

- **Shape.** The same test of two boxes as with other cars. The lighter vehicle gives way more, and never into a wall.
- **Push.** The speed goes from one to the other by their masses, also to a vehicle that stands. The tank pushes a car away and hardly slows down.
- **Damage.** From 5 km/h on, as in a crash with the traffic: once for each hit, and again after 1 s without contact. The lighter vehicle takes more.
- **No contact** for a vehicle that flies over the other one, or that the edge of the map throws back. A wreck can be pushed, and nothing hurts it. A bicycle moves no car.

**What keeps the borders:**

- **Folders.** [borders.ts](../tests/unit/borders.ts) says which folder must not import which other one. ESLint shows it in the editor, and the border test checks it.
- **Keys.** The names of the keys stand only in [keys.ts](../src/input/keys.ts), and only `src/input` reads `event.code` and `event.key`. The same file lists who still breaks this rule. The lists only get shorter.
- **main.ts** gets no longer. Each task that takes something out lowers the number in the border test, down to 600.
- **The start code** has [a limit of its own](perf.md#check-a-performance-budget). Load what belongs to the race with `import()`.

**Tests with players.** `gameOfOne({ … })` in [players.ts](../tests/unit/game/players.ts) makes the game of one player from one object, and `fakePlayer(id, { … })` makes one more player.

### B12. Development loop (adapted from Kudowa)

- **Markdown as project memory:** `docs/` holds decisions ([decisions.md](decisions.md)), landmark briefs with reference photo links, and a backlog.
- **Walk, notice, fix:** every bug or wish is tied to a place, so it can be reproduced and screenshotted. `?view=x,y,z,tx,ty,tz` sets a fixed camera; with `?teleport` a test can put the walker or the car anywhere.
- **Automated playtests:** Playwright scripts teleport through the landmark list, drive a scripted route with the car, and check FPS, console errors, "stuck" detection and screenshots. They run locally and in CI.
- **Profiling:** `?profile` records the time of each part of a frame ([perf.md](perf.md#run-the-scene-benchmark)); the FPS box shows the frame rate ([B50](#b50-text-size-and-the-frame-rate-box-req-072)).

### B13. Performance targets

See [B18](#b18-performance-devices-and-look-research-2026-12-14) for frame rates, draw calls, shadows and quality settings.

Decode with `createImageBitmap`. Upload at most one texture per frame. Run `compileAsync` before the first frame.

### B14. Roadmap

This is the plan of phase 1. What is done and what is next is in [plan.md](plan.md).

| Phase | Scope | Exit criteria |
|---|---|---|
| **1. Investigation** (done) | [research.md](research.md), tech.md, OSM inventory | docs reviewed and accepted |
| 2. First prototype | **1 km radius around the Turnerschule** (V-07): terrain, ortho ground, LoD2 buildings, trees, walking mode and one car (V-08), Pages deploy via Actions | playable link on GitHub Pages, `localPipeline.sh` and CI green |
| 3. Companions + area | both cats, then the whole area incl. Truderinger Wald with streaming/LOD | 60 fps target met, playtest script passes |
| 4. Polish | landmarks (Blender), facades, audio, minimap, places panel, day time and seasons, sources page | local "recognisability" check against photos |
| 5. Life | more cars (vehicle specs), AI traffic, parked cars, S-Bahn trains from GTFS (S4/S6), pedestrians | |

### B15. Feasibility of the first prototype: walking mode + one car on the Turnerschule slice

**Verdict: feasible with the simplest setup.** Evidence: [research.md §14](research.md#14-focus-slice-turnerschule-1-km-radius-measured) (measured data) and the asset research below.

| Question | Answer | Evidence |
|---|---|---|
| Is there building geometry with roofs? | Yes: 7,343 LoD2 buildings with roof surfaces, about 0.3 M triangles estimated | [research.md §14.2](research.md#142-buildings-ldbv-lod2) |
| Is the terrain hard? | No: 532–541 m within the slice, slope p95 7.5° | §14.3 |
| Does a forest exist in the data? | Yes: 12,062 trees with heights; 122 trees/ha in the forest lobe | §14.5 |
| Does the ground look real? | Yes: DOP40 at 0.4 m, 5.9 MB WebP for 2 × 2 km | §14.4 |
| Drivable network? | Yes: 30.7 km residential, 3.9 km tertiary, 3.8 km primary, 14.4 km service | §14.6 |
| Will it fit GitHub Pages? | Yes: estimated under 15 MB for the slice against the 1 GB limit | [research.md §14.7](research.md#147-verdict-for-the-data-side), [B11](#b11-hosting-and-cicd-github) |
| Do we need streaming / LOD? | **No, not for 1 km.** Everything fits in memory; merge per material. | triangle and size estimates |
| Do we need a physics engine? | **No.** Kinematic controllers suffice, as in Kudowa: a capsule versus 2D footprints for walking, a bicycle model versus 2D footprints for the car. Rapier (Apache-2.0) is the fallback if we later want real suspension or crashes. | A2, asset research |
| Are free assets available? | Yes, all CC0 (table below) | asset research, 2026-12-14 |

**Simplest setup** (proposal; to be approved before implementation):

1. **Pipeline (Python 3.14):** produce, for the slice:
   - one buildings GLB, triangulated LoD2 with walls and roofs as two materials, roof colour sampled from DOP40;
   - one ground mesh with a tiled DOP40 KTX2 drape (0.4 m for desktop);
   - one tree file in our own compact binary format;
   - one collision file (building footprints and tree trunks);
   - one roads JSON (for spawn points and the minimap only; the roads are already visible in the orthophoto).
2. **Runtime (TypeScript + Three.js r188, built by Vite):** one scene, sky, sun with shadows, fog, and `InstancedMesh` trees (two species: conifer and broadleaf).
3. **Walking mode:**
   - third-person camera, WASD and mouse;
   - capsule (radius 0.3 m) pushed out of building footprints;
   - height from the DGM grid;
   - character: Kenney Mini Characters or Quaternius base character with an idle/walk/run clip cross-fade.
4. **One car:**
   - Kenney Car Kit sedan, which has separate `wheel-*` nodes;
   - our own bicycle model (`maxSpeed`, `engineAccel`, `maxSteerAngle`, grip and `brakeDecel`, tuned by playtesting);
   - oriented box against building footprints;
   - chase camera;
   - press **F** near the car to enter or leave it.
5. **Sounds:** engine, car door and footsteps, made in the browser ([B20](#b20-sound-procedural-web-audio-2026-12-15)). No sound files; the recorded police siren came later ([B39](#b39-police-chase-req-051)), and the recorded engine and gear lever after it ([B20](#b20-sound-procedural-web-audio-2026-12-15)).
6. **Cats:** not in the first prototype (vision V-06 comes next). The asset exists: the Vuena low-poly cat, CC0, with 12 clips including walk, run and sit. It can be tinted ginger or white and scaled chubby or slim.

**Minimal asset set** (CC0, except EZ-Tree, which is MIT; licences verified on the source pages on 2026-12-14):

| Role | Asset | Source |
|---|---|---|
| Player | Kenney Mini Characters (or Quaternius Universal Base Characters + Universal Animation Library) | [Kenney](https://kenney.nl/) / [Quaternius](https://quaternius.com/) |
| Car | Kenney Car Kit (`sedan`), separate wheel nodes | [Kenney Car Kit](https://kenney.nl/assets/car-kit) |
| Cats (next) | Vuena low-poly cat (GitHub copy is CC0; the Sketchfab copy is CC BY) | [Vuena animal models](https://github.com/Vuena/free-low-poly-animals-cc0) |
| Trees | Kenney Nature Kit pine and deciduous; EZ-Tree (MIT) as an upgrade | [Kenney](https://kenney.nl/) / [EZ-Tree](https://github.com/dgreenheck/ez-tree) |
| Textures | Poly Haven `asphalt_02`, `brick_pavement_02`, `plastered_wall_02`, `clay_roof_tiles`, `forest_floor` | [Poly Haven](https://polyhaven.com/) (CC0) |
| Sounds | None needed at first: made with the Web Audio API ([B20](#b20-sound-procedural-web-audio-2026-12-15)). Fallback: Kenney Impact Sounds (footsteps); freesound 349171 (engine idle), 208695 (car door), 723913 (forest birds) | [Kenney](https://kenney.nl/) / [Freesound](https://freesound.org/) (CC0) |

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

### B17. Decisions before phase 2

**Open questions**

1. Final play-area bounds. Include Riemer Park and Riemer See? See [research.md §13](research.md#13-open-questions).
2. Car style. Use a generic hatchback or a local taxi design?
3. Cat companions. Should the cats ride in the car's back seat?
4. Languages. Start with German and English?

*Answered since:* the area is a circle of 1 km around each of three schools ([REQ-049](requirements.md#requirements), [REQ-069](requirements.md#requirements)), the first car is a red hatchback, the cats show only while the player walks ([src/cats/index.ts](../src/cats/index.ts)), and the game has English, Croatian, Chinese and German ([REQ-084](requirements.md#requirements)).

**Decided**

1. D-001. Use TypeScript, Three.js and Vite. Test with Vitest and Playwright. See [B19](#b19-runtime-technology-decision-d-001-w-12).
2. [D-002](decisions.md). The full history moved to [trudering-open-world](https://github.com/marcelpetrick/trudering-open-world). Use its [GitHub Pages URL](https://marcelpetrick.github.io/trudering-open-world/).
3. [D-003](decisions.md#d-003-motorbike-left-out-for-now). Start with walking and one simple car. Defer the motorbike.
4. [D-004](decisions.md). Use colour-graded orthophotos and stylised buildings. See [B18](#b18-performance-devices-and-look-research-2026-12-14).

### B18. Performance, devices and look (research 2026-12-14)

The MVP targets desktop browsers. All phone budgets, settings and tests below are post-MVP targets. “Est.” marks engineering estimates.

**Reference devices**

| Tier | Device class | Target |
|---|---|---|
| Desktop high | This development laptop (Dell Precision 5570): Intel i9-12900H, 32 GB RAM, **NVIDIA RTX A2000 8 GB Laptop GPU** | 60+ fps at 1080p/1440p with every desktop effect |
| Desktop floor | The same laptop's **Intel Iris Xe iGPU** | 60 fps at 1080p on the desktop tier without post-processing |

**Graphics API**

- Ship **WebGL2 via Three.js `WebGLRenderer`** first.
- WebGPU is now in Chrome Android 121+ (Android 12+, Qualcomm/Arm GPUs) and in Safari 26 on iOS and macOS; on Firefox only Windows and Apple-silicon macOS ([Chrome](https://developer.chrome.com/blog/new-in-webgpu-121), [WebKit](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/), [status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status)).
- Three.js' `WebGPURenderer` still has an open CPU-overhead problem with many draw calls ([three.js #30560](https://github.com/mrdoob/three.js/issues/30560)).
- So WebGPU stays an opt-in experiment behind a URL flag until our own benchmark shows a gain.

**Budgets** (est., from [MDN WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) and the device surveys at [web3dsurvey](https://web3dsurvey.com))

| | Phone (post-MVP) | Desktop |
|---|---|---|
| Draw calls | ≤ 150 | ≤ 500 |
| Visible triangles | ≤ 0.5 M | a few M |
| Texture memory | ≤ 150 MB | — |
| Whole tab | ≤ 300 MB | — |
| Pixel ratio | ≤ 1.5 | ≤ 2 |
| Texture tiles | ≤ 2048² | — |

**Biggest wins for our scene, in order**

1. **Merge buildings per 250 m cell:** about 50 draws (est.) for 7,343 buildings.
2. **Trees** (built, [REQ-024](requirements.md#requirements)): one instanced mesh per active variant and level, and one mesh of flat pictures for all far trees, drawn in squares ([B46](#b46-work-only-for-what-changes-req-073)). Every 2 m of camera travel, sort plants by distance. Upload the changed span of each instance buffer. The browser tests allow at most 206 draw calls and 1,689,036 triangles in the start view ([budget.ts](../tests/e2e/helpers/budget.ts)).
3. **Fog and far plane:** 250–500 m on phones, 1.2–1.5 km on desktop.
4. **Cheap materials on phones:** Lambert or vertex colour, plus **baked AO** in vertex colours.
5. **Shadows** (built, [D-012](decisions.md) and [D-035](decisions.md#d-035-the-light-of-a-summer-day), code in [shadows.ts](../src/shadows.ts)): maps around the player or the car.

   | Map | What is in it | Low | High | Drawn again |
   |---|---|---|---|---|
   | near | buildings and trees; on high also fences and hedges | 200 × 200 m, 1024² | 80 × 80 m, 2048² (4 cm for each pixel) | low: after 12 m; high: after 10 m |
   | far | buildings and trees | none | 320 × 320 m, 2048² (16 cm for each pixel) | after 24 m, and one picture after the near one at the start and when a tree lies on the ground. Both in one picture only after a jump or a change of the light |
   | movers | the car, the walker and the cats; on high also the traffic, the parked and the police cars and the people | 200 × 200 m, 1024² | 80 × 80 m, 2048²; wider while the airplane is high | in every picture |

   - The far map ends where the trees stop casting shadows (160 m, [lod.ts](../src/trees/lod.ts)).
   - The cached maps hold shadow-only copies: building triangles per 200 m cell and each tree at its simplest mesh. A redraw has about 116,000 triangles ([numbers](perf.md#light-of-a-summer-day-req-079)).
   - Only the body, windows and tyres of the car and the legs, arms, torso and head of the walker cast shadows: at most 12 draw calls.
   - **More casters on high** ([sunCasters.ts](../src/look/sunCasters.ts)). The camera never sees them; they are on layers that only one map draws. A car is a closed form of 44 triangles in the size of its type. It reads the buffers of the mesh that it stands for, so nothing is uploaded twice. A car that was hit has a mesh of its own, in the traffic, among the parked cars and in the police. All of them (at most 16) share one stand-in and one draw call. It takes the place, the turn and the height that is left of each car in every picture, so the shadow flies, rolls and gets flat with the car. A mesh that casts its own shadow, as that of the player's vehicle, gets no stand-in. The people use their own mesh and its depth shader, so their legs move in the shadow too. Only those within 60 m of the camera are drawn, from a short list of their own. Fences and hedges within 85 m are one draw call, and only when the near map is drawn again; the shader cuts the gaps of a picket fence. A stand-in is freed together with its mesh, for example when the people start again after an error (REQ-080).
   - **What breaks loses its shadow with the next picture** ([breakScene.ts](../src/street/breakScene.ts), `renew` in [shadows.ts](../src/shadows.ts)). A torn fence or hedge and the leaf of a gate ask for the near map of high only; the other maps have none of them. While a tree falls, high draws the map round the player again after each turn of 6°, about 17 times in 2.5 s; low waits until the tree lies. All cached maps follow when it lies. Many requests between two pictures are one: each map is drawn at most once in a picture, also when 20 pieces break in a second.
   - **Still edges on high.** The middle of a cached map moves in whole pixels of that map (`onPixels`), so the edge of a standing shadow does not jump when the map is drawn again. The far map is read at four fixed places in place of one, so its steps become a soft edge. Beyond its rim nothing is read. The map of what moves fades at its rim too, so it does not cut the shadow of a car.
   - Each of these parts has one switch in [extras.ts](../src/look/extras.ts) ([cost and gain](perf.md#the-time-that-the-light-may-take-req-079)).
   - Lights without brightness hold the maps after the first one. A patch of the three.js light shader works out the sun once and reads its maps in `sunlit()`. It reads none on a side that the sun does not reach. A unit test fails when a three.js update changes the patched lines.
   - Later options for phones: shadows baked into the ground, and blob shadows for movers.
6. **MSAA, not post-processing, on phones:** tile-based GPUs resolve MSAA cheaply; full-screen passes cost bandwidth. Use `alphaTest` and `alphaToCoverage` for foliage.
7. **Textures as KTX2** (ETC1S for colour, UASTC for normals). At 0.5 m, a 2 × 2 km orthophoto has 4000² pixels. A single 4096² texture with mipmaps would use about **89 MB** as decoded RGBA8 or **11 MB** with ETC1S transcoded to a 4-bit-per-pixel GPU format (est., decimal MB). Geometry as **Meshopt** glTF via `gltf-transform` (MIT).
8. **Adaptive resolution:** step the pixel ratio down when the 2 s average frame time is over budget.

**GitHub Pages response headers**

On 2026-12-14, the project’s GitHub Pages homepage returned `Content-Encoding: gzip` and `Cache-Control: max-age=600` when asked for Brotli or gzip. Repeat the check with:

```sh
curl -fsSI -H 'Accept-Encoding: br, gzip' https://marcelpetrick.github.io/trudering-open-world/
```

Use a service worker (Workbox, MIT) with cache-first for versioned world files. *Today* there is none: the hash in the address keeps the files of two releases apart ([B11](#b11-hosting-and-cicd-github)).

#### Touch controls

[REQ-015](requirements.md#requirements) and [D-008](decisions.md#decisions) use our own Pointer Events module, with no new dependency. nipplejs 1.0.4 (MIT) stays the fallback for the stick only.

| File | Job |
|---|---|
| [src/touch/core.ts](../src/touch/core.ts) | Pure rules: stick clamp, dead zone and curve, run past 90 %, look delta, pinch zoom, stick origin, layout, landscape hint, pointer ownership, the keys of a focused control. Unit-tested in [core.test.ts](../tests/unit/touch/core.test.ts). |
| [src/touch/dom.ts](../src/touch/dom.ts) | The overlay: listens to touch pointers on the page, draws the stick and buttons, and calls the game's sink. |
| [src/touch/touch.css](../src/touch/touch.css) | The look: semi-transparent, rounded, blurred buttons; 48 CSS px or more; safe-area margins. |
| [src/game/input.ts](../src/game/input.ts) | Adds the stick and the held buttons to the key input: walk, steer, gas, brake, handbrake, fly up and down. |
| [src/main.ts](../src/main.ts) | Mounts the overlay on `document.body` and turns look and pinch into the walk orbit or the view of the airplane. |

How the controls behave:

- **Who sees them.** A device with a coarse pointer (touch screen) shows the controls. The last input wins: a mouse click or a game key hides them, a touch shows them again. A tapped button keeps the focus and only the keys that work it: Space and Enter on a button, Space on a box, the arrow keys on a slider. All other game keys reach the game. On a desktop with a mouse nothing changes.
- **Stick.** A touch on the left 45 % of the screen places a floating stick (radius 56 CSS px). The stick centre is moved into a zone below the HUD text, inside the safe area and left of the buttons. Walking is analog: the walker speed scales with the stick length. Past 90 % of the radius the player runs. In the car the stick steers only (left and right, linear).
- **Look and zoom.** A drag on the right side turns the camera with the same signs and rate as the mouse (0.005 rad per CSS px). A second finger turns the drag into a pinch; the camera distance scales with the finger distance.
- **Buttons.** Walk: Car (gets in within 4 m, as F), Fly, Picnic and Pogo. Call car, Door and Feed show only when they do something: Door takes the place of Picnic, Feed that of Pogo. Pogo stick: Jump, Walk, Fly and Horn. In a house: Door. Car: Fix (hold to repair), Horn, Boost, Exit, Handbrake, Brake and Gas; Paint at a workshop and Fire in the tank share one place. Fly: Walk, Horn, Drop, a button for water or paint, ▲ and ▼. The Brake pedal brakes while rolling and reverses at a standstill, as S does.
- **Top row.** Help (?), an Errand button while there is one (the Race button at a race takes its place), settings behind ⚙ (look sensitivity, button opacity, sound, vibration, Vehicles and Game options) and Fullscreen where the browser supports it. In fullscreen, Android locks the screen to landscape; other browsers ignore the request.
- **Sound box.** Phones have no U key, so the settings have a Sound box. It is checked while the sound is on and shows the same state as U: U updates the box, and the box updates the label in the HUD ("Muted (U)" or "Sound on (U)", for screen readers on a touch screen) and the stored choice. The tap on the box also starts the audio. `createMuteViews` in [soundLabel.ts](../src/ui/soundLabel.ts) keeps the label and the box in sync. Sound and Vibration share one row, so the panel stays short in landscape. The open panel lies over the buttons and the landscape hint.
- **Layout.** On every resize, rotation or HUD size change, the overlay measures the HUD and the safe area and places the top row below any HUD box above it. The sign with the street name never runs under the map, and no word of a name breaks from a width of 320 px on. On a small screen held sideways its letters get smaller with the room beside the round buttons, down to 0.6rem. Up to a width of 32.5rem a small map stands below the name, and up to 25rem the name stands below the round buttons. In touch mode the key help is hidden, and the credit is a strip at the foot of the screen. `layoutTouch` lifts the stick and the buttons above it (`foot` and `lift` in [core.ts](../src/touch/core.ts), `--touch-lift` in the style). No button reaches into the middle third of the screen ([B57](#b57-the-calm-display-req-079)): on a phone held sideways (landscape, at most 480 CSS px high) and on an upright one of at most 752 CSS px, Fix stands left of Exit, so the car buttons need two rows; small phones held sideways have narrower columns, and upright ones of at most 656 CSS px have lower buttons. On longer upright phones and on tablets Fix spans a row of its own above Exit and Handbrake. The canvas is fixed to the viewport and is resized in the first frame after the viewport changes, even if the browser sends no resize event.
- **Page.** `viewport-fit=cover`, `touch-action: none` and `overflow: hidden` stop page scroll, pull-to-refresh and double-tap zoom. On an iPhone held upright, a short hint suggests landscape; it lets touches through and hides 8 s after the first touch.
- **Install.** [manifest.webmanifest](../web/public/manifest.webmanifest) opens the game fullscreen in landscape when it is added to the home screen.

How it is checked:

- **Unit:** [touch core](../tests/unit/touch/core.test.ts), [touch input mapping](../tests/unit/input.test.ts), [analog walk speed](../tests/unit/walker.test.ts), [touch look on the orbit](../tests/unit/orbitCamera.test.ts).
- **End-to-end:** [touch.spec.ts](../tests/e2e/touch.spec.ts) runs in four Playwright projects with touch emulation in Chromium: iPhone 14, iPhone 14 landscape, Pixel 7 and iPad Pro 11. It walks with the stick, looks, pinches, gets in with the Car button, drives with Gas and the stick, flies up, and rotates the device. It turns the sound on and off with the Sound box and with U and checks the muted flag, the HUD label and the box. It presses game keys after a tap on a button, and it moves a held thumb behind an open dialog. In walk, pogo, fly and car mode, with the map open and closed, it checks that no button covers another button or a HUD box and that each button is at least 48 px: at the size of the device and at 750 × 340, 667 × 375, 640 × 360, 360 × 640, 375 × 553, 360 × 553 and 320 × 568. At 320, 340, 360, 390 and 430 px width, in the car with the map open, it writes each vehicle at 200 km/h and long street names into the HUD and checks that the HUD box stays on the screen and each text stays left of the map. [touch_desktop.spec.ts](../tests/e2e/touch_desktop.spec.ts) checks that a desktop shows no controls and keeps mouse and keys.
- **Screenshots:** run the touch tests with `TOUCH_SCREENSHOTS=<folder>` to save `touch-portrait.png` and `touch-landscape.png`. [How to play](playing.md) shows [touch-landscape.png](img/touch-landscape.png).
- **Coverage:** [vitest.config.ts](../vitest.config.ts) excludes `src/touch/dom.ts` from the unit coverage gate, as it needs a page (pointer capture, layout, media queries). The end-to-end touch tests run it on every pipeline run. Merging its browser coverage into the gate needs a coverage converter, which is not a project dependency yet.

Run these checks by hand in Safari on a real iPhone or iPad. Emulation cannot show the browser chrome, the hardware feedback or the native zoom.

| Check | What to see |
|---|---|
| Rotate, and switch the Safari address bar between large and small. | The controls follow the viewport and stay clear of the notch and the home bar. Portrait stays playable. |
| Press a button with vibration on. | No vibration on iOS. The button still works. |
| Double-tap and pinch the game surface. | The page stays at the same zoom; the pinch zooms the game camera. |
| Add the game to the home screen and open it. | It opens without the browser bars. |

#### Help and About overlays

[REQ-048](requirements.md#requirements) and [REQ-053](requirements.md#requirements) (assumption A-47) give the game two dialogs. Each is an HTML `<dialog>` opened with `showModal()`, so it traps focus, closes on Esc and gives the focus back.

| File | Job |
|---|---|
| [src/ui/help.ts](../src/ui/help.ts) | Help: a two-sentence note on what the project is, the About, Options, Vehicles, What's new and "Sources and licences" buttons, then the keys, touch, police chase and settings tables from [src/ui/controls.ts](../src/ui/controls.ts). |
| [src/ui/aboutOverlay.ts](../src/ui/aboutOverlay.ts) | About: the maker, mail, project link, version and licence from [src/ui/about.ts](../src/ui/about.ts), the runtime libraries and the build tools. |
| [src/ui/menus.ts](../src/ui/menus.ts) | Loads every dialog after the start, opens one at a time, and routes H (Help), I (About), O (options), L (What's new), G (vehicles) and M (big map). |
| [src/main.ts](../src/main.ts) | Routes C (paint shop) and the touch "?" button to it. |

How they behave:

- **Open.** H or the touch "?" button opens Help. I or the About button in Help opens About. Touch screens reach About only through that button.
- **One at a time.** While Help is open, I or the About button closes Help and opens About. While About is open, H does nothing. The Options overlay follows the same rules with O ([B38](#b38-options-menu-req-052)), and the [vehicle menu](#red-car-buggy-and-tank-req-056-and-req-058) with G and the [big map](#b44-big-map-and-route-req-063) with M.
- **Close.** Esc, the Close button or the key that opened it closes the dialog. Focus returns to where it was before the first dialog opened.
- **Game input.** The game keeps running behind the dialog. Opening one lets go of held keys and touch controls. A thumb that stays on the stick does nothing until it lifts and lands again. Move keys do nothing until the dialog closes.

How it is checked: unit [help.test.ts](../tests/unit/ui/help.test.ts) and [aboutOverlay.test.ts](../tests/unit/ui/aboutOverlay.test.ts); e2e [help.spec.ts](../tests/e2e/help.spec.ts) and [touch.spec.ts](../tests/e2e/touch.spec.ts). The check is complete when both e2e files pass. To renew the README pictures, run the help tests with `HELP_SCREENSHOTS=docs/img`; they save `help.png` and `about.png` there.

#### Quality tiers (proposal)

Use `high` for the desktop MVP. When phone tiers are added, select a tier with `?gfx=low|mid|high`. All tiers use DOP40, with 0.4 m as the finest resolution.

| Setting | `low`: phone (post-MVP) | `mid`: phone (post-MVP) | `high`: desktop |
|---|---|---|---|
| fps target | 30 | 30 | 60 |
| Pixel ratio | 1.0 (adaptive to 0.75) | 1.5 | min(dpr, 2) |
| Shadows | baked + blob shadows | baked + 1 × 1024² for movers | baked + `SunLight` 2 × 2048² for movers |
| Simpler trees from | impostors from 40 m | impostors from 80 m | simpler meshes from 120 m and 400 m (first proposal; today from 30, 80 and 250 m, then an impostor) |
| Fog / far | 250–300 m | 400–500 m | 1.2–1.5 km |
| Ortho (KTX2) | 0.5 m | 0.4 m | 0.4 m per tile |
| Post-processing | none | none | optional bloom, LUT, AO |

**Tier detection**

- Start from coarse hints: `deviceMemory` (Chromium only), `hardwareConcurrency` (clamped by Safari), and the GPU string (deprecated in Firefox, generic on Safari).
- **Decide with a 2 s benchmark** of the start cell.
- Store the result locally, offer a manual override, and **never send these values anywhere** (they can be used for fingerprinting).

**Measuring**

- `renderer.info`, [stats-gl (MIT)](https://github.com/RenaudRohlinger/stats-gl/blob/main/package.json), Spector.js (MIT).
- Remote debugging: `chrome://inspect` for Android, Safari Web Inspector for iOS.
- GPU timer queries are not available on phones.
- In CI (headless SwiftShader), check only **counts and byte budgets** (draw calls, triangles, texture bytes, heap). Measure MVP fps on the two desktop reference devices. For post-MVP phone testing, use one Mali, one Adreno and one iPhone, with a 15-minute thermal run on each.

**Look: "pretty but cheap"**

*Art direction:* **hybrid**.

- Real orthophoto on the ground, but colour-graded offline. Baked shadows are lifted, and areas under 3D tree crowns and buildings are blurred.
- Tileable detail textures by land class.
- Clean, slightly stylised buildings: LoD2 shells with roof colour sampled from the orthophoto, a procedural plaster and window facade shader, and **eave overhangs and plinths** added in the pipeline (est. +15–25 % triangles).
- The Bavarian DOP is a true orthophoto since 2018, so roofs do not lean ([AdV metadata](https://advmis.geodatenzentrum.de/trefferanzeige?docuuid=db29ff8e-b9ac-43a9-86f5-7a22eb5b05b1)).

*Light:*

- One sun plus a sky-derived fill: `SkyMesh` baked to PMREM on desktop, hemisphere light on phones.
- Our own tone curve ([D-035](decisions.md#d-035-the-light-of-a-summer-day)). ACES on each colour channel shifts red-brown roof tiles towards yellow, so half of the result keeps the hue. Until v0.30 it was AgX.
- sRGB output; vertex colours converted to linear in the pipeline.

*Vegetation:*

- EZ-Tree (MIT) variants baked offline (spruce, pine, beech, birch, lime, fruit tree), scaled to the measured heights.
- Vertex-shader wind.
- A small grass ring around the player on mid and desktop tiers only.
- Hedges as extruded prisms.

*Atmosphere:* exp2 and height fog. Bloom only on desktop (night windows). The colour grade is folded into the materials on phones.

*References that look good on cheap budgets:*

- [Bruno Simon folio-2025](https://github.com/brunosimon/folio-2025) (MIT): Lambert-based custom shading, 2 quality levels, KTX2.
- [Coastal World](https://www.awwwards.com/coastal-world-by-merci-michel-wins-site-of-the-month-august-2022.html): baked static shadow map plus a small dynamic one, no post-processing on mobile.
- Not usable: Google Photorealistic 3D Tiles. Their terms forbid caching and deriving models ([policies](https://developers.google.com/maps/documentation/tile/policies)).

### B19. Runtime technology: decision D-001 (W-12)

**Engines compared** (versions and licences checked 2026-12-14):

| Engine | Verdict |
|---|---|
| Three.js r187 (MIT) | **Selected (D-001).** About 195 KB gzip (est.); the best glTF, Meshopt, KTX2 and instancing tooling; both renderers in one ecosystem; best testability. |
| Babylon.js 9.39 (Apache-2.0) | **Fallback.** More built-in engine; first-class TypeScript; larger bundle. |
| PlayCanvas 2.24 (MIT engine) | Close alternative, but Meshopt support is not merged and its workflow is built around a SaaS editor. |
| Godot 4.8 web export | Ruled out: WebGL2 only, no WebGPU, no C# on web, no Meshopt import, 5 MB+ of wasm (est.). |
| Bevy 0.20 (Rust/wasm) | Ruled out: large wasm, 0.x churn, renderer fixed at compile time. |
| Unity Web | Ruled out: proprietary runtime, not compatible with GPL-3.0-or-later. |

Sources: the [three.js](https://github.com/mrdoob/three.js/releases/tag/r187), [Babylon.js](https://github.com/BabylonJS/Babylon.js/releases), [PlayCanvas](https://github.com/playcanvas/engine/releases), [Godot](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html) and [Bevy](https://bevy.org/news/bevy-0-20/) release pages and docs.

**Decision D-001** (approved by the owner on 2026-12-14, see [decisions.md](decisions.md)):

| Area | Choice |
|---|---|
| Game client | **TypeScript + Three.js r188 `WebGLRenderer`**, built by Vite (static output for GitHub Pages). TypeScript checks types at build time. Vite gives fast reloads and hashed file names. |
| Physics | Own kinematic walking and car code with `three-mesh-bvh` (MIT). (Today: with our own collision grid; the package is not used.) **Rapier** (`@dimforge/rapier3d-compat`, Apache-2.0, about 1.2 MB gzip (est.), no threads needed) only if real collisions or suspension are wanted. |
| Assets | Meshopt and KTX2 through `gltf-transform` (MIT) in the pipeline. (Today: KTX2 and `gltf-transform` are not used.) |
| Pipeline | **Python 3.14** (unchanged). |
| Performance hot paths | No custom WebAssembly at first. JS over typed arrays is fast enough for culling 12k instances; the wasm we need (Meshopt decoder, KTX2 transcoder, optionally Rapier) comes with the libraries. Workers for loading and decoding. |
| Tests | Vitest (unit, coverage), `tsc --noEmit` (types), Playwright (e2e, SwiftShader). |
| Licences | MIT and Apache-2.0, all compatible with GPL-3.0-or-later. |

Benchmark `WebGLRenderer` and `WebGPURenderer` on the Turnerschule slice using the desktop reference devices. Compare them on one mid-range Android phone and one iPhone during post-MVP phone work. Record the results in [decisions.md](decisions.md).

### B20. Sound: procedural Web Audio (2026-12-15)

The owner asked for engine sounds when you speed up, brake and shift gears, and for footsteps when you walk (2026-12-15).

**Options compared** (versions and licences checked 2026-12-15):

| Option | Verdict |
|---|---|
| Web Audio API, built into the browser, with our own synthesis | **Selected.** Needs no new dependency; it needed no sound files at first (the police siren of REQ-051 and the car of REQ-042 and the crows of REQ-070 are the later exceptions), and all code is ours under GPL-3.0-or-later. The same node graph renders in an `OfflineAudioContext`, so a test can check it without speakers. |
| [Tone.js](https://github.com/Tonejs/Tone.js) 15.1.22 (MIT, maintained) | Good synth and scheduling toolkit, but built for music. It would add a dependency for a few oscillators, filters and gains that the API already has. |
| [howler.js](https://github.com/goldfire/howler.js) 2.2.4 (MIT, last release 2023) with CC0 samples | Plays sound files well, but an engine made from loops needs many recordings to cover idle to redline under load and off load. No release since 2023. |
| three.js `Audio` / `PositionalAudio` (already a dependency) | Only a thin wrapper around the same API. Useful later for 3D position (other cars, the cats). |

**How it works** (code in `src/audio/`):

- The pure modules hold all the numbers and are unit-tested, 100 % of their lines:
  - `engine.ts`: rpm to firing frequency (rpm / 60 × cylinders / 2), voice gains under load and off load, idle wobble, rev-limiter bounce, start flare.
  - `car.ts`: shifts, overrun pops, brake squeal, tyre skid, rolling noise for asphalt, paving and grass, wind and reverse whine. It also scales the crash, glass and debris recipes by impact speed.
  - `footsteps.ts`: foot plants from the gait phase, step intensity, one sound recipe per surface.
  - `drift.ts` (REQ-066): the squeal of a drift. Two tones, 6 % apart, beat against each other over a hiss. Level and pitch follow the slip of the rear axle and the speed. On soft ground there is only a rustle. While it sounds, the plain skid sound of `car.ts` goes down to 20 %, so both are one sound.
  - `buffers.ts`, `settings.ts` and `facade.ts`: sample data, page settings, the stored mute choice and the start on the first user gesture.
  - `bridge.ts`: what the game tells the sound. The road surface under the landed foot picks the footstep (carriageway: asphalt, sidewalk: paving, anything else: grass). A footfall is a foot of the gait that was swinging and is planted now; its spot is turned from the figure frame into the world. A honk is at full level up to 5 m, falls with 1 / distance beyond, and is silent from 250 m ([B56](#b56-horns-with-a-reason-req-078)). The engine idle (900 rpm) and redline (6,800 rpm) come from the car spec.
- Since 2026-12-23 (REQ-042) the car plays recordings (`carSounds.ts`, cut by [tools/cut_car_sounds.py](../tools/cut_car_sounds.py)), and since 2026-12-29 each kind of engine has its own ([D-055](decisions.md#decisions)):
  - [engineKinds.ts](../src/audio/engineKinds.ts) has the table of the kinds, their files and their engine speeds:

    | Kind | Loops at rpm | Vehicles |
    |---|---|---|
    | `compact` | 933, 1,793, 2,697, 4,045, 5,275, 6,273 | red car, estate; the buggy with a rough flutter |
    | `small` | 783, 1,446, 2,455, 4,000, 5,727 | hatchback, small car; the tiny car a little higher |
    | `sports` | 1,143, 2,791, 4,000, 6,897, and the air of the turbo at a change up under load | saloon, police car |
    | `diesel` | 847, 1,446, 2,207, 4,186 | van, delivery van, high-roof van, box van, SUV |
    | `bus` | 690, 1,077, 1,793 | bus; the tank lower and duller |
    | `electric` | none: [electricMotor.ts](../src/audio/electricMotor.ts) makes the motor in code | taxi |

  - A loop lasts 0.78 to 0.92 s and holds whole engine cycles. Its length is a multiple of 160 samples at 16 kHz, so it is a whole number of samples at 44.1 and 48 kHz too.
  - All loops of the engine run at once, each at the rate `wanted rpm / loop rpm`. So their engine cycles stay in step, and two neighbours cross-fade without beating. The level and a low-pass follow the load.
  - In the game all cars of the street turn up to 6,800 rpm, but a real diesel does not. So the engine speed of the game goes to the range of the recording (`recordedRpm`): idle meets idle, the redline meets the redline, and a gear change stays the same share of the way.
  - An electric motor has no gears, no starter and no lever, and nothing pops. Its whine follows the speed of the car. Below 30 km/h the car hums. A diesel does not pop either.
  - A shift closes the throttle for the car's `shiftPause`, glides the engine speed to the new gear and plays one of four lever recordings, never the same twice in a row. The handbrake clicks once when it is pulled.
  - The engine of the red car and the levers load after the first drawn frame. The generated engine, shift and handbrake sound until every file is decoded, and for good when one fails. The files of another engine load when the player first has a vehicle with it. Until then, and when one fails, the engine of the red car plays at the engine speed of the game.
  - Measured on 2026-12-29 in an `OfflineAudioContext` with the code of the game, for an even rise from idle to the redline: the loudness (A-weighted, 0.25 s long) changes by at most 1.3 dB in 0.25 s for the red car, 0.9 dB for the sports car, 0.7 dB for the diesel and the bus and 0.6 dB for the small car. In a drive with full throttle the engines are between -22.8 dB (police car) and -28.3 dB (buggy), the red car at -25.2 dB and the electric car at -29.4 dB. The change from 1st to 2nd gear of the red car lets the engine speed fall from 6,387 to 4,264 rpm. The highest peak is 0.48 of full scale, so the limiter does nothing.
- [vehicleVoice.ts](../src/audio/vehicleVoice.ts) is the audio graph of one vehicle: engine, starter, levers, tyres, wind, brakes, scrape, tracks, propeller and own horn. Each player has one ([two players](#two-players-one-pair-of-speakers-req-104)).
- `webAudio.ts` is the glue. It makes the output and the voices of the vehicles, plays the steps, the crashes, the siren and the crows, and loads the horns ([B56](#b56-horns-with-a-reason-req-078)) and [the later sounds](#the-later-sounds-req-086). It is excluded from unit coverage by name (see `vitest.config.ts`), because it needs a real audio context. The browser test [audio.spec.ts](../tests/e2e/audio.spec.ts) runs it in the real page.
- `src/main.ts` wires it (REQ-019). Before that, the module was built and unit-tested but never imported, so the game made no sound. The wiring:
  1. The audio is created when the page starts, before the world loads, so an early key press counts.
  2. Each change of the mode calls `setMode` with `soundMode(playerNow())`: getting into the car closes the door and starts the engine; leaving it stops the engine. **V** counts as both: in the airplane the engine of the waiting vehicle is off (REQ-057), and it stays off after the player leaves the airplane (REQ-071).
  3. Each frame that steps the car sends its telemetry (`carTelemetry`: rpm, gear, throttle, brake, speed, slip). Frames without a physics step send nothing. The tyres report the surface, axle slip and how much the brakes loaded the tyres. Crash, glass and panel sounds use the impact speed.
  4. Each walker step that plants a foot plays one footstep for the ground under that foot.
  5. The NPC layer's `onHonk` starts a horn with `audio.honk`. While it sounds, each frame moves it with its car (`audio.horns`).
- The engine sound covers 1st to 6th gear up to 200 km/h. The default engine has 4 cylinders, idles at 850 rpm and has its redline at 6500 rpm.
- **A silent start.** The first frame of the car that the player hears takes over its gear, handbrake, speed and engine speed as they are. So nothing of the time before sounds late: no lever, no brake and no glide. When the sound comes back in the car (switched on, the page shows again, after an error, with the first key), the engine runs at once, without a door and a starter. When the player hears it start (they get in, or change the vehicle), it is silent, turns, catches and runs. After a flight, an arrest or an explosion the player is on foot, so they get in as always. The repair does not touch the engine. All ways are in [one test](../tests/unit/audio/engineStart.test.ts).
- Brakes squeal only above 30 km/h (REQ-019). The squeal fades in over the next 3 m/s.
- Autoplay rules: the audio context is created on the first key press, click or tap (a user gesture). Every later gesture resumes a suspended context.
- Mute: **U** or the Sound box in the touch settings toggles the sound. While it is off, the line at the foot of a desktop window shows "Muted (U)"; screen readers also get "Sound on (U)". The choice is stored for the viewer in `localStorage` under `trudering-open-world.muted` (`1` muted, `0` sound on). A blocked or full storage is ignored. Muted, the audio clock is suspended, so the sound uses no CPU.
- Start state, first match wins:
  1. `?mute=1` mutes and `?mute=0` plays.
  2. The viewer's stored choice.
  3. A browser under automation (`navigator.webdriver`) starts muted and opens no audio device, so test runs stay silent.
- `?volume=0.5` sets the master volume.
- Tests: [audio.spec.ts](../tests/e2e/audio.spec.ts) opens the page with `?mute=0&volume=0`, so the audio graph runs at master volume 0, and Chromium runs with `--mute-audio`. No test outputs sound. The test hook `window.__game.audio` shows the muted flag, whether the audio has started, the footsteps and honks that reached it, and live readings (context state, engine pitch and level, wind level).

#### Two players, one pair of speakers (REQ-104)

Both players of a split-screen race hear the same speakers ([design](split-screen-design.md)).

- **Two ears.** A horn, a shout, a crash, a balloon, a crow or a leaf is as loud as for the nearer player ([ears.ts](../src/audio/ears.ts)). A horn also comes from the side where this player sees the car, and its pitch follows the speed of this player. When the other player gets nearer, the horn changes to their side. This is a first choice: the design names only the loudness.
- **Two engines.** Each player has the engine of their own vehicle. Two engines together are at most 2 dB louder than the louder one alone ([together.ts](../src/audio/together.ts)). Two equal engines in step would add up to 6 dB, so each of them goes down to 63 % of its level then. An engine that idles beside one at full throttle changes little, and the motor of a taxi counts with the level that it has.
- **All others are doubled as they are:** tyres, wind, squeal, scrape, tracks, propeller and horn. The limiter at the output holds the sum.
- **The boost** has no sound of its own. It is heard in the engine and the wind.
- **The siren of a chase** is as loud as for the nearer player: [scene.ts](../src/police/scene.ts) measures it from the ear of each one who has an open case.
- **One player hears what they heard before.** [onePlayer.test.ts](../tests/unit/audio/onePlayer.test.ts) writes down each call to Web Audio and compares it with the calls from before the second player. Two players are in [twoPlayers.test.ts](../tests/unit/audio/twoPlayers.test.ts).

#### The later sounds (REQ-086)

The game plays the crowd, the talk, the lighter, the balloons, the leaves, the doors and the air brake of the bus, and the clink of the bicycle at a bump. B plays the own horns and the bell ([honk.ts](../src/game/honk.ts)). All but one are made in code: no file, no library and no licence question. The one is the [line of the driver who smokes](#reactions-in-the-street-req-088). The browser loads them as one part when the audio starts, so the start code stays small. If that fails, they are silent, and the next call loads the part again ([test](../tests/unit/audio/lateSounds.test.ts)).

| File in `src/audio/` | Sound | Call |
|---|---|---|
| [lateSounds.ts](../src/audio/lateSounds.ts) | Puts the files below together. | – |
| [oneShots.ts](../src/audio/oneShots.ts) | The short hiss and the thump that many sounds are made of. It is in the start code, and the game uses it. | – |
| [applause.ts](../src/audio/applause.ts) | The crowd at a jump (REQ-067). | `cheer` |
| [ownHorn.ts](../src/audio/ownHorn.ts), [ownHornSound.ts](../src/audio/ownHornSound.ts) | The horn of each vehicle of the player: the numbers, and the audio graph (REQ-086). | `ownHorn` |
| [rideSound.ts](../src/audio/rideSound.ts) | The doors and the air brake of the bus (REQ-090), the bell of the bicycle (REQ-093). | `ride` |
| [talkSound.ts](../src/audio/talkSound.ts) | Talk in three syllables, and a lighter (REQ-088). | `shout`, `lighter` |
| [smokeLine.ts](../src/audio/smokeLine.ts) | The recorded line of the driver who smokes (REQ-088). | `shout`, `hush` |
| [throwSound.ts](../src/audio/throwSound.ts) | Balloons and shots (REQ-096, REQ-097), and leaves when an animal runs off (REQ-092). | `burst`, `rustle` |

- **Crowd.** 24 people clap and cheer for 2.8 s. The engine and the wind go down to 0.6 and come back after 2.2 s. The claps take about 20 to 40 ms to work out, so they are made in slices of about 2 ms and at most 20 steps, with a pause of 17 ms, at most one slice in a picture (REQ-073). They are ready less than a second after the part has loaded. A crowd that starts before that cheers without claps.
- **Horn.** A horn that is still held when the part arrives starts then; a short press only within 0.3 s. A new press ends the old sound in 15 ms. Only the first release of a press counts: a second one changes nothing. Mute and a hidden page end it at once.
- **Bell.** It rings twice with seven strokes each, and clinks once at a bump.
- **Talk.** It is quieter than a shout, and muttering is quieter still. It counts in `talks`, not in `shouts`.
- **Leaves.** At most two animals are heard at once.
- **Tests.** [renderContext.ts](../tests/unit/audio/renderContext.ts) works out the samples in Node. So a test can measure the peak, the pitch and the end of a sound without a browser. How the sounds please the ear is not tested.

**Check it.** Run `npx vitest run tests/unit/audio`. All tests pass.

### B21. Short browser scene tests

| Option | Version and licence | Fit |
|---|---|---|
| Playwright `toHaveScreenshot` | 1.66.0, Apache-2.0. npm metadata updated 2026-12-21. | The locked test runner captures the Vite canvas, compares the golden and saves the diff. The same browser runs the physics and input checks. [Playwright screenshot API](https://playwright.dev/docs/api/class-locatorassertions#locator-assertions-to-have-screenshot) |
| pixelmatch or odiff | pixelmatch 8.0.0, ISC. npm metadata updated 2026-10-06. odiff-bin 4.5.1, MIT. npm metadata updated 2026-12-08. | Both compare decoded images independently. Either adds a package and needs code to manage captures and baselines. [pixelmatch registry](https://www.npmjs.com/package/pixelmatch) · [odiff registry](https://www.npmjs.com/package/odiff-bin) |
| Browser colour probes | `createImageBitmap` and Canvas 2D in Playwright's pinned Chromium. | A short TypeScript helper measures colour in selected regions of the PNG. This is a targeted check for sky, ground and the red car. [Canvas pixel API](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/getImageData) |

[D-015](decisions.md) selects Playwright for whole-image comparison and Canvas for colour probes. Both run on the existing toolchain with no new package. The comparison allows a per-pixel threshold of 0.15 and a differing-pixel ratio of 0.002. Chromium renders with SwiftShader, a 960 × 540 viewport and DPR 1.

Each scene starts on a fresh page and advances the game at 60 Hz with wind time held at zero. The test build validates the seed. Current scenes use seed 1 and the game draws its existing coordinate-seeded tree variation. The test hook opens after assets load, and `window.__ready` follows the single final render. The hook exists only in a `scene-test` build (`vite build --mode scene-test`), and only on a page opened with `?scene=1`. The scenes project builds it by itself. The production build drops that code, and `?scene=1` does nothing there ([production.spec.ts](../tests/e2e/scenes/production.spec.ts) checks this).

Time rule: a scene is at most 300 ticks (5 s of game time). The hook steps the game tick by tick and never waits on the wall clock, so a loaded machine makes a scene slower but not different. No scene asserts a wall-clock time. Only timeouts bound a hung run: 240 s for the scene build, 120 s per scene and 30 s per expectation (the golden compare included). Each run attaches `loadMs` and `playAndRenderMs` to the report.

Run the scene suite after installing the locked browser:

```sh
npx playwright test --project=scenes --project=scenes-motion
```

The project `scenes-motion` has the driving and movement scenes, `scenes` all others and every reference picture.

Update the reference on the CI browser and OS after an intentional visual change. Inspect [street.png](../tests/e2e/golden/street.png) before committing it.

```sh
npx playwright test --project=scenes --update-snapshots=all
```

[Movement scenes](../tests/e2e/scenes/movement.spec.ts) save the per-tick state, contacts and render metrics. Their final camera frames the scene from above, and their traces record the gameplay cameras. [Street view](../tests/e2e/scenes/street.spec.ts) saves the screenshot and probes its colours. The street view has a limit of 229 calls and 1,610,042 triangles. The movement scenes use limits of 225 calls and 2.5 million triangles and include the first static-shadow update. The orthophoto scene checks the road corridor. The [junction scene](../tests/e2e/scenes/roads.spec.ts) checks texture loads and contact heights and saves a screenshot. The [houses scene](../tests/e2e/scenes/houses.spec.ts) shows the facades close up.

### B22. History chart: Matplotlib (2026-12-15)

The owner asked for a "History" chart in the README, in the style of the owner's AlliumAssault project. Today the README links to it here. `scripts/history_chart.py` draws it as `docs/img/history.png`. A static PNG is needed, so the library must write PNG files without a browser.

| Option | Version and licence (PyPI, checked 2026-12-15) | Fit |
|---|---|---|
| Matplotlib | 3.11.2, released 2026-09-11. Matplotlib License (PSF-based). | Writes PNG directly with its Agg renderer. Stacked areas, annotations and rounded boxes are built in. Widely used and maintained. [PyPI](https://pypi.org/project/matplotlib/) |
| Plotly | 7.2.0, released 2026-11-24. MIT. | Interactive HTML first. A PNG needs Kaleido 1.5.2 (MIT), which drives a Chrome browser. [PyPI](https://pypi.org/project/plotly/) |
| Vega-Altair | 6.4.0, released 2026-12-07. BSD-3-Clause. | Declarative charts. A PNG needs vl-convert-python 1.9.0.post1 (BSD-3-Clause), a separate native renderer. [PyPI](https://pypi.org/project/altair/) |

**Choice:** Matplotlib 3.11.2 ([D-017](decisions.md)). It needs no browser and no second renderer, and it runs on Python 3.14. Its new transitive packages are contourpy 1.4.0, cycler 0.12.1, fonttools 4.69.1, kiwisolver 1.5.1, python-dateutil 4.0.0 and tzdata 2026.6. All licences are listed in [B2](#b2-stack-decisions) and are compatible with GPL-3.0-or-later.

**How the chart is made:**

- Line counts come from git (`git ls-tree` and `git cat-file`) for every first-parent commit of `main`. Nothing is checked out.
- Coverage comes from `docs/img/history-coverage.json`. `--measure` exports each sampled commit with `git archive` into a temporary folder and runs pytest and Vitest there with coverage. It reuses `.venv` and `node_modules`, so old commits run with today's packages.
- The dashed line is the enforced minimum, read from `vitest.config.ts` (Vitest) and `localPipeline.sh` (`--cov-fail-under`, pytest).

The chart covers the commits on `main` up to 0.39.32, the last one before v0.40.0; the measured coverage points end at v0.5.

![Lines per area and line coverage over the commits on main, with release flags](img/history.png)

- **The bands** count lines in git at every commit on `main` (`git log --first-parent`). Nothing is checked out.
  - data pipeline: `pipeline/` (Python and the Node encoder script)
  - game client: `src/**/*.ts` without tests
  - unit tests: `tests/unit/`, `tests/pipeline/` and `tests/tools/`
  - browser tests: the code in `tests/e2e/`
  - docs: `docs/**/*.md` and `README.md`
- **The dark line** is the total. Its label shows the newest count.
- **Coverage** is line coverage: Python from pytest-cov (`tools/`, `pipeline/` and `scripts/`), TypeScript from Vitest (`src/`). The points are dated measurements, cached in [docs/img/history-coverage.json](img/history-coverage.json). For each point, the commit was exported with `git archive` and its own tests were run with the packages pinned today. A gap means that the test run failed at that commit.
- **The dashed line** is the enforced minimum. It is read from `vitest.config.ts` and `localPipeline.sh`.
- **The orange lines** mark the release tags. A release has its name there only when it does not cover a newer one.

Redraw the chart from git and the cache (`./localPipeline.sh` installs `.venv` first):

```sh
.venv/bin/python scripts/history_chart.py
```

It is done when it prints `wrote docs/img/history.png`. It walks `main`; add `--ref <branch>` for another branch.

To add coverage points, measure the commits that are not in the cache yet. This is slow: a few minutes per commit. It needs `.venv` and `node_modules` from `./localPipeline.sh`.

```sh
.venv/bin/python scripts/history_chart.py --measure             # release tags and the newest commit
.venv/bin/python scripts/history_chart.py --measure --every 10  # also every tenth commit
```

Commit `docs/img/history.png` and `docs/img/history-coverage.json` together.

### B23. NPC reactions: small state machines (REQ-028, 2026-12-16)

Each traffic car and each person runs a small state machine on top of the lane driving of [REQ-026](requirements.md#requirements). There is no route planning to a goal and no learning ([A-25](requirements.md#assumptions-to-confirm)). The code is in `src/npc/traffic.ts` (cars), `src/npc/pedestrians.ts` (people) and `src/npc/simulation.ts` (events and the test hook). It uses only the seeded random numbers of the simulation, so the same seed gives the same states.

**Cars** (`drive`, `follow`, `wait`, `pass`, `turn`, `honk`):

| From | To | When |
|---|---|---|
| drive | follow | A car ahead on the route is within 40 m (bumper to bumper) and limits the speed. |
| drive, follow | wait | The car stands (below 0.5 m/s) with a stop line, a car or an obstacle within 8 m. |
| wait | honk | The driver honks ([B56](#b56-horns-with-a-reason-req-078)). The honk state lasts as long as the honk, but 1 s at least, then the car is back in `wait`. A car that drives while it honks keeps its state. |
| wait, honk | pass | A standing obstacle (a crashed car, a thrown car at rest (REQ-039), or the player's car below 0.5 m/s) has blocked the car for more than 3 s, or the drivers know the obstacle already. There is a way round it, and nobody else needs that way now ([blocked streets](#blocked-streets-req-028)). |
| pass | drive | The car is past the obstacle and back on its lane. |
| wait, drive | turn | The street ahead is closed, and the car is less than 45 m from that place. The other lane is free, and nothing stands in the arc. |
| turn | drive | The car is on the other lane. |

- The car moves sideways at 1.5 m/s and turns at most 0.35 rad towards where it moves.
- The opposite lane is the nearest lane within 8 m to the left that runs the other way. It is found once per lane and cached.
- While a car passes, oncoming cars brake for it and for a point 12 m beyond where it turns back.
- A car at a red light or in a normal queue never passes. Nor does one behind a player who waits at a red light: its 3 s start when the light is green (REQ-078).
- The walker is never passed. A car honks at a walker who stands on its lane, but not at one who crosses.
- **People beside the lane and on crossings (REQ-091).** A car passes people who walk beside its lane at about 11 km/h. It drives over a crossing through a gap: nobody comes into its way until 0.5 s after its front has passed, or they are out of it 1 s before it comes. A car that has stood for people for 3 s asks for its turn; then people at the kerb let it go first. Numbers: [perf.md](perf.md#cars-and-people-at-crossings-req-091).

**People** (`walk`, `wait`, `cross`, `flee`, `look`, `greet`). The first that applies wins, in this order:

| State | When | What the person does |
|---|---|---|
| flee | The player's car is within the warning range (at least 8 m, see below), faster than 1 m/s, moving towards the person, and the person is within 2 m of the line the car drives along. | The person jumps 2.6 m from that line in 0.4 s, away from the car's side, and shouts (see below). If a building or a fence stands there, they jump to the other side. If something stands on both sides, they make a shorter jump before a fence, just out of the way of the car, or stay put. Straight ahead, the person's ID picks the side. They stand there for 1.2 s in total, and longer while the car still comes within 3.6 m of them, until its back has passed them and 0.5 s more. Then they walk on and drift back to the path. |
| look | A crash of the player's car into a traffic car happened within 25 m. | The person stops and faces the crash for 3 s. |
| greet | The walker is within 2 m. | The person stops, faces the walker and raises the right arm in one wave (1.6 s). The next greeting comes only after the walker has been more than 4 m away. |
| wait | At the start of a crossing while a car comes (REQ-026). | |
| cross | On a crossing. | |
| walk | Otherwise. | |

The wave uses the existing instanced figure. The walk attribute of a person (`instanceWalk`) holds the phase, the leg swing, the raise of the right arm and the fold of its elbow, so the draw calls do not change. The fold bends the arm of a driver who smokes. `instanceBlotch` is the paint or water on the top (REQ-096): the colour, and the share of the top that is covered. It is uploaded only while somebody has a mark. The rules are in [splash.ts](../src/npc/splash.ts): a mark lasts 60 s, and the person reacts for 2.4 s (water) or 3 s (paint). **T** drops a balloon from the airplane and fires paint from the tank ([B59](#b59-balloons-and-marks-of-paint-req-096-and-req-097)). A person uses 15 of the 16 attributes that WebGL 2 promises, so new values must share one.

**Never hit, and a shout (REQ-031).** The owner asked that people are never run over: they jump aside and yell at the driver. The rules are in `src/npc/pedestrians.ts`, the lines in `src/npc/shout.ts` and the bubbles in `src/npc/bubbles.ts`.

- **Warning range.** `fleeRange(speed)` is the larger of 8 m and `speed × (0.4 s + 0.2 s) + 2.05 m + 0.3 m`. The 0.4 s is the jump, the 0.2 s is a lead for the frame step, 2.05 m is half the car length and 0.3 m is the person's radius. So the jump ends before the car's front arrives. At 50 km/h the range is 10.7 m; at 200 km/h it is 35.7 m.
- **Clearance.** The jump lands 2.6 m from the car's line. The car body reaches 0.9 m from the line, so 1.4 m stay free.
- **Safety net.** After every step, a person whose body would touch the player's car while it is faster than 1 m/s is moved to just past its nearest side that is not inside a building, with a 5 cm gap. Where every side is inside a building, the nearest side wins, but never one behind a fence. In a narrow alley this pushes the person along in front of the car. Slower things only push people in small steps (see "What stands in the way" below). People never fall, are never hurt and never cause car damage: the car does not collide with people at all.
- **Shout.** Each jump starts a shout. The line comes from a list of 24 short German and Bavarian lines (for example "Hey!", "Pass doch auf!", "Obacht!"), or of 6 Polish ones: one person in six speaks Polish and keeps to it. A line has at most 16 graphemes. No line comes twice in a row. The same seed gives the same lines. The bubble shows for 2 s.
- **Bubbles.** All lines are drawn once into a canvas atlas, one row per line. One instanced quad mesh shows every bubble 2.3 m above the feet, turned to the camera in the vertex shader. It is hidden while nobody shouts, so it costs one draw call and 2 triangles per bubble only then. Bubbles further than 90 m from the camera are not drawn. Only the bubbles that are shown are uploaded. [bubbleLayout.ts](../src/npc/bubbleLayout.ts) keeps them, and the long ones, inside the picture and off each other. It works on the screen with the matrices of the camera. One that has moved up comes down only when there is 5 % more room, and it moves in about 0.1 s, so nothing flutters ([test](../tests/unit/npc/bubbleLayout.test.ts)).
- **Sound.** The simulation calls `onShout` with the place of the jump, and with the place of a driver who complains ([REQ-068](#b31-thrown-traffic-cars-req-039)). [city/open.ts](../src/city/open.ts) passes it to `audio.shout(level)` at the honk's distance level (`honkGain`). `gateShouts` in [startRules.ts](../src/npc/street/startRules.ts) lets at most one shout sound in 0.35 s and two in 1.5 s; the bubbles show in any case. The sound is a short sawtooth voice (190 to 310 Hz, rising then falling over 0.38 s) through two band-pass formants at 800 Hz and 1200 Hz, like a shouted "a".

**How many people, and where (REQ-026, [A-59](requirements.md#assumptions-to-confirm)).** The code is in `src/npc/crowd.ts`.

- **Shares.** Every 8 m of walking path has a slot with a share. A side street has 1, a main street (50 km/h or more, within 25 m) and a bus stop (20 m) have 3, a shop (40 m) and a school (70 m) have 4. The busiest reason counts, not the sum. The places come from `shops.json` (without car repair shops) and `streetlife.json`.
- **Number.** The slots 60 m to 180 m from the player hold 0.4 people per share at the start on low quality and 0.8 on high. The limit at the start is 125 people and 16 cars on low quality, 500 people and 40 cars on high ([numbers](perf.md#main-streets-full-of-life-req-026-req-091)). Each higher level makes every street denser in the share of its limit: on low quality a street with 80 people gets 122 and then 160. With 0.4 people per share the start point has room for 180 people, Wasserburger Landstraße for 116 and the Markgrafenschule for 110.
- **Start.** A new person starts at a random point of a slot. The slot is the nearer of two picks by share. Four times per second up to 12 tries fill the ring, so it keeps up with a fast car. Each start point itself is checked against the view and the 60 m. Only at the start and after a jump of the player of more than 60 m may people start in view.
- **Ways.** At a corner people choose the next path in proportion to its mean share. Where that path is quieter, they turn round as often as it is quieter: at the end of a main street two of three. Without this rule a main street was soon as empty as a side street. A crossing never turns anybody round.
- **Groups.** A start is one person (70 %), a pair (22 %) or three people (8 %). The others keep to the first of the group: they walk up to 30 % faster or slower until they are beside them, and take the same way at each corner. When the first one leaves the simulation, the others walk on alone.
- **What stands in the way.** A tank, a shoved car, a trunk (all of its pieces, also beside the street), and the slow and standing cars of the traffic (up to 1 m/s). People see such a thing from 2.5 m, walk round it at walking pace on the nearer open side, and leave room for others who come towards them. They turn round when they would have to go more than 4 m aside, when houses close both sides, or when they have got nowhere for 6 s. A traffic car that drives past only stops them.
- **The end of a step.** A step of a person counts only when it ends outside every house and thing and not closer than 0.35 m to somebody else, and nobody moves faster than 8.5 m/s (0.28 m in a step). Otherwise they stay where they were, which is always allowed. Exceptions: a jump away from a fast car, and a moving vehicle that touches them. In the last sweep of 108 runs that brought one pair to 0.29 m for one step. At a corner people drift to their new side of the path instead of hopping there.
- **Own random numbers.** People draw from their own seeded numbers. So the cars of an empty street that fills at once are the same whatever the number of people. After that people change them, because they slow cars down.
- **Cost.** The neighbour check uses a 1 m hash grid, not every pair. What stands in the way is in a second grid of 8 m, in every cell from which somebody may see it, so a person looks into one cell. A car looks for people only in the cells of 16 m along its lanes ([trafficGrid.ts](../src/npc/trafficGrid.ts)). A step allocates no list or place per person. All people are still one draw call with 280 triangles each. A coarser far figure would save at most about 4,000 triangles and cost one more draw call, so there is none; people beyond 120 m do not swing their legs, as before. Numbers: [perf.md](perf.md#more-pedestrians-req-026).
- **Room in the picture.** The buffers of the people and of their bubbles have one fixed size, `PERSON_PLACES` in [places.ts](../src/npc/places.ts): 750 people, a driver for each of the 8 wrecks and 90 guests at bus stops, so 848. The guests are in [B60](#b60-guests-of-the-school-bus-req-090). Free places take memory once and no time per picture ([test](../tests/unit/npc/places.test.ts)). If there are more people than places, the last ones of the list are not drawn.
- **Who must stay.** [protect.ts](../src/npc/protect.ts) collects tests of who may not leave when the crowd gets smaller: `npc.protection.protect(test)` adds one and returns the function that ends it. The voices of the street add those who still have to speak. The simulation asks them before somebody leaves because the computer is short of time. After a restart of the people the new layer has none, so add them again.
- **Cars at neighbouring junctions.** Up to version 0.22.10 cars could wait for each other for good. In 9 of 108 simulated runs of 30 minutes they did, mostly where links of 3 m to 9 m join two junctions. The rules now:
  - A car drives into a junction only when the link behind it has room for it: its length and 2.5 m. Cars that still roll there count as well.
  - Whoever has waited longer than 45 s gets the next place on that link: the cars from other streets that have waited for less leave it free. Else a main street would fill the link again in every cycle. A car that has claimed a junction does not stop there for them, and nobody keeps a place for a car that stands behind a wreck or a parked vehicle, or that has stood for more than 3 s within 8 m of the player on foot. The cars behind the player still wait; only the junction before that street is free for the others ([test](../tests/unit/npc/fullLinks.test.ts)).
  - Where that link is too short to stand on, the car claims the junctions on both ends and crosses them in one go. The first light on its way counts. A red light between the two does not stop it there.
  - A car may follow another one that drives ahead of it on the same way. A claim of a car behind never holds the car ahead.
  - Cars that still wait for each other in a circle for more than 7 s let one of them go first, but only when its way is clear of the other cars by 0.2 m.
  - Cars turn into a dead end shorter than 15 m only when there is no other way, and they start with at least 15 m of lane ahead.
- **What is not solved.** A stop can still last more than a minute (up to 77 s in 3 of 108 runs), for example where several approaches share one short link. Cars whose bodies block each other would stay: the circle rule moves a car only when its way is clear. This did not happen in the 108 runs. Turning cars still overlap each other at times. Numbers: [perf.md](perf.md#more-pedestrians-req-026).

**Where the cars are (REQ-026, [A-340 to A-342](requirements.md#assumptions-to-confirm)).** The rules are in [graph.ts](../src/npc/graph.ts) (shares), [spawn.ts](../src/npc/spawn.ts) (places) and [simulation.ts](../src/npc/simulation.ts) (`trafficAround`, `populateCars`).

- **Shares.** `trafficShares` gives each lane a whole number: 24 on a main street, 2 on a side street, 1 in a yard. A new car takes a free place in proportion to these shares, and a car at a junction takes its way in the same proportion. A turn link has the share of the lane it leads to. A link that turns off a main street has the share of a side street: else half of the cars would turn round at each gap between the two directions of Wasserburger Landstraße.
- **Look ahead.** On a main street its cars appear up to 390 m away (`CAR_RING.along`) and stay up to 420 m away, always out of view. From 30 km/h on, three times as many come ahead as behind. Who is elsewhere gets a quarter of the usual shares for a main street nearby. From 30 km/h on, cars also appear up to 390 m ahead in side streets, on lanes that lead towards the player. Before, a fast player met nobody in side streets for up to 26 s.
- **Room.** The places in the ring say how many cars the streets hold: one for 40 m of a main street and for 105 m of a side street. Far ahead of a fast player it is one for 320 m of a side street, so that main streets stay the busier ones. The limit of the level is only the most.
- **Jams do not count.** A car that has stood in a jam for more than 10 s does not take the place of a moving one. New cars come for it, up to 1.5 times the limit, and never more than 60 cars in all (`MOST_CARS`). When the jam is over, the extra cars leave out of view.
- **Ends of streets.** [cutEnds.ts](../src/npc/cutEnds.ts) makes the graph of the traffic from that of the map when the game loads. The edge of the map cuts streets whose two directions are two roads, and no lane of `roadgraph.json` joins these. So each lane without a next one gets a turn to the nearest lane that starts within 20 m and leads back. Both lanes give up 3/8 of the gap, so the turn stays as near to the edge as the lanes did. The six ends of the shipped map ([test](../tests/unit/npc/cutEnds.real.test.ts)):
  - At four main streets, for example near (-1050, -705) and (999, 32), the cars turn across the verge behind the red line. At three of them they cross 3 to 4 m of it. Near (-2809, -1200) they cross about 13 m, partly outside the edge, because the last lane is only 3.6 m long. A light stands right behind this turn.
  - Two cars need 14 m to wait at a light. Where the lane behind a turn is shorter, like the one near (-2809, -1200), it gets the last metres of the turn up to this length, and its speed. 1 m is always left of the turn. Without that, cars drove on at red ([numbers](perf.md#cars-that-turn-round-at-the-edge-and-cars-on-top-of-people-req-026-req-091)). A lane to which other lanes lead keeps its start and its length.
  - A lane whose nearest way back is its own start, a loop, leads into itself. The shipped map has none.
  - Near (-2102, -1443), inside the map, a one-way street comes towards the end. There the cars turn on the spot, and those who wait on the one-way street stop 5 m farther back, so nobody drives through them.
  - Near (-624, -782) nothing leads back. No car drives in from the junction, but one can still appear in that lane and vanish at its end.
  - The map, the errands and the police keep the graph without the turns: a route must not lead the player behind the red line.
- **Nobody below a new car.** Where somebody is within the outline of a new car and 20 cm, it comes 3 m farther on, 3 m before, 6 m farther on or 6 m before on the same lane. The first of these that keeps all other rules wins. When there is none, the car takes another place. A dog counts like a person, with its own size. Nobody gets a dog that would start in a car or in another thing ([test](../tests/unit/npc/newCars.test.ts), [numbers](perf.md#cars-that-turn-round-at-the-edge-and-cars-on-top-of-people-req-026-req-091)).
- **Distance.** A new car on a main street keeps 35 m to the next one in its direction, 10 m to an oncoming one, and 80 m to one that stands, so that nobody joins a queue out of nothing. Elsewhere it keeps 25 m to every car.
- **Far cars think less.** A car more than 100 m away that only drives along its lane decides in every third step, for all three. It rolls on in between. A car at a junction, with a claim, or on its way round something decides in every step.

**The crowd follows the computer (REQ-091, [A-91](requirements.md#assumptions-to-confirm)).** [governor.ts](../src/npc/governor.ts) loads after the first picture. It chooses one of the three levels in [levels.ts](../src/npc/levels.ts). The first level has the numbers of the start.

- **Look.** Every 2 s it reads four numbers: the work of the processor, the work of the graphics card, the share of late pictures, and the median time between two pictures.
- **Grow.** After 10 s with spare time the next level holds, and people and cars come a few at a time. Spare time means: at most 9 ms for the processor and 12 ms for the card, at most 1 % late, and a median within the budget. The budget is 16.7 ms on high quality and 33.4 ms on low, each with 5 % for clocks that are not exact. In a chase nobody new comes.
- **Shrink.** After 6 s of load the level below holds. Load means: more than 13 ms for the processor, or late or slow pictures while the game itself works hard (more than 8 ms for the processor or 11 ms for the card).
- **Hold.** A slow display with an idle computer changes nothing: fewer people would not make it faster. If the browser does not tell the time of the card, only late pictures count against the card.
- **Picture size.** At the first level and with a slow graphics card, the picture gets smaller next. Nobody new comes until it has its full size again ([B67](#b67-the-size-of-the-picture-follows-the-load-req-073)).
- **Rest.** After a fall nobody new comes for 60 s. A level that was too much twice stays closed until the page closes.
- **Not counted.** A menu, a house, the airplane, a jump, a hidden page, and the 5 s after each of them.
- **Animals.** `mood` tells the animals of the woods the state after each look: `rise` (spare time), `hold`, `pause` (load) or `fall` (load for 6 s). A chase and the rest of 60 s do not count for it ([B58](#b58-the-animals-of-the-woods-req-092)).
- **Card.** The game asks for the time of every eighth picture, collects the answers while it runs, and deletes each question once.

**Test hook.** `window.__game.npc.states` lists every car (`id`, `state`, `x`, `z`, `heading`, `speed`, `room` left on its lane, `flash` of the headlights) and every person (`id`, `state`, `x`, `z`, `heading`, and `shout`, the line in their bubble or `null`). `window.__game.npc.drawnBubbles` counts the bubbles drawn in the last frame. `window.__game.audio.shouts` counts the shouts that reached the sound, also while muted. `window.__game.npc.events` holds the latest 64 reactions (`honk`, `pass`, `flee`, `look`, `greet`) with the simulated time and place. A honk also has its `reason`, `pattern`, `variant` (the type of the car) and `seconds`. `createNpcLayer` takes an optional `onHonk` callback, and `main.ts` plays the horn with it. The `?teleport` hook takes an optional start speed for the car, so the e2e test can roll the car at a person.

**Checks.** Unit tests: [carAi.test.ts](../tests/unit/npc/carAi.test.ts), [pedestrianAi.test.ts](../tests/unit/npc/pedestrianAi.test.ts) and [simulationAi.test.ts](../tests/unit/npc/simulationAi.test.ts). [fullLinks.test.ts](../tests/unit/npc/fullLinks.test.ts) has the rules at junctions and three places of the shipped map that locked before. [walkRound.test.ts](../tests/unit/npc/walkRound.test.ts) has the ways round things. The first three test each threshold on both sides: 2.9 s and 3.1 s, 39 m and 41 m, 7.9 m and 8.1 m, 0.9 m/s and 1.1 m/s, 24.9 m and 25.1 m, 1.9 m and 2.1 m. [pedestrianSafety.test.ts](../tests/unit/npc/pedestrianSafety.test.ts) drives the car straight at four people at 10, 50 and 200 km/h. It checks every step that the gap between the car body and each person stays above 0, and that each person was more than 2 m from the car's line while the car was beside them. It also checks a wall on one side and a narrow alley. The e2e test is [npc_ai.spec.ts](../tests/e2e/npc_ai.spec.ts). It runs the production build in real time. It parks the player's car 30 m ahead of a moving traffic car. The car must honk, then pass or wait. Then the test rolls the car at a person at 40 km/h. The person must jump more than 2 m from the car's line. The REQ-031 test rolls the car at a person at 50 km/h from 14 m. In every frame for 1.5 s it measures the gap between the car body and the person. The person must end more than 2 m from the car's line, the gap must stay above 0, a bubble with a line must show, a shout must reach the sound and the car's health must stay 100. Lane geometry and frame timing vary, so each check tries up to six cars or people.

#### Blocked streets (REQ-028)

A wreck, a car that has broken down or the parked car of a player must not stop a street. The rules are in [traffic.ts](../src/npc/traffic.ts), what the drivers know is in [blockage.ts](../src/npc/blockage.ts), and the arc of a turn is in [turnRound.ts](../src/npc/turnRound.ts). The choices are in [A-420 to A-422](requirements.md#assumptions-to-confirm).

1. **Look.** The first car stands 3 s before the thing, because it may drive on. From then on the others know it, and they look for a way from 14 m on without a stop. In one step only one car looks. After 60 questions to the walls it begins no new way in this step and goes on in the next one. It remembers for 5 s which ways the walls close.
2. **Go round it on the road.** The first choice is the opposite lane, or the free part of the own lane, at normal speed. This is the rule of [solid things](#only-houses-hold-req-059).
3. **Go round it slowly.** Otherwise the car drives at 3.5 m/s at most and needs 15 cm on each side. It leaves its lane by up to 6 m, also over the verge. Several wrecks in a row are one thing. The way is good only when the outline of the car touches no wall, tree, parked car or wreck on all of it, and nobody stands there. The outline has the true size of this vehicle. It counts straight and turned, as the car turns while it moves sideways, at full speed and at a creep. A way that is free only at a creep, between walls or between two wrecks, is taken at 0.5 m/s while the car moves sideways. A thing less than 2.5 m beyond the end of the way belongs to it, or the car would stand before that thing beside its lane. Without a grid of walls (`TrafficInput.wall`) the car stays on the road.
4. **Take turns.** Who comes towards the thing and can still stop lets a waiting car through when that car asks for the way. A car asks after 4 s. The side that has stood longer goes first, and a car that queues keeps the time that it has stood. So both directions flow. A car on its way keeps the other lane free up to the place where it comes back, and nobody starts a way that meets this one.
5. **Close the street.** Where no way is free, or nobody has let the car through for 20 s, the lane counts as closed for 60 s. So does each lane from which every way leads into it. A van or a bus closes it only after 20 s, because a car may still get past. A car that has found no way for 20 s counts as a thing itself, so smaller cars go round it, too. Then somebody looks again. When the thing is gone, the lane is open at once.
6. **Take another street.** A car whose way leads into a closed lane takes another one at the last junction. No new car appears on a closed lane, or within 40 m of a car on its way round.
7. **Mind the people.** Beside the road people walk on both sides of the car. It stops for everybody whom its outline would touch on its way. People keep out of the distance that it needs to stop. When it has stood for them for 3 s, they also leave it the next 1.5 m.
8. **Turn round.** A car before the closed place drives an arc back onto the other lane. It backs up by 4, 8 or 12 m first when that is needed, for example out of the gap between two wrecks. It starts at 3.5 m/s at most, and its whole arc is kept free. It waits when somebody walks into the arc. The larger vans and the bus do not turn round.
9. **Leave, as the last resort.** A car that has stood in the jam for 40 s goes away when no player sees it and it is 60 m or more from each of them. Wrecks out of view go by the older rule of [thrown cars](#b31-thrown-traffic-cars-req-039).

- **At a junction** the car claims the junction before it goes round a thing there. When the light turns red or amber on its way and it can still stop, it gives the claim back and stops. One that has broken down holds nobody whose way leads round it.
- **On the way** the car checks each step. It does not move, sideways or ahead, where its outline would touch somebody. While it moves sideways it also asks the walls, as its speed may be between the two that were tested. When somebody holds it for 5 s, it looks for another way. A way on which it did not move is not taken again for 5 s; without another one it goes back to its lane. When only a wall holds it for 5 s, it goes on all the same, as it cannot stand there for good. In one step it turns by 0.1 rad at most, in the picture and in its outline. Outlines may meet by 5 cm at most, so nobody hangs on a corner for good. The cars on the lanes do not drive into one that stands beside its lane. One that was hit while it passed counts as a wreck.
- **Round a corner.** A lane is a chain of straight pieces. A car beside its lane takes its side from the line between the places 2 m before and 2 m behind it, also from one lane to the next. So it moves in a curve and does not jump.
- **What stays.** A car inside a one-way junction has no way out when wrecks lie before it and posts or walls stand on both sides. It waits until the wreck is gone or nobody looks. The queue behind it takes other streets.
- **Checks.** [blockedStreets.test.ts](../tests/unit/npc/blockedStreets.test.ts), [passOutline.test.ts](../tests/unit/npc/passOutline.test.ts), [passRules.test.ts](../tests/unit/npc/passRules.test.ts), [blockage.test.ts](../tests/unit/npc/blockage.test.ts), [turnRound.test.ts](../tests/unit/npc/turnRound.test.ts) and [jamCars.test.ts](../tests/unit/npc/jamCars.test.ts). Numbers: [perf.md](perf.md#blocked-streets-and-cars-everywhere-req-026-req-028).

#### Reactions in the street (REQ-088)

Who speaks about what the player does. The rules are pure; `life.ts` puts them to work in the game. The scenes of the tests have none of it. The numbers are first guesses ([A-88](requirements.md#assumptions-to-confirm)).

| File | Job |
|---|---|
| [nearMiss.ts](../src/npc/street/nearMiss.ts) | Whom the player narrowly missed. |
| [incidents.ts](../src/npc/street/incidents.ts) | What counts as one incident, so that people speak of it once. |
| [witness.ts](../src/npc/street/witness.ts) | Who saw the player break something. |
| [voices.ts](../src/npc/street/voices.ts) | One long line at a time: who may speak, and which line. |
| [startRules.ts](../src/npc/street/startRules.ts) | The small rules that the start code shares: when a crash is a new one, who speaks Polish, how often a short shout sounds. |
| [longBubbles.ts](../src/npc/street/longBubbles.ts) | Up to 4 long speech bubbles with 3 rows of 22 columns, wrapped by word and grapheme, in one draw call. |
| [lines.ts](../src/npc/street/lines.ts) | The long lines in German and Polish, by occasion. |
| [smokeBreak.ts](../src/npc/street/smokeBreak.ts) | The driver who smokes: the times, the arm, and the drawn cigarette with its smoke. |
| [life.ts](../src/npc/street/life.ts) | Takes what happens in the traffic to the rules, and what is said to the bubbles, the subtitles and the sound. |
| [open.ts](../src/npc/street/open.ts), [feature.ts](../src/npc/street/feature.ts) | Load all of this after the first picture, and make it new for each new layer of people. |

- **Near miss.** Somebody jumped away from the player's vehicle at 15 km/h or more, its back passes them within 3.5 s, and the gap was at most 2.2 m. A player who gets as slow as 3.6 km/h before that has missed nobody.
- **One incident.** Near misses up to 2 s after the last one belong together, and so do breaks up to 3 s after the last one and 25 m from it. The person with the smallest gap speaks; a line about damage fits the greatest one. Contacts with a car are one crash up to 8 s after the last one, and as long as its driver is outside. The log keeps 32 incidents. Water, paint and hits on police cars never enter it.
- **Witness.** They see 35 m far and 100° to each side, with no house between. At most eight people are tested, the nearest first. There are 6 s between two witnesses, and somebody who spoke in the last 20 s comes last.
- **Voices.** The order is: a yell; a witness; the dent and the cigarette; the afterthought; other complaints. A yell waits 6 s and cuts a lower voice off. The line of the cigarette waits without limit, a witness 6 s, the dent 3 s, the afterthought 4 s, other complaints 2 s; then the line is dropped. A witness who is cut off says the same line once more after the yell. When that is cut off too, they give up, so a row of yells does not hold them in the street. A line lasts 2 to 5 s by its length, then there is 0.5 s of silence. No line comes again before all lines of its list were used. One speaker in six is Polish; the line of the cigarette is always German.
- **Sound.** A long line sounds as talk, the afterthought as muttering ([the later sounds](#the-later-sounds-req-086)).
- **The spoken line.** "erstmal eene rochn" is a file, `web/public/sounds/driver-smoke.wav` (65 kB). [main.ts](../src/main.ts) loads it once, in the queue after the first picture. [smokeLine.ts](../src/audio/smokeLine.ts) plays it at the level of its distance. A yell that cuts the line off, the police, a mute and a hidden page end it within 30 ms. Without the file the driver talks without words. `window.__game.audio.probe.smokeLine` says which of the two sounded last. The file is 2.02 s long and its bubble stays for 2.28 s; a [test](../tests/unit/audio/smokeLine.test.ts) compares them.
- **How the line is made.** Since 2026-12-29 [make_voice_line.py](../tools/make_voice_line.py) gives [Piper](https://github.com/OHF-Voice/piper1-gpl) the sounds as phonemes, because it reads "eene" wrongly as a word ([D-056](decisions.md#decisions)). Its voice `de_DE-thorsten-medium` is a younger man. The script makes the mouth 6 % larger, so every note of the vowels is lower, makes the voice rough and breathy, and puts a sigh before it. [Rubber Band](https://breakfastquay.com/rubberband/) lowers the pitch by 3.5 semitones, lets it fall and tremble, and keeps the vowels. [FFmpeg](https://ffmpeg.org/) lifts the quiet "ch" and writes 16,000 Hz. All of them are open source and run only on the computer of who makes the file. The same versions give the same file. [How to make or replace it](assets.md#sounds).

  | Measured | v0.39.0 (eSpeak NG) | Piper, not made older | Now |
  |---|---|---|---|
  | pitch, median, and range (5 to 95 %) | 85 Hz, 58 to 103 | 124 Hz, 86 to 158 | 93 Hz, 65 to 115 |
  | change of the pitch in 10 ms (median): 0 is a machine | 0.10 semitones | 0.25 | 0.25 |
  | tone against noise: lower is rougher | 9.7 dB | 9.2 dB | 7.3 dB |
  | "e" in "eene": first two notes of the mouth (formants) | 411 and 2,104 Hz | 274 and 2,084 Hz | 340 and 2,029 Hz |
  | "o" in "rochn": first and third formant | 558 and 2,817 Hz | 592 and 2,437 Hz | 558 and 2,347 Hz |

  The new voice is a little higher than the old line, but lower than Piper alone. The spectrogram of the old line shows flat, evenly spaced bands, as a machine makes them. The new one has the moving bands of a voice. Nobody has listened to it yet.
- **Bicycle.** It moves no car. When it runs into one at 5 km/h or more, the driver gets out as after a crash (`simulation.bump`, [test](../tests/unit/npc/softTouch.test.ts)).

**Check it.** Run `npx vitest run tests/unit/npc/street`. All tests pass. To see the cigarette after each crash, add `?smoke=1` to the address.

#### Dogs on a leash (REQ-087)

The rules and the look of the dogs. They come with the [life of the street](#reactions-in-the-street-req-088). Nobody has a dog in a layer of people without `fenceBetween`. The numbers are first guesses ([A-87](requirements.md#assumptions-to-confirm)).

| File | Job |
|---|---|
| [dogWalkers.ts](../src/npc/dogWalkers.ts) | Who has a dog, and when they walk, jog and pause. |
| [fenceBetween.ts](../src/street/fenceBetween.ts) | Is a fence or a hedge between two places? It knows the torn openings. |
| [dogs.ts](../src/npc/street/dogs.ts) | The way and the pace of each dog, and the leash. |
| [dogModel.ts](../src/npc/street/dogModel.ts) | The three breeds and the leash in one mesh: German shepherd, poodle and Chihuahua. |

- **The dog follows the trail of its walker** ([D-046](decisions.md#decisions)). It keeps 0.45 m to the left and 0.35 m behind. The leash is 1.4 m long and goes round the walker.
- **No fence between the two.** A walker with a dog takes no path that a hedge crosses; [a fence closes a path for everybody](#fences-stop-people-on-foot-req-018). A dog that a fence cuts off is off the leash until it is back. After 10 s it returns when nobody looks.
- **People stay the same.** A dog pushes nobody, stops no car and draws no random number.

**Check it.** Run `npx vitest run tests/unit/npc tests/unit/street/fenceBetween.test.ts`. All tests pass.

### B24. Road surfaces and ground contact (REQ-017, REQ-032)

[The road builder](../pipeline/roads.py) reads the [two ALKIS district ZIPs](research.md#152-official-street-areas-alkis-tatsächliche-nutzung)
from `<raw-directory>/alkis/`. Run `python -m pipeline build --raw <raw-directory> --out <output-directory>`.
The builder clips the OSM carriageway envelope to the ALKIS street area. The envelope uses
a mapped carriageway where it fits, then OSM width, lane count or class default, with 0.20 m
per side for the estimated widths. It keeps existing lane centres clear where the parcel permits.
The builder reserves space for attached sidewalks by side and retains separately mapped
sidewalks. Tagged roadside parking bays get paving at road height. Unused parcel space
gets grass.
Junction corner radii are 4 m on residential and service roads, 6 m on tertiary
roads and 8 m on major roads. The widest class determines the radius at a shared junction.
Where OSM tags two opposing carriageways of the same road, the divider between their
lanes stays grass. Cross streets and junction arms cut openings through the divider.
It cuts kerb ramps before slicing tiles and triangulates on a centimetre grid.

The world manifest points to `roads.bin.gz` alongside the street signs and traffic graph.
Lane and junction paths keep their OSM positions where the drawn asphalt covers them.
A path that leaves the asphalt is pulled onto it, 0.12 m inside its edge, wherever the
asphalt is within 2 m. A path farther away keeps its mapped route. The walking links are
clipped to the drawn asphalt. In the 1 km slice, 9 of 3,890 lane vertices are off asphalt
(0.23%). Including junction curves, 9 of 13,360 are off asphalt (0.07%). The only lane
stretch off the asphalt for more than 2 m is the Schneiderhofstraße railway underpass,
a mapped tunnel the world does not draw. Street-name posts and street furniture clear the
road mesh. A hedge or fence is clipped by half its drawn width plus 2 cm, so no footprint
lies on the asphalt. Car signals stand near the asphalt edge. A pedestrian signal stands
0.6 m beyond the asphalt edge of its own crossing, on its own side. A head without a
crossing edge within its reach is left out. Signal poles stand at least 0.5 m apart.
Each stop bar is clipped to the asphalt before its signal head and graph stop are kept,
so every signal approach has one bar. Crossing bars use the drawn asphalt as their clip
area, and the graph keeps the traffic-lane approach offsets from the signal build.
An ALKIS parcel without a crossing car way keeps its mapped OSM road area, or becomes
asphalt as a whole when none is mapped. The flat verge and the asphalt are noded together
on the centimetre grid in each tile, so their triangles share one boundary and do not
overlap.

**Trees and the road ([REQ-037](requirements.md#requirements)).** A tree whose trunk
centre is within 0.5 m of the carriageway or a driveway moves to the closest point on the
decimetre grid within 3 m that lies on a verge, sidewalk or flat verge and keeps 0.52 m from
the road. A tree with no such point is dropped. On the 2026-12-14 data, 152 trunks touched the
road and 203 stood within 0.5 m. 104 moved and 99 were dropped; 95 of the dropped trees had
no verge or sidewalk within 3 m. The world shipped 11,963 trees before REQ-049; with the
Markgrafenschule circle it shipped 26,027, and with the Feldbergschule circle it ships 31,102. Each tree keeps its height
and its byte in `tree-landclass.bin`.
The road mesh combines ALKIS geometry (CC BY 4.0) with
OSM data (ODbL 1.0). Both sources are linked in the Sources dialog.

The client drapes the
road data over the terrain and batches nearby geometry by material in a Web Worker. The
render thread keeps the previous batches until the worker sends the replacement buffers.
Between 85 m and 115 m
from the camera, the detailed surfaces fade into the orthophoto. They are blended over it before all other see-through things (`renderOrder` -3, paint -2), so a far street shows no dots from the air. The [road textures](../web/public/textures/roads/)
are credited in the Sources dialog. The asphalt uses [Clean Asphalt from Poly Haven](https://polyhaven.com/a/clean_asphalt)
(Dimitrios Savva, CC0 1.0). [The material shader](../src/roads/materials.ts) adds world-space wear
and patches, with darker tyre tracks that fade across new repairs. It is project code under
[GPL-3.0-or-later](../LICENSE).

**The worn street of high quality (REQ-079).** `kerbside` in [mesh.ts](../src/roads/mesh.ts) lays a strip 60 cm wide beside each kerb of a street, in the road worker and without a new world file. The strip is a surface of its own, `gutter`, between the asphalt and the paint. So it costs one draw call and no picture. The stored offset across the road could not place it: only 37 % of the kerbs are within 20 cm of the edge that this offset gives.

- **Drain covers:** one for each 28 m of kerb, evenly along it and away from its ends, 5,408 in the world. Where the kerb is lowered for a driveway or a crossing there is none.
- **Repairs:** one for each 45 m or so, 1.2 to 3.4 m long, square to the kerb, 2,267 in the world. They cover 1 % of the asphalt.
- **Dust and fallen leaves:** most of them in the corner below the kerb. Leaves go before they are smaller than a pixel.
- **Asphalt:** a seam of bitumen between the two lanes. It goes before it is thinner than a pixel, and so do the slots of the drain covers.

The strip follows the ground every 2 m and lies 2 cm above the asphalt. It writes no depth, so the markings over it stay whole. Low quality has neither the strip nor the new shader. To change the numbers, edit `GULLY_SPACING` in [materials.ts](../src/roads/materials.ts) and `REPAIR_SPACING` in [mesh.ts](../src/roads/mesh.ts).

**The manhole covers of high quality (REQ-079).** Each cover is one square of two triangles in the mesh of the markings, along the slope of the street. The shader in [covers.ts](../src/street/covers.ts) draws on it a round cover of dark cast iron with raised studs, its frame and a ring of concrete. So it costs no picture and no draw call. The studs become one grey before they are thinner than two pixels, and a cover fades out before it is less than a pixel high. A cover takes the shadows; the painted lines do not. Low quality keeps its hexagons and its shader.

[Turnerstraße and Reiherweg](img/streets-turnerstrasse.png) show the start junction.
[Wasserburger Landstraße and Turnerstraße](img/streets-wasserburger-landstrasse.png)
show the main road junction. [Kästlenstraße and Scheibenwiesenweg](img/streets-residential.png)
show a residential junction.
[The mesh tests](../tests/pipeline/test_alkis.py) check for overlapping asphalt triangles
in a 40 m square at each of those two junctions and at Kästlenstraße and Scheibenwiesenweg.
[The browser budget test](../tests/e2e/smoke.spec.ts) checks high-quality startup and driving
through a static shadow update. The files of the shipped world are 38,198,953 bytes together, with the manifest (0.39.4).
See [the width and sidewalk measurements](research.md#street-width-and-sidewalk-check).

[The surface query](../src/roads/height.ts) returns `carriageway` on vehicle asphalt and
crossing paint, `sidewalk` on pedestrian paving, walking asphalt and kerb tops, and
`other` on grass and outside the road mesh. The query also gives the surface height
for walking, driving and placing street objects. It uses the highest surface at an overlap.
Outside the road mesh, ground contact follows the terrain triangles. See [A-9](requirements.md#assumptions-to-confirm)
for the tolerance between contact and the drawn surface.

The car samples the ground under each of its four wheels. Each wheel rises or drops to its
own sample, and the body tilts by the slope between the wheels, so every tyre touches the
drawn kerb or road ([car model](../src/car/model.ts), `groundCarModel`). The walker figure
is sampled again where it is drawn between two steps.

The drive force depends on the ground (REQ-027, [A-24](requirements.md#assumptions-to-confirm)).
Before each 60 Hz step, [the car session](../src/car/session.ts) asks the surface query
for the ground under the car centre. [The physics](../src/car/physics.ts) (`surfaceTraction`)
passes on the full engine drive force on `carriageway` and half of it on `sidewalk` and
`other`. Braking, engine braking and the air and rolling resistance do not change. From
standstill at full throttle the car reaches 50 km/h in 210 steps (3.5 s) on the carriageway
and in 436 steps (7.27 s) off it, a ratio of 2.08. The ratio is not exactly 2 because the
resistance stays the same. Without road data the car keeps the full drive force everywhere.
The test hook `window.__game` shows the ground as `car.surface` and the step count as `ticks`.

The builder reads more than the highway ways:

- Crossing nodes (`highway=crossing`) lend their `crossing`, `crossing:markings`,
  `crossing_ref`, `kerb` and `kerb:height` tags to the crossing way that passes through
  them. Tags on the way win. A crossing node with no crossing way gets a crossing line
  across the road, 1 m beyond the default edge on each side. It gets markings and a kerb
  zone, but no paving.
- Kerb nodes (`barrier=kerb`, `kerb=*` or `kerb:height`) lower the kerb within 0.9 m.
- `area:highway` polygons need no `highway` tag. Vehicle classes are carriageway polygons
  (width rule 1). `pedestrian` and `footway` are walking surface, never carriageway.

[tools/fetch_osm.py](../tools/fetch_osm.py) downloads these nodes and areas.

Kerbs that run along a tile edge belong to the tile east or south of that edge, so each
wall is built once. The [walking graph](../pipeline/roadgraph.py) keeps walking links at
least 0.1 m off the drawn vehicle asphalt. A stretch of a path over the asphalt of at most
15 m between two walkable parts becomes a crossing link. A longer stretch, or one at the
end of a path, is dropped. Loose ends never snap across the asphalt.

### B25. Look: world format 2 client, sky, light and post-processing (D-023)

Added on 2026-12-15 after the owner asked to make the world pretty ("textures and shaders, and stuff"). The decision is [D-023](decisions.md#d-023-look-quality-setting-sky-light-and-post-processing).

**What the client does with world format 2** (code in `src/look/`):

1. Loads and unpacks `buildings.glb.gz` with `EXT_meshopt_compression` through three.js' `MeshoptDecoder` (D-009). Since step 45 [our own reader](#b46-work-only-for-what-changes-req-073) takes the file apart.
2. Picks the building material by its glTF name: `Walls`, `Roofs`, `Plinths`, and merges the parts of each material into one mesh (one draw call each; every part spans the whole slice, so none could be culled).
   - Walls use the building ID for a stable plaster colour across mesh parts. The shader adds the CC0 finish ([B30](#b30-house-facades-and-roofs-req-033-and-req-034)), baked eave occlusion, ground occlusion `1 − 0.35·exp(−v/1.5)`, and windows per storey and bay (D-010). The glass reflects the sky light.
   - Roofs: the measured roof colour, CC0 flat tiles laid along the slope of pitched faces, gravel on flat roofs.
   - Plinths: a band of grey CC0 render with its baked ground occlusion.
3. Builds the ground in patches of 512 × 256 m, each half an orthophoto tile. The cuts follow the edges of the tiles, because a patch shows one tile only and the terrain begins in the middle of one. A [test](../tests/unit/look/ground.test.ts) checks this with the manifest of the real world. A patch is drawn in squares of 128 m. Each square has four levels of detail (every 2 m, 4 m, 8 m and 16 m) and picks its own ([B46](#b46-work-only-for-what-changes-req-073)). Coarser squares keep 2 m samples at their edges to meet finer neighbours without gaps. The finest level of a patch is built when the player comes near; until then the second one stands in for it (REQ-069).
4. Streams the 0.4 m tiles within 400 m of the camera and frees them beyond 600 m (low: 250 m and 400 m). A patch shows the 4096 px overview until its tile has loaded.
5. Makes the ground near the camera of parts: grass, forest floor, soil, gravel, paving and asphalt (see "The ground near the player" below).
6. Joins `trees.bin` (6 bytes per tree) and `tree-landclass.bin` into the 8-byte records the tree code reads. The joined records are byte for byte the `trees.bin` of world format 1 (12,062 trees, same order and forest classes) before the REQ-037 road clearance. The clearance left 11,963 trees; since REQ-069 the world ships 31,102 trees in three circles.
7. Keeps the other layers of the game as they are: roads, the bushes, the tree impostors and their textures, street signs, traffic and the shadow cells. Format 1 culls its 200 m terrain tiles by hand ([D-021](decisions.md#d-021-cull-terrain-tiles-and-tighten-road-contact-queries)). The look's 88 ground patches are one draw call each and draw only their squares in view ([B46](#b46-work-only-for-what-changes-req-073)).

Set quality with `?quality=low` or `?quality=high`. The browser stores the choice. See [D-023](decisions.md#d-023-look-quality-setting-sky-light-and-post-processing) for the defaults and capability check.

| | low | high |
|---|---|---|
| Sky | two blues, the sun and one read of a small picture of clouds | the `Sky` of three.js 0.187.0, drawn darker than the light that it gives, so it is blue, with the sun and two reads of the clouds |
| Light | hemisphere 1.65 + sun 2.1 | sun 4.0 + hemisphere 1.6 + sky light from a PMREM environment (0.05) |
| Contact with the ground | none | a soft dark patch below people, dogs, wild animals, cats, the player's vehicle, trees, houses and hedges ([contact.ts](../src/look/contact.ts)) |
| Fog | exp2, fixed colour; less of it from above | the same, in the sky's horizon colour (aerial perspective). The sky dome blends to the same colour after tone mapping, as three.js does with fog, so the horizon and the mist meet without a seam. |
| Ground | 0.4 m tiles within 250 m, the bare photo | 0.4 m tiles within 400 m, made of parts near the camera |
| Output | native multisampling, our tone curve and sRGB | the same |

**One state of the light** (REQ-079). [light.ts](../src/look/light.ts) holds the direction, the colours and the strength of the sun and of the sky. The shadows, the sky, the rooms and the reflections of the cars read it. To change the light while the game runs, call `light.set({ … })`. With the next picture all maps are drawn again, also while the player stands still, the haze and the exposure change, and the cars mirror the new light. The baked light of the sky stays that of the day; the state only sets its strength. The sun stands in the south-west, 55° high.

#### Day and night (REQ-075)

[timeOfDay.ts](../src/night/timeOfDay.ts) switches between day and night. The night is a part of its own that loads when it is chosen ([open.ts](../src/night/open.ts)).

- **The day sky.** [clouds.ts](../src/look/clouds.ts) has one piece of shader with the sun and the clouds. Low and high draw it over their own blue ([daySky.ts](../src/look/daySky.ts)). Code makes the picture of the clouds once, with the light on them. The clouds drift; no light of the world changes with them.
- **The switch.** It loads the night, has its shaders built, puts the night sky in place of the day sky and sets the light state. Nothing is baked. The next picture draws the cached shadow maps once. When the night does not load, the day stays and the player reads why. Without the stars the night has the moon alone.
- **The light of the moon.** [moonlight.ts](../src/night/moonlight.ts) has all numbers. The moon takes the place of the sun, so it casts the shadows. It stands lower, so the far shadow map gets more depth ([shadows.ts](../src/shadows.ts)). Low has no light from the dome, so its fill is twice as strong at night (`nightFill` in [atmosphere.ts](../src/look/atmosphere.ts)).
- **The night sky.** [dome.ts](../src/night/dome.ts) draws the dark blue, the light above Munich and the moon with its phase. [starField.ts](../src/night/starField.ts) draws the stars in one draw call.
- **The lamps.** No lamp is a light of three.js, because each of those would slow down every material. There are three parts, and [lamps.ts](../src/night/lamps.ts) fills them for each picture:
  1. *A map of the light from above* ([lampMap.ts](../src/night/lampMap.ts)): 512 × 512 pixels for 256 m around the camera, and up to 1,024 m in flight. Each street lamp is a round pool in it, each driving car a beam, and all are one draw call. The colour holds the light. The alpha holds the height of the ground, so that roofs and tree tops stay dark. A card that cannot draw into half floats gets a map of bytes with a fiftieth of the light, and the shaders multiply it. So the beam of a driver who flashes still fits, and a street lamp has 23 steps from dark to bright.
  2. *The light in the shaders* ([lampLight.ts](../src/look/lampLight.ts)): each lit material reads this map once. The headlamps of the player are a cone that the same piece of shader works out. All materials share one list of numbers and one place for the map. three.js hands both on by reference; a [browser test](../tests/e2e/scenes/lamps.spec.ts) proves it, because an update of three.js could end that.
  3. *Cones and halos in the air* ([glow.ts](../src/night/glow.ts)): one draw call for all of them.
- **The lamps shine only while the street is drawn.** `look.render` switches them on before its picture and off after it. By day, in the rooms and in the pictures of the far trees the strength is 0 and the shader skips the lamps. So the day looks exactly as before. An error in a lamp switches them off, and the game goes on.
- **Who shines.** Street lamps come from `eachLamp` in [street/index.ts](../src/street/index.ts), which leaves out bent and broken ones. The beams of the traffic come from the lanes, so a car behind the camera lights the street too. Halos and tail lamps come from the buffers that draw the cars: a car without a driver is dark. [vehicles.ts](../src/night/vehicles.ts) has the places of the lamps of the player's five vehicles, and works out those of each car of the street from [carDesigns.ts](../src/cars/carDesigns.ts). A dent moves the glass of the red car, the buggy and the bus, so the lamps of these three are in the middle of their glass as it is now. The places are read again only after a dent or a repair. The lamps shine only while the player sits inside: not in a vehicle left in the street, and not in the [arrest scene](#the-arrest-scene-req-061) once the player is out.
- **A taken car** ([REQ-098](requirements.md#requirements)) shines as the red car does, from its own lamps. `spec.taken` says which type it is. The glass in its paint glows while `seat(true)` holds, because the shader takes the driver from `instanceLamps`. A broken front is the uniform `carHeadlamps` of [carMaterial.ts](../src/cars/carMaterial.ts): the night sets it to 0 for its picture only, so the day does not see it and no shader is built.
- **Blue lights.** While a blue light of the police is lit, it is one more pool in the map with a radius of 11 m. Its middle lies 2.5 m to the side of the lamp. The two lights take turns, so the shine swings from side to side. [lamps.ts](../src/night/lamps.ts) finds the lights by the name `blue light`, those of a chase and those of the player's police car. Give this name to a new one.
- **Left vehicles.** The vehicles that the player has left are dark: `left` in the sources of [lamps.ts](../src/night/lamps.ts) lists them.
- **Limits.** The light of a lamp passes through walls and cars. A dented car that is drawn on its own has the beam and its halos, also those of its broken lamps. A car that is thrown off its lane has none.
- **Things that no light falls on**, such as traffic signs, smoke, steam and the mark of an errand, follow one shared number, `unlit` ([unlit.ts](../src/look/unlit.ts)). Give it to each new thing of this kind.
- **Lit windows.** [windowGlow.ts](../src/night/windowGlow.ts) is a part of the wall shader ([facadeMaterial.ts](../src/look/facadeMaterial.ts)). It is always there, and the uniform `lookNight` switches it on, so no shader is built at the switch and by day the walls stay the same to the pixel. The number of the house, the wall, the storey and the column decide if a window is lit and in which light. The walls of a house differ by the width of their bays. From 90 to 160 m the windows fade into the mean glow of their wall, or they would flicker. Schools, shops, offices and halls have few lit windows, in cold light. Those are the houses with wide windows and the 141 whose tag in OpenStreetMap says so (`PUBLIC_TAGS` in [houseRules.ts](../src/look/houseRules.ts)). The mark for the shader is a quarter that is added to the number of storeys, so it needs no number more for each point. A shop that only [shops.json](../web/public/world/turnerschule/shops.json) knows has no mark. It costs no draw call and reads no picture.
- **Rooms.** In a house the lamps of the room burn at night: its light stays that of the day, the view from the window is nearly black, and there are no spots of the sun ([house.ts](../src/inside/house.ts)).
- **Light of the street lamps in a room.** Rooms have places of their own. The lamps shine only in the picture of the streets: `rest()` in [lamps.ts](../src/night/lamps.ts) switches them off right after it.
- **Looking up.** [orbitCamera.ts](../src/game/orbitCamera.ts) turns up to 45°. At the ground the camera stops and the point that it looks at rises.

To see the night, choose Options > Time of day > Night, or open the page with `?time=night`. It works when the moon stands in the south-west above Turnerstraße. The choice in the options holds for the next visit; the one in the address does not. To take the night away from the players while a part of it is missing, set `COMPLETE` in [timeOfDay.ts](../src/night/timeOfDay.ts) to false.

**The ground near the player** (REQ-079). On high, the photo gives only the colour. [groundMaterial.ts](../src/look/groundMaterial.ts) does this for each pixel:

1. **Tone of the photo, at every distance.** A curve lifts the shadows of the photo and bends all that is brighter than dry grass: no ground reflects more than about a third of the light. So there are no white patches at the houses. Lawns get a little greener.
2. **What lies here, up to 110 m.** The land-class mask knows lawns, woods and paved land. The gardens have no class. There the photo decides: green is lawn, brown is soil, bright grey is paving, darker grey is gravel. The dark shadows of the photo count as lawn. The colour is the mean of about 2 m of the [overview photo](../web/public/world/turnerschule/ground.webp), which has no edges between tiles. So nothing jumps when a sharper tile arrives.
3. **The parts.** Each part has its own colour. The photo changes it only a little. Lawn, leaves and asphalt use the CC0 pictures in two sizes, turned to each other. A picture whose part has no share in a pixel is not read.
4. **Soft edges.** Tufts and stones push the edges to and fro by up to 0.8 m.
5. **Fade.** From 30 m to 110 m the parts fade into the photo with the tone of point 1. Both have nearly the same colour, so no ring shows. Stones and tufts are not read beyond 70 m, where they are an even grey.

Stones, tufts, soil and wide patches come from one picture of 512 × 512 pixels that [groundPattern.ts](../src/look/groundPattern.ts) makes in short steps while the world is built (`buildLook` in [world.ts](../src/look/world.ts)). It goes to the graphics card before the first picture. Each channel has the mean 127.5 and no wide spots, so far away it is an even grey and does not repeat in the view from the air. The green verges beside the streets belong to the [road materials](../src/roads/materials.ts).

To check it, run `npx vitest related --run src/look/groundMaterial.ts src/look/groundPattern.ts` and `npx playwright test --project=scenes tests/e2e/scenes/ground.spec.ts`. Both pass, and the second one prints the shares of pale and green pixels of a lawn between the houses.

**Contact with the ground** (REQ-079). Two instanced meshes hold the patches within 60 m of the camera, one for what stands and one for what moves: two draw calls and no texture. What stands is chosen again after 8 m; the ground below it is worked out once. What moves writes its slots for each picture (the part `contact` in [frame.ts](../src/game/frame.ts)); people farther away take no slot. There are 192 slots, three times the most that were near and in view with 600 people; when more are near, the nearest get them and the last ones fade (REQ-091). The patches of what moves lie 3 pixels nearer in depth than the ground, because the streets come up to 2 pixels nearer and hid them from about 20 m on. The shade of the player's vehicle follows the ground: where that bends more than 3 cm, the shade is cut into slices of about 1 m, at most 24 slots besides the 192. A slice ends at the edge of a ramp, and the next one lies on the ground below. Each end is as dark as the bottom of the vehicle is near to the ground there: on the ground the vehicle lies on its wheels, in the air it is level ([test](../tests/unit/look/contact.test.ts)). The shader is built while the game loads, with those of the rest of the scene. The mesh is drawn after the streets and their paint and before the tyre marks (`renderOrder` -1.5). The patch of a felled tree or of an opening in a hedge goes. The parked cars and the traffic have their own dark ground ([B54](#b54-bodies-of-the-traffic-cars-req-077)). The code is a part of its own that only high loads. The same part makes the [shadows of the sun](#b18-performance-devices-and-look-research-2026-12-14) of cars, people, fences and hedges, because it is told of the same things.

The world keeps the 4096 px overview of format 1 (`GROUND_SIZE` in [rasters.py](../pipeline/rasters.py)), so far ground stays at 0.54 m per pixel. The pipeline builds that file byte for byte as it is shipped. The world data with the street life of B26 and the ALKIS street shapes of B24 is 38,198,953 bytes with the manifest (0.39.4), below the 50 MB limit of [D-019](decisions.md). The 1280 px orthophoto tiles retain the source resolution near the camera.

**Draw calls and triangles.** The look sets `renderer.info.autoReset = false` and resets the counters at the start of each frame, so they cover every pass of the frame: shadow maps, the sky and one-off texture work such as the PMREM conversion of the car's reflection map on the first frame. The game resets them again after the setup renders (sky light, tree impostors). [perf.md](perf.md#look-d-023) has the numbers.

**Captures.** The scene captures and the profiling run wait for the ground tiles around the camera (`settled()` in [ground.ts](../src/look/ground.ts)), so each run shows the same ground.

Open the page with `?quality=high`, then with `?quality=low`. High shows sky, windows and textured ground near the camera. Run `npx playwright test --project=scenes tests/e2e/scenes/look.spec.ts` for the three fixed views of [REQ-023](requirements.md#requirements); it passes when the sky, fog and window probes and the reference images match. Inspect `window.__look.tiles` to see which orthophoto tiles loaded. Add `?view=x,y,z,tx,ty,tz` to start in fly mode at a fixed camera for screenshots.

### B26. Street life and the speed cameras (REQ-021 and REQ-022)

[Fetch the OSM extract](../tools/fetch_osm.py) with the street-object tags inside the
slice. The query includes traffic signal, lamp and bus stop nodes, unnamed benches and
bins, bicycle parking and post boxes, and barrier nodes and ways. Bus stop ways already
come from the highway query. For the shipped slice, the missing tags and signalled
crossing nodes came from the same Overpass snapshot as the original extract
(2026-12-14 at 13:24:36 UTC). Records are joined by OSM element type and ID. Put the
joined extract in the raw folder as `osm.json`.

Build the full format 2 slice by following the [README](../README.md#world-data).
Use the raw directory that holds the joined extract, then ship the entire output
directory. The published Turnerschule slice includes the compressed buildings, split
tree records, 59 orthophoto tiles and the generated manifest. The world stays under
50 MB. Check that the start view loads and that the [file and frame budget tests](../tests/e2e/streetlife-world.spec.ts)
pass.

The look of [B25](#b25-look-world-format-2-client-sky-light-and-post-processing-d-023) loads
the format 2 files.

[The street-life builder](../pipeline/streetlife.py) places objects clear of buildings and
vehicle asphalt. It fits signal posts to the carriageway edge and clips fences and hedges to
the slice and away from asphalt. Lane lines, edge lines, stop lines and crossing bars use the
same roadway. The road builder paints each baked zebra crossing once.
The world manifest lists `streetlife.json` beside `roads.bin.gz` and `roadgraph.json`.
Check the OSM credit in the Sources dialog.

The [road graph builder](../pipeline/roadgraph.py) ends controlled approach lanes at
the painted stop lines. `signalNodes` lists their OSM node IDs. `signalApproaches`
lists each controlled approach as the OSM node, the travel heading (radians from +x
toward +z) and the signal group of its light. An upstream crossing head can cover a
junction approach only if it serves the same group.

The lights run a two-phase cycle of 42 s ([signals.ts](../src/street/signals.ts),
A-15, A-360). Group 0 is the main road of a junction and the road that continues it. Group 1
is every other arm. A signalled crossing takes the group of its street's arm at the
nearest signalled junction within 25 m along the way. Where OSM splits the street
between the crossing and the junction, the arm with the same street name (NFC) counts.
Group 0 has green from 0 s to 20 s and group 1 from 25 s to 37 s, each with amber for 3 s
after it and red-amber for 1 s before it. So crossing directions are never green together,
and for 2 s after each amber no group may drive. A pedestrian light takes the group of the
road it crosses. It shows walk from the green of the other group on and ends 8 s before its
own cars may drive.

[planSignals](../src/npc/lights.ts) gives each light its place when the game loads (A-361):

- **Group.** At each junction it takes the mean direction of the lights of group 0. A light
  or an approach within 45° of it is group 0, any other group 1. The world data had 5 lights
  of the crossing road in group 0, at 3 junctions; there both roads drove at once.
- **Clock.** Each junction is some whole seconds behind the clock: a green wave of 50 km/h
  along Wasserburger Landstraße out of the city. Nodes less than 50 m apart share one place.
- **Crossing.** A crossing of the walking graph takes the pedestrian light that is at most
  4 m away and looks along it. People obey the light they see (A-364).

The last light in the row of an approach has a second head on an arm over the road
(`armOf` in [instances.ts](../src/street/instances.ts), A-362). The street layer lets a lit
lens grow from 35 m on, up to 2.5 times (`growFarSignals` in
[index.ts](../src/street/index.ts)).

The drawn lenses and the traffic simulator read the same clock. A traffic lane that
ends at a signal node takes the group of the approach whose travel heading is within
30° of its own ([approaches.ts](../src/street/approaches.ts)). A lane with no such
approach has no light and follows the junction rules. Traffic sees red-amber as red. A
car that can no longer stop before the stop line drives on at amber and at red; the
all-red time clears the junction. At green, cars claim the junction together as long as
their ways over it stay clear of each other. A car that turns left waits for the cars that
come towards it (`oncoming` in [traffic.ts](../src/npc/traffic.ts), A-363). After 45 s it
goes next, because their row may never end. Junctions without lights let one car through at a time.

[The street layer](../src/street/index.ts) samples the drawn road height for both edges
of each marking. Paint sits 2 cm above the surface and uses a depth bias. It fades with
the road detail between 85 m and 115 m. Nearby paint tiles share a single index
buffer and draw call. Lamps, signal heads, benches, bins, bollards,
shelters and cameras reuse instanced geometry. Their visible matrices and lens colours
are packed into the same meshes as the camera moves. Fences, hedges and atlased traffic
sign faces are batched. The lamp heads glow as part of the instanced lenses.

**The two fixed cameras are only in the scenes of the tests** (`hasFixedCameras` in
[speedTrap.ts](../src/street/speedTrap.ts)). The game has the [speed checks](#speed-checks-req-094)
in their place. The fixed ones are on Turnerstraße and Wasserburger Landstraße. A camera
measures the player's car when it crosses the gate within 10 m of its centre. Above
50 km/h it flashes red for 0.4 s and shows the rounded speed in the HUD for 3 s. Drive
more than 30 m from the gate before making another pass. A camera has a minimum 3 s interval between
flashes. The scripted 50 km/h threshold leaves the OSM speed limit in the traffic
graph unchanged.

Run the [street-life browser checks](../tests/e2e/scenes/streetlife.spec.ts) to see a
mapped junction in two signal phases, a traffic car waiting at red, and Turnerstraße
passes at 40 and 80 km/h. Set `STREETLIFE_SCREENSHOTS` to an output directory to keep
`streetlife-junction.png` and `streetlife-trap.png` there.

### B27. Picnic on foot (REQ-035)

Press **P** or tap **Picnic** while walking. The walker kneels, unfolds the cloth, and sits
cross-legged to pour tea. The cloth samples the same ground height as the walker at each
vertex, including kerbs. The walker tries another direction when a wall or tree blocks the
preferred spot. The props and textile are made in Three.js. The cats walk to seats beside
their cups and turn toward the picnic.

The model loads beside the world ([load.ts](../src/picnic/load.ts)). When it does not load, they
sit in the grass.

Press **P** again or give a movement input to pack up. Entering the car packs up the picnic too.
Traffic treats the blanket as a standing obstacle and uses the existing honk and pass rules.
Nearby pedestrians can stop and look once per picnic. The cup clink and pour use the game's
Web Audio engine and follow its mute setting.

Run the [browser scenes](../tests/e2e/scenes/picnic.spec.ts) to check stopping distance, teardown
and the draw counts with the picnic open. Set `PICNIC_SCREENSHOTS` to a folder to save the
high-quality street and garden frames.

### B28. The player figure and its gait (REQ-043)

The player figure is one skinned mesh made in code. The gait moves it procedurally. Nothing is
downloaded, and no library was added.

![The figure running, eight phases from the side](img/walker.png)

**The figure.** `src/character/body.ts`, `head.ts` and `hands.ts` build the mesh from lofted
tubes and shaped spheres ([builder.ts](../src/character/builder.ts)). Each vertex follows at
most two bones, so the joints bend smoothly. `cloth.ts` colours the vertices: twill denim,
canvas with folds, rib cuffs, skin and hair. The skeleton in [rig.ts](../src/character/rig.ts)
has 21 bones: pelvis, spine, chest, neck, head, and per side a collarbone, upper arm, forearm,
hand, thigh, shin, foot and toes. The top of a sleeve leans to the neck, so the shoulder slopes
in one line, and the jacket is wider than the thighs at its hem (REQ-079).

**The other people (REQ-079).** [look.ts](../src/npc/look.ts) builds one figure for all of them:
rings of 4 to 8 corners that share their light, so heads, shoulders and limbs look round. It has
hands, two eyes and hair, 207 corners and 280 triangles. The plain boxes before had 360 corners
and 120 triangles. The card runs its shader once for each corner, so near and far people share
this shape: a second one would need another draw call and would pop at the change.

**The gait.** [gait.ts](../src/character/gait.ts) turns the body motion into a pose on every
60 Hz step:

1. The phase follows the distance walked. Planted feet stay fixed in the world.
2. A swinging foot flies to a landing spot ahead of the hip. Its ankle follows the planned path
   at most 5.4 m/s (walk) to 9 m/s (run) and closes any lag over about 0.15 s, so it never
   stops dead.
3. The pelvis follows its target height at most 0.75 m/s and never stretches a leg past its
   reach. Standing, it rises at most 0.25 m/s. In the running flight the pelvis and the
   airborne feet rise up to 1.5 cm more; the lift is zero at toe-off and at touchdown.
4. A swinging leg near full reach keeps a soft knee, so the knee never snaps straight.
5. The heel lifts over the ball and the toe bone keeps the toes flat on the ground.
6. The shoulders turn against the pelvis, the head stays level, and the elbows swing.
7. Standing, the figure breathes and moves its weight to one foot and back over 9 s.

**Slopes and kerbs.** Each foot samples the ground under its heel, ball and toe when it lands.
It stands at that height and tilts with the slope. The figure's own ground (`base`) follows
the body, but never stands above a planted foot. The figure's root stays on the road mesh;
`raisePose` moves the pose onto the gait ground.

**Tuning.** The `WALK` and `RUN` tables in `gait.ts` hold the stride, the timing and the
joint amplitudes. The two tables blend by speed.

**Check it.**

1. Run `npx vitest run tests/unit/character`. The realism tests measure the joint angles,
   the contact pattern, the mirror, the blends and the ground contact. All tests pass.
2. Run `PW_PORT=49401 npx playwright test --project=scenes tests/e2e/scenes/walk_anim.spec.ts`.
   The test reads which feet are planted in the real game on every tick. It passes.
3. To save the game frames (walk, run, idle and a close-up, quality high), set
   `WALKER_SCREENSHOTS` to a folder for step 2. The folder then holds
   `walker-game-*.png`.

**Budget.** The figure has 16,968 triangles and 21 bones. It is one skinned mesh with one
material, like the figure before it, so it adds one draw call to each pass that draws it. The
pedestrians keep their look and cost.

### B29. The pogo stick (REQ-047)

Press **J** on foot to get on the pogo stick. Press **J** again to get off. On a touch screen,
tap **Pogo** to get on and **Walk** to get off; hold **Jump** in place of Space.

![The figure at the top of a charged jump, the cats bounding behind](img/pogo.png)

**How it moves.** [physics.ts](../src/pogo/physics.ts) runs one 60 Hz step at a time, like
the walker:

1. The spring stands on the ground for 6 steps (0.1 s), then springs off. A plain bounce
   rises 0.5 m.
2. Hold **Space** to fill the charge in 0.5 s. The next takeoff then rises up to 2.5 m. The
   charge is used up at the takeoff, and it is lost when Space is let go.
3. The arc is exact ballistic flight under 9.81 m/s². The tip lands where it reaches the
   ground height under it (the road, the kerb or the terrain). Climbing over a kerb, the tip
   rides up on it and flies on.
4. **W A S D** steer relative to the camera, at 2.5 m/s, or 5.6 m/s with **Shift**. The speed
   follows the keys at a rate of 8/s on the spring and only 1.5/s in the air.
5. Walls, tree trunks, the parked car and traffic cars stop the stick, also in the air. It
   uses the walker's collision, so it never jumps over them or into a building. A fence stops
   it only while the tip is not higher above the ground than the fence
   ([rules](#fences-stop-people-on-foot-req-018)).
6. A landing on a hedge crushes 2 m of it ([hedges.ts](../src/pogo/hedges.ts), REQ-088). The hedge
   breaks by the rules of the vehicles ([Only houses hold](#only-houses-hold-req-059)), and a
   person who sees it complains. Everything else holds.

**Why 5.6 m/s.** A 2.5 m jump at real gravity lasts 1.43 s. At the running speed of 4 m/s it
would cover only 5.7 m. With Shift the stick moves at 5.6 m/s, so a full jump covers 8 m.

**Rules.**

- **J** gets on only on foot and only while no picnic is out. In the car and in the fly view
  it does nothing.
- **P** on the stick gets off and lays out the picnic.
- **F** gets off only when it gets into the car. Out of reach of the car, the player stays on
  the stick.
- **V** starts the toy airplane. The stick comes along: after the landing the player is still on it.
- Getting off in the air puts the walker on the ground below the stick, or beside a fence that
  stands there.

**The stick and the rider.** [model.ts](../src/pogo/model.ts) builds a rubber tip, a steel
spring and the upper part: the pole, two foot pegs and the handle with red grips. On landing,
the spring squashes by up to 12 cm and the upper part sinks with it.
[pose.ts](../src/pogo/pose.ts) stands the figure's soles on the pegs with the knees bent at
55°. When the spring squashes, the knees bend to 80° and the body leans in. The hands stay on
the grips. The view follows half the height of each jump, so it does not bob hard.

**The cats.** The cats keep their [REQ-008](requirements.md#requirements) steering. While the
player is on the stick, each cat bounds: it rises 0.25 m in each 1.1 m it runs and stretches
its legs. At full speed the cats stay about 3.6 m behind the stick.

**Sound.** Each takeoff plays a boing: a tone that glides up and wobbles as it fades
([boing.ts](../src/audio/boing.ts)). Higher jumps sound deeper, longer and louder. The sound
follows the mute setting; the test hook counts the boings also while muted.

**Check it.**

1. Run `npx vitest run tests/unit/pogo`. The tests check the arc, the charge, the air
   control, the landings, the walls, the rules, the pose, the model and the cats after ten
   jumps. All tests pass.
2. Run `PW_PORT=50101 npx playwright test --project=scenes tests/e2e/scenes/pogo.spec.ts`.
   The test rides the stick in the real game. A charged jump covers more than 5 m (7.9 m), the
   cats stay within 6 m, a wall stops the stick, and F, J and P behave as listed above. It
   passes.
3. To save the frames (quality high), set `POGO_SCREENSHOTS` to a folder for step 2. The
   folder then holds `pogo-jump.png` and the close-up `pogo-rider.png`.

**Budget.** The stick has 1,804 triangles in three meshes: the tip, the spring and the upper
part. It adds three draw calls to each pass that draws it, and none while it is put away.

### B30. House facades and roofs (REQ-033 and REQ-034)

Open the high-quality [house scenes](../tests/e2e/scenes/houses.spec.ts) to check street-facing doors, the difference between brick and plaster, and a dormer and chimney on the same roof.

The [appearance builder](../pipeline/appearance.py) reads OSM wall material and colour first. It uses the LoD2 function, building height and stable building key when tags are missing. The [entrance builder](../pipeline/house_fronts.py) checks for an OSM entrance within 0.8 m of an exterior wall. Otherwise it picks the eligible wall closest to a road. It checks clearance for a 1.0 × 2.1 m house door or a 2.5 × 2.1 m garage door. The ODbL appearance table holds these choices by building key. It places 15,739 doors in the three circles, including 2,134 garage doors. A building without a wall that passes the clearance checks gets no door. The Feldbergschule has a glass double door of 2.4 m under its name sign (`MAIN_ENTRANCE`, [A-69](requirements.md#assumptions-to-confirm)).

The [local rules](../src/look/houseRules.ts) change this table when the game loads it ([A-55](requirements.md#assumptions-to-confirm)): most untagged brick becomes plaster, untagged plaster gets a colour of the area, and loud mapped colours become pale. Bright purple is already gone from the table: `natural_tone` in the appearance builder takes most of the colour out of such a wall (2 houses).

The [facade shader](../src/look/facadeMaterial.ts) draws frames, sashes, glass, curtains, sills, wing and roller shutters, railings and doors in wall coordinates. A window lies 13 cm and a curtain 32 cm behind the wall: the shader moves them with the view direction, so no triangles are added. Each building has a seed from 0 to 255 that picks its frame, shutter and door colours. All values per building are whole numbers and the shader rounds them, because interpolation can change 2.0 to 1.9999999.

**Glass and downpipes on high (REQ-079).** Windows, glass doors and roof windows mirror the light of the sky, with some clouds and the dark line of the roofs across the street (`MIRROR` in the [facade shader](../src/look/facadeMaterial.ts)). The mirror takes its light from the sky of the scene, so it changes with the [light](../src/look/light.ts). That light is the dimmed sky of the day. So at night (`lookNight`) the mirror does not brighten it and has no clouds, or a dark pane would look lit. A wall of at least 4 m below a level eave has a downpipe 16 cm from one end (`downpipe` in [facadeGeometry.ts](../src/look/facadeGeometry.ts)). Walls with a door, gables, garages and sheds have none, and neither has a wall whose first window, sill, rail or shutter reaches the pipe. The place of the pipe is in the first value of `lookDoor`, which a wall without a door does not need. Low quality has neither of the two.

The [house textures](../src/look/surfaces.ts) give brightness and relief; the colour comes from the data. One array texture holds the colours of the six wall finishes and one their relief, at 512 × 512 pixels per layer. So the wall and plinth materials need 8 texture units and the roof material 9, of the 16 that a phone has. These include the sky, two shadow maps, the lamps and a table of three.js (counted in the linked programs on 2026-12-29). The download starts with the first frame. A finish shows its drawn courses, boards or tiles until its image is there, and keeps them when the file is missing. Low quality loads no normal maps. The arrays and the roof images take about 28 MB of graphics memory on high and 14 MB on low.

The [building batch](../src/look/buildings.ts) joins the entrance steps to the plinth mesh. The [roof builder](../pipeline/details.py) adds gutters to the existing eaves and caps level ridges where pitched planes meet. The largest fitting roof face gets a dormer or roof window under A-31. A seeded subset of pitched residential roofs gets one chimney that fits near the ridge. The DOP40 samples still set the colour of the underlying roof surfaces.

**Overhangs beside a neighbour (REQ-079).** One plan, `RoofPlan` in the [roof builder](../pipeline/details.py), holds the overhangs and gutters of all houses. It compares each roof edge on the outline with the roof planes beside it:

1. A pitched roof gets its 0.4 m overhang above a lower neighbour, such as a garage. The board below the edge is 0.12 m high, and another 0.12 m stay free under it for the ridge cap of the lower roof.
2. A higher or equal neighbour within 0.5 m closes the edge. If it stands beside a part of the edge only, the overhang ends there with a square, closed end.
3. Two overhangs never meet at one height: the later house in the file ends its own where the earlier one begins.
4. A corner is mitred only when no higher house stands across it and no other overhang meets it there. Two edges that run back beside each other, within 3 degrees, share no corner: both overhangs end square.
5. An edge below 0.1 m gets no overhang of its own: it closes the wedge between the two long edges beside it. A piece of overhang that touches no other is left out below 0.5 m, so no scrap hangs alone. If neighbours cut it off at both ends, it is left out below 1.6 m. The whole overhang of a small roof stays.

Parapets and plinths still ask only for a footprint beside the edge. An edge inside the outline of a house, above a lower part of the same house, gets no overhang.
[The tests](../tests/pipeline/test_roof_neighbours.py) build each case from small houses.

Run the [world build](../README.md#world-data) with the local input directory to regenerate this slice. Check that the manifest lists 17,493 buildings (7,343 of them within 1,000 m of the Turnerschule) and that the [frame budget](perf.md#house-facades-and-roofs-req-033-and-req-034) matches the browser measurements.

### B31. Thrown traffic cars (REQ-039)

A traffic car that the player rams leaves its lane and flies as a box with rigid-body physics ([REQ-039](requirements.md#requirements), [A-36](requirements.md#assumptions-to-confirm)). No physics library is used. The push by the masses, the visible damage and what happens after the crash are [REQ-068](requirements.md#requirements) ([A-68](requirements.md#assumptions-to-confirm)).

**Modules:**

| File | Job |
|---|---|
| `src/cars/flight.ts` | One box per car: position, velocity, orientation (a quaternion) and spin. Fixed steps of 1/60 s. The lift and the roll of a hard side hit, the push of a parked car, the ground contact at the eight corners, walls, and the rest check. |
| `src/cars/impact.ts` | The hit of a vehicle or of another thrown car: how far the car is pushed, how it turns, and what the hitter loses. |
| `src/cars/pileup.ts` | The list of thrown cars (at most 8, `MAX_WRECKS`). Chain hits on traffic cars, hits between wrecks, and removal out of view. |
| `src/npc/simulation.ts` | Takes a hit car off its lane into the pile-up, steps the flights, and gives the wrecks to traffic and people. |
| `src/cars/wrecks.ts` | One mesh per wreck, the near body of [B54](#b54-bodies-of-the-traffic-cars-req-077). It follows the box, dents where it is hit or lands, [crumples and gets pressed](#b55-cars-that-crumple-and-get-pressed-flat-req-082), cracks and breaks its glass, and blinks its hazard lights. |
| `src/npc/wreckGrid.ts` | What a wreck runs into, through the car collision grid. Houses and thick trees stop it. What a car can break gives way ([REQ-059](#only-houses-hold-req-059)). |
| `src/cars/crashDamage.ts` | What a hit breaks, by its place and speed, and whether the car still drives. |
| `src/npc/drivers.ts` | The driver: gets out, walks round the car, complains, runs from danger, gets in again. |
| `src/npc/driveOn.ts` | The way of a hit car back to its lane. |
| `src/npc/aftermath.ts` | Joins the last three for each hit car. |
| `src/cars/looseParts.ts`, `src/npc/skidMarks.ts`, `src/npc/steam.ts` | Parts and glass on the road, tyre marks, steam. One draw call each, and none while there is nothing to show. |
| `src/audio/crashMix.ts` | Which sounds a hit makes, by its speed. |
| `src/fx/wreckFx.ts`, `src/audio/crash.ts` | Sparks, dust and the crash sound of each event. |

**The push.** The impulse per kg of the hit car is J = 1.15 · c / (1 + arm² / I + q). c is the closing speed at the contact along its normal. arm is the lever of the hit about the centre, and I is the inertia about the up axis per kg. q is the mass of the hit car divided by the mass of the hitter; when the hitter is a sliding car, its own lever counts too. Up to 1 m/s there is no bounce: the factor is 1. Friction across the contact is at most 0.35 · J. The hitter loses q · J, so the momentum stays the same. The masses are in `carShapes.ts` (1,050 to 2,100 kg) and `spec.ts`. The velocity of the player's car points along its way, the heading less the slip angle, so a drifting car hits where it slides ([REQ-066](requirements.md#requirements)). `wayOf` and `travelOf` in [collision.ts](../src/cars/collision.ts) give this way for everything that a car touches: traffic, parked cars, posts, fences and trees, people who jump aside, and the doors and glass that it loses. Only a shoved parked car keeps the older rule with equal masses and a bounce of 0.3 (`pushBody` in `flight.ts`, [REQ-059](#only-houses-hold-req-059)).

**Pressing.** A vehicle that keeps touching a hit car presses it along. For 0.25 s after each touch the ground holds the car with 0.2 of the friction. A car that is pressed against a thing for 0.5 s breaks it as a hit of 26 km/h does. A vehicle that only leans on a car closes in slower than 0.02 m/s; it lets the car come to rest and does not press it.

| Hit | What happens |
|---|---|
| Any | The car slides and turns by the place of the hit. Spin at most 8 rad/s. |
| From the side, 60 km/h or more | The car lifts: it goes up with 0.3 · J · boost and rolls away from the hit with 0.2 · J · boost. The boost grows from 1 at 60 km/h to 1.8 at 150 km/h. |
| Any, once lifted | The car lands at most 48 m away: the ballistic range R becomes 48 · tanh(R / 48). It may slide on after the landing. |

**Ground.** Each step checks the eight corners against the ground height. A corner below the ground gets an impulse that stops it going down, with a bounce of 0.15 for landings above 1 m/s. While the car is on its wheels, friction is 0.45 along it and 0.9 across. On its body, friction is 0.7. A body that is slower than 0.25 m/s and 0.4 rad/s for 0.4 s rests: it snaps flat onto its wheels, side or roof. After 12 s it rests anyway.

**Damage.** The speed is the closing speed of the hit. An end counts within 0.7 m of it.

| Part | From | What shows |
|---|---:|---|
| Lamp at the corner | 12 km/h | Dark hole, glass on the road |
| Both lamps, hit in the middle | 25 km/h | The same on both sides |
| Bumper | 15 km/h | Hangs at the side away from the hit |
| Bumper | 45 km/h, or a second hit | Falls off and lies on the road |
| Hub cap beside the hit | 25 km/h | Lies on the road |
| Front door, hit from the side | 50 km/h | Lies on the road, with the frame of its window |
| Wheel, hit from the side beside its axle | 60 km/h | Lies on the road; the corner sags and the car does not drive any more |
| Engine, hit on the front | 30 km/h | Steam; full at 80 km/h |

Undamaged traffic cars share their geometry. A car gets its own when it is hit, and then takes one draw call, with its glass ([B54](#b54-bodies-of-the-traffic-cars-req-077)).

**After the crash.** The car blinks. Once it has stood for 1.2 s the driver gets out: on the left, else on the right, else at the rear or the front. If the player hit the car and is within 40 m, the driver first yells at them for 4 s. Then they walk to the side of the kerb and look at the damage. One driver in five smokes there for 14 s, or for 40 s when the car does not drive any more ([reactions](#reactions-in-the-street-req-088)). A driver whom the player did not hit complains. The complaint calls `onShout`, so it sounds like the [shout of a pedestrian](#b23-npc-reactions-small-state-machines-req-028-2026-12-16). Houses, cars and the railings of bridges stop the driver. A door behind a railing does not open, however near the railing is. When a car is pushed against the railing beside the driver, the driver slips past the end of the car and never goes over the railing ([test](../tests/unit/npc/drivers.test.ts)). Somebody who does not get on for 1 s tries the way round the other end of the car. When that is shut too, they look at the car from where they stand. When all four ways out are blocked, they stay inside. After 9 s they get in again when the car still drives: the speeds of its hits add up to at most 80 km/h, and the steam is below 0.6. When the car is pressed or pushed while they walk back, they stay outside. The car steers to a lane within 9 m that has 14 m of road left, counted over the lanes that follow. It backs up where it must, and then it is a traffic car again, with its damage. At most four such cars drive at once. A car that cannot drive, or finds no way in 40 s, waits as before until nobody looks.

**Walls.** After each step the footprint is swept from the last pose to the new one through the car collision grid. At a hit the car stops at the free place. The speed into the wall bounces back at 0.2, and the car keeps 0.7 of its speed along the wall and of its spin. The hit is reported where the car touches the wall, at the height of the bumper, so the lamps, the bumper and the glass there break. Below 1.5 m/s into the wall nothing is reported: a car that leans on a wall gets no new damage and no sparks ([test](../tests/unit/cars/flight.test.ts)).

**Posts.** A wreck knocks a post over by the rules of the player's car (A-38, [REQ-041](requirements.md#requirements)). The speed into the post counts: from 15 km/h it bends, from 70 km/h or at the second hit it breaks. A broken post leaves the car grid, and the wreck goes on with 60 % of its speed. A post that stands or is only bent stops it like a wall. Only one post per step can break. Fences, hedges, trees and parked cars break by the limits of the player's car (A-57), at most three per step.

**Traffic and people.**

- A moving wreck is an obstacle that traffic waits behind. A wreck that lies still counts as a crashed car: after 3 s traffic passes it when the opposite lane is free ([B23](#b23-npc-reactions-small-state-machines-req-028-2026-12-16)).
- A low, moving wreck that touches a traffic car throws it too (chain hit). Without room in the list it bounces off.
- People treat a moving wreck like the player's car, with the wider band of its footprint, and jump aside. A wreck at rest is a box they walk round.
- A resting wreck that nobody has seen for 1 s is removed. A wreck that is in view, that flies or that was hit in the last second is never removed to make room. A traffic car that is hit without room stays on its lane and stops there.

**Effects.** Hits throw sparks along the motion and play a metal crash. A ram plays one crash: the player's car impact voice and the crash of the car it throws or hits wait until the end of the game step, and only the louder one plays (impact level = speed / 30 m/s up to 1; crash level by speed and distance; a tie goes to the impact). The test hook `window.__game.audio` counts the requests in `crashes` and `impacts`, the played hits in `hits`, and names the winner in `lastHit`. Landings raise dust and play a thud. A sliding body throws sparks at the bumper rate of REQ-038. Hits from 15 km/h crack a pane, from 35 km/h break it into shards, and from 40 km/h knock off the lid at the end that is hit: the bonnet or the boot, each once. The player's hits from 30 km/h shake the camera for 0.35 s, at most 0.12 m.

**Determinism.** The flight uses no random numbers. The same hit gives the same flight, also under the manual test clock.

**Browser test.** [tests/e2e/scenes/traffic_crash.spec.ts](../tests/e2e/scenes/traffic_crash.spec.ts) replaces the road graph with one red-light lane in the open field east of the school (x = 220 to 290, z = −335). Traffic spawns while the camera looks away and the player's car stands 90 m off. The test then puts the player's car next to the waiting car with a speed and goes back to car mode. Two scenes add a signal: the player's car bends it and the waiting car crosses on red, and a thrown car is shoved into it. To keep the screenshots, set `TRAFFIC_CRASH_SCREENSHOTS` to a folder.

**Budget** (reported, not reduced, D-025): car in the air 200 draw calls, 788,415 triangles; rolled car at rest 141 calls, 623,964 triangles; pile-up 182 calls, 609,884 triangles (2026-12-25). Since [REQ-077](requirements.md#requirements) each wreck adds one draw call and 7,530 triangles. It has a dark ground, and on high a [shadow of the sun](#b18-performance-devices-and-look-research-2026-12-14): one draw call and 44 triangles for each car, for all wrecks together. See the [numbers](perf.md#bodies-of-the-traffic-cars-req-077). The lids and doors that come off share the draw call of all [loose parts](#b55-cars-that-crumple-and-get-pressed-flat-req-082). The worst case (8 wrecks and 160 loose prisms in view) is not measured.

### B32. Linters and audits (REQ-046, D-027)

The owner asked for best-practice linters for every language, in the local pipeline and on GitHub. [localPipeline.sh](../localPipeline.sh) runs each tool as a parallel lint job; CI calls the same script. Versions are the latest stable releases in PyPI and npm, checked 2026-12-21, pinned exactly in [requirements-dev.txt](../requirements-dev.txt) and [package-lock.json](../package-lock.json).

| Tool | Version and licence | What it checks | Why this tool |
|---|---|---|---|
| typescript-eslint, type-aware | 8.79.0, MIT | `src/` and `tests/` with `strictTypeChecked` and `stylisticTypeChecked`, using the TypeScript project service | Finds unsafe `any`, floating promises and needless conditions that rules without types cannot see. Already a dependency. |
| Ruff | 0.17.8, MIT | Python: also SIM, C4, PTH, RUF, PT, N, PL and S rules | One fast tool for style, simplification, pytest, naming, Pylint and Bandit rules. Already the project linter. |
| mypy | 2.5.0, MIT | `pipeline/`, `tools/` and `scripts/` in `--strict` mode | The reference type checker for Python. Stubs: types-requests 2.33.0.20261030, types-shapely 2.2.0.20261224, types-rasterio 1.5.2.20261224 (all Apache-2.0). NumPy, Pillow and Matplotlib ship their own types. |
| ShellCheck | from the system (0.12.0 local, the Ubuntu 24.04 package in CI), GPL-3.0 | Shell scripts, every optional check on ([.shellcheckrc](../.shellcheckrc)) | Already used. |
| shfmt | 3.15.0 binary in the shfmt-py 4.3.0 wheel, MIT and BSD-3-Clause | Shell formatting, `--indent 2 --case-indent` | The standard shell formatter. The wheel installs it with pip, so no system package is needed. |
| typos | 1.53.0, MIT or Apache-2.0 | Common misspellings in code, names and documents | Fast, few false hits, reads its accepted words from [pyproject.toml](../pyproject.toml). It replaced codespell, whose GPL-2.0-only licence is not compatible with GPL-3.0-or-later ([D-027](decisions.md#d-027-best-practice-linters-and-audits)). |
| zizmor | 1.34.0, MIT | GitHub Actions workflows: credentials, caches, injections | The common security linter for workflows. |
| pip-audit | 2.10.1, Apache-2.0 | Known vulnerabilities in the pinned Python requirements | The PyPA audit tool; reads the requirement files without installing. |
| npm audit | part of npm | Known vulnerabilities of level high or critical in `package-lock.json` | Built into npm. |

The new transitive Python packages (ast-serialize, boolean-py, CacheControl, cyclonedx-python-lib, defusedxml, filelock, librt, license-expression, markdown-it-py, mdurl, msgpack, packageurl-python, pip-api, pip-requirements-parser, py-serializable, rich, sortedcontainers, tomli, tomli-w, typing-extensions) are MIT, BSD, Apache-2.0 or PSF licensed and are compatible with GPL-3.0-or-later. They are development tools only and are not part of the release.

pip-audit and npm audit ask online databases, so the lint step needs network access.

### B33. Rich city street objects (REQ-018)

Build the slice from the supplied OSM extract and ALKIS streets with
`python -m pipeline build --raw <raw-directory> --out <output-directory>`.
The [street-life builder](../pipeline/streetlife.py) writes compact rows of x, z
and heading for the stands, post boxes and parked cars in
[streetlife.json](../web/public/world/turnerschule/streetlife.json).
A mapped point inside a building footprint is dropped. A point on the
carriageway moves to the nearest sidewalk edge if the edge is at most 3 m
away and the fitted object has clearance. Bicycle stands and post boxes use
a 0.5 m setback. Fences and hedges follow the mapped lines inside the slice.
They are clipped where their width would overlap buildings or carriageways.

The builder checks A-10 on each side of the road. It accepts a mapped
`parking:<side>=lane`, an older `parking:lane:<side>=parallel`, or a drawn
bay for `parking:<side>=street_side`. It also fits parking to residential
kerbs. The [parking rule](../pipeline/parking.py) keeps the width of A-45 free for traffic,
and the [lane graph](../pipeline/roadgraph.py) moves the lanes into that free width. It staggers cars on opposite sides and checks a full
4.94 m by 1.94 m rectangle, allowing for the largest [traffic body](../src/cars/carShapes.ts)
and pose rounding. Reject the rectangle if it crosses a building, junction
fill, crossing, or slice edge. Include unmarked and cycle crossings in this
check. Fit to the first continuous road edge along the transect so a nearby
road across a verge cannot supply the kerb.

The [street renderer](../src/street/index.ts) instances the steel hoops,
yellow post boxes and parked bodies. It packs objects whose bounds lie in
the camera view, including fallen posts at their current pose.
[Parked cars](../src/street/parkedCars.ts) use the bodies, levels of detail and paint of the
traffic ([B54](#b54-bodies-of-the-traffic-cars-req-077)).
Their aligned bodies feed the swept collision grid, so impacts can damage
the player's car and stop thrown wrecks.

Check the [placement fixtures](../tests/pipeline/test_streetlife.py) and the [shipped counts](../tests/e2e/streetlife-world.spec.ts). Fence and hedge counts are rendered fragments after clipping. The world of three circles (counted in `streetlife.json`, 2026-12-27) has 3,090 lamps, 234 benches, 103 bins, 74 bicycle stands, 19 post boxes, 80 bus stops, 112 fence fragments, 598 hedge fragments, 84 parked cars, 24 goals, 11 hoops, 11 pieces of play equipment and 2 mats. 23 fences and 3 hedges have open gates. The first circle alone had 1,190 lamps, 63 benches, 31 bins, 10 bicycle stands, 7 post boxes, 19 bus stops, 58 fence fragments (5,540.66 m) and 427 hedge fragments (9,768.38 m) and 20 parked cars. Most residential streets have no `width` tag and take the 5.4 m default, which is too narrow for a parked row beside two traffic lanes. The independent live count remains unverified.

Open the screenshot checks for the [bicycle stands](../tests/e2e/golden/richcity-bicycle-stands.png),
[post box](../tests/e2e/golden/richcity-post-box.png) and
[parked car](../tests/e2e/golden/richcity-parked-car.png). Run
`PW_PORT=51601 ./localPipeline.sh` to check the built views.

The start view took 153 draw calls in the budget test of 2026-12-25,
on quality low ([perf.md](perf.md#before-and-now-iteration-2)). The REQ-018 target is 150 calls. The
browser check allows 206 calls and 1,689,036 triangles (D-025, D-040).
When the street objects were new, the close-ups used 94 calls and
1,546,394 triangles for the stands, 93 calls and 1,484,898 triangles for
the post box, and 115 calls and 1,566,869 triangles for the parked car.

### B34. Playable area and raster bounds (REQ-049 and REQ-069)

The [world builder](../pipeline/__main__.py) keeps world objects in the union
of the Turnerschule, Markgrafenschule and Feldbergschule circles. Their local centres are
(0, 0), (−1456, 474) and (−2039, −563), each with a 1000 m radius. The origin remains
E 700606, N 5332274 in EPSG:25832. Local x increases east and local z increases
south. A building stays whole when its footprint centre is inside the area.
Named road lines for the HUD keep up to 25 m beyond the playable edge.

Read the circles from `manifest.area.circles`. Read the rectangular raster
limits from `manifest.bounds`. The limits include 100 m of margin and round
outward to the 2 m grid. For the third circle they grow by whole ground patches
(256 m), so the patches of the older circles stay where they were. The terrain is
2213 × 1722 vertices, including both ends. The far orthophoto is 4096 × 3187 pixels.
The land-class mask starts at the rectangle's north-west corner. The detail tiles start
at (−3580, −2124), so each tile of the older circles covers the same 512 m as before. Raster pixels missing from
the source in exterior corners use neutral ground colour or the terrain base
height. A missing pixel inside the playable area stops the build.

Build with only the Turnerschule circle to get the previous byte layout,
including the original manifest. With the same raw inputs and repository
version, a byte comparison against the build from `72dedaa560fc` matched all
39 files (before REQ-069 packed three files). The manifest keeps the legacy `radius` and
`extent` values.

**Ground without a use is left out.** The rectangle around three circles has wide corners that no
player gets near. The pipeline ships a detail tile only when it touches the rectangle of the first two
circles or lies within 100 m of the third one (`ground_used` in [the area code](../pipeline/__init__.py)):
59 of 80 tiles. The game draws a ground patch only where the world has a tile
([ground.ts](../src/look/ground.ts)). So the views in the first two circles keep their number of draw calls.

**What stays when a circle is added.** The pipeline lists everything of the first
two circles first, in the old order ([order.py](../pipeline/order.py)). So numbers such as
`stopBin:27` keep their meaning. Heights count from the lowest ground of the first two circles
and are signed 16-bit centimetres, because the new ground goes 1.72 m lower.

**Packed files (D-028, D-034).** `terrain.bin.gz`, `buildings.glb.gz`, `roads.bin.gz` and `collision.bin.gz` are
packed with gzip. [unpack.ts](../src/unpack.ts) unpacks them with the `DecompressionStream` of the browser. When
a server already unpacks `.gz` files (it sends `content-encoding`), the file is taken as it is.

- **Houses.** [meshopt.mjs](../pipeline/meshopt.mjs) rounds positions to 2 mm and wall coordinates to 8 mm. Colours, building
  numbers, wall numbers and triangles stay exact.
- **Terrain and roads.** They hold differences instead of the numbers ([deltas.py](../pipeline/deltas.py) writes them,
  [deltas.ts](../src/deltas.ts) reads them; change both together). `terrain.bin` starts with `TER2`; `roads.bin` and
  `sports.bin` have format 3. The game refuses an older file and says so.
- **Checks.** `fileChecks` in `manifest.json` lists for each file its size (`bytes`), its size after unpacking (`unpacked`, only for
  `.gz`) and its `sha256`. [worldFetch.ts](../src/guard/worldFetch.ts) compares the size and puts the first 8 digits of the hash
  into the address (`?v=`). `manifest.json` itself is asked for anew at each start. So a browser never mixes the files of two releases.
- **After a change by hand.** Do not edit a world file by hand: its size no longer fits, and the game treats it as missing.
  Build it with the pipeline, which writes the checks. The commands `shops` and `sports` renew the checks of the files they write.
- **`building-shape.json.gz`** (outline and height of each house, for tests and tools) is not shipped, because the game does not read
  it. The build writes it to `data/build/`, or to the folder after `--tables`.

Run the [world acceptance checks](../tests/pipeline/test_world_acceptance.py)
to verify each circle, the 50 m tolerance for placements, and the 50 MB limit.
The checked-in build uses the existing OSM extract. The
[OSM query](../tools/fetch_osm.py) uses the WGS84 bounds for the next extract.

### B34a. The sports ground and the school (REQ-069)

The [sports builder](../pipeline/sports.py) makes the Bezirkssportanlage at Feldbergstraße 65 and the yard of the Feldbergschule. OpenStreetMap gives the outlines of the pitches, the running track, the sand and one fence. It does not tell where lines, goals, masts and tables are. The builder adds them with the rules of [A-69](requirements.md#assumptions-to-confirm).

| Part | From | In the game |
|---|---|---|
| 3 artificial turf and 3 grass pitches | outlines of the map | stripes of 5.5 m, football lines of 12 cm, goals of 7.32 m with nets |
| Running track | outline of the map | red rubber, 4 lanes of 1.22 m, a finish line; two sand pits on the long jump strip |
| Court of 40 × 20 m | outline of the map | red tartan, handball lines of 5 cm, 2 goals, 4 hoops |
| Park pitches and the asphalt pitches beside the school | outlines of the map | the photo stays; 6 goals and 1 hoop |
| 8 floodlight masts, 3 table tennis tables | the aerial photo, by hand | instances of the street furniture |
| Yards of the three schools | the map and the aerial photo ([schools.md](schools.md)) | courts and sand, 6 goals, 6 hoops, 11 pieces of play equipment, 2 high-jump mats, nets of 4 m and open gates |
| High mesh fence around the artificial turf | rule | 4 m high behind the goals, 2 m at the sides; open gates of 4 m |

- **`sports.bin`** has the format of `roads.bin` with other materials (turf, lawn, track, court, sand, paint). [ground.ts](../src/sport/ground.ts) loads it when the player is within 750 m of the middle (`manifest.sports`) and draws it within 600 m. It lies on the terrain with the same code as the roads. At the start of the game it costs no draw call. In low quality, as on a phone, it costs no download there either. In high quality the grass reads the 97 kB and the three yard files after the first picture, because no blade stands on a court ([open.ts](../src/meadow/open.ts)).
- **The school yards (REQ-018).** `createGrounds` in the same file makes one ground for `sports.bin` and one for each yard that the manifest names in `files` and `yards`: `yardTurner`, `yardMarkgraf` and `yardFeldberg`. They hold courts and sand. Each ground loads and fails alone. The yard of the Turnerschule is near the start, so its small file loads at the start. The files have 948, 43,720 and 524 bytes. [schools.md](schools.md) compares each yard with the photo and the map.
- **Goals, masts, hoops, tables, benches and fences** are records in `streetlife.json`. The street furniture draws them, stops the car at them and breaks them ([table](#only-houses-hold-req-059)).
- **The mast at the east gate.** On the photo one mast stands in the way through the open east gate of the artificial turf. The builder puts it 1.5 m further north, beside the bench, so the way is free.
- **Only the sports records.** `python -m pipeline sports --raw <raw folder> --out web/public/world/turnerschule` builds again: the records of the sports ground and the yards in `streetlife.json`, the gates of the mapped fences and hedges, the looks of the fences, and the three yard files. All other records and `sports.bin` stay as they are.
- **The school.** Its name sign, its place on the errand list and its spot for visitors come from the [shop builder](../pipeline/shops.py), its entrance from the [entrance builder](../pipeline/house_fronts.py).

**No stop near a ground.** `loadGround` in [load.ts](../src/roads/load.ts) starts a road worker for each file, which lays the ground on the terrain beside the page and ends. In the page that took up to 0.6 s. The mesh joins the picture only when its shaders are built ([REQ-073](requirements.md#requirements), [numbers](perf.md#yards-without-a-stop)).

**Check it.**

1. Run `python -m pytest tests/pipeline/test_sports.py tests/pipeline/test_third_circle.py`. All tests pass.
2. Run `npx vitest run tests/unit/sport`. All tests pass.
3. Run `npx playwright test --project=scenes tests/e2e/scenes/school.spec.ts tests/e2e/scenes/gates.spec.ts`. The walker and the car get in through the gates of the artificial turf and of the Turnerschule, and the fence beside them stops the walker and falls at the car.
4. Open the game with `?view=-2060,60,-250,-2160,8,-380`. The three green pitches, the red track and the masts show.

### B34b. Bridges and pits below the streets (REQ-067, REQ-069)

The game has one ground height for each place. The terrain model of the survey leaves bridges out,
so a street on a bridge ran down the bank and up again. [street_ground.py](../pipeline/street_ground.py)
corrects the ground before anything is placed on it.

These are all bridges and underpasses with lanes for cars in the three circles. Heights are in metres
above the base (523 m), along the middle of the street, from 4 m before the bridge to 4 m behind it:

| Place x, z | Street | In the map | Before | Now |
|---|---|---|---|---|
| -1712, -1256 (third circle) | Schmuckerweg over the railway, 50 km/h | way 4297589, `bridge=yes`, `layer=1`, 64 m | 13.33 to 13.39, down to 5.93 between them | 13.32 to 13.37, level |
| 244, -699 (first circle) | Schneiderhofstraße under the railway, 30 km/h | way 206575917, `tunnel=yes`, `layer=-1`, 32 m | 6.07 to 5.96, at most 6.42 between them | as before, it is smooth |
| -1863, -727 (third circle) | a service way through a house, 20 km/h | way 1304845122, `tunnel=building_passage`, 35 m | 7.62 to 7.69 | as before, it is level |

**A bridge.**

- The ground follows the line between its two ends. The ends lie 4 m beyond the mapped bridge, where
  the bank has its full height.
- The ground is as wide as the street, its mapped sidewalks and 1 m more on each side. The next cell of
  the 2 m grid is the wall. The bare top and the walls are drawn as concrete.
- The street, its sidewalks and its markings are drawn like everywhere else. In the survey the area of
  the street ends at the railway, so the area of the bridge is added to it.
- The survey has the deck as a building (code `53001_1800`). It is left out, so nothing covers or blocks
  the street.
- A mesh railing of 1.1 m stands on both sides (`"rail": true` in `streetlife.json`). A car breaks it
  from 15 km/h, unlike other fences ([table](#only-houses-hold-req-059)). It also stops people
  on foot, as [every fence does](#fences-stop-people-on-foot-req-018).
- A bridge for walkers alone is still not drawn.

**A pit.** The survey flight recorded road works at Truderinger Straße and Bajuwarenstraße (-2156, -1238),
0.5 to 0.9 m deep, and an open shaft beside Salzmesserstraße (-2081, -1538), 3 m deep. A car took off at
their edges. `PITS` lists both, and the ground spans them from their rims.

**What still makes a car hop at its speed limit.** No lane does, and no carriageway within 3 m of one,
but for one place: the drawn street at Feldbergstraße (-2300, 419) begins on the ramp of an underground
garage, 3 m deep, 2 m beside lane 2009. Off the street, 3 m beside a lane, four pits stay in the third
circle, because they are real: a garden bank, cellar steps, a light shaft and a garage ramp.
[The test](../tests/unit/car/flight.real.test.ts) lists these places and fails at any other. Two metres
beside lane 5507, on a sidewalk, the red car hops 0.19 m; the test does not check sidewalks there.

**Check it.**

1. Run `python -m pytest tests/pipeline/test_street_ground.py tests/pipeline/test_world_acceptance.py`. All
   tests pass.
2. Run `npx vitest run tests/unit/car/flight.real.test.ts`. All tests pass.
3. Open the game with `?view=-1698.5,15.4,-1300,-1711,12.6,-1257`. The street runs level between two
   railings. With `?view=-1757,9,-1275,-1711,11,-1257` the concrete wall shows above the railway.

### B35. Reading the world area in the client (REQ-049)

[The client](../src/world.ts) reads the area from `manifest.json`. `bounds` sets the
rectangle in local metres for the ground overview and land-class mask.
Older manifests use `-extent` to `+extent` on each axis. Terrain vertices and tile
culling use the grid's `width`, `height`, `step`, `xMin` and `zMin`. The view
range stays 1,400 m for every world size. It never grows: the fog hides what lies
further away.

[The movement boundary](../src/game/worldArea.ts) is the union of `area.circles`.
Without that field, use the circle of `radius` centred at the origin. Walking,
riding the pogo stick and driving stop at the edge of the playable area. The airplane
stays within 150 m of the circles and inside `bounds`. The terrain corners beyond were filled
with the base height. They drop by up to 5.2 m at 163 m north of the Feldbergschule circle, and by up to 20.6 m
farther away from the other circles. The
[area edge scene](../tests/e2e/scenes/area_edge.spec.ts) checks all three at the outer edge of
the Markgrafenschule circle.

### B36. Level of detail of the buildings (REQ-001, D-025)

Each house draws its small parts only near the camera. [The building level](../src/look/buildingLod.ts)
sorts the triangles while the game loads. The shipped `buildings.glb.gz` stays as it is.

| Part | Near | Far |
| --- | --- | --- |
| Walls and roof planes, including the 0.4 m roof overhang | drawn | drawn up to 2,200 m |
| Chimneys, dormers, roof windows, gutters and ridge caps | drawn | left out |
| Boards and undersides of the eaves | drawn | left out |
| Parapets of flat roofs | drawn | left out |
| Plinths and doorsteps | drawn | left out |

**How the parts are found.** Roof details carry the colour alpha 253. Parapets carry the wall
number −1. An underside faces down. An eave board has an upright edge of 0.12 m. All these values
come from the [roof builder](../pipeline/details.py). A face that fits no rule stays in the far
level, so an unknown part is never lost.

**One draw call per material.** Walls, roofs and plinths stay one mesh each. An index lists the
triangles cell by cell, in each cell the walls and roof planes first and then the small parts. A
cell is a 100 m square. The index is uploaded once. Each picture draws only the cells in view, and
of a far cell only the first part ([B46](#b46-work-only-for-what-changes-req-073)). The vertex
buffers never change, so the [shadow cells](../src/shadows.ts) keep the full houses in the shadows.

**Switch distance: 600 m** to the nearest edge of the cell, measured across the ground. The small
parts stay until 650 m, so a cell at the limit does not flicker. After a jump of more than 50 m the
game forgets the last view, so a camera position always gives the same picture.

The fog alone does not hide a house at 400 m. It covers 25 % (high) or 35 % (low) there, and
48 % or 62 % at 600 m. The change stays out of sight because most parts are smaller than one or two
pixels on a 720-line screen and the fog lowers their contrast. [The measurements](perf.md#far-building-level-req-001)
compare five distances.

**Houses out of reach (REQ-069).** The far plane of the camera cuts everything at 1,400 m of depth.
Squares behind it, beside the view or behind the camera are not drawn ([B46](#b46-work-only-for-what-changes-req-073)).
The index never changes. [The measurements](perf.md#third-circle-req-069) are from the version before, which
left out the houses beyond 2,200 m.

**What the far level does not change.** Windows, doors, shutters and balconies are drawn by the
[facade shader](../src/look/facadeMaterial.ts) and cost no triangles, so they stay at every
distance. The far roof of a flat house lies 0.3 m below the top of its wall, as in the near level.

Run `npx vitest run tests/unit/look/buildingLod.test.ts`. It passes when each part is in the right
level, the hysteresis holds, and only the squares in view are drawn.

### B37. Minimap (REQ-054 and REQ-062)

The minimap shows the streets within about 300 m of the player ([REQ-054](requirements.md#requirements), [A-48](requirements.md#assumptions-to-confirm)). It turns so that the way ahead is up ([REQ-062](requirements.md#requirements), [A-62](requirements.md#assumptions-to-confirm)). It is a 2D canvas over the page. It adds no library and no download.

| File | Job |
|---|---|
| [src/ui/minimap.ts](../src/ui/minimap.ts) | The map: street tiles, markers, the turn, the N key rule, the Map button and the start rule. |
| [src/ui/mapInk.ts](../src/ui/mapInk.ts) | The colours, the streets and the route that the minimap and the [big map](#b44-big-map-and-route-req-063) share. [markPen.ts](../src/map/markPen.ts) has the marks. |
| [src/roads/load.ts](../src/roads/load.ts) | Hands out the parsed road surfaces, so the file is not fetched and read a second time. |
| [src/ui/menus.ts](../src/ui/menus.ts) | Creates the map, shows and hides it. |
| [src/main.ts](../src/main.ts) | Routes N, and says which heading is up: that of the vehicle, of the airplane, or the view on foot. |
| [index.html](../index.html) | The place of the map: lower right on a desktop, beside the texts of the header on touch screens. |

How it works:

- **Streets.** The map takes the carriageway triangles of [roads.bin.gz](../web/public/world/turnerschule/roads.bin.gz), at their real width. One pixel of outline keeps narrow lanes visible.
- **Cache.** Each 200 m road tile is drawn once into a bitmap of its own, when it first comes into reach. With north up, the map then only copies up to 16 bitmaps. A tile is a whole number of pixels, so tiles meet without seams.
- **Turned streets.** The turning map copies the bitmaps into one sheet of 6 × 6 tiles and draws the sheet turned. No street is drawn again for a new heading. The sheet has room for every heading. It is put together again only when another corner of the tiles is the nearest one, so at most about every 200 m. Turning the bitmaps one by one took about twice as long ([numbers](perf.md#turning-minimap-and-route-req-062-and-req-063)).
- **The turn.** The heading that is up follows the player with a time constant of 0.15 s, the short way round, at the same speed at every frame rate. Below 0.002 rad it is there, and the map stands still. The player stands at 62 % of the height.
- **Upright marks.** Marks are placed with the turned offset and drawn upright. Only the car box turns. The N is a mark at the edge in the direction of north.
- **Sharp on every screen.** The map asks for the pixels of the screen before each drawing. After a zoom of the browser, or on another monitor, it makes its bitmaps again. The [big map](#b44-big-map-and-route-req-063) does the same, and `resize` in [views/open.ts](../src/views/open.ts) does it for the picture of the game, with at most 1.5 pixels per CSS pixel. The speedometer is an element of the page, so the browser keeps it sharp ([test](../tests/e2e/sharp.spec.ts)).
- **World shape.** Places count from the first road tile. The map reads no world size, radius or origin, so it also works for the three circles of [REQ-049](requirements.md#requirements) and [REQ-069](requirements.md#requirements).
- **Directions.** x is east and points right. z is south and points down. A heading of h points to (sin h, cos h).
- **Markers.** The yellow arrow is the player, or the car while driving. The red box is the car. Beyond the edge it becomes a red dot at the edge.
- **Redraws.** The map redraws only when a marker or the streets moved by a pixel or a heading turned by about 3 degrees. The turning map redraws for half a pixel and for 1/100 rad, one pixel at its edge. While hidden, the canvas is not in the page and nothing is drawn.
- **Scene mode.** In the scene-test build `?scene=1` creates no map, so the reference pictures show the 3D view alone. The released game ignores `?scene=1` and keeps the map.

- **Drawn on the CPU.** The canvases ask for `willReadFrequently`, so the browser draws them without the graphics card. The first picture of 16 tiles then took 15 to 24 ms instead of 310 to 1,564 ms, and 100 redraws 12 to 19 ms instead of 171 to 282 ms (four runs each at twice the pixel density, Chromium with SwiftShader on a busy machine, 2026-12-22). The gain on a real graphics card is not measured.

**Budget.** 0 extra draw calls: the start view has 175 with the map and 175 without it (Chromium with SwiftShader, 2026-12-22).
**Check it.**

1. Run `npx vitest run tests/unit/ui/minimap.test.ts`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/minimap.spec.ts`. All tests pass. The run prints the share of Turnerstraße points that lie on a drawn street, and the draw calls with and without the map.
3. To renew the README picture, run step 2 with `MINIMAP_SCREENSHOTS=docs/img`. It saves `minimap.png` there.

### B38. Options menu (REQ-052)

The options turn car damage, police chases, the arrest scene, the turn of the minimap, the [speedometer](#b45-speedometer-req-064) and the [smooth picture](#b67-the-size-of-the-picture-follows-the-load-req-073) on and off ([REQ-052](requirements.md#requirements), [REQ-061](requirements.md#requirements), [REQ-062](requirements.md#requirements), [REQ-064](requirements.md#requirements), [A-49](requirements.md#assumptions-to-confirm)). All are on by default. The language, day or night, the text size and the FPS box have rows of their own there, and so have the button for the [race for two](#b70-the-race-for-two-req-104) and the one for the [own keys](#b71-own-keys-req-106). The menu is an HTML `<dialog>` like Help and About. It adds no library.

| File | Job |
|---|---|
| [src/game/options.ts](../src/game/options.ts) | The choices: defaults, reading and storing. It has no page code. |
| [src/ui/optionsOverlay.ts](../src/ui/optionsOverlay.ts) | The dialog with a checkbox for each choice. |
| [src/ui/overlayKeys.ts](../src/ui/overlayKeys.ts) | The keys of the dialogs, and the rule for which dialog a key opens or closes. It imports no dialog, so the dialogs can load after the start. |
| [src/car/damage.ts](../src/car/damage.ts), [src/car/session.ts](../src/car/session.ts) | `withoutDamage` keeps the car as it was before a hit. The session uses it for driving (`stepCarSession`) and for traffic hits (`reportCarCrash`). |
| [src/touch/dom.ts](../src/touch/dom.ts) | The Game options button in the touch settings. |
| [src/ui/menus.ts](../src/ui/menus.ts) | Mounts the dialog and routes O. |
| [src/main.ts](../src/main.ts) | Passes the choices to the car. |

How it works:

- **Read a choice.** Read `gameOptions.current.carDamage`, `policeChases`, `arrestScene`, `mapTurns`, `speedometer` or `smoothPicture` at the moment it counts. Do not keep a copy: a change counts from the next step on.
- **Police chases off.** The chase reads `policeChases` in every step and at every hit ([B39](#b39-police-chase-req-051)). Off, no hit counts and no chase starts. A running chase ends in the same step: the police cars, the siren and the banner go.
- **Arrest scene off.** A catch holds the player for 5 s ([REQ-061](#the-arrest-scene-req-061)). Off during the scene, the scene ends in the same step.
- **Map turns with me off.** North stays up on the minimap ([B37](#b37-minimap-req-054-and-req-062)). The map turns back in the next drawn frame.
- **Speedometer off.** The dial goes in the next drawn frame, and the speed shows as text ([B45](#b45-speedometer-req-064)).
- **Smooth picture off.** The picture has its full size from the next drawn frame on ([B67](#b67-the-size-of-the-picture-follows-the-load-req-073)). On again, the rule begins as if it were new.
- **Storage.** Each choice has its own key in `localStorage`: `trudering-open-world.car-damage`, `trudering-open-world.police-chases`, `trudering-open-world.arrest-scene`, `trudering-open-world.map-turns`, `trudering-open-world.speedometer` and `trudering-open-world.smooth-picture`, with `1` for on and `0` for off. A missing, unknown or blocked value gives the default.
- **Car damage off.** The crash is still worked out in full, so the car stops, the sound plays and posts break. Then the health and the wear from before the step are put back. The crash event has the cost 0, and a crash with the cost 0 makes no dent in the model. The one-second pause between two crashes stays.

**Check it.**

1. Run `npx vitest run tests/unit/game tests/unit/car/damageOption.test.ts tests/unit/ui`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/options.spec.ts tests/e2e/police.spec.ts`. All tests pass.

### B39. Police chase (REQ-051)

Four hits within 30 s start a police chase ([REQ-051](requirements.md#requirements), [A-50](requirements.md#assumptions-to-confirm)). The rules, the driving, the model and the siren each work without the scene and without the page, so the tests run them alone. [src/police/scene.ts](../src/police/scene.ts) connects them to the game.

| File | Job |
|---|---|
| [src/police/rules.ts](../src/police/rules.ts) | The numbers of the rules and of the driving in one object, `POLICE`. |
| [src/police/chase.ts](../src/police/chase.ts) | The rules: counts hits and goes from idle to chasing, caught and leaving. |
| [src/police/route.ts](../src/police/route.ts) | The way along the lanes to a place, over the lane data of the traffic. |
| [src/police/steer.ts](../src/police/steer.ts) | Steering and speed of the police car. |
| [src/police/ahead.ts](../src/police/ahead.ts) | Whom a police car would push, and who is ahead on its way. The cheap distance comes first, and the place of a body on a lane is found once for all police cars. |
| [src/police/drive.ts](../src/police/drive.ts) | One police car: appears, follows its way, passes other cars, avoids walls, drives off. |
| [src/police/squad.ts](../src/police/squad.ts) | The cars of a chase: four by time, and room for ten ([below](#more-police-cars-req-061)). |
| [src/police/lateSquad.ts](../src/police/lateSquad.ts) | Loads `squad.ts` and the drivers beside the world, and again in a chase after a failed load ([numbers](perf.md#room-in-the-start-code-before-v0430-req-073)). |
| [src/police/slots.ts](../src/police/slots.ts) | What the start code knows of the ten slots: the body of a police car, the parked one, and the cars of other players. |
| [src/police/detour.ts](../src/police/detour.ts) | The search for a way off the lane, and steering along it. |
| [src/police/space.ts](../src/police/space.ts) | Whether a car has room at a place: a quick yes or no against walls, cars and people. |
| [src/police/model.ts](../src/police/model.ts) | The body, a saloon of [B54](#b54-bodies-of-the-traffic-cars-req-077) in the colours of the police, and the two blue lights. |
| [src/police/patrol.ts](../src/police/patrol.ts) | Puts rules and squad together for the game: hits, steps, the hold, the lights, the siren distance and the solid body. |
| [src/police/sight.ts](../src/police/sight.ts) | Whether the camera sees a place, so the police car appears out of view. |
| [src/police/table.ts](../src/police/table.ts) | The rules in words for the player: the table in Help and in the [README](../README.md#controls). |
| [src/police/standstill.ts](../src/police/standstill.ts) | How long a vehicle has been standing on the ground. |
| [src/police/onFoot.ts](../src/police/onFoot.ts) | One officer outside the arrest scene: walks a way, steps aside, is never inside a vehicle. The [speed checks](#speed-checks-req-094) use it. |
| [src/police/grab.ts](../src/police/grab.ts) | [The officer who runs to a standing tank](#an-officer-at-a-standing-tank-req-095): door, run, catch, way back. |
| [src/police/tankOfficer.ts](../src/police/tankOfficer.ts) | Brings this officer into the chase after the first picture. |
| [src/police/incidents.ts](../src/police/incidents.ts) | Counts how often the player has rammed a police car, and which car cannot go on. |
| [src/audio/siren.ts](../src/audio/siren.ts) | The siren: the loop of the recording, or two generated tones without it. |
| [src/audio/credits.ts](../src/audio/credits.ts) | The credits of the recordings for the Sources dialog. |
| [tools/cut_siren_loop.py](../tools/cut_siren_loop.py) | Cuts the loop out of the decoded recording. |
| [src/ui/policeBanner.ts](../src/ui/policeBanner.ts) | The banner in the chosen language, in English "Police: Please stop!" during the chase and "Police: Stopped!" during the hold. |
| [index.html](../index.html) | The place of the banner: first in the lane of the notices ([B57](#b57-the-calm-display-req-079)). |
| [src/police/scene.ts](../src/police/scene.ts) | The police of the city: the cases of all players, the shared limit of cars, the speed checks, and the police cars for the traffic, the map and the sound. |
| [src/police/case.ts](../src/police/case.ts) | The case of one player: reports the hits, steps the chase, holds the vehicle, and runs the arrest. |
| [src/police/joinCase.ts](../src/police/joinCase.ts) | The case of one more player ([below](#a-case-for-each-player-req-104)). It loads only when it is needed. |

The rules:

| Rule | Value |
|---|---|
| Start | 4 counted hits within 30 s. The same object counts again after 5 s. A ticket of a [speed check](#speed-checks-req-094), a hit at its parked police car from 4 m/s on, or a tank that rolls over that car starts a chase at once, also in the 20 s after a catch. |
| What counts | Traffic cars, parked cars, signs, street names, lamps, traffic lights and the camera of a speed check. Bollards do not count. |
| Police car appears | 80 to 150 m away on a street, out of view where possible. |
| Top speed | 90 km/h. |
| Caught | Within 7 m (8.8 m from the middle of the tank) and slower than 10 km/h for 1.5 s, or the player leaves the car within 15 m. Never in the airplane. |
| Hold | Until the [arrest scene](#the-arrest-scene-req-061) is over, at most 15 s; 5 s without it. Then the hit list is empty and no chase starts for 20 s, and not before the police car has gone. |
| Escaped | Farther than 250 m from every police car for 15 s, or 120 s in total. |
| Chases off, on foot, on the pogo stick or in the airplane | No hit counts. Turning chases off also ends a running chase at once. |

How it works:

- **Fixed steps.** Rules and driving advance one 60 Hz step per call. Times are counted in whole steps, so a slow computer gets the same chase.
- **Way.** The driver finds the cheapest way over the lanes to the player and looks again every second, and at once when the player has driven past it. Some streets can only be left, or are cut off at the edge of the area. Then it comes over the next street within 30 or 60 m.
- **Straight at the car.** Within 40 m with a free line it drives at the place where the car will be, at most 1.5 s ahead. It keeps to this up to 50 m. It does not do so for a car that comes towards it: that one is soon behind, so it stays on the lane and turns round. It looks for the free line every tenth step and keeps the answer in between.
- **Way of its own.** Within 45 m the car searches a way to the player's car itself when a queue holds it up, when the player is off the street, or when the streets lead a long way round. Farther away it searches a way to its lane behind the queue, at most 75 m ahead. The search is a hybrid A* (Dolgov and others, 2008): it joins pieces of 2 m that the car can really drive, straight, on a circle, or in reverse. A flood from the goal over squares of 1.5 m shows it the way round walls. A metre beside the street costs 1.6 times as much, so the oncoming lane comes first and the sidewalk last. The search is spread over many steps: 200 squares or 20 places each.
- **Walls.** The police car uses the same collision grid as the player's car. It cannot enter houses, trees, fences or posts. What the player broke no longer stops it ([REQ-059](#only-houses-hold-req-059)). Its height is the ground height at its place. Across due north its heading jumps from 180 to -180 degrees. The collision check gets the small turn instead, so the car touches nothing beside it.
- **Stuck.** It backs off after 0.6 s of standing still against something, and after 3 s behind another car. With less than 8 m of progress in 8 s it starts again at an unseen place, if nobody sees it now. The same counts when no way leads to the player. When something solid stops it beside its lane, it searches a way of its own. Turning on the spot counts as progress in pieces of 0.5 rad, up to half a turn, so an unseen turn is not cut off.
- **Other cars.** It passes a standing car or a queue on the left when that side is free of cars and walls for 30 m, also in a one-way street. It moves at least 2.6 m aside, because the lanes of a narrow street lie closer together than two cars need. Without room there it searches a way of its own ([A-53](requirements.md#assumptions-to-confirm)).
- **Longer vehicles.** `longerBy` in [space.ts](../src/police/space.ts) says how much farther the tank reaches than the red car (1.8 m; the buggy is shorter and counts 0). The stop behind the player, the goal of the search and the catch all grow by it ([test](../tests/unit/police/vehicleSize.test.ts)).
- **People.** Pedestrians, a player on foot and the blanket of the picnic are solid in every phase. The car plans round them, and it stops when it would touch them. In the airplane the player is not on the ground, so nothing is solid there.
- **The airplane.** In flight the police follow the place below the airplane ([A-56](requirements.md#assumptions-to-confirm)). They never catch it in the air, and the start from the wheel does not count as getting out. It escapes by distance or time, as the car does. After the landing the normal rules hold ([test](../tests/unit/police/chase.test.ts)).
- **Turning round.** It turns to the side that it began with, forwards and in reverse, until the way is in front of it. On a street 9 m wide this takes less than 6 s after a player has passed at 100 km/h.
- **Limit: closed yards.** A place without a gap wide enough for a car stays a hiding place. The police car waits on the street and searches again every 8 s.
- **Measured (2026-12-23).** Chases on the real map that reach a standing player within 60 s, 60 seeded starts each, before and after A-53:

  | Player stands | Before | After |
  |---|---|---|
  | on a lane, with traffic | 51 | 60 |
  | on a lane, empty streets | 60 | 60 |
  | 11 m or more off the street, with traffic | 25 | 57 |

  With traffic the car started again elsewhere 37 times before and once after. A player who drives away fast escapes as before: of 30 routes at 110 km/h 24 got away by distance before and 22 after (median 55 s both), and at 140 km/h 26 and 28 (44 s and 39 s). All the others got away when the time ran out. The car hit a standing player 8 times in 120 when it drove off before, and never after.
- **Step time.** Old and new driver measured side by side in Node, 60 chases each. With traffic, the mean step took 0.33 ms before and 0.32 ms after, and the 99th percentile 3.1 and 1.4 ms. Steps over 3 ms fell from 1.1 % to 0.15 %. In yards the mean rose from 0.21 to 0.37 ms, and steps over 3 ms fell from 0.37 % to 0.21 %. The first step looks for the place where the car appears and takes up to about 8 ms. A step in which the car touches a wall can take 4 to 15 ms: that is the collision sweep of the player's car. In yards this happens more often than before.
- **Leaving.** It drives off at 50 km/h and goes once it is out of view and 60 m away. Out of view it also goes after 20 s without 8 m of progress, also when no way leads on or its street ends. In view it goes at 300 m. After 60 s it goes in any case.
- **Start without a dropped frame.** The first steps of the first chase take several times as long as later ones. `warmUp` of the driver runs a trial chase of 4 s of game time while the game loads (about 0.2 to 0.4 s in Node on a loaded machine). Three cars close the street in it, so the first search for a way of its own is done there too. It changes nothing in the game and takes no random numbers. The hidden model is in the scene when the game compiles its materials, so the first show of the police cars makes no new shader program. The first picture also [draws the police car unseen](#b54-bodies-of-the-traffic-cars-req-077).
- **Model.** The body is a short saloon (4.1 m) in silver, made like those of the traffic cars ([B54](#b54-bodies-of-the-traffic-cars-req-077)). The shader draws the band and the word POLIZEI, so there is no picture to load. The car carries no coat of arms. Each blue light is on for 0.35 s in turn.
- **Loop.** One two-tone period is 32,275 samples (1.4637 s), found by correlation at 2.30 s, where two periods in a row match by 0.968. The seam lies inside the low tone. There the first 0.1 s fade from the sound that follows the period in the recording, so the step from the end to the start is a step of the recording. To cut it again, follow `python3 tools/cut_siren_loop.py --help`. It is done when it prints the start and the length.
- **Siren.** It loops [a recording](assets.md#sounds) of a German police car, `web/public/sounds/police-siren.wav` (65 kB). The page fetches it once the game is ready. If it does not load or decode, two generated tones of 440 and 585 Hz take turns every 0.75 s. The choice is made each time the siren starts, so a running siren never changes its voice. The recording gets the level 0.5 and the generated tones 0.2: that is about the same loudness (A-weighted). The siren is full up to 25 m and silent from 400 m. It has no Doppler shift, like the other sounds of the game. It plays into the master volume, so mute and volume count.

In the game:

- **Hits.** A traffic car counts from its `traffic-crash` event, which carries the id of the car. A landing on a traffic car or a parked car counts from the `roof` event of the car ([REQ-067](#jumps-and-ramps-req-067)). A parked car is a plain wall in the collision grid, so `parkedCarAt` looks for the outline at the crash point. A post counts when the hit bends or breaks it.
- **Order in a step.** First the player's car moves, then the police car. Traffic, thrown cars and the player's car are solid for it. It is solid for the player's car and the walker. Hitting it costs no health and makes no crash sound.
- **Hold.** While the player is caught, the car gets the input of a car without a driver: it brakes and stands. The gas pedal does nothing.
- **Others.** Traffic keeps its distance to the police car as to any other car. No traffic car appears within 25 m of it. People jump aside. A traffic car behind the standing police car waits for it.
- **Posts.** The police car bends and breaks posts by the rules of the player's car ([REQ-041](requirements.md#requirements)). Those hits do not count for the player.
- **Map.** Each police car is a blue dot, at the edge when it is out of reach.
- **Banner.** It has the role `status`, so a screen reader says each new text. On a phone it lies left below the header, or below the round buttons when the phone is upright.
- **Scene mode.** In the scene-test build `?scene=1` has no police, so the reference pictures stay the same.
- **Test hook.** `window.__game.police` gives the phase, the counted hits, the place of the nearest police car (`car`) and of all (`cars`), the running `arrest` scene, the level of the siren and `gap`. That is the smallest gap to a traffic car in any fixed step since the police car came, below 0 for an overlap. It is measured to the traffic itself, not to the list of cars that the police car gets, so a car missing from that list shows. `window.__game.audio.probe.siren` says `recording` or `generated` while it sounds.

#### More police cars (REQ-061)

[squad.ts](../src/police/squad.ts) steps one driver per car. It has ten slots, so there are never more than ten cars. The numbers are in [A-61](requirements.md#assumptions-to-confirm).

- **One after the other.** The cars come 0, 4, 25 and 50 s after the start. A later car looks for a place on another side of the player than the cars before it. When there is none, any unseen place in the ring counts.
- **No crash among them.** Each car plans round the others as round traffic. The cars step one after the other, so the later one sees where the earlier one is now.
- **Shared work.** All cars share the lane data and the way field to the player. Only one car at a time searches a way of its own.
- **Nearest car.** The rules and the escape look at the car nearest to the player.
- **A car that no longer drives.** It stays until nobody sees it. The chase is over all the same when no other car is left, so new hits start the next one. While it stands there, another car comes in its place. Once it has gone, its slot stays empty as long as enough cars drive.
- **Up to ten cars.** `squad.step` takes the number of times that the player has rammed a police car, from [incidents.ts](../src/police/incidents.ts). Without one, the chase has the four cars by time. From the first rammed car on, two more cars are wanted for each one, up to ten: one car in 1.5 s, and a new one 3 s after a loss. They appear out of view and behind a player who drives. They follow in one line without a time gap, do not overtake each other, and share one search for the way, renewed each second. A car that nobody sees drops out when it is farther than 160 m away, or when it has held up the others for 1.5 s. Tests: [crowd.test.ts](../tests/unit/police/crowd.test.ts) and [on the real map](../tests/unit/police/crowd.real.test.ts). Numbers: [perf.md](perf.md#up-to-ten-police-cars-req-061).
- **Second siren.** [siren.ts](../src/audio/siren.ts) plays the two nearest cars. `sirens` in [patrol.ts](../src/police/patrol.ts) gives both distances, the nearest first. The second one has 0.6 of the level, is 3 % lower and slower, and runs 0.7 s behind, so the two never go together.
- **Measured (2026-12-23).** 40 seeded chases each on the real map with a player who follows the lanes, brakes in bends and steers round a single police car at walking pace ([pursuit.ts](../tests/unit/police/pursuit.ts)). "Caught" and "away" (farther than 250 m for 15 s) give the count and the median time. In all other chases the player got away when the 120 s ran out. No player was caught before 30 s, and no two police cars overlapped.

  | Player | 1 car | 2 cars | 3 cars | 4 cars |
  |---|---|---|---|---|
  | 60 km/h | 0 caught, 0 away | 1 (30 s), 1 (77 s) | 9 (66 s), 0 | 9 (90 s), 0 |
  | 90 km/h | 0, 5 (86 s) | 1 (53 s), 1 (69 s) | 4 (95 s), 0 | 7 (69 s), 0 |
  | 140 km/h | 0, 18 (73 s) | 2 (99 s), 12 (68 s) | 3 (59 s), 5 (75 s) | 4 (78 s), 4 (95 s) |

  So a moving player gets away in at least three of four chases, and the later cars need no weakening. The player of the simulation has no traffic around them and never hides.

#### The arrest scene (REQ-061)

After a catch officers get out and beat the player's figure up as in a cartoon ([A-61](requirements.md#assumptions-to-confirm)).

| File | Job |
|---|---|
| [src/police/custody.ts](../src/police/custody.ts) | From the catch to the end: waits until the cars stand, starts the scene once, says when the player is free. |
| [src/police/arrest.ts](../src/police/arrest.ts) | The play in fixed steps: who gets out, where everybody stands, and what is heard. The times are in `SCENE`. |
| [src/police/arrestPlace.ts](../src/police/arrestPlace.ts) | Where the figure gets out, and where an officer has room. |
| [src/police/footpath.ts](../src/police/footpath.ts) | The way of an officer round vehicles and walls. |
| [src/police/arrestPoses.ts](../src/police/arrestPoses.ts) | The poses: getting out, swinging, staggering, sitting, getting up. |
| [src/police/arrestLines.ts](../src/police/arrestLines.ts) | The shouts. |
| [src/police/arrestView.ts](../src/police/arrestView.ts) | The place of the camera. |
| [src/police/arrestStage.ts](../src/police/arrestStage.ts) | The figures, the stars and the bubbles in the scene graph. |
| [src/character/uniform.ts](../src/character/uniform.ts) | The colours and the extra parts of the uniform. |

- **Three acts.** The officers run up while the figure gets out (at most 4.3 s), they beat it up (3.2 s), and they go back while it sits and gets up (at most 4.5 s). Each act has a time limit and the scene ends after 12 s in any case. A way on foot has at most 13 m, so that nobody is late. It starts at most 2 s after the catch. [chase.ts](../src/police/chase.ts) frees the player after 15 s even if the scene does not say so.
- **Too little room.** An officer needs a free door, a free place round the figure and a way between them. Who has none stays in the car. When nobody can come, the plain hold of 5 s runs.
- **Broken off.** An option turned off ends the scene at once, and the player stands beside the vehicle. An explosion ends it too and throws the player out as in any explosion. So does a jump of the player by the test hook.
- **Keys.** The functions behind F, V, J, P, E and R do nothing while `custody.busy`. The vehicle menu opens and says why it changes nothing.
- **View.** The camera takes the nearest free place at the side, 5.6 m away or closer, from which it sees the figure down to its feet and the police car. If a car hides the feet on every side, it looks over its roof. It keeps 1.3 m away from vehicles, and 1 m from leaves and walls, where it can. Nobody within 1.5 m of it is drawn. Officers leave this side free when there is another place, a third or fourth one stays in the car otherwise, and nobody walks through the camera.
- **Officers.** They are the player's figure with other colours, a vest, a cap and a baton, in about half as many triangles. Four rigs share one geometry and one material. They walk with the gait of the player.
- **Traffic and people.** While the scene runs, traffic and people get the officers and the figure as solid things beside the police cars, so cars wait and people keep off. An alarm every 2 s makes people nearby stop and look.
- **Sound.** Thumps and the whistle are made in [crash.ts](../src/audio/crash.ts) from noise and tones. No file is loaded.

**Budget.** At most 4 draw calls for any number of police cars, counted from the meshes: one for the cars closer than 20 m, one for those farther away, and one for each of the two blue lights. A car has 7,554 triangles close by and 1,466 far away. It has a dark ground, like the traffic ([B54](#b54-bodies-of-the-traffic-cars-req-077)), and on high a [shadow of the sun](#b18-performance-devices-and-look-research-2026-12-14). The [unit test](../tests/unit/police/model.test.ts) holds these numbers. A hidden car costs none. The siren holds audio nodes only while it is heard.

**Check it.**

1. Run `npx vitest run tests/unit/police tests/unit/audio tests/unit/npc tests/unit/ui`. All tests pass.
2. The run includes [the real map](../tests/unit/police/drive.real.test.ts): the police car reaches the player at 12 places, on 4 routes, behind a queue at 8 places and at least at nine of ten of 24 places off the street. A player at 140 km/h gets away on 4 routes. It is never inside a house or an obstacle, and it touches no player on foot at 8 places when it drives off.
3. Run `npm run build`, then `npx playwright test tests/e2e/police.spec.ts tests/e2e/arrest.spec.ts`. All tests pass.

#### The question after a catch (REQ-100)

When the police let the player go, a window asks a times-table question ([A-300](requirements.md#assumptions-to-confirm)).

| File | Job |
|---|---|
| [src/police/quiz.ts](../src/police/quiz.ts) | The rules: the next question, what counts as an answer, the 60 s. Pure. |
| [src/police/quizScene.ts](../src/police/quizScene.ts) | Brings the question into the game after the first picture: asks, reads the answer, frees the player or sends them home. |
| [src/ui/quizWindow.ts](../src/ui/quizWindow.ts) | The window: the entry, the number pad for touch, the keys. |
| [src/police/sendHome.ts](../src/police/sendHome.ts) | The way home: ends the errand, leaves house and pogo stick, takes the vehicle off the map and puts the player at the start. |

- **When it asks.** [case.ts](../src/police/case.ts) asks in the step in which the chase goes from `caught` to `leaving`. This is after the arrest scene or the hold, for every vehicle and on foot.
- **The world stands still.** While `police.asks`, the frame loop runs no steps, but it still draws. `busy` and `holds` stay true as in the arrest scene.
- **The way home.** The window turns opaque, the player is put at the start, and the steps run again behind it. It closes when the ground and the look around the camera are there, at the latest after 8 s.
- **The impounded vehicle.** It stands at `POUND`, 20 km off the map. `police.tookVehicle` is true while the vehicle of the player is at this place. `police.impounded` is true for 60 s of steps, whatever the player drives. Then the [called car](#b47-leaving-the-airplane-and-calling-the-car-req-071) brings it.
- **Who asks what.** The vehicle menu asks `impounded` alone. S refuses only when both are true. The maps show no vehicle while `tookVehicle` is true. A player who takes [a car of the street](#b63-taking-a-car-of-the-street-req-098) leaves nothing at the pound: no solid box, no left car and no model in the scene.
- **Errors.** The part "question" of the [guard](#b51-the-game-does-not-crash-req-080) closes the window and takes the question out of the chase for this visit. The player is free. A lost graphics card closes the window too, so that its own message can be read.
- **Browser tests** have no question, so that it does not stand in their way. `?quiz=6x7` in the address turns it on, with this first question.

**Check it.** Run `npx vitest run tests/unit/police/quiz.test.ts tests/unit/police/quizScene.test.ts tests/unit/police/sendHome.test.ts`, then `npm run build` and `npx playwright test tests/e2e/quiz.spec.ts`. All tests pass.

#### An officer at a standing tank (REQ-095)

Police cars cannot stop a tank, so an officer gets out and pulls the player out of it. The rules are pure; [tankOfficer.ts](../src/police/tankOfficer.ts) puts them into the chase. The numbers are first guesses ([A-95](requirements.md#assumptions-to-confirm)).

| State | What happens | It ends when |
|---|---|---|
| `watch` | Nobody is out. | The tank has stood for 2 s, and a police car that stands has a way of at most 13 m to the hull. |
| `door` | The officer gets out. | After 0.5 s they run. |
| `run` | They run to the hull at 3 m/s. | They are there while the tank stands: `pull`. This is the catch, in one step only. |
| `back` | The tank drove on, or no way leads there any more: they run back at 5 m/s. | They are in the car, or the tank has stood for 2 s again and there is a way. |

- **Fences.** The officer runs round a fence, never through it, and keeps 5 cm more from it than from a wall ([rules](#fences-stop-people-on-foot-req-018)).
- **Standing.** Only the place counts: a tank that stays within 0.5 m of where it stopped stands. The gas pedal, the tracks and a turn on the spot do not matter.
- **A tank that turns.** While it turns faster than 0.3 rad/s, the officer stays 4.8 m away from its middle.
- **Never inside a vehicle.** The officer looks 1.2 s ahead and steps aside from every vehicle that moves, at 5 m/s. When there is no room on both sides, a vehicle pushes them ahead of it.
- **The car waits.** `holds` names the police car that must wait for its officer, on the way back for at most 5 s. Without its car the officer goes when nobody has seen them for 1 s, or 60 m from the tank.
- **The plain rule.** While `step` returns `"on"`, the rule "slow and near a police car" must not catch. After the tank has stood for 8.5 s with a police car within 8.8 m, that rule counts again and catches at 10 s, also while an officer is on the way.
- **Creeping.** A tank that creeps or rocks beside a police car never stands, so no officer comes. The 10 s count by the way over the ground (below 10 km/h), not by `still`, and then the old rule catches it.
- **Cost.** The search for a way tries one pair of a door and a place at the hull per step, and rests 0.5 s after a round without success.

**Check it.** Run `npx vitest run tests/unit/police/standstill.test.ts tests/unit/police/officerOnFoot.test.ts tests/unit/police/grab.test.ts`. All tests pass.

#### Speed checks (REQ-094)

A camera, an officer and a parked police car stand at the edge of a street, at other places in each visit ([A-94](requirements.md#assumptions-to-confirm)). They replace the two fixed cameras of [REQ-022](requirements.md#requirements).

| File in `src/police/checks/` | Job |
|---|---|
| [sites.ts](../src/police/checks/sites.ts) | Finds the places, a little in each step, and tests a place again before it opens. A place is beside a straight lane with a limit of 30 or 50, at least 30 m from a bus stop and 15 m from a crossing. |
| [checks.ts](../src/police/checks/checks.ts) | The rules: which check is open, who gets a ticket, when a check goes. |
| [officer.ts](../src/police/checks/officer.ts) | The officer: watches the traffic, steps aside, talks into the radio. |
| [cameraModel.ts](../src/police/checks/cameraModel.ts) | The camera on its tripod, its lamp and the officer in the scene graph. |
| [inGame.ts](../src/police/checks/inGame.ts), [feature.ts](../src/police/checks/feature.ts) | Bring the checks into the game after the first picture, with the ticket and the flash. |

- **Open and closed.** One check is open at a time. It opens within 250 m of the camera of the game: from 200 m on also in view, nearer only unseen, and never nearer than 60 m. It goes beyond 260 m.
- **Ticket.** The rounded speed of the dial counts against the limit of the street, 30 or 50 km/h. One pass gives one ticket: the screen flashes red, the lamp is lit for 0.1 s and the officer talks into the radio for 3 s. With police chases on, the chase starts at once.
- **The parked police car** is slot 9 of the squad. In a chase it drives off as the first car. While a dead car of the last chase stands in that slot, no check opens (`hasPlace`).
- **After a chase, or with a broken camera,** nobody is measured. The check goes when nobody has seen it for 2 s, and comes back only after the player has been farther than 260 m away.
- **Tests.** Add `?checks=7` to the address for the same places each time. A browser test without it has no checks, and the scenes of the tests have none.
- **Cost.** 7 draw calls, and 8 while the lamp is lit ([numbers](perf.md#speed-checks-req-094)).

**Check it.** Run `npx vitest run tests/unit/police/checks`, then `npm run build` and `npx playwright test tests/e2e/checks.spec.ts`. All tests pass.

#### A case for each player (REQ-104)

Each player has a case with their own stars, chase, arrest, custody, flash and banner ([design](split-screen-design.md#34-one-step-and-one-picture)). The city has one `game.police` ([scene.ts](../src/police/scene.ts)).

- **One more player.** Load [joinCase.ts](../src/police/joinCase.ts) with `import()` and call `joinPolice(game, host, notices)` before you make the drive of this player. `host` is the `PoliceGame` of this player: their `play`, figure, camera and notes. Its `bodiesNow` must list the vehicles of all players. `leave()` closes the case: the player is free at once, and their police cars drive off.
- **Ask.** `game.police.of(player)` gives the `PoliceCase`. A player who has not joined has an empty one.
- **Ten cars for the city.** While two players are wanted, they share the ten by what each one has done ([record.ts](../src/police/record.ts), [A-416](requirements.md#assumptions-to-confirm)): five each with equal records, six and four with any lead, and seven and three with more than one and a half times the points. The shares hold for 10 s. The worse one also gets at least one or two cars more than the other one. An arrest clears the record. A car belongs to one case and never changes to the other one. For the other player it is solid.
- **The order does not count.** Before the cars move, each case gets what the others have. So a turned list gives the same step. A place that one case leaves stays empty until a picture has shown it, because the model forgets the dents of an empty place only.
- **Speed checks.** They are shared, and each player is measured. The ticket and the flash go to the one who was too fast. The patrol car of a check goes to the player whose camera is nearest.
- **The arrest.** Every view shows the figures. Only the view of the arrested player takes the camera of the scene: `films(camera)` says whether it does. The other player drives on.
- **After the arrest.** With `rules.question` false there is no question and no pound. The player stands free beside the vehicle ([A-418](requirements.md#assumptions-to-confirm)).

**Check it.** Run `npx vitest run tests/unit/police/twoCases.test.ts tests/unit/police/joinCase.test.ts`. All tests pass.

### B40. Missions: places and rules (REQ-050)

The missions are timed errands to real shops ([REQ-050](requirements.md#requirements)). This section covers the data, the rules and how they show in the game. They add no library and no download from another site.

| File | Job |
|---|---|
| [pipeline/shops.py](../pipeline/shops.py) | Finds the places in the map data and writes [shops.json](../web/public/world/turnerschule/shops.json). |
| [src/missions/places.ts](../src/missions/places.ts) | Reads and checks `shops.json`. Broken or missing data gives no places, so no missions. |
| [src/missions/streets.ts](../src/missions/streets.ts) | Street distances, routes and their time at the speed limits over the lane graph. |
| [src/missions/keptStreets.ts](../src/missions/keptStreets.ts) | Keeps the searches of the streets, and makes new ones in small parts. |
| [src/missions/errands.ts](../src/missions/errands.ts) | The errands, and the choice of a real place. |
| [src/missions/mission.ts](../src/missions/mission.ts) | The state machine: offered, running, finished, aborted. |
| [src/missions/score.ts](../src/missions/score.ts) | Target time, points and the ten best results. |
| [src/missions/paint.ts](../src/missions/paint.ts) | Car colours, the stored choice and the paint shop rule. |
| [src/missions/guide.ts](../src/missions/guide.ts) | The route, distance and direction to the next checkpoint. |
| [src/missions/director.ts](../src/missions/director.ts) | One game: which errand is offered, the running one, its result and the workshop beside the car. |
| [src/missions/people.ts](../src/missions/people.ts) | The pedestrians who can ask the player. |
| [src/missions/load.ts](../src/missions/load.ts) | Fetches `shops.json`. |
| [src/missions/install.ts](../src/missions/install.ts) | Joins the director with the page, the map and the scene. [main.ts](../src/main.ts) uses only this. |
| [src/missions/shopSigns.ts](../src/missions/shopSigns.ts), [marker.ts](../src/missions/marker.ts) | The signs at the shops, and the marker at the next checkpoint. |
| [src/missions/wallTop.ts](../src/missions/wallTop.ts) | The top of the wall behind a sign, read from the triangles of the houses. |
| [src/ui/missionText.ts](../src/ui/missionText.ts), [missionHud.ts](../src/ui/missionHud.ts), [missionResult.ts](../src/ui/missionResult.ts) | The texts, the line in the HUD and the result box. |
| [src/ui/paintOverlay.ts](../src/ui/paintOverlay.ts) | The dialog of the paint shop: colour and [decal](#red-car-buggy-and-tank-req-056-and-req-058). |

**Build `shops.json` alone.**

1. Run `python -m pipeline shops --raw RAW --out web/public/world/turnerschule`. RAW is the folder with `osm.json`.
2. Read the printed list. It gives the number of places per kind and each place that was left out, with the reason.
3. Run `git status web`. Only `shops.json` and `manifest.json` may show. The full build writes the same `shops.json`.

**Which places count.** A place needs a name and must lie inside the playable area. The name comes from the map, except for the names of the three schools below. The kinds are bakery, supermarket, pharmacy, car repair shop and school. A car dealer counts as a car repair shop when its `service` tag lists `repair`. Names are plain text. There are no logos and no brand colours.

**Schools.** The map has the first two schools as buildings without a name, and the third as "Grundschule an der Feldbergstraße". So `SCHOOLS` in [pipeline/shops.py](../pipeline/shops.py) names them by hand, each with a point in front of its street wall:

- Turnerschule: way 27597492, the main building. The sign faces the gate at Turnerstraße.
- Markgrafenschule: way 24889597, tagged `school=elementary`, 64 m from the centre of the second circle (A-46). The sign faces Markgrafenstraße.
- Feldbergschule: node 2661592964, the primary school at Feldbergstraße 85 ([REQ-069](requirements.md#requirements)). The sign is on the gable towards the street.

When a map update loses one of these ways or the node, the build stops with its name, its ID and the reason. Find the new one on the map and correct `SCHOOLS`.

**Sign and visit point.** The visit point of a shop or a school lies on a sidewalk: a mapped `highway=path` or `highway=footway`, or a path of the walking graph. Crossings, private ways, bridges and tunnels do not count. `roadgraph.json` leaves out `highway=path`, so the pipeline reads the sidewalks of Wasserburger Landstraße from the map data. The search takes the first step of this list that gives a hit:

1. Only for a car repair shop: a lane at most 15 m from the sign. Only a car uses this point, so it lies where the car drives. No errand sends a walker there.
2. A sidewalk at most 15 m from the sign.
3. Only for a bakery, supermarket or pharmacy: a sidewalk of a street (`footway=sidewalk` or `path=sidewalk`) at most 40 m from the sign. The game draws these as pavement. Other paths can cross a yard.
4. A sidewalk at most 40 m from the sign, or 60 m for the three schools.
5. A lane within the same distance. No place needs this today.

Each step looks at the walls within 15 m of the place. The sign hangs on the wall that gives the hit:

- In the steps up to 15 m, the wall nearest to the place wins. So the sign stays at the shop. The shortest way would hang the sign of Edeka Uhlig on the wall of its neighbour, Backstube Wünsche.
- In the steps beyond 15 m, the wall with the shortest way from sign to visit point wins.
- For the three schools only the wall at the point set by hand counts. The Turnerschule has another wall with a shorter way (44.3 m), but it does not face the gate.

The visit point is the nearest point that passes all these checks:

- It lies within 60 degrees of the front of the wall, with no house between.
- On a sidewalk, it lies at least 1.5 m from the middle of each lane, so no passing car touches the player.
- It lies 0.6 m from houses, fences, hedges, trees and street furniture, 2.5 m from the centre of a parked car, and outside closed fences.
- A lane lies within 8 m, with no house, fence or hedge between. That lane connects to the start.
- It lies at least 5 m inside the rim of the area, where the walker and the car stop.

A place without such a point is left out.

These visit points lie more than 15 m from their sign: Turnerschule 50.6 m, Alnatura Super Natur Markt 39.6 m, Traublinger 38.3 m, Backstube Wünsche 33.7 m, Mahag 31.7 m, Feldbergschule 31.5 m, Netto 29.3 m, A.T.U 29.1 m, Friedens-Apotheke 23.0 m, Rewe 22.0 m, Markgrafenschule 20.4 m, Bachmeier 20.1 m, AR 17.5 m, Penny 15.4 m and Nabholz Reifendienste 15.2 m. Another wall of Rewe has a path at 19.6 m. That path lies in a yard, more than 8 m from the drawn pavement in front of the wall, so step 3 does not take it.

Six of the twelve car repair shops have their point on a lane: Autodienst Vrdoljak, Automobilforum Kuttendreier, Sinan Medinelli, B&G Fahrzeugtechnik, Mandl & Dreyer and Auto- und Motorradservice Trudering. The other six have no free lane within 15 m of their sign, so their point lies on a sidewalk.

**Street distance.** The player may turn round anywhere, so each lane works in both directions. In the search, a metre against a lane counts as 1.5 m. A route therefore stays on the right-hand lane where it can. The distance shown is always the true length. The search runs once per target and takes about 1 ms. A route from the player then takes about 0.1 ms (Node 26 on the development machine, 2026-12-22).

**Errands.** Bread, groceries and medicine go from the start position to a shop and back home. A seeded random number picks a shop that is 200 to 1500 m from the start along the streets. The school task is one way: it starts at the pedestrian and ends at a school 100 to 3000 m away, measured on the way there. An errand without such a place is left out. The gate of the Turnerschule is 26 m from the start position, so a school task from there goes to the Markgrafenschule (2451 m) or the Feldbergschule (2496 m).

**Start.** An errand starts only within reach of its start: the same distance and speed as at a checkpoint. The target time covers the whole way, so nobody can accept it at the shop.

**Checkpoints.** A checkpoint counts within 6 m on foot. In the car it counts within 10 m and below 10 km/h. It does not count in the fly view, but the clock runs on. The clock counts fixed 60 Hz steps of the game, so it stands still when the game does not step.

**Points.** The target time in seconds is

```text
drive  = 4/3 × seconds at the speed limits + 10 + 12 × checkpoints
target = drive × driven / street + hopped / 4.2 + walked / 3
points = 1000 × (2.5 − time / target) / 1.9, limited to 0 … 1000
```

- *Driven*, *hopped* and *walked* are the metres that the player really moved in the car, on the pogo stick and on foot. *Street* is the whole way of the errand over the streets. Together they count at most that way: driven first, then hopped, then walked. So neither a shorter way nor a detour makes the target easier.
- *Seconds at the speed limits* is the time for the whole way at the limit of each lane of the route. It is the same limit that the traffic keeps: `v` in `roadgraph.json`. Every lane has one: where the map gives no limit, the pipeline has already set a default, such as 30 km/h in residential streets, 50 km/h on main roads and 20 km/h on service roads. In a turn, `v` is the speed of the turn. The short ways between a street and its visit point take the limit of the lane beside them.
- The factor 4/3 is the slack that a run has: it is 4 m/s fast, and its target counts 3 m/s.
- Getting in and turning takes 10 s, and each stop at a checkpoint 12 s. The time of the drive counts by the share of the way in the car.
- A step of more than 2 m, getting in or out, and the fly view count no metres.

| Way to move | Points |
|---|---|
| Steady run (4 m/s), every distance | 921 |
| Fast pogo stick (5.6 m/s), every distance | 921 |
| Slow pogo stick (2.5 m/s) | 432 |
| Walk (1.4 m/s) | 188 |
| Clean drive that keeps the limits, the 12 shops from the start position | 910 to 934 |
| The same, five ways to school | 905 to 917 |
| The same, straight street without bends at 30 or 50 km/h, 100 m to 3000 m | 977 to 925 |
| Drive at up to 50 km/h everywhere, also in 30 km/h streets | 968 to 1000 |

- [missions.real.test.ts](../tests/unit/missions/missions.real.test.ts) calculates the figures for the car on the shipped map, without traffic: 3 m/s² to speed up, 4 m/s² to brake, 5 m/s² to the side in the bends, and 10 s to get in.
- 1000 points need 0.6 times the target time. On foot this is 5 m/s, a quarter faster than a run. On the pogo stick it is 7 m/s, faster than the stick can go. None of the drives above that keep the limits reaches it.
- Reaching the target time gives 789 points. From 2.5 times the target time on there are 0 points.

**High score.** More points come first. Equal points are sorted by the time divided by the target time, so a near shop has no advantage.

**Storage.** `trudering-open-world.mission-scores` holds the ten best results as JSON, each with its time and its target time. A result without a target time (the player only jumped or flew) does not enter the list. `trudering-open-world.car-colour` holds the id of the car colour, such as `red`. Blocked or broken storage gives an empty list and the first red.

**Paint shop.** Painting works in the car within 10 m of the visit point of a car repair shop, below 10 km/h. The area has twelve of them. The nearest one is 408 m from the start. A car that stops on the lane nearest to the sign, at the spot nearest to the sign, can be painted at nine of them. At AR that spot is 10.14 m from the visit point, so the car has to roll up to 1 m further. The A.T.U and Mahag stand 30 m back in their yards: there the player drives in to the point.

**In the game.** The errand steps with the fixed 60 Hz steps of the game. In the car, on the pogo stick and in the fly view it steps after the player has moved, on foot just before. Offers and workshops are looked up every tenth step. The page and the marker change once per frame.

- *Keys.* E accepts an errand, stops a running one with a second press within 3 s, and closes the result. C opens the paint shop. Touch screens have an Errand or Stop button and a Paint button.
- *Offers.* At the start position, bread, groceries and medicine take turns. On foot, a pedestrian within 3 m offers the way to school when the player stands (below 0.5 m/s). The errand starts where the pedestrian stands at that moment. The offer ends when the player is more than 6 m from that start, gets into the car or on the pogo stick, or opens the fly view. It also ends when the pedestrian is more than 10 m away, jumps aside or is gone.
- *Map.* The minimap shows a diamond at the target and the route as a line. While an errand waits at the start position, the diamond stands there.
- *Marker.* A see-through beam, 40 m high, stands at the next checkpoint, with a pointer above the ground. It is one mesh.
- *Signs.* All signs are one mesh with one texture. Each sign is 3.2 m × 0.9 m, with its middle 2.8 m above the ground, or lower on a low wall: its upper edge stays 0.1 m below the lowest place of the wall behind it. The spot in `shops.json` can lie 0.75 m from a corner of the house. There the sign moves along the wall until both ends are on it, about 1 m on the shipped map, so the text keeps its size. On the shipped map two workshops with sheds of 2.3 m have lower signs. A long name goes on two lines and gets smaller until it fits.
- *Draw calls.* The signs add one call to the start view (175 to 176), a running errand at most one more for the marker. Both materials are compiled while the game loads.
- *Screen readers.* Offer, start, checkpoint, end and workshop are announced once each in a status region. The line with the clock is not a live region.
- *Phones.* The line and the result stand in the HUD box, so the touch buttons move down below it. The result takes the place of the other HUD texts until it closes. The Errand and Stop button acts on the press. The Paint button acts when the finger lifts: a dialog that opens on the press would get the click of the same tap and choose a colour. The notices follow the height of the HUD box.
- *Desktop.* The line stands in a box of its own below the name of the street. It gets narrower with the window, so it stays left of the notices ([B57](#b57-the-calm-display-req-079)).
- *Off.* In scene mode, and when `shops.json` is missing or broken, there are no missions, no signs and no texts.
- *Tests.* `window.__game.missions` holds the state: phase, errand, target, clock, result, high scores, marker and number of signs.

**Check it.**

1. Run `python -m pytest tests/pipeline/test_shops.py tests/pipeline/test_shops_acceptance.py`. All tests pass. The second file checks the shipped `shops.json`.
2. Run `npx vitest run tests/unit/missions`. All tests pass. [missions.real.test.ts](../tests/unit/missions/missions.real.test.ts) checks the distances, the points and the paint shops on the shipped map, finishes two errands on foot and each offered errand by car, and counts the lanes that a search and a look-up examine.
3. Run `npm run build`, then `npx playwright test tests/e2e/missions.spec.ts`. All tests pass.

### B41. What's new (REQ-055)

The dialog lists every published release with its date, time and a few bullets ([REQ-055](requirements.md#requirements), [A-52](requirements.md#assumptions-to-confirm)). It is an HTML `<dialog>` like Help and About. It adds no library and no draw call.

| File | Job |
|---|---|
| [src/ui/releases.ts](../src/ui/releases.ts) | The releases, newest first: version, time in UTC and bullets, from v0.33.0 on in all four languages. |
| [src/ui/releaseCheck.ts](../src/ui/releaseCheck.ts) | The rules for this list and for `RELEASE_TIME`. The build and the tests use it; it is not in the page. |
| [src/ui/changelogOverlay.ts](../src/ui/changelogOverlay.ts) | The dialog and the time in the time zone of the player. |
| [vite.config.ts](../vite.config.ts) | Checks `RELEASE_TIME` and puts it into the page as `__RELEASE_TIME__`. |
| [release.yml](../.github/workflows/release.yml) | Sets `RELEASE_TIME` to the UTC time at which the release starts, once for the tests and the build. |

Where the time of an entry comes from:

1. The time in `releases.ts`, if there is one.
2. Else, for the entry of the built version, `RELEASE_TIME`.
3. Else the dialog shows "not released yet".

`RELEASE_TIME` must look like `2026-12-22T14:49:32Z` and lie after the last release in the file. Every other value, also an empty one, stops the build. Only the newest entry may lack a time, so the time of a release must be in the file before the next entry can go in. [Release and deploy](workflow.md#release-and-deploy) has the steps.

**Check it.**

1. Run `npx vitest run tests/unit/ui`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/changelog.spec.ts`. All tests pass.
3. Run `export RELEASE_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)"` and repeat step 2. All tests pass. Then run `unset RELEASE_TIME`.
4. Run `RELEASE_TIME=now npm run build`. It stops with "RELEASE_TIME must be a UTC time".

### B42. Toy airplane (REQ-057)

**V** starts a yellow toy airplane and leaves it again, on foot ([B47](#b47-leaving-the-airplane-and-calling-the-car-req-071), [REQ-057](requirements.md#requirements), [A-56](requirements.md#assumptions-to-confirm)). It is a toy: it hovers without input, never stalls and never breaks. It flies 22 m/s (79 km/h), and 200 km/h while **Shift** is held.

| File | Job |
|---|---|
| [src/plane/flight.ts](../src/plane/flight.ts) | The flight in fixed 60 Hz steps: speed, climb, turn, bank, contacts and take-off. |
| [src/plane/escape.ts](../src/plane/escape.ts) | The last free places, and the way back along them out of a pocket. |
| [src/plane/solids.ts](../src/plane/solids.ts) | What is solid: the ground, the triangles of the houses, and the trees and bushes. |
| [src/plane/outline.ts](../src/plane/outline.ts) | The radius of trunk and crown at each height, per kind of tree. |
| [src/plane/camera.ts](../src/plane/camera.ts) | The view behind the airplane. It stops in front of walls, crowns and the ground. It looks down to a balloon that falls. After the burst it goes on with that turn for at most 1.5 s, as long as the splash is in the picture, and at most twice as far as for the balloon. So from a low height the view does not move. With reduced motion it never turns for a balloon. |
| [src/plane/landing.ts](../src/plane/landing.ts) | The free place nearest to a point. |
| [src/plane/chute.ts](../src/plane/chute.ts) | Out of the airplane: beside it, or down with the parachute. |
| [src/plane/landingPose.ts](../src/plane/landingPose.ts) | The figure under the parachute, the landing and the falling canopy over time. |
| [src/plane/canopy.ts](../src/plane/canopy.ts) | The shape and the times of the canopy. The poses load after the first picture. |
| [src/plane/scene.ts](../src/plane/scene.ts) | The flight, the parachute and the landing in the game. |
| [src/plane/model.ts](../src/plane/model.ts) | The model, made in code: hull, wings, pilot, wheels and propeller. |
| [src/audio/propeller.ts](../src/audio/propeller.ts) | The hum of the propeller, made in code. It rises with the power. |

**Start by a vehicle.** From the wheel of the red car the airplane starts above the car. The buggy and the tank are too high for that, so there it starts beside the vehicle (`planeStart` in [mode.ts](../src/game/mode.ts), [test](../tests/unit/game/vehicleSize.test.ts)).

**Where the player is.** `playerPlace` in [playerPlace.ts](../src/game/playerPlace.ts) gives the one answer: on foot, on the pogo stick, at the picnic, in the car or in the airplane, with the place, the height and the speed. The traffic, the police, the errands, the map and what the player hears of the street ask it. In the airplane the figure and the vehicle wait on the ground, and nobody is there ([test](../tests/unit/game/playerPlace.test.ts)). So do not read the walker to find the player: in flight it waits where it was. The sound (`soundMode` in [bridge.ts](../src/audio/bridge.ts)) and the driver in the vehicle follow `playerPlace` too: in flight the seat is empty and the engine and the tracks are silent. The street name takes the airplane from `streetFocus` in [streetName.ts](../src/ui/streetName.ts).

**The empty vehicle.** It can roll on, crash and explode while the player flies. Its hits do not count for a police chase. After an explosion the player flies on ([test](../tests/e2e/plane.spec.ts)).

**Contacts.** For contacts the airplane is a ball of 1.05 m radius around the whole model. A step is cut into moves of at most 0.35 m. A move counts only when the ball is free at its end. So no wall, roof or trunk can lie between two places.

**The flight goes on.** At a wall the airplane slides along it and turns away from it. The edge of the world works like a wall. In a corner it follows the wall that leads out. While it sinks, a roof steeper than 26° counts as a wall, because **W** cannot push the airplane up there against **C**. Between a wall, a crown and the ground there can be no free place ahead at all. So [escape.ts](../src/plane/escape.ts) keeps the last 64 free places of the way. When the airplane stays within 0.6 m for 14 steps while **W** is held, it goes back 3 m along these places and tries another course. In a narrow garden with **C** held it can circle for some seconds. The [flight test](../tests/unit/plane/solids.real.test.ts) flies 900 times for 20 s, with **W**+**C**+**Shift**, with **W** and with random keys. The airplane never stays within 0.25 m for more than 0.5 s while **W** is held.

**View.** The eye stops in front of walls, crowns and the ground. With less than 3 m of room behind the airplane, the view goes over the obstacle, or beside it. Nearer than 1.5 m the airplane is not drawn, so that the pilot does not fill the view.

**Take-off.** Houses are sorted into squares before the airplane can touch them. On foot and in the car the game sorts one house cell or grows one patch of trees per frame, the nearest first. So they are ready when **V** is pressed.

**Trees.** The crown is solid up to its mean radius. Single leaf tips may brush a wing. When the model of a tree changes, the outline test prints the new numbers.

**Check it.**

1. Run `npx vitest run tests/unit/plane tests/unit/audio/propeller.test.ts`. All tests pass. They fly the airplane at the real houses, trees and ground.
2. Run `npm run build`, then `npx playwright test tests/e2e/plane.spec.ts`. All tests pass.
3. Press **V**, hold **W** and fly into a house. The airplane slides along the wall and flies on.

### B43. World audit: what stands wrong (REQ-033 and REQ-059)

A [test](../tests/unit/look/worldAudit.real.test.ts) reads the shipped world files and counts what stands wrong. The [checks](../tests/unit/look/worldAudit.ts) are pure functions, and [small examples](../tests/unit/look/worldAudit.test.ts) test each one. A count that changes fails the test. Change it only together with this table.

| Check | Data | Drawn | By eye |
|---|---:|---:|---|
| Corner more than 0.5 m in the ground | 1,656 | 1,656 | Houses on slopes; the worst corner is 5.6 m deep. Only the doors looked wrong. |
| Corner more than 0.5 m above the ground | 22 | 22 | The plinth now reaches the ground; the walls stay level. |
| Door more than 0.5 m in the ground | 426 | 4 | Wrong. The door and its step move up the wall. Four low walls leave no more room; at least half of the door shows. |
| Door more than 0.5 m in the ground at one edge only | 19 | 3 | The ground rises along the wall. |
| Garage door more than 0.2 m in the ground | 132 | 3 | Wrong, because no step hides it. The door moves up to the ground. Three low walls leave no more room. |
| House door more than 1 m, garage door more than 0.5 m above the ground | 15 | 15 | Eleven house doors, the worst 2.29 m up, stand on a high step. Four garage doors, the worst 0.69 m up, have no ramp. Open. |
| Gap of more than 2 cm below a plinth or step | 9,753 edges | 0 | Wrong. The lower edges, also those of the sides of a step, follow the ground. |
| Outlines that share more than 1 m² | 6 pairs | 3 pairs | Three buildings lay inside another one and showed through it; they are not drawn. |
| Outline less than 1 m from the centre line of a lane | 18 | 18 | Narrow roads at house walls. One outline touches the line. |
| Building with a corner on the carriageway | 236 | 236 | Narrow roads and drives that touch a house or end in it. Open: their course and width come from the world build. |
| Lower than 2 m | 102 | 102 | Terraces and low walls. |
| Higher than 40 m | 0 | 0 | |
| Less than 6 m² of ground | 300 | 300 | 37 of them are shafts: below 3 m² and at least 3.5 m high. They looked like towers and now take the wall and the roof of the house beside them. One stands alone and keeps its own. |
| House without a door | 37 | 71 | Annexes and conservatories. The fit takes away the doors of shafts, of hidden buildings and of walls that end in the ground. |
| Door not on a wall that looks at the street | 2,548 of 7,287 | 2,548 | Wrong, but only a new world build can move the doors. |
| Door that opens into a neighbour | 74 | 74 | Mostly sheds; the door is hidden. |
| Furniture in a house | 3 stops | 0 | The shelters, two benches and one bin of three bus stops, two of them in front of the Feldbergschule. A fourth stop there has its shelter in the survey too, 3 m beside our own; that one would stand twice. They are left out, and the buildings there are drawn as plain shelters. |
| Trunk in or at a building | 6 | 6 | Sheds below a crown. |
| Bin on the carriageway | 1 | 0 | The bin of another bus stop. It is left out. |
| Post, bench, bin or bicycle stand less than 1 m from the centre line of a lane | 19 | 19 | They stand beside the carriageway, where the lane cuts a corner. |
| Trunk less than 1 m from the centre line of a lane | 24 | 24 | Beside the carriageway too. |
| Fence or hedge in a house, on a lane | 0, 2 | 0, 2 | The end of one fence line, 75 cm long. |

A house in this table has at least one storey, is at least 3.5 m high and is no garage.

- [houseFit.ts](../src/look/houseFit.ts) repairs the houses while they load ([A-60](requirements.md#assumptions-to-confirm)). The data files and the outlines for collisions do not change.
- [facadeMaterial.ts](../src/look/facadeMaterial.ts) rounds the number of storeys. Before, a rounding error drew scraps of windows on the plain wall above the top storey. 5,797 buildings have a wall that ends more than 1 m above their top storey; not each one showed them. A [picture test](../tests/e2e/scenes/houses.spec.ts) checks one of them.
- [parseStreetLife](../src/street/index.ts) repairs the five bus stops, so the picture and the collisions agree.
- A second [picture test](../tests/e2e/scenes/houses.spec.ts) looks at one lifted door. The audit reads the lift from the data for the shader, so only a picture shows that the shader uses it.
- The repairs make the preparation of the houses about 0.7 s longer while the game loads, measured in Node.js on a busy machine ([numbers](perf.md#house-repairs-while-the-game-loads-req-033-and-req-001)).

**Check it.**

1. Run `npx vitest run tests/unit/look`. All tests pass.
2. To list every finding with its place, run `WORLD_AUDIT=/tmp/world-audit.json npx vitest run tests/unit/look/worldAudit.real.test.ts`. The file lists the worst of each check first.

### B44. Big map and route (REQ-063)

M opens a map of the whole world area with the route to the goal ([REQ-063](requirements.md#requirements), [A-62](requirements.md#assumptions-to-confirm)). It uses data that the game already has in memory. It adds no library and no download.

| File | Job |
|---|---|
| [src/map/network.ts](../src/map/network.ts) | The net of streets for vehicles and on foot, and the shortest way in it. |
| [src/map/navigator.ts](../src/map/navigator.ts) | Follows the player along the route, finds a new one when they leave it, and names the next street. |
| [src/map/budget.ts](../src/map/budget.ts) | How long a frame may work on the route or on a new picture. |
| [src/map/backdrop.ts](../src/map/backdrop.ts) | The pictures of the streets and houses. |
| [src/map/labels.ts](../src/map/labels.ts), [view.ts](../src/map/view.ts) | The places of the names; zoom, move and the first view. |
| [src/map/marks.ts](../src/map/marks.ts) | The marks: their size, the room between them, which ones show, and their glide to a new place. |
| [src/map/markPen.ts](../src/map/markPen.ts) | The forms, edges and colours of the marks. |
| [src/map/mapText.ts](../src/map/mapText.ts) | All texts of the big map and of the line about the way, in one table. |
| [src/ui/bigMap.ts](../src/ui/bigMap.ts) | The dialog: canvas, keys, wheel, fingers, marks and legend. |
| [src/ui/maps.ts](../src/ui/maps.ts) | Joins the goal, the route, the minimap and the big map. [menus.ts](../src/ui/menus.ts) loads it when the menus are made, and then calls only this, once per drawn frame. Until it is there, the minimap shows without the route. |

How it works:

- **Net for vehicles.** The lanes of `roadgraph.json`, in their direction. A metre against a one-way street counts as 1,000 m, so such a way is used only where there is no other one.
- **Net on foot.** Every street in both directions, and the sidewalks, footways and crossings of the walking graph. The end of a footway joins a street within 15 m.
- **One net.** Only the longest connected part of each net counts. A place on a lonely path is reached in a straight line from the nearest street, so every goal has a way.
- **Search.** One search starts at the goal and covers the whole net. The way from any place is then only looked up. So a player who leaves the route gets a new one at once, without a new search.
- **Without a hitch.** The nets are built and searched in small steps, 2 ms per frame. The pictures of the big map get 4 ms. Two slow frames in a row give a tenth of their time, at most 500 ms, so that the work also ends on a slow machine. A worker is not needed.
- **Following.** The player is looked for on the next 150 m of the route. More than 30 m off it, a new way is found, at most twice per second.
- **Next street.** The name is read every 10 m along the route with the [street lookup](../src/signs/streetLookup.ts) of the HUD. A street that the route follows for less than 25 m is only crossed and has no name.
- **Pictures.** One coarse picture shows the whole world, 1,400 pixels on its longer side, and a sharp one the window with a quarter more on each side. While a sharp one is drawn, the coarse one shows. The big map makes them when it opens for the first time. The houses are the outlines that the collisions use.
- **Names.** Each scale has fixed places for the names, so no name jumps while the map moves. Long streets have their name more than once. The names of the shops show from 0.8 pixels per metre on, and they get their room first: below, above, right or left of the mark. A street name that has no room slides along its street by up to 120 pixels. No name covers a shop or a bus stop.
- **Marks.** Each role has a form of its own, with a light and a dark edge; a traffic light has the dark one alone. The marks have their base size up to 0.25 pixels per metre and grow by at most 30 % above that. The minimap draws them with the same [pen](../src/map/markPen.ts), so the police and the own goal have the same colours there; `markSize` in [minimap.ts](../src/ui/minimap.ts) sets their size.
- **Room.** Shops that lie close together push each other apart, but not over the edge of the world. From 4 pixels on a line shows the true place. Below 0.5 pixels per metre, traffic lights closer than 10 pixels share one mark. The places depend only on the scale, so no mark moves while the map is dragged; after a zoom the marks glide to their new places.
- **Bus stops.** The map gets the 80 bus stops of the world and shows them at their true place. It leaves out one without room. [main.ts](../src/main.ts) passes them in `stops`.
- **Tap.** A tap on a shop sets the goal at its door, and a second one takes it away.
- **Closed.** While the big map is closed, nothing of it is drawn. Without the minimap too, the route waits.
- **For the tests.** `window.__map` holds the view, the goal, the route and the text, read only.

**Check it.**

1. Run `npx vitest run tests/unit/map tests/unit/ui/bigMap.test.ts tests/unit/ui/maps.test.ts`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/map.spec.ts`. All tests pass.

### B45. Speedometer (REQ-064)

A round dial shows the speed while the player drives or flies ([REQ-064](requirements.md#requirements), [A-63](requirements.md#assumptions-to-confirm)). It is SVG on the page, over the 3D picture. So it stays sharp on every display, adds no draw call, and needs no library and no download.

| File | Job |
|---|---|
| [src/ui/speedoGauge.ts](../src/ui/speedoGauge.ts) | The scale of each vehicle and of the airplane, the marks, the reading of this moment and the damping of the needle. |
| [src/ui/odometer.ts](../src/ui/odometer.ts) | The total distance in the browser storage and the trip of this visit. |
| [src/ui/speedoLayout.ts](../src/ui/speedoLayout.ts) | The one place that decides where the dial stands, how big it is and which form it has. |
| [src/ui/speedoFace.ts](../src/ui/speedoFace.ts) | The picture as SVG text. |
| [src/ui/speedometer.ts](../src/ui/speedometer.ts), [speedometer.css](../src/ui/speedometer.css) | The dial on the page: measures the other parts when something changed, writes what changed; its colours. |
| [src/ui/modeLabel.ts](../src/ui/modeLabel.ts) | The mode as text, with the speed and a note such as "Repairing" in elements of their own. |
| [src/ui/gauges.ts](../src/ui/gauges.ts), [gauges.css](../src/ui/gauges.css) | The bars beside the dial. The game shows the reload of the tank and the charge of the boost ([REQ-085](requirements.md#requirements)). A word that is too long for the free corner beside the round dial moves to the left ([test](../tests/e2e/gauges.spec.ts)). |

How it works:

- **Forms.** From 150 px the dial has the full scale, the odometer and the trip. From 110 px it has every second number and no trip. From 84 px it has marks without numbers. The compact form is the speed under a thin arc, 76 x 48 px.
- **Place.** The layout gets the boxes of the other parts as they are on the page, in every drawn frame. So the dial follows a part that moves or grows. It keeps room for two notices of one line also while the lane is empty, so in a low window it does not jump when a chase starts or a second notice comes. A notice of two lines can still make it one step smaller. The middle third of the window counts as a part, too. A new part of the page needs its selector in `measureSpace`. The minimap turns inside its canvas, so its box stays the same. On a phone held sideways the dial stands between the vehicle in the middle and the pedals; where that gap is too narrow, only the number shows there.
- **Hidden.** While the big map is open, `measureSpace` gives no space and the dial goes. In the arrest scene ([REQ-061](#the-arrest-scene-req-061)) the player's figure is out of the vehicle, so there is no reading and no dial. The officers, stars and bubbles are part of the 3D picture; on the page the scene has only the banner.
- **Stick.** The dial is no obstacle for the touch buttons, because it follows them. Only the floating stick keeps clear of it ([touch controls](#touch-controls)).
- **Text.** The mode keeps the speed as text, for screen readers and tests. While the dial shows, the class `speedometer-shown` hides it from the eye. The dial has `aria-hidden`.
- **Drawn frames only.** The dial changes only in a frame that also draws the 3D picture, as the minimap does. While the graphics card is behind, the game goes on without drawing, and a change of the page in such a frame would wait for the card.
- **Writes.** The needle moves in steps of 0.25 degrees and the engine ring in steps of 0.5 %. Without a visible change nothing is written. The needle is a layer of its own, so its turn does not draw the face again.
- **Storage.** `trudering-open-world.odometer` holds whole metres. It is written at each new 100 m and when the page closes. The write adds to the value stored by then, so two open windows both count.
- **Scenes and profile.** The scene mode of the test build and `?profile` have no dial, as with the minimap.

**Cost.** Measured on 2026-12-24 in Chromium at 1920 x 1080 with software drawing, on a busy machine. The code of the dial takes 0.14 ms per frame while the needle moves, 0.11 ms at rest and 0.01 ms with the option off. The whole main thread takes about 0.5 ms more per frame while the needle moves and about 0.1 ms more at rest. 600 frames with a moving needle wrote 1,299 values to the page; 600 frames at rest wrote none. In the first 5 s after getting in, with software drawing, the game ran 286 steps with the dial and 282 without it (medians of 6 runs each on 2026-12-24). The time on a graphics card is not measured. The script grows by about 8 kB and the style sheet by about 2 kB, before compression.

**Check it.**

1. Run `npx vitest run tests/unit/ui tests/unit/game tests/unit/touch`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/speedometer.spec.ts`. All tests pass. The run prints the form of the dial at each window size.
3. Press **F** beside the car, then hold **W**. The needle rises and passes the red mark at 50 km/h.

### B46. Work only for what changes (REQ-073)

The rule: work per frame depends on what changes in that frame, not on what stands in the world. A picture goes to the graphics card at a moment that is planned for it. The [scene benchmark](perf.md#typical-scenes-req-073) measures it, and unit tests count the work.

- **Squares of a large mesh** ([cells.ts](../src/look/cells.ts), [ranges.ts](../src/look/ranges.ts), [plainBatching.ts](../src/look/plainBatching.ts)). Houses, ground, roads and road markings are large meshes. Their triangles are sorted by map square while loading. Each picture draws only the squares in view, the nearest first, in one draw call. It tests blocks of 16 squares first, because all meshes together have some thousand. The index is uploaded once. See the choice below.
- **Things that never move** ([standStill.ts](../src/look/standStill.ts)). Three.js works out the place of every object in every picture. The ground and the roads are told once that they stand still.
- **The finest ground** ([groundPatch.ts](../src/look/groundPatch.ts)). It is built ahead of the player in small shares, one for each picture, the nearest patch first. What is needed within 30 m is finished at once. All patches of one size share their list of triangles.
- **Ground in the distance** ([ground.ts](../src/look/ground.ts)). Each square of 128 m picks its own level of detail, by the distance to its nearest edge. Before, a patch of 256 m picked it by the distance to its middle. All levels of a patch lie in one index and share their points, so a patch stays one draw call and needs little more memory than its full level. Patches of one size share one index. A patch is 512 × 256 m, twice as wide as before: the squares do the culling, so a larger patch only saves draw calls. A whole tile of 512 × 512 m has more than 65,535 points and would need an index of twice the size. After the start, one unseen patch per picture goes to the graphics card, the nearest first. So a quick turn or a jump does not upload many at once.
- **Road tiles** ([mesh.ts](../src/roads/mesh.ts), [batches.ts](../src/roads/batches.ts)). The road worker sends only the tiles that are new, and one tile ahead of time per 10 m. The tiles of one material share the buffers of one mesh ([surface.ts](../src/roads/surface.ts)), so the roads stay at one draw call per material. A new tile takes the first free part of the buffers, and only this part is uploaded. The buffers get room for three times the first tiles while the game loads, about 37 MB. That is enough for every place on the map, found by playing long drives over the whole map with the size of each tile. Only the paint outgrows it, and its new buffer has 0.2 MB. If no part is long enough, the buffers are made again. Before, every 10 m the whole street in view was uploaded again.
- **The start in steps** ([steps.ts](../src/guard/steps.ts)). The houses are cut, dressed and joined part by part. After about 30 ms of work the page lets others go first, so it can answer and the loading screen moves. The work is a generator: the game runs it in turns, and a unit test runs the same code in one go.
- **The graphics card at the start** ([rehearsal.ts](../src/look/rehearsal.ts), [sky.ts](../src/look/sky.ts)). The first use of a shader stops the page until the card has built it. So the game first asks for all shaders, waits without stopping the page, and then uses each one once, in a step of its own. The light of the sky is made in the same way, beside the download of the world. The colour of the horizon is read back in one piece, when the card has it. Pictures go to the card in turns. The pictures of the walls are copied one finish at a time, when the card has room ([test](../tests/unit/look/surfaces.test.ts)).
- **The loading screen** ([progress.ts](../src/guard/progress.ts)). Its text names the step that runs now. The browser moves the bar beside the page. For a player who wants no movement the bar only fades. While the card is busy with one long command, the bar can still stand.
- **Parts that load later** ([later.ts](../src/guard/later.ts), [dialogs.ts](../src/ui/dialogs.ts), [inside/open.ts](../src/inside/open.ts), [crows/open.ts](../src/crows/open.ts), the wounds in [trees/index.ts](../src/trees/index.ts), the flying pieces in [pieces.ts](../src/street/pieces.ts), the big map and the route in [menus.ts](../src/ui/menus.ts)). Code that the first picture does not need is not in the start code. The menus (Help, About, Options, What's new, Vehicles, Paint, Sources) load in the first idle moment after the start, or when a key asks for one. While they load, the last wish counts. A failed load gives a message, and the next key loads again ([test](../tests/e2e/menus.spec.ts)).
- **Our own reader of the houses** ([houseFile.ts](../src/look/houseFile.ts)). The loader of three.js reads every kind of glTF file and takes 55 kB of the start code. The game has one such file, always written in the same way by [meshopt.mjs](../pipeline/meshopt.mjs). The reader knows only this way. [A test](../tests/unit/look/houseFile.real.test.ts) compares every number of the shipped file with the loader of three.js. If the pipeline writes the file in another way, this test fails: change the reader too.
- **Vehicles that are not chosen** ([buildAhead.ts](../src/car/buildAhead.ts)). The buggy and the tank are built during the game, one small step in every 15th picture. Their shaders compile in the background. Their code is not in the start code: it loads beside the start ([lateVehicles.ts](../src/car/lateVehicles.ts)). If the player chooses one before it is built, the rest is built at once. On a slow line the code can still be on its way; then the menu says so. The bus and the bicycle load and build in idle time after the start. If the player chooses one before it is ready, the old vehicle stays, and the menu says that the new one is on its way. [The model of the red car](../src/car/startVehicles.ts) is always in the start code: it takes the place of a vehicle that does not load.
- **One mesh for each material** ([joined.ts](../src/car/joined.ts), [carDrawing.ts](../src/car/carDrawing.ts)). The 55 parts of the red car are drawn in 11 calls. Each part keeps its mesh, and its corners are a stretch of the joined arrays. So what changes a part changes the picture. After a change call `drawing.update()`, and after the wheels move `drawing.turn()`. A loose or torn-off panel draws itself.
- **Dents** ([dents.ts](../src/car/dents.ts), [model.ts](../src/car/model.ts)). A part of the car that the dent does not reach is left out: it is not copied, bent or uploaded.
- **Scratches** ([scratchDecals.ts](../src/car/scratchDecals.ts)). Each scratch is a mesh of its own, cut from the body of the car. A slide cuts only the scratch that grows, after every 4 cm and once at its end. A new scratch is cut at once. After a hit the older scratches on the bent panels are cut again, one per picture. A repair fades each scratch; where the panel below goes back into shape, one scratch per picture is cut again, too ([test](../tests/unit/car/scratchDecals.test.ts)).
- **Searches of the street network** ([keptStreets.ts](../src/missions/keptStreets.ts), [director.ts](../src/missions/director.ts)). The ways to the start position and to the schools are searched once, while the game loads, and kept. The way to the shop of the next errand is searched ahead, 200 corners per step. So no step searches the whole network of 6,136 lanes ([test](../tests/unit/missions/director.test.ts)).
- **Calling the car** ([call.ts](../src/game/call.ts)). A search works for 3 ms in one picture, and the next picture goes on ([B47](#b47-leaving-the-airplane-and-calling-the-car-req-071), [test](../tests/unit/game/call.test.ts)). Its code is not in the start code: it loads beside the start ([lateParking.ts](../src/game/lateParking.ts)), and a call before that waits for it.
- **Shaders before they are needed** ([surfaceDamage.ts](../src/car/surfaceDamage.ts), [tank.ts](../src/car/tank.ts)). The scratches have an unseen stand-in, so their shader compiles while loading. The shadow of the tank uses shaders that the red car and the traffic already have.
- **Trees** ([slots.ts](../src/trees/slots.ts), [cells.ts](../src/trees/cells.ts)). A tree outside the view is not drawn. Its shadow stays. After every 2 m the trees are sorted into their levels again. Each tree keeps its slot. A tree that leaves a level gives its slot to the last tree of that level, so one change writes at most two slots. The map is cut into squares of 64 m. A square that lies between two distance limits is skipped.
- **Far trees in squares** ([farTrees.ts](../src/trees/farTrees.ts), [impostor.ts](../src/trees/impostor.ts)). The flat pictures of all far trees are one mesh in squares of 192 m ([cullSquares.ts](../src/cullSquares.ts)), and a picture draws only the squares in view. This is chosen while drawing, with the camera of that very picture, so a fast turn never shows a tree late, and it uploads nothing. Each tree has a row in a texture: its matrix, tint and variant. Each square has a part of the index with room for all of its trees, and those that are far now stand at its start. So a tree that changes its level writes its own six numbers and at most those of the last tree of its square. The row of a tree is written only when the tree moves. A felled or leaning tree can leave its square, so the first 1,000 of them have a part of their own that is always drawn ([test](../tests/unit/trees/farTrees.test.ts)).
- **Fences and hedges in squares** ([barrierMesh.ts](../src/street/barrierMesh.ts)). Each piece gets its box square by square, in the same squares as the trees: the square that holds the start of the piece. This order is made once, while loading. Smaller squares leave out a little more but cost more processor time ([measured](perf.md#squares-for-far-trees-and-fences-req-073)). Their shadow on high comes from another mesh ([sunCasters.ts](../src/look/sunCasters.ts)), so nothing changes there ([test](../tests/unit/street/barrierMesh.test.ts)).
- **Effects** ([fx/index.ts](../src/fx/index.ts)). Without smoke, fire or debris nothing is uploaded. When the last one goes, this is uploaded once ([test](../tests/unit/fx/index.test.ts)).
- **Place of the speedometer** ([speedometer.ts](../src/ui/speedometer.ts)). Reading the size of a part can make the browser lay out the whole page. So the parts are measured only after a change of the page, of the window or of the text size. The page is watched as a whole, so a new part needs no line here. What the dial writes on itself does not count ([test](../tests/unit/ui/speedometer.test.ts)).
- **Street in view** ([packing.ts](../src/street/packing.ts)). Lamps, lights, furniture and parked cars within 400 m are listed when the camera enters another 16 m cell. Each frame tests only this list against the view. A slot is written only when it gets another thing. The order stays the same.
- **Uploads** ([uploadSlots.ts](../src/uploadSlots.ts)). Only the changed slots of a buffer are uploaded. More than 64 separate ranges are joined into one. A buffer without slots to draw is not uploaded.
- **Ground tiles** ([tileImage.ts](../src/look/tileImage.ts), [ground.ts](../src/look/ground.ts)). The browser decodes a picture from an `<img>` during the upload, on the main thread. A bitmap from `createImageBitmap` is decoded beside the frames, with the same pixels. Tiles that arrive together wait in a queue. One tile per frame is uploaded and then shown. A capture for a test shows all of them at once.
- **Road pictures** ([materials.ts](../src/roads/materials.ts)). All of them are uploaded while the game loads, also those of paths that are not in view yet.
- **Car against obstacles** ([collision.ts](../src/car/collision.ts)). A thing that is farther away than twice the move of the tick is left out before any distance is measured. The slow shape around a triangle is built only when the rectangles of the box and the triangle meet. The way out of a house is worked out only for the pose that is pushed out, not for each of the 18 steps that look for the moment of the hit. Before the change was accepted, 120,000 random moves on the shipped map gave the same result with the old and the new code; 65,126 of them hit something. The new code took 20.7 s instead of 61.7 s.

**How the squares are drawn.** Three ways were compared:

| Way | For | Against | Decision |
|---|---|---|---|
| One mesh per square | Simple; Three.js leaves out what is not in view | The start view has 262 squares of houses in view: 262 draw calls instead of 3. All of the start view may have 192. | no |
| `BatchedMesh` of Three.js | One draw call for many parts | Copies every vertex, needs a matrix per part and reads it from a texture for every vertex | no |
| Ranges of one index | One draw call, no copy, no extra work per vertex | Uses the fields of `BatchedMesh` that the renderer reads. Three.js can change them, so its version is pinned and the tests of the scenes fail if they change. | **yes** |

The ranges use the WebGL extension `WEBGL_multi_draw`. Where a browser does not have it, Three.js draws the ranges one after the other, with the same picture.

To draw another large mesh in squares: sort it with `sortByCell`, call `cullRanges` on the mesh and `plainBatching` in the `onBeforeCompile` of its material. Then write a test that reads the drawn ranges.

To add something that is drawn in many copies: use `createPacking` or `createSlots`, and write a test that sums up `updateRanges`.

### B47. Leaving the airplane and calling the car (REQ-071)

**Leaving.** **V** in flight always ends on foot ([REQ-071](requirements.md#requirements), [A-70](requirements.md#assumptions-to-confirm)). `pressFly` in [mode.ts](../src/game/mode.ts) sets the ground mode to walking at the take-off, so no flight of the game can lead back into a vehicle. The fly camera of the scene tests has no take-off; **V** returns it to the vehicle below it. `exitPlane` in [chute.ts](../src/plane/chute.ts) then decides: up to 3 m above the ground the figure stands beside the airplane, higher up a parachute opens.

**Parachute.** `steerChute` in [chute.ts](../src/plane/chute.ts) glides ahead at 2.5 m/s, sinks at 4 m/s and turns gently with the keys. It never rises. A place is open when the figure can stand there and nothing is between it and the height of the figure. Over a closed place the parachute drifts to the nearest open one, so it never goes through a house. The search takes about 2 ms per picture and goes on in the next one; the figure hangs still until then. [landingPose.ts](../src/plane/landingPose.ts) bends the knees at the ground and lets the canopy fall beside the figure ([D-047](decisions.md#decisions)): the landing takes 0.9 s, and the canopy is gone after 2.9 s. **F**, **J**, **P**, **V** or an arrest end the landing at once. The numbers are in [A-70](requirements.md#assumptions-to-confirm). The walker moves with the parachute, so the streets, the map and the camera see the player there. `playerPlace` calls this state `chute`: the police cannot catch it and no checkpoint counts.

**Call.** The keys go through [shortTap.ts](../src/game/shortTap.ts); a press shorter than 0.2 s calls, a longer one walks. `callProblem` in [callRules.ts](../src/game/callRules.ts) says why the car does not come. `createCarCaller` looks for a lane beside the player, follows the lanes backwards from there for 25 to 75 m and takes a way whose start the camera does not see and along which the vehicle fits (`clearOfWalls`, for the tank also `hasRoom`, houses, area). The car then moves along this way by itself, not through the physics of driving, so it breaks nothing and takes no damage. Without such a way, or after 12 s, it takes a free place. Scene mode has no call.

**The free place.** A vehicle that has no room where it should stand goes to the nearest free place. This holds for the vehicle menu ([change.ts](../src/car/change.ts)) and for the called car. `freePlace` in [freePlace.ts](../src/game/freePlace.ts) looks in rings of 1.5 m up to 60 m, and on the lanes. Farther out only the lanes count, up to the end of the map.

A vehicle never stands in a house, a tree, a fence, a car or a person, on a steep bank, before the tank garage or nearer than 8 m to the edge. [keepOff.ts](../src/game/keepOff.ts) adds the ponds and the railway, which the car grid does not know. The railway comes from [OpenStreetMap](https://www.openstreetmap.org/copyright), as two strips, which hold up to 14 m more ground where the tracks end. A street may cross it.

The nearest place wins. In the wood no place may have a clear view, so the camera can still stand in a tree there. Some places count as if they were farther away (`COSTS`):

| The place | Metres added |
|---|---:|
| is behind a wall or a fence | 12 |
| is off the street, and the vehicle should stand on one | 8 |
| is not in line with the nearest street | 3 |
| has a house or a tree between the vehicle and the camera | 5 |
| lets the vehicle drive 8 m neither ahead nor back | 15 |
| is a closed yard | 60 |

Checked at 80 seeded places of each of seven kinds on the shipped map, with all five vehicles: 2,800 searches from between houses, yards, the wood, paths, walls, full streets and the edge. Each one found a place that fits ([test](../tests/unit/game/freePlace.real.test.ts)). In 1,881 of them the vehicle had to move: 2.2 m in the median, 7.5 m at 95 % and 19.5 m at most. This measurement has no traffic and no people.

When the vehicle stands more than 15 m away, a note names the street (`tell` in [parking.ts](../src/game/parking.ts)). The big map shows the vehicle.

**The search in parts.** The lanes are sorted while the game loads. A search works for 3 ms in one picture (`SLICE` in [parking.ts](../src/game/parking.ts)) and goes on in the next one. The 2,800 searches took 1.6 ms in the median, 6.2 ms at 95 % and 30 ms at most, over all pictures together. At its end the search looks at cars and people again, and starts anew when somebody has taken the place. Until then the old vehicle stays where it is. A second call says that the car is on its way. A way that is found is checked once more: its start must still be out of view and free. After 12 s without an arrival the car stands still while the nearest free place is searched in the same way.

| File | Job |
|---|---|
| [src/plane/chute.ts](../src/plane/chute.ts) | The exit and the parachute. |
| [src/plane/landingPose.ts](../src/plane/landingPose.ts) | The landing and the falling canopy over time. |
| [src/plane/chuteModel.ts](../src/plane/chuteModel.ts) | The canopy and its lines, made in code. |
| [src/game/callRules.ts](../src/game/callRules.ts) | Why the car does not come, and the distances. It is in the start code. |
| [src/game/call.ts](../src/game/call.ts) | The way up the street and the drive. |
| [src/game/freePlace.ts](../src/game/freePlace.ts) | The search for the nearest free place. |
| [src/game/keepOff.ts](../src/game/keepOff.ts) | The ponds and the railway. |
| [src/game/parking.ts](../src/game/parking.ts) | The search in the game: 3 ms in each picture, and the note. |
| [src/game/lateParking.ts](../src/game/lateParking.ts) | Loads the search and the drive beside the start ([places.ts](../src/game/places.ts)), and again after a failed load. |
| [src/game/carCall.ts](../src/game/carCall.ts) | The called car in the game: moves the vehicle, honks and shows the notes. |
| [src/game/shortTap.ts](../src/game/shortTap.ts) | The short tap of a key that also walks, and which elements take text. |
| [src/ui/notes.ts](../src/ui/notes.ts) | The short notes on the screen, in one lane. At most three show, two on touch and in a low window. Order: police, ticket, car call, door, jump, load, bus. The lane keeps its height while it is empty. |
| [src/ui/gauges.ts](../src/ui/gauges.ts) | The bars beside the dial. |

**Check it.**

1. Run `npx vitest run tests/unit/plane/chute.test.ts tests/unit/game/call.test.ts tests/unit/game/carCall.test.ts tests/unit/game/shortTap.test.ts tests/unit/game/freePlace tests/unit/game/keepOff tests/unit/game/parking.test.ts`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/leave_call.spec.ts`. All tests pass.
3. Press **V**, hold **W** for some seconds and press **V** again. The figure comes down with a parachute. Tap **S** once. The car drives up.

### B48. Walk-in houses (REQ-065)

**Purpose.** The player opens a house door with E and stands in rooms that did not exist before. This section says where the inside lives, how the rooms are found and what frees them. The rules for the player are in [A-64](requirements.md#assumptions-to-confirm).

**Where the inside lives: a scene of its own.** Three places were possible.

| Place | For | Against |
|---|---|---|
| In the drawn house | Real view from the windows | The walls of all houses are one mesh, so a hole needs a new shader path. Rooms rarely fit the outline. All of the world is drawn too. |
| Far away or below the ground of the same scene | Small change | Sun, fog, shadow map, sky and culling belong to the world. Each needs an exception, and the world still costs time. |
| **A scene of its own (chosen)** | Own light and camera. The world costs no draw call meanwhile. Freeing is easy: one scene holds all of it. | The view from the windows is painted, not real. |

```mermaid
%% Purpose: the way through a door. C4 component view, scope: src/inside in the game client.
flowchart LR
  main["main.ts<br/>keys, frame loop"] -->|"place of the player, E"| porch["porch.ts<br/>phases, fade, hint"]
  walls["wall mesh of the look<br/>door in its corners"] -->|"readDoors at the start"| doors["doors.ts<br/>index of 16 m squares"]
  doors -->|"door in reach"| porch
  porch -->|"first door within 12 m: import()"| open["open.ts<br/>loaded once"]
  open -->|"door"| facts["facts.ts<br/>size, windows, kind"]
  facts --> plan["plan.ts<br/>rooms, doors, stairs"]
  plan --> furnish["furnish.ts<br/>furniture, free ways"]
  furnish --> house["house.ts<br/>scene, walk, camera, person"]
  house -->|"one picture per frame"| main
  porch -->|"leaving: dispose()"| house
```

**What the start of the game has.** Only the doors, the rule of E and the porch are in the start bundle. The rest is the chunk `open`. It loads when a door is within 12 m for the first time. The doors need no data file: the wall mesh already carries the door of each house in its corners ([facadeGeometry.ts](../src/look/facadeGeometry.ts)).

**The seed.** The number of the building is the seed. Rooms, furniture, colours, pictures and the person each take their own random row from it ([rng.ts](../src/rng.ts)), so a change in one does not shift the others.

**How the rooms are found.**

1. [facts.ts](../src/inside/facts.ts) reads the walls of the building from the mesh and turns them into the frame of the house: the door at (0, 0), +z into the house. It looks for the biggest rectangle behind the front wall. The windows follow the same rule as the shader of the facade, so they are where the player saw them from outside.
2. [plan.ts](../src/inside/plan.ts) lays a hall behind the door, puts rooms at its sides and end, and cuts door ways and windows. A home with an upper storey gets straight stairs of 17 steps and a landing.
3. [furnish.ts](../src/inside/furnish.ts) works through a list of wishes for each room, the most important first. A thing stays only when it overlaps nothing, blocks no door and no window, and leaves a way of 0.8 m. A flood fill over squares of 10 cm checks the way.
4. [shell.ts](../src/inside/shell.ts) and [catalogue.ts](../src/inside/catalogue.ts) draw walls and furniture from boxes, tubes and faces into one mesh per material. So a house takes about 20 draw calls.

**Light.** The colours of the corners carry the daylight of each window, the lamps and the shade in the corners ([light.ts](../src/inside/light.ts)). Each room gets the same mean brightness, so none is dark. One real sun with a shadow map of 1024 px makes the spots on the floor. The sky and the garden behind the windows are one painted picture on a cylinder. The house sets its own exposure for its picture and puts the old one back.

**Camera.** It stands over the right shoulder, nearer than outside. It tests its way in steps of 5 cm through the air of the rooms, comes in at once and goes back slowly ([camera.ts](../src/inside/camera.ts)). Nearer than 0.65 m it looks from the eyes of the player. Walls are faces that only their own room sees.

**What frees it.** `dispose()` in [house.ts](../src/inside/house.ts) frees each geometry, each texture, the shadow map and the person, and gives the figure of the player back to the world. The materials stay, so their shaders are made only once per session. The house adds no listener to the page. A [test](../tests/unit/inside/house.test.ts) makes 50 visits and counts what is left: nothing.

**When the door stays shut.** The picture stays dark for at most 8 s when the rooms do not load; then the hint says that the door is stuck. The police win against the door: a player who is caught while the picture gets dark stays outside (REQ-061).

**Coming out.** The player stands where they went in. When a car or a person stands there now, the nearest free place is taken, as after a landing with the airplane.

**Check it.**

1. Run `npx vitest run tests/unit/inside`. All tests pass.
2. Run `PW_PORT=4893 npx playwright test tests/e2e/inside.spec.ts` after `npm run build`. Both tests pass.

### B49. The crows of the sports ground (REQ-070)

**Purpose.** 26 crows live on the sports ground, and the player feeds them with E. This section says how the parts work together, what they cost, and how the sounds are made. The rules for the player are in [A-67](requirements.md#assumptions-to-confirm).

```mermaid
%% Purpose: from the key E to a crow that eats. C4 component view, scope: src/crows in the game client.
flowchart LR
  main["main.ts<br/>keys, frame loop"] -->|"place of the player, E"| yard["yard.ts<br/>250 m, throw, hint"]
  street["goals of streetlife.json"] -->|"readPitches"| pitches["pitches.ts<br/>where the ground is"]
  pitches --> yard
  yard -->|"first time within 250 m: import()"| open["open.ts<br/>loaded once"]
  open -->|"goals, masts, trees"| perches["perches.ts<br/>places to sit"]
  open --> flock["flock.ts<br/>what each crow wants"]
  scares["scares.ts<br/>cars, airplane, runners, cats"] -->|"what to flee from"| flock
  flock --> flight["flight.ts<br/>boids with a goal"]
  obstacles["obstacles.ts<br/>goals, masts, houses, trees"] -->|"way out"| flight
  flock -->|"poses, peanuts"| mesh["mesh.ts<br/>2 draw calls"]
  flock -->|"calls"| hearing["audio/crowCalls.ts<br/>which slice, how loud, from where"]
```

**Where they are.** The goals in the street data say it: two big goals in a row are the ends of a pitch ([pitches.ts](../src/crows/pitches.ts)). No place is written down twice, so a new map moves the crows too.

**What the start of the game has.** Only [yard.ts](../src/crows/yard.ts), the pitches, the throw and the rule of E are in the start code. The crows are a part of 23 kB that loads with the sounds when the player is within 250 m of the pitches. A load that fails is tried again at the next visit. Scene mode has no crows, so its reference pictures stay the same.

**The flock.** [flock.ts](../src/crows/flock.ts) runs in fixed steps of 1/60 s, without three.js. All chances come from one seed, so the same events give the same flock. A crow is on the grass, on a perch or in the air.

- **In the air** it goes for a goal, keeps 2 m away from its neighbours and takes on the direction of those within 12 m ([flight.ts](../src/crows/flight.ts)). It turns away from everything that the airplane feels too ([B42](#b42-toy-airplane-req-057)), and from goals and masts.
- **A peanut** flies in an arc, bounces and lies there until it is eaten or 120 s old. At most two crows go for the same one. A crow without a peanut may rob its neighbour.
- **Trust** grows with each feeding. It sets how soon they come, how near, and from when one or two follow the player.
- **A perch that falls**, such as a goal hit by the car, is empty from that moment.

**The picture.** One mesh holds all crows and their soft shade on the ground, a second one the peanuts. A crow has 664 triangles. The shader folds and beats the wings, turns the head and moves the legs ([shader.ts](../src/crows/shader.ts)), so the processor writes only one matrix and 9 numbers for each crow. The crows cast no shadow into the shadow map. The soft shade is see-through, not a pattern of dots, and it stays level under a bird that leans. Birds and shade are still one draw call: the material draws both sides in one pass.

**The sound.** [cut_crow_calls.py](../tools/cut_crow_calls.py) cuts seven single calls and a loop of 3.6 s out of the three recordings ([credits](assets.md#sounds)). Both files together have 194,186 bytes. `createCrowHearing` in [crowCalls.ts](../src/audio/crowCalls.ts) picks the slice, the direction and the level; a happy call is quicker and higher. At most 6 calls sound at once. If a file does not load, the engine makes a caw of its own.

**Cost.** Measured on 2026-12-24 over 14,400 steps on the real map, on one core of a laptop that was very busy with other work: 0.16 ms per step (median) while most crows are on the ground and 0.33 ms while more than half of them fly, and 0.02 ms per frame for the picture. They add at most 2 draw calls. The time on the graphics card is not measured. The start code grows by the small part in `yard.ts`; its limit and baseline are unchanged ([perf.md](perf.md)).

| File | Job |
|---|---|
| [src/crows/yard.ts](../src/crows/yard.ts) | The small part in the start code: distance, loading, E, the time of a throw. |
| [src/crows/open.ts](../src/crows/open.ts) | The entry of the part that loads later. |
| [src/crows/flock.ts](../src/crows/flock.ts), [crow.ts](../src/crows/crow.ts) | What each crow wants, and how its body moves. |
| [src/crows/flight.ts](../src/crows/flight.ts), [obstacles.ts](../src/crows/obstacles.ts) | Flying, landing, and what is in the way. |
| [src/crows/perches.ts](../src/crows/perches.ts), [pitches.ts](../src/crows/pitches.ts) | Where they sit, and where the ground is. |
| [src/crows/peanuts.ts](../src/crows/peanuts.ts), [throw.ts](../src/crows/throw.ts) | The peanuts, and the arm of the figure. |
| [src/crows/scares.ts](../src/crows/scares.ts) | What frightens them. |
| [src/crows/model.ts](../src/crows/model.ts), [shader.ts](../src/crows/shader.ts), [mesh.ts](../src/crows/mesh.ts) | The bird, its moving parts and the two instanced meshes. |
| [src/audio/crowCalls.ts](../src/audio/crowCalls.ts), [crows.ts](../src/audio/crows.ts) | What the player hears, and how it is played. |

**Make the sounds again.**

1. Decode the three recordings to WAV files in one folder. The names stand at the top of [the script](../tools/cut_crow_calls.py).
2. Run `python3 -m tools.cut_crow_calls <folder>`. It writes both files in `web/public/sounds/` and prints their sizes.
3. Run `python -m pytest tests/tools/test_cut_crow_calls.py`. All tests pass.

**Check it.**

1. Run `npx vitest run tests/unit/crows tests/unit/audio tests/unit/inside/doorKey.test.ts`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/crows.spec.ts`. Both tests pass.
3. Open the game with `?teleport`. Run `__teleport("walker", -2160, -378, 0)` in the console of the browser. Press **E**. The figure throws, and the crows come down and eat.

### B50. Text size and the frame rate box (REQ-072)

**One root size.** The interface is in `rem`. The [text size](../src/ui/textSize.ts) sets the font size of `<html>` in percent, so every part scales together. At 100 % it sets nothing.

**The largest size.** A window shows a size only when it has the room (`ROOM` in [textSize.ts](../src/ui/textSize.ts)). At 100 % a touch screen needs 560 x 312 px. A desktop window needs 560 x 360 px and a sum of both sides of 1000 px, for example 640 x 360: there the errand box stands between the street name and the credit. It also needs a width of 640 px, because the errand box, the notices and the frame rate box stand side by side. A window up to 448 px high does not: there these parts are smaller. The limit follows the layout that shows: the first game key on a touch screen brings the desktop layout and its limit, and the next touch brings the other one back. A browser with a larger font needs more in proportion. The factor of the text size is 1 at 16 px, so the maps stay sharp there too.

**Rules for a new part of the interface.**

1. Write every size in `rem` or `em`. 1 rem is 16 px at 100 %. Only hairlines of 1 or 2 px stay in `px`.
2. Write a touch target as `max(44px, 3rem)`, so 80 % does not make it too small.
3. Ask the size of the window with a container query of the body: `@container game (max-height: 30rem)`. A media query does not know the root font size. `@media (orientation: …)` is fine.
4. A picture on a canvas: count in units of its CSS size at 100 % and multiply by the factor of the text size, as the [minimap](../src/ui/minimap.ts) and the [big map](../src/ui/bigMap.ts) do.
5. A part that JavaScript places in px: divide the measured boxes by the factor, place, multiply back, as the [speedometer](../src/ui/speedometer.ts) does.
6. A part that stands on the HUD: add it to the parts that the speedometer keeps clear of in `measureSpace`, and to `PARTS` in [calm_hud.spec.ts](../tests/e2e/calm_hud.spec.ts). A short notice goes into `#notices` ([B57](#b57-the-calm-display-req-079)).
7. A window that is low for its text size has rules of its own in [index.html](../index.html) (`max-height` in `rem`). Check a new part at 200 % in 1280 x 720, in the low windows of the [browser test](../tests/e2e/text_size.spec.ts) and on a phone.
8. On a touch screen, the key of the [layout](../src/main.ts) is `--fps-corner`: where [fpsBox.css](../src/ui/fpsBox.css) sets it, the touch buttons stand below the FPS box.

The [size test](../tests/unit/ui/pixelSizes.test.ts) fails on a fixed `px` size and on a media query that asks a width or a height. Its exceptions carry their reason.

**The frame rate box.** [fps.ts](../src/ui/fps.ts) keeps a ring of 100 slices of 0.1 s with the longest frame of each. A frame costs one or two writes, and nothing is allocated. Once per second [fpsBox.ts](../src/ui/fpsBox.ts) writes the number and draws the graph as SVG. The box is small at first (owner, 2026-12-31, [REQ-029](requirements.md#requirements)); `DEFAULT_DISPLAY` in [options.ts](../src/game/options.ts) sets this. A test that compares pictures of the whole page turns it off, because the number changes once per second.

**Check it.**

1. Run `npx vitest run tests/unit/ui`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/text_size.spec.ts --workers 1`. All tests pass.

### B51. The game does not crash (REQ-080)

**Purpose.** An error, a missing file or a lost graphics card must not end the game. This section says what stops where, and what the player reads.

```mermaid
%% Purpose: where an error goes. C4 component view, scope: src/guard in the game client.
flowchart LR
  main["main.ts<br/>start, frame loop"] -->|"each optional part"| parts["parts.ts<br/>log once, count, restart or off"]
  loaders["loadWorld.ts and the other loaders"] -->|"each file"| files["files.ts, worldFiles.ts, worldFetch.ts<br/>right size? needed or optional"]
  canvas["canvas"] -->|"context lost, restored"| context["context.ts<br/>pause, make again, go on"]
  page["errors that nobody caught"] --> watch["watch.ts<br/>is there still a picture?"]
  files -->|"a needed file is missing"| notice["notice.ts<br/>box with Load again"]
  context --> notice
  watch --> notice
  parts -->|"count per part"| hook["window.__guard<br/>browser tests expect 0"]
  files -->|"count"| hook
  files -->|"a file did not load"| release["newRelease.ts<br/>is a newer release out?"]
  release -->|"yes, once"| hint["notes.ts<br/>short note: load again"]
  watch -->|"count"| hook
```

**Parts.** Sound, effects, people, police, errands, maps, speedometer, cats, houses, crows and the call of the car each have a guard of their own ([parts.ts](../src/guard/parts.ts)). An error is logged once with the name of the part. Sound, people, police, errands, houses and crows start again at most twice and then go off. The others go off at once. The old people, crows and signs of the errands leave the graphics card ([takeAway.ts](../src/takeAway.ts)). New people join the picture when their shaders are built, after a second at the latest ([layerPlace.ts](../src/npc/layerPlace.ts)). A sound that is off for good stays off when the tab shows again. It is made silent before its loops end, so an error in the end of a loop leaves no tone behind. After an error in the effects nobody works out the slide of the car any more, so the squeal ends too. Walking, driving, the ground and the picture have no guard: an error there must be seen. There is no guard round the whole frame.

**Files.** The game needs the list of files, the ground, the houses and their walls. Without one of them it says which one is missing and offers to load again. All others have a replacement:

| Missing or broken | The game then has |
|---|---|
| Trees, roads, street life, signs, shops, sports ground | none of them; without the roads no sports ground and no maps either |
| Road graph | no people, no traffic, no police, no errands, no maps and no call of the car |
| Photo of the ground, pictures of the surfaces | plain colours |
| Tags of the houses and pictures of their walls | the usual look |
| Pictures of the trees | hidden trees; their trunks still stop a car |
| Land map or ground photo, for the [soft ground](#b53-tracks-on-grass-req-081) | tracks on verges and behind slides only |
| A part that loads later (houses, crows, menus, torn bark, horns) | a shut door, no crows; the next visit tries again. For the menus a message; the next key tries again. No torn bark; the next hit tries again. Silent horns; the next honk tries again |

A file that is cut short, or whose size is not the one in the manifest ([worldFetch.ts](../src/guard/worldFetch.ts)), counts as missing: each one is read and checked before the game builds on it. No guard can catch an endless loop, so nothing may look for its next way for ever. A road graph with a circle of lanes without length counts as broken ([graph.ts](../src/npc/graph.ts)), and a person passes at most 8 paths without length in a step ([pedestrians.ts](../src/npc/pedestrians.ts)).

**A newer release.** A release replaces the files on the server while somebody plays. A photo of the ground, a menu or a house that loads later is then gone or has another size. After each file that did not load, [newRelease.ts](../src/guard/newRelease.ts) asks the server for the page, at most once a minute. If the page names another start script than the one that runs, the player reads for 10 s: "There is a new version of the game. Load the page again." It comes once. The same script, no connection, or a page that is not of the game gives no hint. A failure during the start keeps the hint until the game runs. A new file with the same name and the same size as the old one is not noticed. The [browser test](../tests/e2e/new_release.spec.ts) plays both cases.

**Graphics context.** A driver that restarts takes the picture away. The simulation and the sound wait, and a box says so. three.js makes most things again by itself. [main.ts](../src/main.ts) makes again what was drawn only once: the light of the sky, the pictures of far trees, the shadow of houses and trees, and the walls. The light of the sky comes back also when the picture goes while the world still loads. The fences of the pictures before belong to the old context, so [framesInFlight.ts](../src/look/framesInFlight.ts) counts them as done, and the frame loop waits for none of them. After 8 s without a restore the box offers to load again.

**Errors that nobody caught.** They are counted and stay in the console. The box appears only when no new picture comes within 6 s ([watch.ts](../src/guard/watch.ts)).

**Signals.** No code of the project may signal a process that it did not start. [test_signals.py](../tests/tools/test_signals.py) knows each line that sends a signal, with the reason why it is safe. A new one, also in a comment, fails there until somebody has checked it.

**Check it.**

1. Run `npx vitest run tests/unit/guard tests/unit/robot`. All tests pass in about a minute.
2. Run `ROBOT_MINUTES=30 npx vitest run tests/unit/robot` for a longer game. It passes in 1 to 5 minutes, depending on what else the computer does.
3. Run `npm run build`, then `PLAY_ROUNDS=20 npx playwright test tests/e2e/long_play.spec.ts -g memory`. It plays 30 minutes of game time in equal rounds in about 6 minutes, and the memory stays level. The pipeline plays 3 rounds.
4. Run `npx playwright test tests/e2e/crash_free.spec.ts tests/e2e/context_lost.spec.ts tests/e2e/long_play.spec.ts`. All tests pass.
5. Open the game with `?teleport`. Run `__guard.breakNext("people")` in the console of the browser. The people vanish and come back, and `__guard.caught` names the part.

### B52. The software bill of materials (REQ-060)

The SBOM lists all that ships in the build zip. [tools/sbom.py](../tools/sbom.py) writes it in two formats, SPDX 2.3 and CycloneDX 1.7, from one list of parts. So both files always say the same.

**Purpose of the diagram:** it shows where each fact comes from (code view, scope: the SBOM step of the pipeline and of the release).

```mermaid
flowchart LR
  zip["Build zip"] -- "file names, SHA-256" --> tool["tools/sbom.py"]
  credits["Credits of the game<br/>src/ui/sources.ts, manifest.json"] -- "text, licence, address" --> probe["tools/sbom_bundle.ts"]
  build["Vite build in memory"] -- "files and modules of the bundle" --> probe
  probe -- "JSON" --> tool
  list["tools/sbom_sources.toml"] -- "which file comes from which source, date, supplier" --> tool
  installed["node_modules, package-lock.json"] -- "version, licence, copyright, SHA-512" --> tool
  tool -- "writes, then checks with the SPDX validator" --> spdx["GAME.spdx.json"]
  tool -- "writes, then checks with the official schema" --> cdx["GAME.sbom.cdx.json"]
```

**What is in it:**

- the game, with the SHA-256 of the zip. The SBOM is not in the zip, so there is no circle;
- three.js, the meshoptimizer decoder that three.js brings along (its version is in the head of that file, and it is not the version in `package.json`), and the small helpers of Vite and of its bundler Rolldown;
- the code that three.js copied from others. The tables `embedded` in [sbom_sources.toml](../tools/sbom_sources.toml) name each copy, its authors and its licence. A copy without a version in its source has none in the SBOM;
- each credit of the Sources dialog with its files. The name in the SBOM is the name in the dialog, or a short one.

**Relations.** The game contains each part and needs it to run; three.js contains the decoder and the copies. SPDX says this with `CONTAINS` and `DEPENDS_ON`. CycloneDX says it with the place in the file and with `dependencies`: the parts of the game are in the list `components` of the file, and the parts inside three.js are in its own list `components`.

**Versions of sources.** Most sources have no version. The entry then has a date and says what it means: the state of the data, the day of the download, or the day it came into the game.

**The same number for the same commit.** The serial number of the CycloneDX file and the address of the SPDX file end in a UUID made from the version and the commit. The time is the time of writing.

**Texts of licences.** `LICENSE.txt` and `THIRD-PARTY-NOTICES.txt` need no source of their own: the parts they are about are in the list anyway. A build without them stops the tool, and so does a part with code that `THIRD-PARTY-NOTICES.txt` does not name.

**Code of others inside a package.** The tool finds it by the folder of the file (`libs`, `vendor`) or by a comment such as "copy of mapbox/earcut", "port of quickhull3d", "based on https://…" or "from https://…". Each such comment needs an entry in `[embedded]`, or a reason in `[no_copy]` why no code was copied, for example "only the formulas". The tool also stops when a comment with a reason is gone. A copy without such a comment stays unseen, so look for one when you update a package. The method for the closest point of a triangle and the one for two lines name a book instead of an address; the tool does not see them. The address may stand on the line after "based on". The build leaves out some of this code in three.js, for example that from paper.js and lightgl.js; the list says so, and the tool stops when the game starts to use it. The random names of objects and the curve through points come from answers on Stack Overflow under CC BY-SA 4.0 and 3.0. The curve ships even when the game does not use it, because three.js keeps a table of its curves. Both licences fit the GPL: an adaptation may go from version 3.0 to 4.0, and from there to the GPL version 3.

**When the tool stops:** a shipped file, a package or a credit has no entry; an entry has no file, package or credit; an installed package has another version than `package-lock.json`; a licence has no known SPDX identifier; the zip holds another bundle than this checkout; or a validator finds a mistake. For a licence without an SPDX identifier, extend the tool with a `LicenseRef` first. No source needs one today.

**Validators compared** (versions and licences checked 2026-12-25):

| Option | Version and licence (PyPI, npm) | Fit |
|---|---|---|
| cyclonedx-python-lib with jsonschema | 11.14.0, Apache-2.0; 4.26.0, MIT | **Chosen.** Checks any file against the official 1.7 schema, without a network. The library was already pinned for pip-audit. |
| `@cyclonedx/cyclonedx-npm --validate` | 7.0.1, Apache-2.0 | Checks only the file that it writes itself, which knows npm packages and no data, textures or sounds. Removed: nothing uses it any more. |

jsonschema needs attrs 26.1.0, jsonschema-specifications 2025.9.1, referencing 0.37.0 and rpds-py 2026.12.2. It checks times only with rfc3339-validator 0.1.4 (needs six 1.17.0) and addresses only with rfc3987-syntax 1.1.0 (needs lark 1.3.1). Without them it accepts a wrong time and says nothing, so [test_sbom.py](../tests/tools/test_sbom.py) checks that a wrong one is found. All nine are MIT licensed, compatible with GPL-3.0-or-later, and not part of the release. The other packages of the extra `json-validation` check formats that this SBOM does not use, so they are not installed.

### B53. Tracks on grass (REQ-081)

**Purpose.** A vehicle that drives over grass leaves tracks for a minute. This section says which ground counts, how the tracks are drawn, and what they cost. The choices are in [A-76](requirements.md#assumptions-to-confirm).

```mermaid
%% Purpose: from the wheels to the tracks. C4 component view, scope: the game client.
flowchart LR
  main["main.ts<br/>fixed step of 1/60 s"] -->|"the player's car; police and hit cars"| stunts["stunts.ts<br/>place, look and strength of each wheel"]
  stunts -->|"how soft is it here?"| soft["openSoftGround in city/open.ts"]
  soft -->|"street, path, verge"| roads["roads/height.ts"]
  soft -->|"all other ground"| ground["softGround.ts<br/>1 bit for each m²"]
  ground -->|"both pictures, once"| worker["softGroundWorker.ts<br/>reads them beside the game"]
  stunts -->|"roll, step"| marks["tyreMarks.ts<br/>one mesh, 4,800 pieces"]
```

**Which ground is soft.** The first rule that fits decides:

1. A carriageway, a path, a sidewalk, a bridge or a ramp is hard.
2. A verge that the game draws as grass is soft.
3. [softGround.ts](../src/fx/softGround.ts) decides the rest. Forest is soft. Grass is soft, but not where the photo is red: that is a running track or a court. Paved land and water are hard. Most yards, gardens and fields have no class. There the photo decides: the colours of plants and soil are soft, grey is hard.

The map has one bit for each square metre, 1.9 MB in all. The share of soft cells in 3 × 3 gives soft edges. The game reads both pictures when the player first sits in a vehicle. Until then, or when a file is missing, only the verges and slides leave tracks.

**Who reads the map.** A worker does ([softGroundWorker.ts](../src/fx/softGroundWorker.ts)), because the browser stops the page while it decodes a big picture. Where a browser has no canvas in a worker, or the worker fails or does not answer within 20 s, the page reads the map with the same code ([softBits.ts](../src/fx/softBits.ts)), 16 rows at a time with a pause after each. Measured on 2026-12-25 on a busy computer, three times each, on a page with only this loader: 1 to 2 long tasks of 64 to 120 ms before the worker, and none with it.

**One rule for a slide.** [stunts.ts](../src/car/stunts.ts) asks for the ground under each wheel once in a step. That answer decides on the mark, the smoke and the sound. On hard ground a tyre leaves rubber only for its own slip, so a hard bend marks the street under the front tyres alone.

**How they are drawn.** [tyreMarks.ts](../src/fx/tyreMarks.ts) keeps the rubber of [slides](#drift-with-the-handbrake-req-066) and all tracks in one mesh.

- **One store.** The pieces lie in a ring. A new piece overwrites the oldest one, and only its four corners go to the graphics card. The shader fades each piece by its age.
- **Soft ends.** The first and the last corners of a strip have the strength 0. Neighbours share their corners, so pressed grass turns into torn earth without a step.
- **No dark crossings.** The colours multiply the picture. The stencil buffer lets only the first piece darken a point, and the newest piece is drawn first. For this the renderer has `stencil: true` in [main.ts](../src/main.ts).
- **No flicker.** The pitches of the sports ground are drawn 3 to 5 cm above the ground that the wheels touch. So the shader moves a track up to 6.5 cm towards the eye, for the depth only. The pattern turns into its mean far away, and tracks fade between 70 and 120 m. Other cars that are farther away lay none, so the store stays free.
- **After an error.** When the part of the effects goes off, it hides the mesh, because nothing fades the tracks any more ([B51](#b51-the-game-does-not-crash-req-080)).
- **Kerbs.** A piece whose middle lies more than 3 cm off the ground is left out.

**Add a pattern.** Add its name to `Tread` in [spec.ts](../src/car/spec.ts) and its width to `LOOKS` in [tyreMarks.ts](../src/fx/tyreMarks.ts), then its lines to the fragment shader there. Set `print` of the vehicle to it.

**Check it.**

1. Run `npx vitest run tests/unit/fx tests/unit/car/stunts.test.ts`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/tracks.spec.ts --workers 1`. Both tests pass.
3. Open the game with `?teleport`, get into the car and run `__teleport("car", -2190, -440, 3.5, 10)` in the console of the browser. Drive on. `__game.jumps.tracks` grows, and two lines lie behind the car.

### B54. Bodies of the traffic cars (REQ-077)

[REQ-077](requirements.md#requirements) · [A-77](requirements.md#assumptions-to-confirm) · [cost](perf.md#bodies-of-the-traffic-cars-req-077)

All bodies are made in code, without a model file, a brand or a new library. The nine usual types of the traffic, the two larger vans ([REQ-103](requirements.md#requirements)) and the police car share one mesh layout, so one draw call can show all of them. The red car, the buggy and the school bus of the menu drive among them with meshes of their own ([B68](#b68-vehicles-of-the-menu-in-the-traffic-req-103)).

| File | Job |
|---|---|
| [carShapes.ts](../src/cars/carShapes.ts) | Outline, mass, mix and paint of each type. The physics uses only this file. |
| [carDesigns.ts](../src/cars/carDesigns.ts) | The drawn form of each type: curves, windows, doors, lamps, places of the axles. |
| [carCurve.ts](../src/cars/carCurve.ts), [carSkin.ts](../src/cars/carSkin.ts) | Smooth curves, and the curved surface of a body with its exact normals. |
| [carShell.ts](../src/cars/carShell.ts), [carParts.ts](../src/cars/carParts.ts) | The closed shell with wheel arches, the cabin; wheels, lamps, mirrors, seats, driver, plates. |
| [carMold.ts](../src/cars/carMold.ts), [carFinish.ts](../src/cars/carFinish.ts), [carForms.ts](../src/cars/carForms.ts) | Collect the triangles, join their normals, name what a surface is made of, and keep the mesh of each type at each level. |
| [carMaterial.ts](../src/cars/carMaterial.ts), [carPlates.ts](../src/cars/carPlates.ts) | The shader code (GLSL) and the letters. |
| [carMotion.ts](../src/npc/carMotion.ts) | Wheels, steering, springs, brake lamps and indicators of the moving cars. |
| [carFleet.ts](../src/cars/carFleet.ts), [carWreck.ts](../src/cars/carWreck.ts) | The instanced meshes of the levels, and the mesh of a car with damage. |

**One mesh for all types.** At one level every type has the same triangles; only the points differ. The points and normals of all types are in one float texture. The vertex shader reads it by the number of the vertex (`gl_VertexID`) and the type of the instance. A part that a type does not have shrinks to a point.

**Built in small steps.** The game never builds all types at once: that would take longer than 100 ms. While it loads, each type of a level is built in a task of its own (`setTimeout`). A type that must be drawn before its turn is built at once, so the picture is always complete. Until the first view, parked cars count as far away. See the [measured times](perf.md#bodies-of-the-traffic-cars-req-077).

**Two levels of detail, one draw call each.** The near level is drawn up to 20 m, the far one from there on. A car goes back to the near level only 2 m closer, so it never flickers. A level without a car takes no draw call. The traffic is drawn in the meshes of the parked cars: it takes their first slots, and the parked cars move up behind it (`carHost` in [parkedCars.ts](../src/street/parkedCars.ts)). Without parked cars the traffic has its own meshes.

**Clear glass without a second draw call.** The glass covers half of the antialiasing samples of a pixel (`alphaToCoverage`), so what is behind it shows through the others. Nothing must be sorted. In a window at a flat angle the glass covers more samples, in steps of a quarter. The soft edge of the dark ground works in the same way. The dark ground is a flat sheet, but the road is not flat, so in depth it counts as 0.25 m nearer to the camera; a slope does not cut it off. Far cars have dark glass that nobody can look through.

**What the shader draws.** Door gaps, the inside of the lamps, plates, grille slats, and on far cars the spokes are drawn in the fragment shader, not with triangles.

**Instance attributes.**

| Attribute | Values |
|---|---|
| `instanceVariant`, `instancePaint`, `instancePlate` | Type, colour, number of the plate |
| `instancePose` | Turn of the wheels, steering angle, nose down, lean (rad) |
| `instanceLamps` | Brake lamps, left and right indicator, driver inside (0 to 1) |

They lie one after the other in one buffer. So the cars of a level are two uploads in a frame: their places, and the rest.

**The police car.** It is a short saloon, 4.1 m long (that of the traffic has 4.5 m), in silver ([carDesigns.ts](../src/cars/carDesigns.ts), `POLICE_VARIANT`). It never drives in the traffic, as it is not in `CAR_MIX`. The shader draws the blue band and the word POLIZEI on it, only for this type. The two blue lights are boxes of their own on the roof ([B39](#b39-police-chase-req-051)).

**The tiny car.** A two-seat city car of 2.7 m (`TINY_CAR` in [carShapes.ts](../src/cars/carShapes.ts)), a design of our own. It has the triangles of all types and no part of its own. The shader paints everything above its shoulder line dark (`twoTone` in [carMaterial.ts](../src/cars/carMaterial.ts)), so its body has two tones at both levels.

**How often.** `CAR_MIX` has 48 places: 11 hatchbacks, 7 saloons, 9 estates, 4 small cars, 6 SUVs, 2 taxis, 2 vans, 1 delivery van and 6 tiny cars. A parked car takes the place of its number; a car of the traffic draws one. The choice of the owner: [A-77](requirements.md#assumptions-to-confirm).

**Heights.** The height of a body in `ALL_SHAPES` counts wherever a car can be on another one: when the player's car flies over it, comes down on it, or stands on its roof ([roof.ts](../src/car/roof.ts)), and when thrown cars meet others ([pileup.ts](../src/cars/pileup.ts)). A wreck on its side or roof counts with the height that it has there, and a pressed one with [the highest place that is left](#b55-cars-that-crumple-and-get-pressed-flat-req-082).

**Drawn once while loading.** A shader, a texture or a buffer goes to the graphics card when it is drawn for the first time. So the first picture draws every kind of car 500 m below the ground, where nobody sees it: both levels of the parked cars, the traffic and the police car, and a car with damage. `withEveryCar` in [views/picture.ts](../src/views/picture.ts) asks each layer for this with `rehearse()`, which returns the function that takes the cars away again. After a lost graphics context the next picture does it once more. The same cars are there when the game compiles its materials. A level that already shows a car stays as it is. The picture belongs to loading; the game counts as ready one picture later. The scenes of the tests leave this out. Without it the first near car would send 1.8 MB during play, and the first crash would wait for its shader. The mesh of the loose parts has its colours from the start, because three.js makes another shader for a mesh with colours. The links of the tank are drawn from the front only, with the shader of the street and the traffic. The paint of the tank has a shader of its own since it has [decals](#red-car-buggy-and-tank-req-056-and-req-058): one for the hull and one for the rows of wheels. So `rehearseTank` in [tank.ts](../src/car/tank.ts) puts a small sample of both there too. A [browser test](../tests/e2e/first_crash.spec.ts) counts the shaders over the first near car, the first hits on a parked car, a tree and a traffic car, and until all vehicles are built ahead: no new one.

**When the people start again.** After an error the [guard](#b51-the-game-does-not-crash-req-080) throws the layer of the traffic away and makes a new one. `dispose` frees the meshes of the hit cars and gives the slots in the meshes of the parked cars back. The texture with the points goes with the last material that reads it. The small picture of the sky for the reflections belongs to all cars, also to that of the player, and nobody frees it. So this layer goes with its own `dispose`, never with `takeAway`, which would free the sky too ([the test](../tests/unit/takeAway.test.ts)). After a lost graphics context three.js sends the meshes and the textures again, as their data stays in memory.

**Lamps for the night.** The vertex attribute `piece` marks the parts: 1 to 4 are the lamps (front left, front right, rear left, rear right), 12 the third brake lamp, 14 the taxi sign. See `PIECE` in [carMold.ts](../src/cars/carMold.ts). It is the same in all types and at all levels.

**Damage.** A hit car gets the near body as a mesh of its own, with its points in its own buffers. The attribute `wear` holds broken lamps, cracked glass and the depth of the dents in the paint. The shader gives a dent creases and scratches there, without a triangle or a draw call more. Broken panes leave the index list. The dark ground under a car shows only while it stands on its wheels.

**Shared reflections.** Three.js filters the small sky picture of the car paint with 42 draw calls at its first use. The traffic, the red car and the buggy now share one picture, so this happens once.

**Paint and glass that mirror a street (REQ-079).** No car mirrors the real houses; that would need a render pass. They all mirror one small picture, 128 × 64 points, that [reflections.ts](../src/car/reflections.ts) paints at the start: sky with a few clouds and the sun, nine houses with trees between them, the pavement and the road. A change of the light paints it again. The size costs nothing while the game runs, because three.js makes a cube of 256 × 256 points a side from it in any case.

- **Paint:** the clear coat mirrors three times as much as plain lacquer (`COAT`, 0.12 in place of 0.04). One line in the shader of the player's vehicles ([decals.ts](../src/car/decals.ts)) and of the other cars ([carMaterial.ts](../src/cars/carMaterial.ts)) sets it, after the chunk `lights_physical_fragment`. Dents, dirt and decals work as before. The tank has no clear coat and skips the line.
- **Glass:** [glass.ts](../src/car/glass.ts) covers more of what is behind a pane, the flatter one looks at it, up to 92 %. The mirror is as bright on clear glass as on dark glass. The red car and the bus use it. The glass of the other cars did so already.
- All chunks of three.js for the light stay in their place, so a change of the light reaches paint and glass too.

**The two larger vans.** The high-roof van is a longer delivery van. Its `brow` ends the windows at 72 % of the height, and the paint goes on above them. The `box` of the box van gives the cabin a step: ahead of it the roof is 2.2 m high, behind it 2.95 m, and there the walls stand upright and out over the body. The step lies between two lines that every type has, so no triangle is added. The shader paints the box white, whatever the colour of the cab.

**To add a type:** add a row to `CAR_SHAPES`, a design to `CAR_DESIGNS` in the same place, a horn to `HORNS` and a feel to [takenSpecs.ts](../src/car/takenSpecs.ts). A type that also parks goes into `CAR_MIX`; that changes the cars of all fixed scenes. A type that only drives goes into `LATE_MIX` ([B68](#b68-vehicles-of-the-menu-in-the-traffic-req-103)). Then run the check.

**Check it.**

1. Run `npx vitest run tests/unit/npc tests/unit/street`. All tests pass.
2. Run `npx playwright test --project=scenes tests/e2e/scenes/cars.spec.ts`. Both tests pass. Each test attaches its picture to the report.
3. Open the report with `npx playwright show-report` and look at the pictures `cars-near` and `cars-far`: nine cars stand in a row, the yellow tiny car last. In the near picture the row is wider than the picture. The police car is not among them; see [the picture of an arrest](img/arrest.png).

### B55. Cars that crumple and get pressed flat (REQ-082)

[REQ-082](requirements.md#requirements) · [A-79](requirements.md#assumptions-to-confirm) · [cost](perf.md#cars-that-crumple-and-get-pressed-flat-req-082)

Traffic cars, parked cars and police cars use the same code for their damage. It works on the near bodies of [B54](#b54-bodies-of-the-traffic-cars-req-077), without a model file.

| File | Job |
|---|---|
| [crunch.ts](../src/cars/crunch.ts) | How deep the ends, the sides and the roof are pushed in by hard hits, and the folds in the bonnet and the boot. |
| [press.ts](../src/cars/press.ts) | The grid of heights that the tank leaves on a car, and how far the tank climbs on it. |
| [crumple.ts](../src/cars/crumple.ts) | Brings the points of a body down to that grid. |
| [wrecks.ts](../src/cars/wrecks.ts) | Puts all of it together for the mesh of one car. |
| [damages.ts](../src/cars/damages.ts) | The broken parts of parked cars and police cars. Traffic cars have them in [aftermath.ts](../src/npc/aftermath.ts). |
| [tankGround.ts](../src/npc/tankGround.ts) | The height and the tilt of the tank while it climbs over cars. |
| [shovedCars.ts](../src/street/shovedCars.ts) | Which parked cars have a mesh of their own. |
| [pressing.ts](../src/audio/pressing.ts) | The sound: the crash sounds that exist, one after the other. |

**A hard hit.** Up to 8 m/s a hit only makes a dent. Above it the depth is 0.035 · √(v² − 8²) m, so it grows with the energy, and the energies of several hits add up. The far corner of the same end goes in by a quarter at least. The sheet in front of the axle gets shorter, the lid over it folds up to a ridge like a tent, and the cabin stays. A side goes in up to 1.3 m to both sides of the hit, and its wheels move with it. A hit from above lowers the roof from 1.5 m/s on, by 0.045 · √(v² − 1.5²) m.

**The order of the shape.** `wrecks.ts` starts from the whole body each time: dents, then the crumpled ends, a hanging bumper, the press grid, and at last the parts that are gone. So a car has the same shape in whatever order the pictures come. A mesh is made again only when its damage changed; the grid changes in steps of 3 cm. A hit only marks its car. `refresh` makes at most one car anew for each picture and layer (traffic, parked cars, police), and the cars take turns. So five cars that are hit in one step show it within five pictures. The tank changes a car in nearly every step, so its work shows about 15 times a second. Only a new mesh of a pressed car starts this wait again, so a car that is hit beside it does not hold it up. The last change always shows.

**What lies on the road.** All loose parts are prisms of one instanced mesh ([looseParts.ts](../src/cars/looseParts.ts)): one draw call, one material. A slim prism is a bar, a wide one is curved sheet. A door is a sheet in the paint, a dark inner side, a handle and three bars round the open window: six prisms. A bumper has three, a bonnet or boot lid five. A door and a lid fall on either side by chance. Where the bonnet or the boot lid flew off, the car has a dark hollow 14 cm deep instead of the fold, inside the same seams, and the number plate on the lid is gone too. This is the same mesh with the same material, so it costs no draw call.

**The press grid.** Each car has 7 × 17 places. In each step the tank lowers those that are under it to the room it has there: 22 cm under the tracks, 42 cm under the belly, more towards the bow and the stern. Sheet beside it is pulled down and rises by at most 1.4 m in a metre. The mesh, the height of the car and the climbing tank read the same grid, so they always fit together.

**The tank climbs only in the picture.** Its way on the ground stays that of the 2D physics, so no car can hold it, lift it or throw it. `tankGround` finds the height and the tilt from what is left under the tracks. When the player's tank stands on nothing but the road, the numbers are those of before.

**Who is pressed.** The tank throws a traffic car off its lane when it touches it. The grid changes only when the driver is out. A parked car under the tank stays on its place. A traffic car slides on with 10 % of the speed of the tank until it stops, and houses and walls hold it. A pressed car that is hit again slides on its wheels and does not roll over, because its flat form fits only there. Parked cars of every type do the same (`keepUpright` in [flight.ts](../src/cars/flight.ts)). It leans with the ground, and only a car that leans further is put back. A car that hangs over an edge rests soon. So on a slope it stops after a few seconds and does not creep back ([measured](perf.md#cars-that-slide-on-a-slope-req-082)). A car that is nowhere higher than 55 cm is flat (`isFlat` in [pileup.ts](../src/cars/pileup.ts)). It stops nobody: the traffic, the police, the player and a hit car on its way back to its lane go over it. In the pile-up too it hits no car and no car hits it. The people in the streets walk round it.

**Police cars.** `patrol.rollOver` takes the police cars that the tank touches out of the squad and gives their poses to the pile-up. There they are wrecks as all others, with the police body, and an officer gets out. The place in the squad stays empty until the next chase. Hits by the red car or the buggy only dent a police car; it drives on.

**At most eight shapes.** `OWN_SHAPES` in [carFleet.ts](../src/cars/carFleet.ts) counts for all layers together. The people layer heals the farthest car in the traffic when there are more; the parked cars get what is left, the nearest first. A parked car without a place is drawn by the instances again, whole or as a simple flat one.

**Freed.** The mesh of a damaged car goes when the car is towed away, is whole again or gives its place to a nearer one. When the [guard](#b51-the-game-does-not-crash-req-080) starts the people again, `dispose` frees the hit cars with their layer. When it stops the police, `clear` in [model.ts](../src/police/model.ts) frees the dented police cars; their shared material stays for the next chase, as the model lives as long as the page. So do the streets with the parked cars. The loose parts share one mesh as before.

**Check it.**

1. Run `npx vitest run tests/unit/npc tests/unit/street tests/unit/police`. All tests pass.
2. Run `npx playwright test --project=scenes tests/e2e/scenes/squash.spec.ts`. All four tests pass, and each attaches its pictures to the report. To keep them in a folder, set `SQUASH_PICTURES` to it.
3. Look at the pictures: each type whole, hit in front and pressed flat, the tank on a boot, a lost door, a lost wheel and a bent rear.

### B56. Horns with a reason (REQ-078)

[REQ-078](requirements.md#requirements) · [A-81](requirements.md#assumptions-to-confirm) (all numbers) · [cost](perf.md#horns-of-the-traffic-req-078)

| File | Job |
|---|---|
| [hornRules.ts](../src/npc/hornRules.ts) | One rule for each reason, the three tempers, and how long a honk lasts. |
| [horns.ts](../src/npc/horns.ts) | What each driver remembers, and the limits that prevent a concert. |
| [traffic.ts](../src/npc/traffic.ts) | `viewAhead`: the car ahead, the next light, and where the player is on the way of the car. |
| [horn.ts](../src/audio/horn.ts) | The two tones of each type of car, and how the player hears them: side, level, air, pitch. |
| [hornSound.ts](../src/audio/hornSound.ts) | The audio graph. |

```mermaid
flowchart LR
  simulation["simulation.ts"] -- "moves the player and the cars" --> horns["horns.ts"]
  horns -- "asks for the way ahead" --> traffic["traffic.ts"]
  horns -- "checks each reason" --> rules["hornRules.ts"]
  horns -- "honk: reason, pattern, type, length" --> main["main.ts"]
  main -- "starts it, then moves it each frame" --> sound["hornSound.ts"]
  sound -- "tones, side, level, air, pitch" --> horn["horn.ts"]
```

The diagram shows how a honk gets from the traffic to the sound (code view).

**Reasons.** A danger (touched, nearly hit, oncoming, hard braking, cut in) gives a honk at once. The worst one comes first. Waiting (the lane is blocked, or the light is green) gives the honks of the driver's temper, one after the other. The driver starts again from the first one when the way is free. A player who was put somewhere else, for example by a reset, neither cut in nor braked.

**Same seed, same honks.** The temper and the length of a long honk come from the seed and the number of the car. The horns take nothing from the random numbers of the traffic. They also keep the middle of the road in a list of their own: the traffic measures it once per lane, at the place of the first question, and uses it to decide where a car may pass. So the cars drive the same way with and without the horns. [mixSeed](../src/rng.ts) alone is not enough for this: its upper bits hardly change with the number of the car. So it only starts the generator, as everywhere else.

**Who has a horn.** Only the cars on their lanes have a driver in `horns.ts`. A wreck, a car whose driver is out and a police car are in other lists. When a car leaves its lane while it honks, the horn stops.

**The sound.** It is made in code. Two discs with 24 partials each go through a high-pass (thin for a small car, full for a van) and a peak at 2.6 kHz, the ring of the steel. The pitch rises by 3.5 % in the first 35 ms. Each disc of each car is up to 25 cents off. While a horn sounds, each frame sets its side, level, low-pass (9 kHz next to the car, 3 kHz at 100 m) and its shift of pitch: about 4 % at 50 km/h.

**A later part.** The browser loads `hornSound.ts` with `horn.ts` when the audio starts, so the start code stays small. If that fails, the honks are silent, the game goes on, and the next honk loads the file again ([test](../tests/unit/audio/hornLoad.test.ts)).

**The player's own horns** are other sounds, in [ownHorn.ts](../src/audio/ownHorn.ts) and [ownHornSound.ts](../src/audio/ownHornSound.ts) ([the later sounds](#the-later-sounds-req-086)). B and a touch button play them, and people within earshot look ([honk.ts](../src/game/honk.ts), REQ-086).

**Headlights.** `flash` of a car is 1 while its driver flashes the headlights with a long honk. [carMotion.ts](../src/npc/carMotion.ts) then gives the car 2 instead of 1 as its driver, and the shader lights the lenses by what is above 1. So it needs no attribute of its own.

**Check it.**

1. Run `npx vitest run tests/unit/npc tests/unit/audio`. All tests pass.
2. Run `npx playwright test --project=chromium tests/e2e/audio.spec.ts`. All tests pass.
3. Start the game with `npm run dev`, get into the car and stop on a lane. The car behind honks within 3 s.

### B57. The calm display (REQ-079)

**Purpose.** The picture is the game. The display shows only what the player needs now, and nothing covers the middle third of the window, across and down ([A-82](requirements.md#assumptions-to-confirm)).

| File | Job |
|---|---|
| [index.html](../index.html) | The places and the look of all boxes: `--glass`, `--edge` and `--radius` for the one family, `--side` for the room beside the middle, `--errand` for the column at the top left. |
| [src/ui/keyHint.ts](../src/ui/keyHint.ts) | The most important keys, once for each state (walk, drive, fly). |
| [src/ui/speedoLayout.ts](../src/ui/speedoLayout.ts), [src/touch/core.ts](../src/touch/core.ts) | Keep the dial out of the middle, and the touch buttons above the credit. |
| [src/ui/healthBar.ts](../src/ui/healthBar.ts), [modeLabel.ts](../src/ui/modeLabel.ts), [soundLabel.ts](../src/ui/soundLabel.ts) | Say what is news; the style hides the rest from the eye, not from screen readers. |

How it works:

- **One lane for notices.** The banner of the police, the note of the called car, the hint at a door, a jump and the ticket of a speed check stand in `#notices`, below each other. So no notice covers another one. On a desktop the lane is in the middle at the top, between the errand and the right corner; on a touch screen it is at the left edge. The police banner is the first child of the lane. A window lower than 36 rem shows only the first two notices that have a text; the style hides the others from the eye, not from screen readers. A status region without a text stays in the page, so a screen reader announces the next one.
- **The first keys.** [keyHint.ts](../src/ui/keyHint.ts) takes its entries from the [table of the controls](../src/ui/controls.ts). It counts the pressed keys and hides the line by one class; the fade is a CSS transition. `trudering-open-world.keys-seen` in the browser storage holds the states that the player has seen.
- **No work per picture.** The display writes to the page only when a text changes, as before.
- **Fonts.** The street name uses the fonts of the plates on the map. Write `font-stretch` as a property of its own: the build turns `condensed` in the short form `font` into `75%`, and then the browser drops the whole line.

**Check it.**

1. Run `npx vitest run tests/unit/ui tests/unit/touch`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/calm_hud.spec.ts --project=chromium`. All tests pass.
3. To see the first keys again, delete `trudering-open-world.keys-seen` in the browser storage and load the page.

### B58. The animals of the woods (REQ-092)

**Purpose.** Fawns, and now and then a wolf, live in the woods of the map ([A-92](requirements.md#assumptions-to-confirm)). They load after the first picture; the scenes of the tests have none.

| File | Job |
|---|---|
| [src/wildlife/shape.ts](../src/wildlife/shape.ts) | Both animals as boxes made in code: 21 for the fawn, 15 for the wolf. |
| [src/wildlife/poses.ts](../src/wildlife/poses.ts) | The five poses (stand, graze, walk, run, look) as numbers, and the angles from them. |
| [src/wildlife/shader.ts](../src/wildlife/shader.ts) | The shader code (GLSL) that turns the parts. |
| [src/wildlife/model.ts](../src/wildlife/model.ts) | The mesh, and what of it is drawn. |
| [src/wildlife/places.ts](../src/wildlife/places.ts) | Reads the forest grid: where an animal may stand. |
| [src/wildlife/homes.ts](../src/wildlife/homes.ts) | Where the herds and the wolves live in one visit. |
| [src/wildlife/fear.ts](../src/wildlife/fear.ts) | What frightens an animal, from how far, and which way it runs. |
| [src/wildlife/herd.ts](../src/wildlife/herd.ts) | What the animals do in each step: graze, look, flee, wait. |
| [src/wildlife/between.ts](../src/wildlife/between.ts), [noises.ts](../src/wildlife/noises.ts) | The place of an animal between two steps; where it was loud since the last step. |
| [src/wildlife/near.ts](../src/wildlife/near.ts), [forest.ts](../src/wildlife/forest.ts) | Bring the animals into the game: the small part of the start, and the rest that loads late. |
| [pipeline/wildlife.py](../pipeline/wildlife.py) | Makes the forest grid `wildlife.bin.gz`. |

- **One mesh.** One instanced mesh holds all fawns and wolves: one draw call while one is in view, and 432 triangles per animal. Each corner knows its animal, and the shader folds the other one to a point. The backs are 0.68 m and 0.75 m high. Animals farther than 250 m are not drawn. They cast no shadow into the shadow map.
- **Poses.** `gaitOf` gives four numbers for a pose: swing, head, lift and stride. `mixGaits` goes softly from one pose to another. Each animal keeps one phase, its place in the step, and `nextPhase` takes it on with the way. `limbsOf` makes the angles from the phase and the gait.
- **Moves.** A walking foot does not slide, because the step length follows from the leg. The fawn flees in bounds of 2.2 m, 0.35 m high; pass 0.1 m for reduced motion. The wolf trots.
- **Forest grid.** The file has one bit for each cell of 4 m. A set bit means: a whole animal stands there on forest ground, clear of streets, houses, fences and hedges. It holds the word `WLD1`, the columns, the rows, the north-west corner and the size of a cell, and then the bits row by row, the lowest bit first. The grid of today has 53,910 places, 86.3 ha in 11 pieces of wood, in 3,126 bytes. Trunks are not in it, because trees can fall; the collider has them.
- **Homes.** Up to 90 herds of 1 to 3 fawns, at least 85 m apart, and up to 5 homes of a wolf, at least 400 m apart and 60 m from the fawns. In each visit a wolf is at home at about half of its homes. All homes come from the seed of the visit, so no animal appears because the player comes.
- **Awake.** Homes within 160 m wake up (110 m on low quality), at most 24 fawns and 2 wolves. They sleep again beyond 200 m.
- **Flight.** A fawn runs off from a walker at 14 m, a runner at 26 m, a vehicle at 40 m and a noise at 60 m; a wolf at 25, 32, 45 and 60 m. After about 40 s of peace it is calm again. The leaves rustle when a herd runs off. No vehicle touches an animal, and a wolf hunts nobody.
- **Short of time.** In each step `forest.ts` gives `herd.limit` the `mood` of the governor of the crowd ([REQ-091](requirements.md#requirements)). In `pause` and `fall` no animal wakes up, and for 10 s after them only fawns do. `fall` allows at most 12 fawns and 1 wolf until `rise`. While the governor has not loaded, nothing is limited.
- **Use.** `update` draws only the first animals of the list, as many as the mesh was made for. Compile the mesh before it joins the scene ([B46](#b46-work-only-for-what-changes-req-073)).

**Make the grid again.** After a change of the land classes, houses, lanes or street life, run `python -m pipeline wildlife --out web/public/world/turnerschule`. It is done when `wildlife.bin.gz` stands in `manifest.json` with its new size.

**Check it.** Run `npx vitest run tests/unit/wildlife`. All tests pass. For the same homes in each visit add `?seed=7` to the address. Numbers: [perf.md](perf.md#animals-of-the-woods-req-092).

### B59. Balloons and marks of paint (REQ-096 and REQ-097)

**Purpose.** The airplane drops balloons with water or paint, and the tank fires paint. **T** drops or fires, and **X** chooses water or paint; each has a touch button. The keys are the rows `drop`, `load` and `fire` of [actionTable.ts](../src/game/actionTable.ts). The choices are in [A-96 and A-97](requirements.md#assumptions-to-confirm).

| File | Job |
|---|---|
| [src/throws/flight.ts](../src/throws/flight.ts) | The balls in the air: how a drop and a shot begin, the fall, and the first contact. |
| [src/throws/solids.ts](../src/throws/solids.ts), [shapes.ts](../src/throws/shapes.ts) | What stops a ball, and which kind of surface it is. |
| [src/throws/reload.ts](../src/throws/reload.ts) | The time between two shots or drops. |
| [src/throws/burst.ts](../src/throws/burst.ts) | The drops of a burst, the place of its mark, its reach and its loudness; the smoke at the gun. |
| [src/throws/marks.ts](../src/throws/marks.ts) | The splats of paint and the wet patches. |
| [src/throws/balloons.ts](../src/throws/balloons.ts) | The drawn balloons. |
| [src/throws/broken.ts](../src/throws/broken.ts) | Tells where something has broken, fallen or bent, so that the marks there go. |
| [src/throws/scene.ts](../src/throws/scene.ts) | What the start code knows: who may throw, the reload and its bar. It loads the rest. |
| [src/throws/open.ts](../src/throws/open.ts) | The balloons in the game: flight, burst, marks, people, drops and sound. |
| [src/npc/splash.ts](../src/npc/splash.ts) | What people do who are hit ([B23](#b23-npc-reactions-small-state-machines-req-028-2026-12-16)). |

- **Loading.** `open.ts` loads when the player first takes off or first sits in the tank. If that fails, the next press loads it again and a note says so.
- **People.** Water reaches 2.5 m and paint 1.5 m around the burst. A burst 2.5 m or more above the ground reaches nobody. People step 0.5 m aside, but never nearer to a lane. The six colours of paint take turns.

- **Flight.** Balls with a radius of 0.25 m fall without drag in steps of 1/60 s, cut into moves of at most 0.2 m, so they pass through nothing. The first contact bursts them. A ball that hits nothing goes after 10 s.
- **Start.** A drop leaves 0.6 m below the airplane with its speed, and 14 m/s ahead and 3 m/s down on top. A shot leaves the muzzle at 26 m/s, 12° above the horizon, plus the speed of the tank. It takes only the compass direction of the gun.
- **What stops it.** The ground, houses and plants come from the solids of the airplane. Fences, hedges, walls and street furniture come from the car grid, so what is broken stops no ball. Posts, cars and people count too.
- **Size of the burst.** `splashScale` gives 1 up to 15 m from the camera and 3 from 45 m on. The size, the speed and the fall of the drops grow with it, so the splash looks the same, only larger. The number of drops and their time stay.
- **Reload.** 2 s for the tank, 0.5 s for the airplane, in fixed steps. A press in that time is lost.
- **Marks.** All marks are one mesh with 64 places of 49 points; the newest one takes the oldest place. A mark is 2.4 m wide. Where no surface lies below a point nothing shows, so no mark hangs over an edge. Trees, posts and furniture get a few small blobs. Below a car or a person that was hit, a mark of 1.4 m lies on the ground. Water dries in 12 s. Paint fades from 120 s on and is gone after 130 s.
- **Drawing.** A shader (GLSL) in the Lambert material draws the splats, so nothing is downloaded ([D-041](decisions.md#decisions)). All balloons are one instanced mesh with 21 places and 336 triangles each. Compile both meshes before they join the scene.
- **What breaks.** When something breaks, falls or bends, `open.ts` calls `recheck` with the place and the reach from `broken.ts`. It takes away the parts of the marks there that have no surface below them any more.

**Use it.** Pass `bodies` without the own vehicle, the people, the walker and the picnic blanket. For a shot, read `muzzle()` first, then call `kick()`. Send each burst through `markOf`.

**Check it.** Run `npx vitest run tests/unit/throws tests/unit/car/turret.test.ts`. All tests pass.

### B60. Guests of the school bus (REQ-090)

People wait at the stops near the bus. They get on when it stands there, sit in it, and get off at the next other stop where it stops. The part loads with the bus and has a guard of its own ([B51](#b51-the-game-does-not-crash-req-080)).

| File | Job |
|---|---|
| [stops.ts](../src/riders/stops.ts) | The lane and the zone of each bus stop. |
| [places.ts](../src/riders/places.ts) | Up to 6 places to wait, the way to a door and the way back to the paths. |
| [walk.ts](../src/riders/walk.ts) | The one search for every way: to a door, to a place, to a path. It goes round walls, vehicles, a fire and people, in small pieces. |
| [waves.ts](../src/riders/waves.ts) | Who waits at a stop, and when the next people come. An empty stop gets a new chance after 90 s. |
| [service.ts](../src/riders/service.ts) | One visit of the bus: driving, opening, out, pause, boarding, closing, served. The doors shut when nobody reaches them for 15 s. A visit that is cut short goes on at the next full stop at the same place. |
| [crew.ts](../src/riders/crew.ts), [guests.ts](../src/riders/guests.ts) | All guests as one group: each of them waits, boards, rides, gets off or walks away, and is in one place at a time. |
| [hints.ts](../src/riders/hints.ts) | The words for the player: the next stop, the doors, how many ride along. |
| [open.ts](../src/riders/open.ts), [scene.ts](../src/riders/scene.ts) | Bring the group into the game: the bus, the crowd, a fire, an arrest, a restart. |

A stop without a way back to the paths has no guests: `wayOut` is false there, and the doors stay shut. On the map of today these are 7 of 80 stops.

**On to the crowd.** Who gets off walks to the path and goes on there as one of the crowd, with the same clothes and paint marks. When the crowd is full by more than 16 people, they wait. If the bus explodes or the player changes the vehicle, its riders stand beside it, or 8 m or more away from a fire. Nobody vanishes in view.

Check: `npx vitest run tests/unit/riders`.

### B61. Languages and subtitles (REQ-084)

**Purpose.** The game speaks English, Croatian, Chinese and German ([REQ-084](requirements.md#requirements), [A-84](requirements.md#assumptions-to-confirm)). Subtitles say in this language what people shout.

| File | Job |
|---|---|
| [src/text/en.ts](../src/text/en.ts), [enMenus.ts](../src/text/enMenus.ts) | The English texts by key: those of the start, and those of the dialogs, which load with them. Each other language has the same two files (`de`, `hr`, `zh`). |
| [src/text/language.ts](../src/text/language.ts), [sayMenu.ts](../src/text/sayMenu.ts) | `say()` and `sayMenu()` give the texts in the language of now. |
| [src/text/choice.ts](../src/text/choice.ts) | The language of the start, the choice in the options, and the loading. |
| [src/text/page.ts](../src/text/page.ts) | Fills the texts of the markup by `data-text` and `data-label`. |
| [src/text/words.ts](../src/text/words.ts) | Numbers and plural forms, by `Intl` of the browser. |
| [src/text/spoken/](../src/text/spoken/) | The subtitle of each spoken line, one file for each language. |
| [src/ui/speech.ts](../src/ui/speech.ts) | The way of a spoken line to its subtitle. |
| [src/ui/subtitles.ts](../src/ui/subtitles.ts), [subtitles.css](../src/ui/subtitles.css) | Which line shows, and for how long. |
| [src/ui/subtitlesOpen.ts](../src/ui/subtitlesOpen.ts), [subtitlesFeature.ts](../src/ui/subtitlesFeature.ts) | Bring the subtitles into the game after the first picture. |

- **Ask, do not keep.** Ask for a text at the moment it shows, for example `say().door.stuck`. Then a new choice counts at once.
- **Loading.** Only English is in the start code. Another language is a file of its own. The start waits for it for 3 s at most, then the game starts in English and the texts change when they come. If a file does not load, the old language stays and the options say so.
- **The choice** is in the browser storage under `trudering-open-world.language`. The language of the browser does not count.
- **A new text.** Add its key to `en.ts` or `enMenus.ts`, then to the three other languages. The type check fails while one is missing.
- **What the subtitles hear:** the long lines of the street, the short shouts of people and drivers, the arrest scene and the people in the houses.
- **What shows.** A short shout shows up to 12 m from the player and in front of the camera, a long line up to 40 m in any direction. The sound reaches farther than both. A long line goes first. A line stays for at least 1 s. A subtitle with the same words as the spoken line is hidden, except that of the cigarette.
- **Who speaks.** Out of the picture, a sign stands before the words: ← or →, or "Behind you". `sideOf` in [subtitles.ts](../src/ui/subtitles.ts) finds the side in each picture from the place of the speaker at the start of the line, the way the camera looks and the width of its picture. In a house there is no sign.
- **Place.** Above the key hint; on a touch screen last in the lane of the notices.
- **The credit** at the foot is in [index.html](../index.html). The parts in German and in English have their own `lang`. Only the note in brackets, `page.changed`, follows the language; in German it is hidden.

**Check it.** Run `npx vitest run tests/unit/text tests/unit/ui`, then `npm run build` and `npx playwright test tests/e2e/languages.spec.ts`. All tests pass.

### B62. Grass, flowers, bark and crowns (REQ-079)

**Purpose.** A lawn near the player has blades of grass and flowers, a trunk has furrows, and a crown has depth ([REQ-079](requirements.md#requirements)). Only high quality has the blades, the furrows and the light through the leaves.

| File | Job |
|---|---|
| [lawnBits.ts](../src/meadow/lawnBits.ts), [lawnWorker.ts](../src/meadow/lawnWorker.ts) | Read the map of the lawns in a worker: one bit for each square metre, from the land classes and the green of the aerial photo. |
| [ground.ts](../src/meadow/ground.ts) | Says what covers a place, and how far the next house or goal is. |
| [plants.ts](../src/meadow/plants.ts) | Plants a square of 2 m: which tufts and flowers stand where, how high, and up to which distance each one shows. |
| [meadow.ts](../src/meadow/meadow.ts) | Keeps the squares around the camera, and lists what the camera sees, the nearest first. |
| [blades.ts](../src/meadow/blades.ts) | The mesh and its shader. |
| [press.ts](../src/meadow/press.ts) | What presses the grass down: the feet, the blanket of the picnic and the vehicle. |
| [open.ts](../src/meadow/open.ts) | Loads all of it after the first picture. |
| [detail.ts](../src/trees/detail.ts) | The furrows of the bark and the light through the leaves. |

**Where grass grows.** On the lawns of the map and on the drawn verges. Nothing grows on a street, a path, a ramp, a court or the sand of a school yard, nor in a house. The foot of a tuft keeps 19 cm away from them. The tips of long grass can lean up to 35 cm over the edge. A pitch of the sports ground is a drawn surface, so it stays smooth.

**How high.** Up to 15 m from a house or a goal the grass is mown: 7 cm. From 35 m on it grows in patches up to 30 cm. A lawn has daisies and dandelions; long grass also has poppies, cornflowers and oxeye daisies. All of it follows from the place alone, so a square looks the same each time.

**One draw call.** An instance is a tuft of eight blades, and a blade is one triangle. A flower has one blade, a stem and six triangles for its head. Triangles need no see-through picture, so few pixels are drawn twice. Where the tufts stand is in a texture with a row for each square. A picture plants at most 3 new squares at 60 pictures per second. It sends only their rows and the list of the groups in view. There are never more than 20,000 triangles. Without grass in view there is no draw call.

**Nothing pops.** Each tuft has a distance of its own, from 7 to 22 m, where it ends, and it shrinks to nothing before. A new square grows out of the ground within 0.8 s.

**Wind and weight.** The blades move with the clock of [wind.ts](../src/trees/wind.ts), as the trees do. They bend away from the feet and from the whole length of the vehicle.

**Bark.** The shader draws furrows on the bark, close by also thin cracks, and bends the normal with them. Beech and birch are smoother. The relief fades where a ridge gets as small as a pixel. Only the pixels of bark pay for it.

**Crowns.** The inside of a crown is darker, and each card has a tone of its own ([geometry.ts](../src/trees/geometry.ts)). This is in the colours of the corners, so it costs nothing, low quality has it too, and the flat pictures of the far trees show it. On high the leaves between the eye and the sun glow; the glow ends before the far trees begin.

**For the night** ([REQ-075](requirements.md#requirements)): both shaders keep the light, shadow and fog parts of three.js in place.

**Check it.**

1. Run `npx vitest run tests/unit/meadow tests/unit/trees`. All tests pass. One of them plants the shipped map and finds no tuft on a street, in a house or on a court.
2. Run `npm run build`, then `npx playwright test tests/e2e/meadow.spec.ts --workers 1`. Both tests pass.
3. Open the game with `?quality=high` and walk onto a lawn. Read `window.__game.grass` for the number of tufts; it is 0 on low quality.

### B63. Taking a car of the street (REQ-098)

**Purpose.** F takes a car that stands: from the traffic, from a parking place, from the police, or one that the player left before ([REQ-098](requirements.md#requirements), [A-257 to A-265](requirements.md#assumptions-to-confirm)).

| File | Job |
|---|---|
| [takeRules.ts](../src/game/takeRules.ts) | Which car is the nearest, which left cars go, and whether an officer sees it. Pure. |
| [takeCar.ts](../src/game/takeCar.ts) | F, the wait for the driver, the change of the vehicle and the left cars. |
| [taken.ts](../src/car/taken.ts) | The model of a taken car ([how it is drawn](#cars-of-the-street-req-098)). A red car, a buggy or a school bus comes from [takenMenu.ts](../src/car/takenMenu.ts) ([B68](#b68-vehicles-of-the-menu-in-the-traffic-req-103)). |

**One way for all.** The table `kinds` in [takeCar.ts](../src/game/takeCar.ts) has a line for each kind of car: `find` lists those that stand near the player, `detach` takes one out of its old place. The rest is the same: the vehicle of the player stays where it is, and the player gets the taken one at its place.

| Kind | Who finds it | How it leaves |
|---|---|---|
| Traffic | `takeable` in [simulation.ts](../src/npc/simulation.ts): cars on a lane and hit cars that still drive | `takeCar` removes it from the lanes and the pile-up, so the cars behind it drive on |
| Parked | the boxes of [breakables.ts](../src/street/breakables.ts) that stand whole | `takeParked` frees the place, and the street hides the model |
| Police | `empty` in [patrol.ts](../src/police/patrol.ts) | `takeAway`: the speed check or the squad gives it up |
| Left by the player | [takeCar.ts](../src/game/takeCar.ts) | it gets back the same model with its dents |

**The driver.** `rob` in [aftermath.ts](../src/npc/aftermath.ts) moves the driver to a second list of [drivers.ts](../src/npc/drivers.ts), with a copy of where the car stood. They get out on the free side, walk to the kerb, look at the player and complain with one of four lines. The car waits meanwhile. `letGo` puts the driver back into the first list, and the car drives on.

**Doors.** From the press of E until the picture is bright again after the house, F takes no car, and a wait ends. `atDoor` in [takeCar.ts](../src/game/takeCar.ts) reads this from the [porch](../src/inside/porch.ts). It must not ask for the house itself: the house is there only after the picture is dark, and the cars take no step in it.

**The edge of the map.** While it throws the player or their vehicle back, F takes no car, and a wait ends ([who moves what](#b66-the-edge-of-the-map-req-102)).

**Damage of a parked car.** `parkedHealth` in [breakables.ts](../src/street/breakables.ts) is 100 less the cost of all hits. The list `breaks` keeps only the last hit of each car, for the picture.

**A left car** is in the grid of the solid things through `standVehicle` in [breakables.ts](../src/street/breakables.ts). So cars, people, the police and the called car keep clear of it without more code. The function that it returns takes it out again.

**Models.** The menu has one model of each vehicle, a taken car has its own. In each picture `step` compares: a left model that the player has again is no left car, and a taken model that nobody has is freed. The vehicle menu asks for the present vehicle each time it opens, and marks none for a taken car, so each vehicle can be chosen.

**Time to build one.** The body of each type is worked out while the game loads. After that, one `createTakenModel` takes 0.3 to 1.8 ms of processor time, and the first police car up to 8.2 ms. So it is built in one piece when the player sits down. Measured on 2026-12-29 in Node.js, four runs, each type 15 times, on a computer with a load of 71. The clock on the wall showed up to 48 ms there, because other programs had the processor. Without the work of the loading, the first car of a type takes 16 to 84 ms on the wall. A browser was not measured.

**Check it.**

1. Run `npx vitest run tests/unit/game/takeRules.test.ts tests/unit/game/takeCar.test.ts tests/unit/npc/takenCars.test.ts tests/unit/street/takenParked.test.ts`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/car_take.spec.ts`. The test passes.
3. Press **F** beside a car at a red light. The driver gets out, and you drive the car. `window.__game.take` lists the vehicle that you left.

### B64. Bicycles to borrow (REQ-101)

**Purpose.** Bicycles stand in the streets. Who walks up to one rides it, F gets off, and it stays there ([REQ-101](requirements.md#requirements), [A-270 to A-279](requirements.md#assumptions-to-confirm)).

| File | Job |
|---|---|
| [bikes.ts](../src/street/bikes.ts) | Where they stand, from the data of the map. Pure. |
| [bikeWays.ts](../src/street/bikeWays.ts) | How far it is from each point of the walks to the next bicycle. Pure. |
| [cells.ts](../src/street/cells.ts) | A list by places: it finds what is near without a look at all the others. Pure. |
| [bikeGrounds.ts](../src/modes/bikeGrounds.ts) | The ground that the races, the ramps and the tank garage need. Pure. |
| [bikeMesh.ts](../src/street/bikeMesh.ts) | Draws those that stand. |
| [borrowRules.ts](../src/game/borrowRules.ts) | When the player gets on, and which bicycles go back. Pure. |
| [standingBikes.ts](../src/game/standingBikes.ts) | The list of those that nobody rides, and which of them are solid. |
| [borrowBike.ts](../src/game/borrowBike.ts) | Brings all of it into the game: the riders, getting on and off, and the way home. It loads after the first picture through [borrowNear.ts](../src/game/borrowNear.ts). |

**The places.** First come the groups. The rule goes through the station, the schools, the churches, the play equipment, the sports grounds, the shops, the bus stops and the benches. `NAMED` says for each kind how many stand in a group and how near to the place. The rule takes the row beside a walk that is nearest to the place and free. When the row does not fit, it tries half as many.

Then single ones fill the gaps. [bikeWays.ts](../src/street/bikeWays.ts) puts a point on the walks every 8 m and knows its way to the nearest bicycle, along the walks and across a street. As long as a point beside houses is more than 66 m away from one, the next one goes there, beside a front door or at the edge of the walk. In the green the limit is 110 m.

*Free* means: no carriageway, no walk, 5 m of open ground ahead, no door within 3 m, no gate within 3.5 m, no bush within 1.8 m, no drive of a garage, no spot where an errand stops, no gate or way of a race and no ramp.

The shipped map gives 1,491 bicycles:

| Beside houses | Bus stops | Shops | Green | Sports grounds | Station | Schools | Play equipment | Churches |
|---|---|---|---|---|---|---|---|---|
| 861 | 160 | 139 | 105 | 78 | 52 | 45 | 27 | 24 |

The way from a walk beside houses to the nearest one, before and after 2026-12-31:

| Bicycles | Half of all places | 95 % | 99 % | Longest |
|---|---|---|---|---|
| 41 | 422 m | 1,065 m | – | no way at all |
| 1,491 | 28 m | 54 m | 60 m | 113 m, at the end of one cul-de-sac |

**Getting on.** The player walks straight up to a bicycle: at least 0.3 m/s, at most 35° beside the way to it, and at most 0.9 m from its body. With the rule before (1.2 m from any side) a walk along the middle of all walks would have met 785 bicycles that take the player. Now it meets none.

A bicycle *waits* when the player is within 1.5 m of it and not free to ride. One that is a little farther from a house door takes who comes out and walks up to it. It takes the player again only after they have been 3 m away from it. So one rule covers the start, a house, a catch, a flight and the ride before. A player who moves more than 4 m in one picture was put there and is not free in that picture.

**The own vehicle.** `borrow` in [takeCar.ts](../src/game/takeCar.ts) parks it as a left car, but in a place of its own: it is in no list that shortens. `giveBack` makes it the vehicle of the player again. `setMode` in [main.ts](../src/main.ts) calls it before each change to walking or flying, so no way off the bicycle can forget it. When the part ends after an error, it first puts a rider on foot beside the bicycle. After a wrong answer to the police ([REQ-100](requirements.md#requirements)) the player is therefore on foot before the vehicle is impounded.

**In the street.** `standBike` in [breakables.ts](../src/street/breakables.ts) puts a bicycle into the grid of the solid things. A hit takes it out, and the bicycle falls by the rules of the [street furniture](#only-houses-hold-req-059). Only bicycles within 285 m of a player or of the own vehicle of a player are in the grid, and those that somebody left or knocked over. The own vehicle counts because the vehicle menu can change it from far away: the new one must not stand in a bicycle. A [speed check](playing.md#police) opens up to 250 m away, its patrol car stands 14 m farther on, and it looks into the grid for room. The list is made again when a player or an own vehicle has moved 20 m. Each bicycle is in the grid once, also where two of these circles overlap ([test](../tests/unit/game/standingBikes.test.ts)).

**Cost.** At most four bicycles have the full shape of 8,382 triangles: the nearest ones within 14 m, those in the picture first. All others up to 140 m have a simple one of 340 triangles, and beyond that nothing is drawn. Each shape is one instanced mesh with its paint: at most two draw calls, and one more in the shadow map of what moves, for the full ones only. While the player rides, the bicycle is one more vehicle model. The places are found after the first picture, in turns of 4 ms. This late part counts as loaded only after a picture with the shadow of the full shape ([borrowNear.ts](../src/game/borrowNear.ts)), so no shader stops the game at the first bicycle. Numbers: [perf.md](perf.md#more-than-a-thousand-bicycles-req-101).

**Check it.**

1. Run `npx vitest run tests/unit/street/bikes.test.ts tests/unit/street/bikes.real.test.ts tests/unit/street/bikeMesh.test.ts tests/unit/street/cells.test.ts tests/unit/modes/bikeGrounds.test.ts tests/unit/game/borrowRules.test.ts tests/unit/game/borrowBike.test.ts`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/borrow.spec.ts`. The test passes.
3. Walk straight up to a bicycle. `window.__game.bikes` lists all of them with their places, and `riding` is the number of yours.

### B65. Races (REQ-099)

**Purpose.** The player drives a full round through gates against the clock. **E** at a start line starts and stops a race; on touch screens it is the button **Race**. The choices are in [A-280 to A-284](requirements.md#assumptions-to-confirm).

| File | Job |
|---|---|
| [tracks.ts](../src/race/tracks.ts) | The table of the tracks: each gate with its place and the way through it. |
| [run.ts](../src/race/run.ts) | The rules of a round: countdown, clock, gates in order, missed gates. No page and no 3D. |
| [best.ts](../src/race/best.ts) | The best time of each track with each vehicle, in the storage of the browser. A taken car has the `id` of the red car, so its key is `spec.taken`: `police`, or 0 to 7 or 9 to 11. |
| [gates.ts](../src/race/gates.ts) | The gates, the start line and the arrow. |
| [hud.ts](../src/race/hud.ts), [race.css](../src/race/race.css) | The box with the gate and the clock, and the result. |
| [desk.ts](../src/race/desk.ts) | What the rest of the game may ask a race. |
| [open.ts](../src/race/open.ts) | The races in the game. It loads after the first picture ([scene.ts](../src/race/scene.ts)). |

**The tracks.** The times are from a simple robot driver that follows the way ([driver.ts](../tests/unit/race/driver.ts)), without boost and without traffic. It drives the tank without the trees, because the tank fells them in the game. [The test](../tests/unit/race/tracks.real.test.ts) lets every vehicle drive a full round of every track.

| Track | Length | Gates | Red car | Buggy | Tank | Bus | Bicycle |
|---|---|---|---|---|---|---|---|
| Short round | 1,060 m | 8 | 63 s | 65 s | 108 s | 87 s | 190 s |
| Long round | 3,330 m | 20 | 160 s | 170 s | 289 s | 227 s | 593 s |
| Field round | 830 m | 9 | 66 s | 56 s | 86 s | 79 s | 152 s |

**Why a table.** The places are few, and a person must like them. So they are fixed, and [a test on the shipped map](../tests/unit/race/tracks.real.test.ts) proves them again whenever the map changes: free ground for 3.7 m at each gate, no wall, fence, tree or water on the way, a start line with room for every vehicle, and a ramp beside the way of the field. The bends of the field are wide enough for the bus. The field round passes 8 m beside the low end of a ramp. It does not lead over it: the ramp points out of the round, and a jump from it lands far outside.

**The way of a step.** `open.ts` gives a race the way of the vehicle since the last picture. `run.ts` counts a gate when this way goes between the posts, forwards. So a slow computer that plays many steps in a picture misses no gate. A way faster than 80 m/s is a jump and crosses nothing. The finish is a point on the way, so the time does not depend on the pictures.

**Who asks.** `play.race` is the [desk](../src/race/desk.ts). [driving.ts](../src/game/driving.ts) asks `holds` and gives no gas in the countdown. `main.ts` asks `press` for E before the doors, the crows and the errands, and `running` before a step of the errand. The maps ask `map` for the flags and the way.

**Drawing.** Three meshes with one material: the gates, the start line and the arrow. The arrow leans towards the camera, so a gate ahead shows as up and a gate behind as down. They are made at the start of a race and freed at its end. The shader is compiled when the part loads and is kept, so the first race starts smoothly. Without a race nothing is drawn.

**Another vehicle or track.** A new vehicle works without a change: the race reads its `id`, `taken`, `length` and `height` from its `VehicleSpec`. It must be lower than 4.7 m. For a new track, add a row to `TRACKS`, its corners to [ways.ts](../tests/unit/race/ways.ts) and its name to the four languages. Then run the check.

**Check it.**

1. Run `npx vitest run tests/unit/race`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/race.spec.ts --workers 1`. Both tests pass.
3. Open the game with `?teleport`, get in the car, and run `__teleport("car", 57, -28, 0.66, 0)` in the console of the browser. The box shows "Short round". Press **E**.

### B66. The edge of the map (REQ-102)

**Purpose.** A red line shows where the map ends. Whoever crosses it flies back about 100 m and lands on a free place ([REQ-102](requirements.md#requirements)).

| File | Job |
|---|---|
| [feature.ts](../src/border/feature.ts), [open.ts](../src/border/open.ts) | Load the part after the first picture, and join the line, the throw, the sounds and the text. |
| [shape.ts](../src/border/shape.ts) | The rim of all circles of the world area together: how far a place is inside it, which way leads in, and the points of the line 5 m before it. |
| [marker.ts](../src/border/marker.ts) | The red ribbon on the ground and the posts: two draw calls, only up to 180 m from the player. |
| [landing.ts](../src/border/landing.ts), [keepOff.ts](../src/game/keepOff.ts) | Find the places to come down, and list the ponds of the map. |
| [arc.ts](../src/border/arc.ts) | The way through the air, in steps of 1/60 s. |
| [toss.ts](../src/border/toss.ts) | Sees who is beyond the line, and moves them until they are down. |
| [view.ts](../src/border/view.ts), [flap.ts](../src/border/flap.ts), [blast.ts](../src/border/blast.ts) | The turn of the vehicle and the camera, the arms of the figure, and the flash with its dust. |

**An arc and no physics.** The place of the landing is known before the throw begins. The flight is a fixed curve from here to there, so it always ends on that place. It rises steeply at both ends and is 30 m high, so it goes over houses and trees.

**Who moves what.** While somebody flies, `play.toss` holds them. [driving.ts](../src/game/driving.ts) and `walk` in [main.ts](../src/main.ts) then take the steps from there, and ask neither the keys nor what is solid. So nothing in the air can stop or hurt the vehicle. When another part puts the vehicle or the player to a new place, the flight ends.

**Only who walks flies as a figure.** `walk` takes the steps of the figure, and it does not run in a vehicle or in a house. A flight that goes on there would never end, and F and the menu would refuse for ever. So `play.toss` keeps the player out of a car ([takeCar.ts](../src/game/takeCar.ts)), off a borrowed bicycle ([borrowBike.ts](../src/game/borrowBike.ts)) and out of a door ([main.ts](../src/main.ts)). If the player sits in a vehicle all the same, `watch` in [toss.ts](../src/border/toss.ts) ends the flight. A new way into a vehicle has to ask `play.toss` too.

**No list of vehicles.** The throw asks a vehicle only for its length, width and height. A new kind needs nothing here.

**Where it lands.** The search goes through the ways of 80 to 120 m, the straight one of 100 m first. A place on a street wins. Another open place needs 14 m of room before or behind it. Up to 16 places are kept. Ten times a second the flight asks whether a car or a person will be on its place, and takes the nearest free one if so. In the last 0.75 s it keeps its place, and people jump aside as before any car.

**After an error** the guard ([B51](#b51-the-game-does-not-crash-req-080)) puts everybody down on their place, takes the line away and starts the part again, twice at most. After that the wall alone stops the player.

**Check it.**

1. Run `npx vitest run tests/unit/border`. All tests pass. One of them walks along the whole edge of the shipped map with each size of vehicle, and finds a place to land everywhere. It fails when a new map has a pond in reach that is not in [keepOff.ts](../src/game/keepOff.ts); add the pond there.
2. Run `npm run build`, then `npx playwright test tests/e2e/border.spec.ts`. The test passes.
3. Drive to the edge of the map. Read `window.__game.edge` for the number of posts and throws.

### B67. The size of the picture follows the load (REQ-073)

On a slow graphics card the picture on the way has fewer pixels, and the browser stretches it over the window ([REQ-073](requirements.md#requirements), [D-057](decisions.md#decisions), [A-380](requirements.md#assumptions-to-confirm)). Text, maps and everything else of the page stay sharp, because only the canvas of the world changes.

| File | Job |
|---|---|
| [pictureSize.ts](../src/look/pictureSize.ts) | The rule: which size, and when. Pure. All its numbers stand at the top. |
| [fitPicture.ts](../src/look/fitPicture.ts) | Tells the rule where the player and the camera are, and whether the moment is a calm one. |
| [governor.ts](../src/npc/governor.ts) | Loads both after the first picture, gives them its readings, and writes the share of the size into `computer.share`. |
| [viewport.ts](../src/viewport.ts), [views/open.ts](../src/views/open.ts) | Multiply the pixel ratio by this share. |

**Three sizes.** 100, 85 and 70 % of the width and the height. That is 100, 72 and 49 % of the pixels.

**What it goes by.** The governor gives the rule one number more than the crowd needs: `pace`, the time of the window divided by the pictures that were really drawn. So a display of 50 Hz and one of 240 Hz lead to the same size, and one of 60 Hz that shows only every twelfth picture counts as 200 ms.

**It acts last.** All of this must hold for three readings of the governor (6 s) in a row:

1. The crowd is on its first level ([how it gets there](#b23-npc-reactions-small-state-machines-req-028-2026-12-16)).
2. A picture takes more than 21 ms on high quality, or more than 42 ms on low. That is 20 and 40 ms, with 5 % for clocks that are not exact. Without them a display of 50 Hz would look like a slow card.
3. The graphics card is the reason. It works for at least 70 % of that time and longer than the processor. Where the browser does not tell the time of the card, it is enough that the processor works for less than 60 % of the time.
4. The player moves, and has done so for a while.

**Each new step is a trial.** The two readings after the change must show pictures in at most 92 % of the time before, or fast enough ones. If not, the card was not the reason: the size goes back. The time before is that of the step before, also when the player has stopped in between and seen the full size. The next trial needs a full minute of slow pictures. After the second failure the step stays closed until the page closes.

**A guess has one trial.** Some browsers do not tell the time of the card and come in a steady rhythm: at most 5 % of the pictures are late. Then the display is slow, or the browser waits for the card before it asks for the next picture. Nobody can tell which, so the smaller size is tried once. If it helps, it stays; if not, it is closed at once for this page. So an idle computer with a slow display sees at most two changes, and then none. The crowd does not go by this guess ([how it decides](#b23-npc-reactions-small-state-machines-req-028-2026-12-16)).

**Back up.** The next larger size comes when the card would need at most 12 ms for it (24 ms on low), worked out from the number of pixels. This is the time for one picture, however many the display shows. If nobody knows the time of the card, one of three things counts: fluid pictures, at most 5 % late ones that are not too slow, or a processor that needs the time itself. For a browser that waits for the card only one thing counts: the time from one picture to the next is short enough for the larger size too. A display of 120 Hz can show that; at 60 Hz the size stays until the player stands still and the full size is no longer too much. The first way up takes 20 s of this, and each further one twice as long, up to 320 s. Until the size is full, no new people and cars come. So the crowd and the size never work against each other.

**Standing still is sharp.** When the player and the camera have not moved for 0.5 s, the picture has its full size, however slow the card is. It gets smaller again after 4 s on the move, and only if the full size was too much in the last reading. After each way back up this wait doubles, up to 32 s. A size that held for a minute sets it back to 4 s. Three readings (6 s) at the full size without too much load say that the load has gone: new people and cars may come again, also while the player stands. In a house the picture is always full.

**When it changes.** A new size makes the canvas empty and costs new buffers. So `main.ts` sets it right before a picture that is certain to come (`full` in the loop), never when the card refuses one. The rule waits while the player is in the air, for 1 s after a crash or an explosion, and beside a picture that took twice as long as usual. A player who has stood still for 2 s waits for nothing: an airplane may stand on a roof for minutes.

**What one change costs.** Measured on 2026-12-29 without a graphics card (SwiftShader, low quality, 960 x 540 pixels, a very busy machine): the command holds the page for 3 to 10 ms, and one picture comes 17 to 33 ms late. The cost on a graphics card is not measured yet.

**The stars** keep their size on the screen at each step. So the weakest ones are 1.5 pixels wide at 70 % in a window of 720 lines or fewer, and not 2.2.

**What never changes its size.** The rule runs only where the governor does. So the scenes of the tests, `?profile` and a browser that a test drives without `?crowd=auto` always have the full size. The same holds after an error in the governor, and with the option **Smooth picture** off ([B38](#b38-options-menu-req-052)).

**Check it.**

1. Run `npx vitest run tests/unit/look/pictureSize.test.ts tests/unit/look/fitPicture.test.ts tests/unit/npc/governor.test.ts`. All tests pass. The first file plays hours on made-up computers: a fast card, a slow card, a slow processor, a load that comes and goes, a hidden page and a lost card. It also plays cards from 5 to 250 ms on displays from 50 to 240 Hz, with and without a known time of the card. Cards of 24 to 40 ms behind a browser that waits for them, and slow displays, play for an hour each.
2. Run `npm run build`, then `npx playwright test tests/e2e/picture_size.spec.ts`. The test passes.
3. In the game, read `window.__game.pictureSize`: the share of now and the last 20 changes, each with its time and reason.

### B68. Vehicles of the menu in the traffic (REQ-103)

**Purpose.** Red cars, buggies, school buses and two larger vans drive among the other cars, and F takes them ([REQ-103](requirements.md#requirements), [A-400](requirements.md#assumptions-to-confirm)).

| File | Job |
|---|---|
| [carShapes.ts](../src/cars/carShapes.ts), [streetVehicles.ts](../src/cars/streetVehicles.ts) | The types after the police car: 9 high-roof van, 10 box van, 11 tiny car, 12 red car, 13 buggy, 14 school bus. Size, mass and axles of the last three come from the numbers of the menu. |
| [longWays.ts](../src/npc/longWays.ts) | On which lanes a long vehicle fits round the bends, and its place on two axles. Pure. |
| [streetModels.ts](../src/car/streetModels.ts), [simplify.ts](../src/cars/simplify.ts) | Make one mesh with few triangles out of the model of the menu. |
| [menuForm.ts](../src/cars/menuForm.ts), [menuMaterial.ts](../src/cars/menuMaterial.ts), [menuCars.ts](../src/cars/menuCars.ts) | The points of such a mesh, its shader code, and the instanced meshes. |
| [menuWrecks.ts](../src/cars/menuWrecks.ts) | How a hit one looks. |
| [menuTraffic.ts](../src/game/menuTraffic.ts) | Brings one type after the other into the traffic after the start. |
| [takenMenu.ts](../src/car/takenMenu.ts) | The second model of a kind, for the player who has taken one. |

**Two lists of types.** `CAR_SHAPES` has the twelve types of the mould ([B54](#b54-bodies-of-the-traffic-cars-req-077)). `ALL_SHAPES` has the three of the menu too. The physics of the traffic, the pile-up, the press grid, the roofs, the shadows and the lamps read `ALL_SHAPES`. The parked cars and the police read `CAR_SHAPES`, so none of the three can stand at a kerb. The larger vans are types of the mould, but they are not in `CAR_MIX`. So they park nowhere either: a parking place has room for 4.94 m by 1.94 m.

**How often.** Of 48 new cars four are red cars, four are buggies, one is a bus, one a high-roof van and one a box van (`LATE_MIX` in [simulation.ts](../src/npc/simulation.ts)). They draw from random numbers of their own. So the other cars are the same, at the same places, as without them. At most two buses are there. A bus or a larger van that has no place waits for the next one.

#### The bus on the lanes

- **Real length.** A vehicle longer than 4.9 m has a `trail`: the lanes on which its rear still is. Both axles follow the lane. Cars behind it keep their distance to its rear, also after it has turned off. It keeps its claim on a junction until its rear is out.
- **Where it fits.** `longWays` looks at each turn in steps of 1 m. The bus takes a turn only when it stays 0.95 m or more from the middle of the lanes of others, and when its ends swing at most 1.25 m over the edge of the carriageway. A lane from which no such way goes on is out, too. So it never stands where it cannot turn. On the shipped map 841 lanes are left; 103 of them are on main streets, 3.2 km of 13.9 km.
- **The larger vans** use the same way. Their numbers stand in `LONG_TYPES` in [simulation.ts](../src/npc/simulation.ts). They drive on side streets too. Both take the lanes on which the box van fits: 4,419 of 6,141 lanes and links, with 9.1 km of the 13.9 km of main streets and 131 km of the 156 km of side streets. In six minutes among 45 cars at (230, −330) they touched no car, and none stood for more than 31 s. In a few streets the middles of the two lanes are less than 2.05 m apart. There a van can graze a car that comes towards it by a few centimetres, as two usual cars do.
- **No queue that lasts.** Measured on 2026-12-29 at two places with 44 or 45 cars for 480 s each. The table has the longest time (s) that any car stood. The numbers of one row differ by chance as much as those of two rows. A bus itself stood for 63 s at most, and no car touched another one.

| Place, seed | Without the three | With red cars and buggies | With buses, too |
|---|---:|---:|---:|
| Wasserburger Landstraße, 1 | 186 | 103 | 57 |
| Wasserburger Landstraße, 2 | 109 | 57 | 65 |
| Wasserburger Landstraße, 3 | 63 | 44 | 138 |
| Wasserburger Landstraße, 4 | 119 | 87 | 73 |
| (620, −76), 1 | 127 | 81 | 62 |
| (620, −76), 2 | 87 | 92 | 59 |
| (620, −76) with people, 11 | 90 | 86 | 85 |
| (620, −76) with people, 3 | 58 | 89 | 115 |

#### How they are drawn

**One mesh from the very model.** The menu's model has up to 60 parts and as many draw calls. `bakeStreetModel` takes all its triangles, joins their corners, and draws edges together until few triangles are left. A point only moves onto a neighbour, so the outline stays. Lamps and number plates count more than other parts, so they go last. The method is the one of Garland and Heckbert; it is in [simplify.ts](../src/cars/simplify.ts), so no library is needed.

| Type | Triangles near | Triangles far | Limit far |
|---|---:|---:|---:|
| Red car | 14,001 | 1,452 | 1,500 |
| Buggy | 14,001 | 1,452 | 1,500 |
| School bus | 14,002 | 1,952 | 2,000 |

The numbers include two triangles for the dark patch under the vehicle.

- **Draw calls.** One for each type and level in view, so two at most for a type, and none without one. A hit one stays in the mesh of its type, so a hit costs no draw call.
- **What a point knows.** `KIND` says what it is made of: paint, glass, lamp, driver and so on. `piece` is the wheel or the bumper it belongs to. The shader turns the wheels, leans the body, lights the lamps and hides what has come off. Light and shadow come from the code of the other cars.
- **Distance.** The far level starts 20 m from the middle of a car, as for the other cars, and 23 m from the middle of the bus, because its ends are 3 m farther out than those of a car.

**After the first picture.** The start does none of this work. The [late queue](#b11a-architecture-c4) starts `openMenuTraffic` as its last part and does not wait for it. Only its shaders count as loading, so the crowd adapts during the rest ([governor.ts](../src/npc/governor.ts)). It works 5 ms in each idle turn, one type after the other: the bus after the red car and the buggy, and the larger vans last. These need no form, only their lanes (0.4 s of processor time). The next turn comes after 50 ms at the latest, also in Safari, which does not tell when it is idle. All forms together take about 1 s of processor time. The longest step of the baking takes 9 ms; to build the red car is one step of 60 to 170 ms, as in the menu. `dress` gives a form to the people layer, then the shaders are built, and then `admit` lets the type come. An error costs only its type. The code of the start is 16.7 kB larger, 1,609,929 bytes when it came ([the size of today](perf.md#v0410-against-v0400)), and that of the later parts 7.6 kB. The two larger vans add 2,848 bytes to the start and 274 to the later parts. No file is loaded. After a restart of the people the new layer gets all forms again ([B51](#b51-the-game-does-not-crash-req-080)).

**What it costs.** Measured on 2026-12-30 with `npm run bench:scenes` on a busy machine without a graphics card, the build before against this one.

- Draw calls are the same within 1 % in all scenes, and so are triangles. The three take the places of other cars.
- The times of the two builds cannot be compared directly, because the load of the machine changed between the runs. The parts of the game that this change does not touch show how large that load was. Divided by it, the processor needs the same time for a picture (median of 21 pairs of scenes: 0.99). The traffic part alone needs 8 % more.
- While the forms are made, in the first seconds, more memory is used and freed. The time on the graphics card is not measured here.

#### Hits

The push, the spin, the flight and the mass are those of all cars ([B31](#b31-thrown-traffic-cars-req-039)): 760 kg for the buggy, 1,200 kg for the red car, 2,600 and 3,200 kg for the larger vans and 9,000 kg for the bus. The larger vans get dents and lose parts as all cars of the mould do. The look of the other three is simpler than that of the other cars ([B55](#b55-cars-that-crumple-and-get-pressed-flat-req-082)):

- The sheet folds and gets dark with the speed of all hits, up to 90 km/h together. There is no dent at the very place of the hit.
- Lamps go dark, from 30 km/h on the glass breaks, wheels come off, and the red car loses its bumpers. Those of the buggy and the bus are a part of the body and stay.
- A tank presses the place where it drives ([press.ts](../src/cars/press.ts)). The shader gets the height that is left at four places from the rear to the front. So half a bus can be flat while its other half stands. The other cars also show how the track lies across them.

#### In the hands of the player

F works as for all cars ([B63](#b63-taking-a-car-of-the-street-req-098)). The driver of a bus gets out at the front door on the right, or on the left beside a wall. That of a larger van gets out at the front door on the left, 1.75 m behind the front. The rest of this part is about the three of the menu; a taken van is a car of the street ([REQ-098](#cars-of-the-street-req-098)).

- **A second model.** The player gets a model of the menu's kind, not that of the menu. Its numbers are those of the menu, plus `taken` with the type. `isMenuSpec` tells it from the other cars of the street. So the dial, the horn, the guests of the bus and the best times of a race are those of the kind.
- **One waits ready.** The model that the form was made from is the first one that F gives. The next one is built in idle turns.
- **Which one is which.** `taken` answers it everywhere: the menu marks no vehicle and gives no decal while the player has a taken one. Choosing the same kind there brings the own one.
- **The end.** When nobody has it any more, `dispose` frees its geometries, its materials and the textures of its damage. The picture of the sky that all paint mirrors stays.

**Check it.**

1. Run `npx vitest run tests/unit/car/takenMenu.test.ts tests/unit/car/streetModels.test.ts tests/unit/cars tests/unit/npc tests/unit/game`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/traffic_vehicles.spec.ts`. The test passes. Its report has pictures of each vehicle before and after F.
3. Open the game with `?teleport`. Run `__game.sendCar(14, __game.player.x, __game.player.z)` in the console of the browser. A school bus drives on the nearest main street. With 9 or 10 it is a larger van.

### B69. The tank garage (REQ-105)

**Purpose.** A garage stands at (-61.7, -350.1), near the course of the city race. **E** at its door, or the button **Garage** on a touch screen, opens it. A tank rolls out, and the player drives it with **F** ([REQ-105](requirements.md#requirements), [design](split-screen-design.md)). The tank of the menu stays, so there can be two. This one is olive, so nobody takes it for the other.

| File | Job |
|---|---|
| [site.ts](../src/city/garage/site.ts) | The place and the sizes: walls, door, the way of the tank, the reach of E. Pure. All numbers of the place stand here. |
| [rollout.ts](../src/city/garage/rollout.ts) | The steps: closed, opening, rolling, out. Pure. |
| [model.ts](../src/city/garage/model.ts) | The picture: the house and its door, two draw calls with one material. |
| [open.ts](../src/city/garage/open.ts) | The garage in the game. It loads after the first picture through [feature.ts](../src/city/garage/feature.ts). |
| [desk.ts](../src/city/garage/desk.ts) | What the start code knows of it: what E does at the door, what the page says, and the place of the lamp. |
| [view.ts](../src/city/garage/view.ts) | The camera behind a tank that stands before the door. Pure. |

**One tank.** `press` is true for one press only, the first of all. It does not matter who presses, or how often in one step. So the garage asks for a place and not for a player: `desk.press(spot)` works for anybody who stands there.

**Solid.** The walls, the closed door and the tank on its way are boxes of `standVehicle` in [breakables.ts](../src/street/breakables.ts), as a left vehicle is. So the vehicles, the walker and the traffic all meet them.

**The tank waits** while a body of `bodiesNow` is on its way or on its place. It brakes within 0.4 m. It rolls on when the way is free.

**No jerk.** The tank is built when the player is within 150 m, one small step for each picture, and its shaders are built beside the game. When somebody presses E before that is done, the door opens and the tank comes a little later.

**A vehicle from outside.** At the end `arrive` in [takeCar.ts](../src/game/takeCar.ts) takes the tank over. It stands there like a left vehicle, but it does not count as one of the two left ones until somebody has driven it.

**The camera before the door.** The camera of a tank stands 12 m behind it, and 16 m in the race. Behind the tank on the forecourt that is on the roof or behind the house. So `beforeGarage` moves the finished view to 0.8 m before the front wall, under the lamp. While the tank drives or turns away, the view goes over to the usual one without a jump. [driving.ts](../src/game/driving.ts) asks only for a tank, also for that of the menu, and the usual camera goes on unseen. So no other vehicle and no other place has another view. A tank that rolls back through the door has the usual view again.

**After an error** the guard ([B51](#b51-the-game-does-not-crash-req-080)) takes the house away and builds it again: closed, or open and empty when the tank is already outside. After the third error the garage is gone, and nothing solid stays.

**The light.** The lamp of the house hangs as high as a street lamp. `lampsOf` in [city/open.ts](../src/city/open.ts) adds it to the street lamps, so it has the same pool, halo and cone at night.

**Check it.**

1. Run `npx vitest run tests/unit/city`. All tests pass. One of them proves on the shipped map that the ground is level and free, and that the tank reaches the street.
2. Run `npm run build`, then `npx playwright test tests/e2e/garage.spec.ts`. The test passes.
3. In the game, press **M**. The sign **T** shows the garage. Read `window.__game.garage` for its state.

### B70. The race for two (REQ-104)

**Purpose.** Two people race through the city at one keyboard, red above and blue below ([REQ-104](requirements.md#requirements), [the wish](split_screen_mode.md), [the design](split-screen-design.md)). [The player's guide](playing.md#race-for-two) has the rules for the players, and [B11a](#b11a-architecture-c4) a diagram of the parts.

**The way to it.** [twoPlayers.ts](../src/modes/twoPlayers.ts) is its only part in the start code. It loads the race when the address has `?race2`, or when the word `trudering-open-world.race2` stands in the session storage. The button in the options leaves that word there and loads the page anew ([goTo.ts](../src/modes/goTo.ts)). The word counts once. With blocked storage the address gets `?race2` instead. "Race again" and "Back to the city" go the same way, so each race has a new city.

| File in `src/modes/cityRace/` | Job |
|---|---|
| [open.ts](../src/modes/cityRace/open.ts) | From the start screen to the results. It gives the race its slots `mode` in the frame, and adds `twoPlayers` to `window.__game` for the tests. |
| [race.ts](../src/modes/cityRace/race.ts), [events.ts](../src/modes/cityRace/events.ts) | The rules, pure: grid, countdown, gates, laps, one clock, pause, giving up, finish. They know places and no vehicles. |
| [crossing.ts](../src/modes/cityRace/crossing.ts) | Whether a way goes between the posts of an arch, from either side, and after which share of the step. |
| [course.ts](../src/modes/cityRace/course.ts) | The course: six arches, three laps, and the places of both cars before the line. |
| [run.ts](../src/modes/cityRace/run.ts) | The race in each step: it holds and frees the players, keeps the start free of traffic, asks the garage, and says what each half shows. |
| [rules.ts](../src/modes/cityRace/rules.ts) | What the race allows ([the interfaces](#the-interfaces-req-104)). |
| [bestTimes.ts](../src/modes/cityRace/bestTimes.ts), [name.ts](../src/modes/cityRace/name.ts), [time.ts](../src/modes/cityRace/time.ts) | The ten best times in the browser, names of up to 12 graphemes, and how a time is written. |
| [roadside.ts](../src/modes/cityRace/roadside.ts) | A free place beside the road for the vehicle of who is done. |
| [view/cast.ts](../src/modes/cityRace/view/cast.ts), [view/scene.ts](../src/modes/cityRace/view/scene.ts) | Both cars, the second player, their police and the contact of two vehicles; the arches and the arrows. |
| [view/arches.ts](../src/modes/cityRace/view/arches.ts), [view/arrow.ts](../src/modes/cityRace/view/arrow.ts) | The arches, wider than their streets (owner, 2026-12-31) and black and white all over (owner, 2026-12-30), and the solid green arrow of each racer. |
| [view/startScreen.ts](../src/modes/cityRace/view/startScreen.ts), [view/resultScreen.ts](../src/modes/cityRace/view/resultScreen.ts), [view/halves.ts](../src/modes/cityRace/view/halves.ts) | The pages: keys and test of the keyboard, results with names, and the display of each half. They get plain values ([contract.ts](../src/modes/cityRace/view/contract.ts)) and know nothing of the game. |

**How it works.**

- **The start.** Either racer holds the key to get in for 1 s, or somebody clicks Start. The countdown begins with the first picture that shows both cars. When a computer draws no picture for 30 steps, the countdown waits, so nobody misses a number.
- **Held cars.** Until START, in a pause and after the finish, `holds` of the [desk](../src/race/desk.ts) keeps the vehicle still. A key that is down at START counts from then on.
- **A free start.** Until START, cars of the traffic go away when they are up to 40 m before the line, 14 m behind it or 7 m beside its middle.
- **A gate counts** for the way of one step. A way of more than 10 m in a step is a jump to another place and crosses nothing. The first gate begins the race and earns no lap. The time of a finish is a share of the step, so the picture rate decides nothing.
- **The room in an arch.** The clear way between the posts is 9.5 m at each arch, on streets of 4.8 m to 6.0 m (owner, 2026-12-31). A car that slides sideways passes beside another one. The posts stand at least 1.5 m outside the carriageway, and a drive over the sidewalk counts. Nothing solid stands between the posts, nor 6 m before and behind them. The chequered line lies on the carriageway only (`road` in [course.ts](../src/modes/cityRace/course.ts)). The banner is as long as the clear way and both posts of 0.5 m together. Keep that an odd number of half metres, now 21: then its fields are square.
- **The pause.** Esc, or a window that loses the focus, sets `game.mode.paused`. Then no step runs, and the pictures go on.
- **Who is done** brakes for 90 steps, then their vehicle stands beside the road, and the police want nothing of them any more.
- **The boost** belongs to the vehicle (`boostInVehicle`): a new one is full, and a left one charges on.
- **The gun of the tank** (REQ-097) fires with the key of the racer who sits in it. The reload of 2 s belongs to the gun, so it goes on without a driver, and a new driver does not make it faster ([scene.ts](../src/throws/scene.ts)). A ball flies through the vehicle of who has fired it and bursts on that of the rival, at no cost of health.
- **The bars of a half** read what the features gave to the player: `gauges.read` ([gauges.ts](../src/ui/gauges.ts)). The bar **Reload** shows only in the tank.
- **The arrow** lies on a layer of its own for each racer ([layers from 5 on](../src/modes/cityRace/view/arrow.ts)), so only their camera sees it, and nothing in the world hides it. It comes with START, so nothing covers the numbers of the countdown.
- **Its body** (owner, 2026-12-31) is a round shaft and a cone with a dark edge: one draw call with 192 triangles, and at night one more for the glow. The light comes over the left shoulder of the racer, not from the sun. The vertex shader works it out from the view, so one side is always brighter, by day and at night. The arrow stays at least 0.8 rad (46°) away from the line of the eye. With less, the cone looks squashed on a way straight ahead or back.
- **The best times** stand under `trudering-open-world.city-race-times` with a version. A list of a newer version stays as it is.
- **Not possible** on a touch device and in a window below 900 × 600 pixels: the start screen says why, and Start is off.

- **Left vehicles.** Once a vehicle that a racer has left stands, it belongs to nobody, and the rival can take it. While it rolls, flies or burns, it stays with its last driver ([takeCar.ts](../src/game/takeCar.ts)).
- **Closing the page** brings the question of the browser, from Start until the results.
- **Touch controls** stay off as soon as a key or the click on Start shows that there is a keyboard (class `keys-only` of the page).
- **With blocked storage** the result says that the browser does not keep the times.

**Check it.**

1. Run `npx vitest run tests/unit/modes tests/unit/race/cityCourse.real.test.ts tests/unit/game/secondPlayer.test.ts`. All tests pass. The second file proves the course on the shipped map.
2. Run `npm run build`, then `npx playwright test tests/e2e/race2.spec.ts`. All tests pass. They play with the real keys.
3. Open the game with `?race2`, hold **F** for a second and drive. Read `window.__game.twoPlayers` for the state of the race.

### B71. Own keys (REQ-106)

**Purpose.** The player chooses the keys, and the browser keeps them ([REQ-106](requirements.md#requirements), [the cases](split-screen-design.md#53-own-keys-req-106)). There are three sets: `alone`, `red` and `blue`.

| File | Job |
|---|---|
| [keys.ts](../src/input/keys.ts) | The names of all key codes that the game uses. |
| [keyTable.ts](../src/input/keyTable.ts) | The actions with their standard keys, which keys may be chosen, which ones are fixed, and which two actions may not have the same key. |
| [keyChange.ts](../src/input/keyChange.ts) | What a new key leads to: done, kept by the browser, fixed, taken (with a swap) or blocked. Pure. |
| [keyStore.ts](../src/input/keyStore.ts) | The keys of now for the whole page, and their place in the storage. |
| [keyNames.ts](../src/input/keyNames.ts) | What stands on a key: from the layout of the keyboard where the browser tells it, else from a table for German and US keyboards. |
| [keysDialog.ts](../src/ui/keysDialog.ts) | The dialog. It loads when the player opens it. |
| [fillKeys.ts](../src/text/fillKeys.ts) | Puts the names of the keys into the texts: `{use}` in a text is the key of this action. |
| [raceKeys.ts](../src/input/raceKeys.ts) | Reads the keys of red and blue in the race, before every other reader of the page. |

- **Places, not letters.** A key is its `KeyboardEvent.code`, so a choice is the same place on every keyboard.
- **Ask, do not keep.** Call `ownKeys()` at the moment you need a key. `onKeys(listener)` tells of each change.
- **The same key twice** is possible for two actions that never work in the same seat, such as the handbrake and flying up. In the race each key has one action of one racer.
- **Ctrl, Alt and the system key in the race.** A key of the race also counts while one of the two holds Ctrl or Alt, and the browser does not get it: Ctrl+S saves no page. AltGr is Ctrl with Alt on Windows, so both have one rule. With the system key (Windows, Command) no key counts before that key is up, and those that are down go up: macOS does not tell when a key goes up in the meantime. Ctrl+W, Ctrl+T and Ctrl+N stay with the browser, because a page does not get them.
- **Storage.** `trudering-open-world.keys` holds `{ version, sets }` with only what differs from the standard. An entry that the game does not know is dropped, and the rest stays. A text of a newer version is left alone. With broken or blocked storage the game starts with the standard keys.
- **To add an action** with a key, add its row to [actionTable.ts](../src/game/actionTable.ts) and its name to `keys.actions` in the four languages. The dialog lists it by itself.

**Check it.**

1. Run `npx vitest run tests/unit/input tests/unit/text/fillKeys.test.ts tests/unit/ui/keysDialog.test.ts`. All tests pass.
2. Run `npm run build`, then `npx playwright test tests/e2e/own_keys.spec.ts`. All tests pass.
