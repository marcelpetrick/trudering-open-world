# Decisions

Owner decisions, with the reason and where each is implemented. Git holds the timestamp.

| ID | Date | Decision | Reason | Affects |
|---|---|---|---|---|
| D-001 | 2026-12-14 | The game client is **TypeScript + Three.js (WebGL2 `WebGLRenderer`), built by Vite**. The data pipeline stays Python 3.14. Rapier is added only if needed. | Smallest engine download, the best glTF, Meshopt and KTX2 tooling, fast on phones, testable with Vitest and Playwright, GPL-compatible licences. Comparison in [tech.md B19](tech.md#b19-runtime-technology-decision-d-001-w-12). | W-12, REQ-001 |
| D-002 | 2026-12-14 | New repository **trudering-open-world** with the full history. | The first name contained the "GTA" trademark ([review](reviews/2026-12-14.md)). | W-11 |
| D-003 | 2026-12-14 | **Motorbike left out for now.** Walking and a simple car come first. | Simplest first setup (V-08). | V-04, REQ-007 |
| D-004 | 2026-12-14 | **Hybrid look:** the real orthophoto on the ground, colour-graded; clean, slightly stylised buildings with roof colours from the orthophoto and procedural facades. | Recognisable, cheap on phones, and hides orthophoto artefacts. Recipe in [tech.md B18](tech.md#b18-performance-devices-and-look-research-2026-12-14). | REQ-001 |
| D-008 | 2026-12-14 | **Touch controls are our own small Pointer Events module** (floating left stick, right-side look drag, mode-specific buttons). nipplejs 1.0.4 (MIT) is the fallback. | Small, dependency-free, pure core that can be unit-tested to 99 %; covers the look area and buttons, which nipplejs does not. Best-practice research 2026-12-14 (layout, safe areas, Pointer Events, iOS quirks). | REQ-015 |
| D-009 | 2026-12-15 | **Buildings use `EXT_meshopt_compression`** (meshoptimizer 1.3.0, MIT), written by the pipeline; Three.js decodes it. | Keeps the world output under 20 MB (D-005). The vertex data was lossless until [D-034](#d-034-smaller-and-checked-world-files) rounded positions and wall coordinates. Comparison in [D-009](#d-009-meshopt-compression-for-the-turnerschule-slice). | REQ-001, REQ-003 |
| D-010 | 2026-12-15 | **Procedural facades with CC0 materials and per-building data.** Walls get procedural plaster, windows and trim from tileable CC0 materials. OSM facade colour, material and storeys are used where a footprint matches. The roof colour is the median DOP40 colour of each roof. Google, Apple and Bing street imagery is **not** used. | Owner wish for house textures that reuse public imagery. LoD2 has no textures, and the big commercial imagery terms forbid derived data. Details and licence notes in [D-010](#d-010-procedural-facades-with-cc0-materials-and-per-building-data) and [research.md §16](research.md#16-facade-imagery-and-data-for-houses-d-010). Refines D-004. | M2b facade attributes, REQ-001, REQ-009 |
| D-011 | 2026-12-15 | **Trees are drawn as one `InstancedMesh` per 200 m cell and tree type**, with three meshes per type that get simpler at 120 m and 400 m. Not one `BatchedMesh`. (Replaced later: levels at 30, 80 and 250 m, then an impostor, see [tech.md B8](tech.md#b8-forests-and-greenery).) | The camera culls and simplifies whole cells, with no work per tree in each frame (12,062 trees). The start view takes 119 draw calls without the shadow passes with 200 m cells, 174 with 120 m cells (limit 150). The wind shader and the shadow material work unchanged. `BatchedMesh` culls and sorts each tree on the CPU in every frame, and without the `WEBGL_multi_draw` extension three.js 0.187 draws each tree in its own call. | REQ-004, [tech.md B18](tech.md#b18-performance-devices-and-look-research-2026-12-14) item 2 |
| D-012 | 2026-12-15 | **Sun shadows use two maps:** a cached map for buildings and trees, redrawn only after 12 m of movement, and a map for the car and the walker, redrawn in every frame. A small shader patch combines them. | Redrawing one map with the whole scene in every driving frame took up to 158 draw calls and 1.85 M triangles (limit 150 and 1.5 M). With two maps, the measured driving frames took up to 131 calls and 1.44 M triangles (1.49 M on the 112 m wall route including start frames), and a frame with a static redraw up to 146 calls (measured in headless Chromium on a few routes only). Baking shadows for the whole 2.2 km slice into one map would give about 0.5 m per pixel at 4096². | REQ-001, [tech.md B18](tech.md#b18-performance-devices-and-look-research-2026-12-14) item 5 |
| D-013 | 2026-12-15 | **The car's top speed is 200 km/h, with 6 gears.** It replaces the 50 km/h limit. | Owner: "We need the car, which can drive faster" and "The car can drive to 200 km/h." Needs the gearbox and spec table of REQ-006 (assumption A-11) and a longer view distance while driving. The speed trap (REQ-022) keeps 50 km/h as its limit. | REQ-006, REQ-022 |
| D-014 | 2026-12-15 | **Traffic and pedestrians are procedural: a lane graph from the OSM roads, the Intelligent Driver Model (IDM) for car following, and the light cycle of REQ-021 for stops.** No traffic library. Cars and pedestrians are instanced meshes. | Owner: random pedestrians and traffic cars, procedural, with lane graph, IDM and traffic lights. IDM is a short published formula (Treiber et al. 2000), so it needs no dependency; the simulation runs in the same pure TypeScript modules as the car physics and is unit-tested with a seed. Alternatives (a traffic engine such as SUMO, or recorded paths) need a server or data we do not have. Owner wish with it: a crash with another car costs the player 5 % and dents the car model (REQ-020; tree crash stays 10 %). | REQ-026, REQ-020, REQ-021, REQ-025 |
| D-015 | 2026-12-15 | **Use Playwright screenshots and Canvas colour probes** for the short browser scenes requested on 2026-12-15. | The pinned runner supplies the visual diff, threshold, failure images and explicit baseline updates. Canvas can check individual features in the same capture without adding a package. See [tech.md B21](tech.md#b21-short-browser-scene-tests) for the comparison and commands. | M10, REQ-001, REQ-005, REQ-006 |
| D-016 | 2026-12-15 | **Teaser clips are rendered frame by frame in headless Chromium and encoded with ffmpeg** (libx264), from the scene-test build. ffmpeg is an external prerequisite of `npm run clip` only. | Owner wish for two 10 s LinkedIn clips. Frame capture gives the same pictures in every run and a smooth 30 fps, also with software WebGL. Playwright's `recordVideo` records in real time as VP8 WebM, so slow frames drop and an extra conversion is needed. A canvas `MediaRecorder` is also real time and WebM only. ffmpeg (LGPL 2.1 or later; GPL with libx264) is the common open-source encoder for H.264 MP4 and is not shipped with the game. Details in [media/README.md](media/README.md). | Teaser clips in `media/` |
| D-017 | 2026-12-15 | **The README history chart is drawn with Matplotlib 3.11.2** by `scripts/history_chart.py`. | Owner: "Do me for the README something like this, same style" (the AlliumAssault history chart) and "Make it fun and poppy." Matplotlib writes a static PNG without a browser; Plotly and Vega-Altair need an extra renderer for PNG. Comparison in [tech.md B22](tech.md#b22-history-chart-matplotlib-2026-12-15). | README "Version and history" |
| D-019 | 2026-12-15 | **The world data may be up to 50 MB** (was 20 MB, D-005). `WORLD_MAX_BYTES` in `pipeline/__main__.py` enforces it; `tests/pipeline/test_ground_tiles.py` checks it. | Owner: "raise the 20 MB limit, this is 2026". GitHub Pages allows a 1 GB site, 100 GB bandwidth per month (soft) and files under 100 MB ([Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), checked 2026-12-15). 50 MB gives room for roads and street life; 100 GB per month still covers about 2,000 first visits, and the browser cache serves repeat visits. | REQ-001, D-005 |
| D-020 | 2026-12-15 | **Traffic follows German street rules where REQ-026 guessed:** right before left, and the higher road class first, before first come first served (a car claims a junction at the last point where it can still stop, so two cars never share it); 30 km/h on residential and unclassified streets (most of Trudering is a 30 zone); crossings at every junction arm with sidewalks, not only mapped ones; pedestrians watch 18 m and give up waiting after 8 s; a pedestrian in the way of the player's car is pushed aside, never hurt; the IDM keeps its clamps (no negative speed, at most 8 m/s² braking); NPC dents use radius 0.6 m and at most 0.3 m (the player's car: 0.45 m and 0.15 m). | REQ-026 marked these values as assumptions (A-17 to A-23) to be confirmed; the owner said "get it done, decide yourself" and "we want to have fun and people". The review in a fresh context listed the differences; the junction overlap and the spawn in view were fixed in code instead. The owner can change any value on Pages. | REQ-026, REQ-020, A-17 to A-23 |
| D-021 | 2026-12-16 | **Use terrain tile bounds for view culling and remove temporary arrays from road contact lookups.** | The start view submitted 780,000 terrain triangles in 39 calls. The road surface lookup was the largest sampled JavaScript function at the start. See the [M11 profile and capture pairs](perf.md). | M11, REQ-001, REQ-017 |
| D-022 | 2026-12-16 | **Streets and junctions take their area from ALKIS Tatsächliche Nutzung; markings follow German rules.** The road parcels (Straßenverkehr, Weg, Platz) give the exact street area and the junction corners. The kerb is cut at a typical sidewalk width inside the parcel. Markings are generated by the German marking rules (RMS): broken centre line on two-lane roads, solid before junctions, stop lines at traffic lights, zebra crossings at OSM crossing nodes. The asphalt gets wear, patches and darker tyre tracks. | Owner: "we really need streets from the Landesvermessungsamt data, which look like streets, not just some grey thing; and crossings shall be good as well", "paint the middle lane, like usual in Germany". OSM centre lines with estimated widths make even grey bands and rough junctions. ALKIS is open data (CC BY 4.0, [research.md](research.md)). Tracing the kerb from the orthophoto was offered and not chosen (more work, trees hide the edge). | REQ-017, REQ-021, REQ-032 |
| D-023 | 2026-12-15 | **Look with a quality setting.** High uses three.js `Sky`, PMREM sky light, horizon fog and detailed ground. Low uses a flat sky, hemisphere light and simpler ground. Both use D-012 shadows, baked building occlusion and native multisampling. | The owner requested textures and shaders within the start-view budget of 150 draw calls and 1.5 M triangles. See [D-023](#d-023-look-quality-setting-sky-light-and-post-processing) and [tech.md B25](tech.md#b25-look-world-format-2-client-sky-light-and-post-processing-d-023). | REQ-001, REQ-009, D-010 |
| D-024 | 2026-12-17 | **Walls: CC0 materials and real colours, no photo textures. Roofs: overhang and thickness, real colour from the aerial photos, chimneys and ridge caps, dormers and roof windows.** | There is no open photo-textured 3D model of Munich, and street photos are patchy, blocked by trees and cars, and share-alike. CC0 materials (ambientCG, Poly Haven) and colours from OSM tags and DOP40 work for all 7,343 houses. LoD2 gives the roof shapes but smooths away dormers and chimneys, so those are placed by rules. Asked: "Are there open data sources for photos or textures, so the stuff looks like the real buildings? And the roofs shall be more modelled." | REQ-033, REQ-034 |
| D-025 | 2026-12-17 | **Quality first: realistic, impressive graphics now; reduce for performance later.** For REQ-033 to REQ-036 the frame budget (≤ 150 draw calls, ≤ 1.5 M triangles) is measured and reported, but it is not a reason to lower the look. If a feature goes over, its CI limit is raised to the measured value plus 10 %, and the numbers go to [perf.md](perf.md) for a later performance round. | Owner: "Let's get this done in realistic style. If too performance heavy, we reduce later. For now, let's go for impressive graphic stuff." | REQ-033 to REQ-036, M11 |
| D-026 | 2026-12-17 | **CI runs the full pipeline in parallel jobs, ten since 2026-12-26 and twelve since 2026-12-27 (D-039).** `localPipeline.sh` takes `PIPELINE_PART` (`all` by default, `checks`, `e2e`, `drive`, `touch`, `scenes`) and `PW_SHARD` (Playwright `--shard`). Locally the default still runs everything. The ten jobs are `checks`, three shards of `e2e` and two shards each of `drive`, `touch` and `scenes`. `drive` is new: the full-game tests about vehicles and the police, as the project `chromium-drive`. The driving scenes run after the touch devices in the `touch` jobs. Scenes with a reference picture still run one at a time and in CI never beside another test. Each part has its own shares in `localPipeline.sh` ([how to renew them](testing.md#share-the-tests-between-the-ci-jobs)). Tests that read only the page or the sound leave out the 3D picture. The history of the jobs before: A newer push to a branch cancels its older running CI. Since 0.15.2 the full-game tests from `n` to `z` run as the project `chromium-late` after the scene tests, so each shard gets a similar share of the long tests. Since 0.17.2 a fifth job, `PIPELINE_PART=touch`, runs the touch devices. Since 2026-12-23 a sixth job, `PIPELINE_PART=scenes`, runs the scene tests with a reference picture, the other scenes with a fixed view and the production check. The three shards run every full-game test. The driving and movement scenes (`scenes-motion`) run in the `touch` job since 0.29.15; before, they ran one at a time at the end of the third shard, which took 39 of its 40 minutes on a slow runner (run 51910279395), while the `touch` job took 15. `chromium-late` is gone. Since 0.23.15 the shards get shares by time instead of equal numbers of tests, measured on 2026-12-24 and set again twice on 2026-12-25, for the tests of REQ-080 and from the times of run 51739592550, and on 2026-12-26 from those of run 51910279395 (the numbers are in `localPipeline.sh`). The names of the `checks` job and the three `e2e` jobs stay, because they are required checks on `main`. `drive`, `touch` and `scenes` are not required yet: an open question for the owner, because a red test in them (vehicles, police, touch, movement or a picture) does not block a merge on its own. The full-game tests in `drive` were in the required `e2e` jobs until 2026-12-26. [journeys.spec.ts](../tests/e2e/journeys.spec.ts), which drives, crashes, repairs and gets arrested, stays in `e2e`. **Since 2026-12-24 a release runs the same jobs** in [release.yml](../.github/workflows/release.yml) instead of the whole script in one job, and builds its files beside them in a job of its own. No job of a release uses a cache, and a tag no longer starts CI. The browser tests stop themselves after 40 minutes with a report; the job around them has 45 minutes. The limit was 30 minutes before: on 2026-12-24 one shard took 20 minutes on one runner and more than 30 on another (run 51658476673), without a failed test. In the `checks` job Vitest, `node --test` and pytest run at the same time. | One CI run took 21 to 30 minutes, 25 of them for the 90 browser tests on one worker, and 4 of 8 runs on 2026-12-17 were cancelled at the 30-minute limit, so the badge showed a failure. Splitting keeps every test in CI and the same script in both places. Owner: "We want automated testing on GitHub, but also that it passes there within the given time limits. Be creative." In run 50834395963 shard 1 held 26 of the 30 minutes of full-game tests and once hit the limit; after the split, the three shards of run 50913354518 took 12, 15 and 16 minutes. In run 51076849663 the tests of the missions took shard 1 over the limit; the touch devices are about 20 of 96 minutes of browser tests. On 2026-12-22 the longest job took 27 of its 30 minutes. In run 51326107790 the five jobs took 4, 11, 15, 19 and 21 minutes. From the time of each test in that run the new jobs are expected to take 4 (checks), 15, 14 and 12 (shards), 11 (touch) and 14 minutes (scenes). Scenes run one at a time, so all of them in one job would take 22 minutes. A scene with a reference picture never runs beside a full-game test, because a busy second worker can delay the picture. [test_playwright_port.py](../tests/tools/test_playwright_port.py) checks that each browser test runs in exactly one job. A release in one job took 72 minutes for v0.25.0 and 75 for v0.24.0. With six jobs it is expected to take as long as the longest job and about 2 minutes more. The job limit went from 30 to 35 minutes because two green jobs needed 29.1 and 29.9 minutes on 2026-12-24 (runs 51652282530 and 51646082603), and a job that reaches its own limit counts as cancelled and uploads no report. The release has a copy of the job instead of a call of `ci.yml`: zizmor 1.33.1 accepts only `uses: $/...` for such a call and actionlint 1.7.12 only `uses: ./...`. The call would also have to grant write access, which only the badges job of that file needs. [test_workflows.py](../tests/tools/test_workflows.py) fails when the two copies differ. In run 51646081293 Vitest took 223 s with 2.4 of 4 cores busy, and pytest 160 s after it. Owner, 2026-12-26: "check how to get the pipelines faster done". In the green run 51919500957 the six jobs took 10.8 (`checks`), 21.3, 17.9 and 21.6 (`e2e`), 22.4 (`touch`) and 19.8 minutes (`scenes`), about 0.9 of them for the setup. The ten jobs took 7 to 14 minutes each in run 51956669641, and the whole run 14.2 minutes; the run before it with six jobs took 27.9. A slow runner needs 1.4 times as long. Ten and not eleven: GitHub gives this account 20 jobs at a time, so a run of a branch and one of `main` fit side by side. A push of `main` with its tag starts 21 jobs, so one of them may wait. | REQ-012, [ci.yml](../.github/workflows/ci.yml) |
| D-027 | 2026-12-21 | **Best-practice linters and audits run in `localPipeline.sh`:** type-aware ESLint (strict and stylistic type-checked), Ruff with a broad rule set, mypy `--strict`, ShellCheck with every optional check, shfmt, typos, zizmor, pip-audit and npm audit. Each one fails the run on any finding. | Owner: "add best practice linters for the chosen toolchain, part of the local and GitHub Actions pipeline". CI calls the same script, so every tool runs locally and on GitHub. Settings and narrow exceptions in [D-027](#d-027-best-practice-linters-and-audits), tools and licences in [tech.md B32](tech.md#b32-linters-and-audits-req-046-d-027). | REQ-046, REQ-012 |
| D-028 | 2026-12-24 | **Three world files are packed with gzip:** `terrain.bin.gz`, `buildings.glb.gz` and `roads.bin.gz`. The game unpacks them with `DecompressionStream`. Since [D-034](#d-034-smaller-and-checked-world-files) `collision.bin.gz` too. | The third circle (REQ-069) would bring the world data over the 50 MB of D-019. Packing keeps every detail, needs no new library and makes the first load shorter on a slow line. GitHub Pages does not pack these file types itself. Alternatives: raise D-019, or load the third circle later. Every browser that runs the game has `DecompressionStream`: Chrome 80, Safari 16.4, Firefox 113. | REQ-069, REQ-001, D-019 |
| D-029 | 2026-12-24 | **The size limit of the JavaScript has two parts.** The code that loads at the start may grow by 10 % over the baseline, as before. Each part that loads later may have at most 200,000 bytes. The baseline of the start code is raised to today's size. | Owner, on the question of a separate limit for later parts: "yes, raise the limit, still reasonable and good". A part that loads later, such as the rooms of REQ-065, does not make the first load longer. Alternatives: one limit for all code, which stops new features although the start stays fast. | [perf.md](perf.md#check-a-performance-budget), REQ-073 |
| D-030 | 2026-12-24 | **No mutation tests; the game comes first** (owner: "no mutation tests, lets focus on the game first! write this into a rule"). Nobody runs them, not by hand and not in the pipeline or CI, and a missing mutation score does not hold up a release. The 99 % gates for lines and branches stay. The StrykerJS setup stays in the repository, unused, until the owner lifts the rule. | A run over all of `src/` takes at least 4 hours, and that time goes into the game. | [AGENTS.md](../AGENTS.md), [MD-007](maintenance-deferrals.md), [testing.md](testing.md) |
| D-031 | 2026-12-25 | **Up to two pictures are on their way to the screen.** The game starts the next picture while the graphics card still draws the last one, but only while pictures arrive within 70 ms. A slower computer draws one after the other, as before. The owner asked for more pictures per second with the same quality; the coordinator chose this way, and the owner can take it back. | Waiting for the card halves the rate when a picture needs a little more than 16.7 ms. With this and with less to draw, all 11 scenes went from 30 to 60 pictures per second ([table](perf.md#why-30-pictures-per-second-and-60-now)). The price can be one picture of delay between a key and what it does. That delay is not measured. | [framesInFlight.ts](../src/look/framesInFlight.ts), REQ-073 |
| D-032 | 2026-12-25 | **One tool writes the SBOM in SPDX 2.3 and CycloneDX 1.7 from one list, and cyclonedx-python-lib with jsonschema checks the CycloneDX file.** `@cyclonedx/cyclonedx-npm` is removed. | The two files came from two npm tools that know only npm packages, so data, textures and sounds were missing, and the CycloneDX file was not checked. The library was already pinned for pip-audit and has the official schema, so the check needs no network. Comparison and licences in [B52](tech.md#b52-the-software-bill-of-materials-req-060). | REQ-060, [tools/sbom.py](../tools/sbom.py) |
| D-033 | 2026-12-25 | **All traffic and parked cars share one mesh layout; a shader (GLSL) gives each its form.** Every type has the same triangles at one level of detail, and the points of all types are in one texture. Door gaps, plates and lamps are drawn in the shader. | The draw calls stay the same, however many types there are. A shader is the only place where the points can be chosen for each car. Alternatives: one mesh for each type, which takes up to 8 times the draw calls (the start view has room for 2); model files, which cost download time and have licences. No new library. | [tech.md](tech.md#b54-bodies-of-the-traffic-cars-req-077), REQ-077 |
| D-034 | 2026-12-25 | **The world files are smaller, and the game checks their size.** Positions of the houses are rounded to 2 mm and wall coordinates to 8 mm. Terrain and roads are stored as differences. The manifest lists the size and the SHA-256 of each file, and the address of a file carries the start of its hash. The game does not work out the hash. | 7.9 MB (17 %) less to download with the same pictures. A browser never mixes the files of two releases. Comparison in [D-034](#d-034-smaller-and-checked-world-files). | REQ-073, REQ-080, REQ-001 |
| D-035 | 2026-12-26 | **The light of a summer day:** the sun in the south-west, two cached shadow maps on high, a tone curve of our own in place of AgX, haze that gets thinner with the height of the camera, and dark contact with the ground. | Owner: "make the game as pretty as possible". The pictures were milky, the shadows blue and soft, and everything floated. See [D-035](#d-035-the-light-of-a-summer-day). | REQ-079, REQ-023, D-012, D-023 |
| D-036 | 2026-12-27 | **The texts in four languages are typed modules of our own, without a library.** English is the reference; a missing key in another language stops the type check. The languages other than English load when they are chosen. | The start code stays small, there is no new dependency, and a forgotten text shows before a release. | [REQ-084](requirements.md#requirements), [CR-06](change-requests-2026-12-26.md) |
| D-037 | 2026-12-27 | **One table holds every action:** its key, its touch button, its line in the help and in the README. New keys: B honks, T drops or fires, X chooses water or paint, Shift boosts, a tap of S calls. | Seven requests bring keys or buttons. With one table no key is used twice, and the help cannot forget one. | REQ-048, REQ-071, REQ-085, REQ-086, REQ-096, REQ-097 |
| D-038 | 2026-12-27 | **The number of people and cars follows the measured time and never falls below today's numbers.** The baseline comes first, on the finished light and display. Tests run at the lowest level. | Owner: "Establish how much simulation and rendering time is available before raising either population." A fixed higher number would be too much for a phone and too little for a fast computer. | [REQ-091](requirements.md#requirements), REQ-026, REQ-073 |
| D-039 | 2026-12-27 | **CI has two more browser jobs, `drive` 3/4 and 4/4, so twelve in all,** before wave 2 of the [change requests](plan.md#change-requests-of-2026-12-26). [ci.yml](../.github/workflows/ci.yml) and [release.yml](../.github/workflows/release.yml) changed together. The tests of the errands, the repair and the speedometer went from `e2e` to `drive`. New tests of vehicles and the police go to `drive`, and one page load serves several checks. | The new features need many browser tests, and a job must stay within its time ([D-026](#decisions)): `e2e 2/3` took 16 minutes on 2026-12-27. The plan was `e2e` 4/4 and `drive` 3/3. But the names of the three `e2e` jobs are required checks on `main`, so they stay. D-026 chose ten jobs because of the limit of 20 jobs at a time. With twelve, some jobs of a second run wait. | REQ-012, D-026 |
| D-040 | 2026-12-27 | **The limits for start code, draw calls and triangles go up after each wave of the change requests, to the measured value and 10 %.** Each rise is one commit with the numbers in [perf.md](perf.md). | Owner: "maybe we raise the limit". The features add drawn things and code on purpose. The time per picture is not a part of this: it keeps its budget (REQ-091). | D-025, D-029, REQ-073 |
| D-041 | 2026-12-27 | **The marks of paint and water are one mesh with a shader (GLSL) of our own.** No new library. | One draw call for up to 64 marks, and a mark ends at the edge of what was hit. The decals of three.js need a new geometry for each hit. The splat is drawn in the shader, so no picture is downloaded. GLSL is the only language for this on the graphics card. | REQ-096, REQ-097, [tech.md B59](tech.md#b59-balloons-and-marks-of-paint-req-096-and-req-097) |
| D-042 | 2026-12-27 | **The buffers of the people have one fixed size** (`PERSON_PLACES`: 698 at first, 848 today), not the size of the crowd. | The crowd can grow while the game runs, without new buffers. Free places cost no time per picture. The price is about 150 KB of memory (180 KB with 848 places), uploaded once (calculated). | REQ-026, REQ-091, [places.ts](../src/npc/places.ts) |
| D-043 | 2026-12-27 | **The angles of the fawns and wolves are worked out on the processor, not in the shader.** One mesh holds both animals. | There are at most 26 animals, so it costs little, and unit tests can check the angles. | REQ-092, [tech.md B58](tech.md#b58-the-animals-of-the-woods-req-092) |
| D-044 | 2026-12-27 | **The grey cat uses the model of the other cats,** with bones for head and ears. Its seat on the rack is a module of its own. | It can load with the bicycle. No new dependency. | REQ-093, [rider.ts](../src/cats/rider.ts) |
| D-045 | 2026-12-27 | **A feature gets the whole game as one object with flat names, `Game`,** and has one line in the list `FEATURES`. | A feature no longer edits `main.ts`, so several can be built side by side. The price is about 7 kB of start code. | REQ-045, [features.ts](../src/game/features.ts), [tech.md B11a](tech.md#b11a-architecture-c4) |
| D-046 | 2026-12-27 | **Dogs follow the trail of their walker and are no walkers of their own.** The walker takes no path that a fence crosses, and flees also when only the dog is in danger. | One search for a path serves both, and no dog runs through a fence. | REQ-087, [dogs.ts](../src/npc/street/dogs.ts), [tech.md B23](tech.md#dogs-on-a-leash-req-087) |
| D-047 | 2026-12-27 | **After the landing the canopy falls beside the figure,** not behind it. | The camera is behind the figure, so a canopy there would cover the view. | REQ-071, [landingPose.ts](../src/plane/landingPose.ts), [tech.md B47](tech.md#b47-leaving-the-airplane-and-calling-the-car-req-071) |
| D-048 | 2026-12-27 | **At most 8 thrown cars lie or slide at once** (`MAX_WRECKS`), not 10 as planned. | Ten would break the limit of 8 own shapes for hit cars (REQ-082) and cost two more draw calls. Six were too few for a pile-up in which no wreck in view may disappear. | REQ-039, REQ-082, REQ-088, [pileup.ts](../src/cars/pileup.ts), [numbers](perf.md#more-wrecks-at-once-req-088) |
| D-049 | 2026-12-28 | **Tests by risk for each task; the full suite in CI, once for each group of tasks and for each release.** It replaces the rule to run all unit tests before each push. | The owner asked for faster merges. A full local run takes many minutes beside the other work, and slow tests then reach their time limit without a defect. A break in another part shows later, in CI; `main` still moves only when CI is green. | [AGENTS.md](../AGENTS.md#working-style-owner-2026-12-24) |
| D-050 | 2026-12-28 | **Whole fences stop everybody on foot.** Open gates and torn openings let them through; the pogo stick jumps over. Hedges stay passable on foot. | The owner answered "yes, stop people". The question named only fences. It replaces the part of A-4 and A-7 that let walkers pass. | REQ-018, [plan.md](plan.md#change-requests-of-2026-12-26) |
| D-051 | 2026-12-28 | **The bicycle has the boost too.** It stops at fences. Since 2026-12-31 it goes through hedges (owner: "bushes and fences are less obstacles"). | The owner: "make the bike have boost as well". | REQ-085, REQ-093 |
| D-052 | 2026-12-28 | **The project cross-checks the Croatian, Chinese and Polish texts itself; no native reader does.** | The owner: "no proof reading by person. Just cross check yourself." | REQ-084, REQ-088 |
| D-053 | 2026-12-29 | **The paint shop paints the taken car and the player's own car together.** | The owner was asked whether painting a taken car shall also change the own car, and said yes. The game does it since v0.38.0. | REQ-050, REQ-098, [paint.ts](../src/missions/paint.ts) |
| D-054 | 2026-12-29 | **The prettier light may cost up to 1.5 ms for each picture on high quality.** Low quality and phones stay as they are. | The owner said yes. Before, all that the light added had to be saved elsewhere ([D-035](#d-035-the-light-of-a-summer-day)). | REQ-079, REQ-073 |
| D-055 | 2026-12-29 | **Five kinds of recorded engine and one electric motor made in code.** Seven CC0 recordings are used, four others are left out. The red car plays its engine at the engine speed of the game; the others are fitted to the range of their recording. | The owner wants a fitting sound for all cars. Each choice follows from measurements ([table](assets.md#which-engine-recordings-were-taken)). The recording of an electric car has too little motor in it. Only the engine that the player drives is loaded, so the start stays as fast. | REQ-042, [engineKinds.ts](../src/audio/engineKinds.ts), [tech.md B20](tech.md#b20-sound-procedural-web-audio-2026-12-15) |
| D-056 | 2026-12-29 | **Piper 1.9.3 (GPL-3.0-or-later) with the voice `de_DE-thorsten-medium` (recordings CC0) speaks the line of the driver who smokes,** not eSpeak NG. Piper and the voice stay out of the repository and the pipeline. | The owner wants an old German man. eSpeak NG builds the voice from formulas and sounds like a machine; Piper learned from a German speaker. The game ships only the finished file, as before. | REQ-088, [make_voice_line.py](../tools/make_voice_line.py), [how to make it](assets.md#sounds) |
| D-057 | 2026-12-29 | **On a slow graphics card the picture on the move gets smaller, in three fixed steps and with long waits.** It acts after the crowd has gone down to its first level, and the governor of the crowd gives the readings. A player who stands still always sees the full size. | Step 27 of the plan: "only when all else is not enough, with a switch in the options". A size that follows each picture would swing and cost new buffers all the time. A second watcher with its own clock is not possible: WebGL allows only one running time query. Drawing into a smaller buffer beside the canvas would cost one more pass in every picture. Sharpening the stretched picture (such as FSR 1) needs that pass too. No new dependency. | REQ-073, D-025, D-038, [pictureSize.ts](../src/look/pictureSize.ts), [tech.md B67](tech.md#b67-the-size-of-the-picture-follows-the-load-req-073) |
| D-058 | 2026-12-29 | **The game is rebuilt for a list of players, and one player is a list with one entry.** Five layers: input, players, city, views and modes. | The owner: "do a huge and big redesign, and then we have to adapt all implementations". Two other ways, a whole game for each player and a switched "current player", spread special cases over many files. The comparison is in [the design](split-screen-design.md#31-three-ways-and-the-choice). | REQ-104, REQ-045, [split-screen-design.md](split-screen-design.md) |

## D-003: Motorbike left out for now

REQ-007 stays in the list with priority C (deferred). It comes back only when the owner asks for it.

## D-009: Meshopt compression for the Turnerschule slice

On 2026-12-15, the owner requested that the full world stay below 20 MB in git
([D-005](plan.md#decisions-made-in-this-plan)). Use
[`EXT_meshopt_compression`](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Vendor/EXT_meshopt_compression)
with [meshoptimizer 1.3.0](https://www.npmjs.com/package/meshoptimizer/v/1.3.0)
(MIT, released 2026-09-25). The Python 3.14 build calls the pinned Node encoder.
Until 0.28 all vertex attributes were lossless; [D-034](#d-034-smaller-and-checked-world-files) rounds positions
and wall coordinates. Encode the other attributes losslessly to retain building seeds,
storey counts and colours. Use the triangle index codec to preserve
face winding with fewer bytes. Keep the 0.4 m/px ground tiles at WebP quality 78
and use a 1024 px overview for users waiting on the detail tiles.
Since [D-023](#d-023-look-quality-setting-sky-light-and-post-processing) the overview is
4096 px again, as in format 1. [D-019](#decisions) allows 50 MB, and the look never
lowers the far ground below its earlier sharpness.
Three.js supplies the decoder for Vite to bundle. The build fixture decodes the
output using that decoder. Build the real slice twice and check the file hashes
and total bytes before handing it to the client. The build rejects output at
or above 20,000,000 bytes (50,000,000 since [D-019](#decisions)) before it writes the files.

The encoder script `pipeline/meshopt.mjs` has its own 100 % line and branch coverage gate (REQ-045; it was 99 %)
(D-007). `localPipeline.sh` runs `tests/pipeline/*.test.mjs` with the built-in
Node.js test runner and its coverage options (`--experimental-test-coverage`,
`--test-coverage-lines=99`; today 100, and 100 for branches), so no new package is needed. The test imports
`compressGlb` to measure it and also runs the command line once, as the build
does. Vitest is not used for it: its coverage covers `src/`, and a script run
as a separate process is not measured.

- [KHR_mesh_quantization](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_mesh_quantization)
  replaces floats with smaller integers for supported attributes. Three.js reads
  it without an extra decoder. It reduces precision and leaves some attributes,
  such as the exact 24-bit seed, to a separate encoding decision.
- [gltfpack 1.3.0](https://www.npmjs.com/package/gltfpack/v/1.3.0) (MIT,
  2026-09-25) also emits Meshopt. Use the same release's buffer encoder directly
  to retain primitive layout and every custom attribute byte.
- [Draco 1.5.9](https://www.npmjs.com/package/draco3d/v/1.5.9) (Apache-2.0,
  2026-10-16) integrates through Three.js's DRACOLoader. It adds a separately
  configured decoder and calls for attribute quantization settings.
- HTTP gzip on Pages can reduce transfer size. The byte count of the files
  checked into git stays the same.

## D-010: Procedural facades with CC0 materials and per-building data

Decided on 2026-12-15 after the owner asked for house textures, reuse of public imagery and Creative Commons material. It refines the "procedural facades" part of D-004.

The owner asked on 2026-12-15 to research this first and then implement it. The decision follows that research.

**What is used:**

1. **Shape and height:** LDBV LoD2. It has no facade textures ([research.md §16.4](research.md#164-official-geodata-for-facades)).
2. **Walls:** procedural plaster, windows and trim with deterministic variation, built from tileable **CC0** materials (for example [Poly Haven](https://polyhaven.com/license)).
3. **Per-building attributes:** OSM `building:colour`, `building:material`, `building:levels`, `roof:material` and `roof:shape`, where the OSM footprint matches the LoD2 building reliably ([research.md §16.5](research.md#165-osm-appearance-tags-in-the-slice)).
4. **Roof colour:** the median DOP40 orthophoto colour inside each roof polygon, away from the edges. Fall back to OSM `roof:colour`, then to the procedural palette.
5. **Open photos:** only as an exception for a landmark, as a flat colour or a storey count. Record the photo, the author and the licence with each value.

**What is not used:**

- Google Street View, Apple Look Around and Bing Streetside. Their terms forbid copying and deriving data from the imagery ([research.md §16.1](research.md#161-commercial-street-imagery-not-allowed)).

**Not planned (not part of the owner decision):** the LDBV DOM-Mesh and the city's oblique photos as textures. Reasons: smeared facades, very large files, and an open licence for the city data is not verified ([research.md §16.4](research.md#164-official-geodata-for-facades)).

**Licence notes:**

| Input | Licence | What to do |
|---|---|---|
| CC0 materials | CC0 1.0 | No duty. Still list them on the sources page (REQ-009). |
| OSM attributes | ODbL 1.0 | Credit "© OpenStreetMap contributors". Publish the derived data under ODbL with a link to it. |
| DOP40 roof colour, LoD2 | CC BY 4.0 | Credit "Datenquelle: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, verändert". |
| Open photo exceptions (Mapillary, Panoramax, KartaView, Commons) | per photo, often CC BY-SA 4.0 | Ship a photo texture under its own licence with source, author and changes. CC BY-SA 4.0 adaptations may go one way to GPLv3. Prefer recording a fact (colour, storeys) over shipping pixels. |

**You can see that it is applied when** the facade build uses only CC0 materials, OSM and LDBV inputs, plus recorded open-photo exceptions, and the sources page lists each of them.

## D-021: Cull terrain tiles and tighten road contact queries

The start view submitted 780,000 terrain triangles in 39 calls out of 1,441,287 triangles and 126
calls with the static shadow map cached. Use each tile's terrain-local bounding box to reject tiles
outside the view. Terrain receives shadows. The existing two shadow passes retain their casters.

The road surface lookup accounted for 115.8 ms of sampled self time over the start window and
106.6 ms during the drive. Read the stored triangle coordinates directly in the lookup and reuse
the barycentric differences. Preserve triangle order, the edge tolerance and the highest-surface
rule used for height and traction.

Defer streaming. It changes how the world loads and stays resident. The current measurements
point to submitted terrain and repeated contact math. Defer far-road baking and mesh
simplification until they can preserve the street appearance and pass the road contact fixtures.
Existing road batches already combine the nearby geometry by material.

Run the [M11 profile and screenshot comparison](perf.md) to verify the change. Run the
[existing frame budget checks](../tests/e2e/smoke.spec.ts) for the start and drive with shadow
refreshes.

## D-023: Look quality setting, sky light and post-processing

Decided on 2026-12-15 after the owner said "the result is quite ugly. make it pretty with textures and shaders, and stuff".

The client uses the pinned Three.js 0.188.0 package (MIT). The sky is a copy of the one of 0.187.0 ([skyDome.ts](../src/look/vendor/skyDome.ts)), and the mirrored sky light of 0.188.0 is left out ([MD-008](maintenance-deferrals.md)), so the picture stays the same. `Sky` puts its sun in the direction of the D-012 shadow light. `PMREMGenerator` bakes the cloudless sky once for reflections and fill light. The visible horizon and fog share a colour sampled from the sky, with the brightest channel capped to prevent distant surfaces from clipping. Both quality settings draw with WebGL multisampling and sRGB output. The tone curve was AgX until [D-035](#d-035-the-light-of-a-summer-day).

| Rendering option | Result |
|---|---|
| Building occlusion in vertex colours and native multisampling | Selected. They use the existing geometry and render target. |
| Three.js `GTAOPass` at half resolution with scene depth, denoise and an output pass | The trial added three draws and brought the median frame interval to 33 ms at 1080p on Intel Iris Xe, versus about 17 ms before. |
| Three.js `SMAAPass` and `UnrealBloomPass` | Deferred. Both add full-screen passes. Their frame times were not measured. |

Set `?quality=low` or `?quality=high` in the address to store a preference. Desktop with a mouse or trackpad defaults to high. Touch-only devices and software renderers default to low. The sky environment requires float render targets, so hardware without `EXT_color_buffer_float` uses low. See [settings.ts](../src/look/settings.ts) and [install.ts](../src/look/install.ts).

Open the page with `?quality=high`. Check for the sky, windows, and textured ground. Run [look.spec.ts](../tests/e2e/look.spec.ts) to check startup, streaming, the graphics budget and the low-quality fallback.

## D-027: Best-practice linters and audits

Decided on 2026-12-21 for [REQ-046](requirements.md#requirements). Each tool runs as one parallel lint job in [localPipeline.sh](../localPipeline.sh). A finding stops the run.

**Settings that differ from the tool defaults, with the reason:**

| Tool | Setting | Reason |
|---|---|---|
| ESLint | `non-nullable-type-assertion-style` off | It rewrites `x as T` into `x!`, which `no-non-null-assertion` from the strict set forbids. The two rules conflict. |
| ESLint | `restrict-template-expressions` allows numbers | A number prints the same in a template as with `String()`. Other types still need a conversion. |
| ESLint | `no-confusing-void-expression` ignores arrow shorthand | `(x) => list.push(x)` is a common callback form. Blocks and returns stay checked. |
| Ruff | `PLR2004` (magic values) off | The geometry and data rules compare against documented domain numbers in place. A name for each would add churn, not clarity. |
| Ruff | `S603`, `S607` off | Every subprocess call passes a fixed argument list without a shell. The tools start `git`, `node` and `npm` from `PATH` on purpose, so the pinned `.venv` and `node_modules` win. |
| Ruff | limits: 8 arguments, 17 branches, 60 statements | Pipeline steps pass terrain, footprints and options explicitly. Larger functions carry a one-line `noqa` with the reason. |
| Ruff | tests: `S101`, `PLC0415`, `PLR0913`, `PLR0915`, `PLR0917` off | Tests use bare `assert`, import late to patch modules and take many pytest fixtures. |
| Ruff | en dash allowed | German texts and the source dates use it on purpose. |
| ShellCheck | `SC2250` off ([.shellcheckrc](../.shellcheckrc)) | It asks for braces around every variable. The scripts use braces only where needed. |
| shfmt | `--indent 2 --case-indent` | The existing style of the shell scripts. |
| typos | accepts the words `lod`, `ned`, `ein`, `dran`, `ist`, `formant`, `offen`, `charakter`, `lowcase`, `supermarkt` and `metalness` | `LOD` is level of detail. "Ned" is Bavarian for "not" in a pedestrian shout, and "ein" is German for "a" in what a driver says. "Dran", "ist" and "offen" are German too, in the lines of the people and in a hint of the bus. A formant is a peak of the voice. "Charakter" is German and Polish for character. A lowcase is a low bookcase in the rooms. "Supermarkt" stands on the shop signs. `metalness` is a Three.js material property. |
| typos | accepts the names `iy`, `iz`, `PNGs` and `ALPH` | `ix`, `iy`, `iz` are a grid cell and the moments of inertia per axis. "PNGs" is the plural of PNG. `ALPH` is the part of a WebP file that holds the opacity. |
| typos | skips hex strings of 7 to 40 characters, `CC BY-ND`, one quote, `src/inside/lines.ts`, `src/npc/street/lines.ts`, the tables of the other languages in `src/text` and `src/text/spoken` with their two tests, and the bullets of What's new in the other languages | Short git commit ids in the review notes are not words. CC BY-ND is the Creative Commons "no derivatives" licence. The quote is the owner's wish of REQ-053, word for word. The file holds what the people in the houses say, in German and Bavarian. |
| zizmor | `--offline` | The run needs no GitHub token and gives the same result on every machine. The online audits need a token. |

**Workflow fixes from zizmor:** both workflows check out with `persist-credentials: false`. The release job builds without the pip, npm and Playwright caches, so a poisoned cache cannot reach the published files.

**Licence note:** the spelling check first used codespell 2.4.3. Its licence, GPL-2.0-only, is not compatible with GPL-3.0-or-later. [typos](https://github.com/crate-ci/typos) 1.53.0 (MIT or Apache-2.0) replaced it on 2026-12-21. Its settings are in the `[tool.typos]` tables of [pyproject.toml](../pyproject.toml).

## D-034: Smaller and checked world files

The [asset review](reviews/2026-12-25.md#all-assets) of 2026-12-25 found that the world files can be about
7 MB smaller, that the game does not check them, and that one shipped file is read by nobody. No new library is needed.

**Houses.** The [encoder](../pipeline/meshopt.mjs) uses the exponential filter of `EXT_meshopt_compression`.

| Option | Result |
|---|---|
| Keep all numbers exact | 18.9 MB |
| [KHR_mesh_quantization](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_mesh_quantization) with 16-bit integers | steps of 7 cm in a world of 4.4 km, or one node with its own origin for each part of the world; not chosen |
| **Exponential filter** (chosen) | 13.7 MB. The game still gets floats, and the decoder of three.js already knows the filter. |

- Positions keep 21 bits: at most 2 mm off.
- The metres along a wall go **down** to a multiple of 1/128 m, at most 8 mm. The game counts the windows of a wall from its
  width. Rounded to the nearest step, 40 of 142,833 walls got one more window; rounded down, 14 do.
- The metres up a wall keep half a millimetre, because the game reads the base of a house from them.

**Terrain and roads.** Neighbouring numbers are nearly equal, so the files store the difference to the one before,
all low bytes first, then all high bytes. This loses nothing.

| Option | Result |
|---|---|
| Plain numbers with gzip | 5.8 MB for both |
| **Differences with gzip** (chosen) | 3.4 MB. One small [decoder](../src/deltas.ts) in the game; [the time it takes](perf.md#smaller-world-files-req-073). |
| Brotli | not usable: `DecompressionStream` does not read it in every browser that runs the game, and GitHub Pages does not pack these files |

**Checks.** The [manifest](../pipeline/world_files.py) has the entry `fileChecks`. The [loader](../src/guard/worldFetch.ts) adds
`?v=` and the first 8 digits of the hash to each address, and compares the size.

| Option | Result |
|---|---|
| Work out the SHA-256 in the browser | took 35 ms or more for the houses and held up the page for all of that time; not chosen |
| **Compare the size** (chosen) | free. gzip has a checksum of its own, so a packed file with a wrong byte fails too. |

A file of the same size with a wrong byte, and without gzip, is not found. HTTPS protects the way.

## D-035: The light of a summer day

Decided on 2026-12-26 for [REQ-079](requirements.md#requirements), step 28 of the [plan](plan.md). The plan asked the owner where the sun shall stand; no answer counts as yes to the south-west. To choose another place, change `toSun` in [light.ts](../src/look/light.ts).

| Point | Selected | Looked at and left out |
|---|---|---|
| Shadows on high | Two cached maps in our own patch. The sun is worked out once for each pixel; before, the light without brightness cost as much as the sun. | `SunLight` of three.js has two maps too, but it fits them to the view of the camera. So they cannot be kept, and houses and trees would be drawn in every picture. |
| Tone curve | An S-curve, half on each colour channel and half on the strongest one. Less work than AgX. | AgX is milky. The curve on each channel alone made orange roofs yellow and pale. |
| Haze | Less of it from above, and a closed view before the far plane at 1,400 m. Two multiplications more for each pixel. | A post-processing pass costs a full picture of its own. |
| Contact with the ground | Soft patches in one draw call. | `GTAOPass` cost 16 ms on the Iris Xe ([D-023](#d-023-look-quality-setting-sky-light-and-post-processing)). |

The curve and the haze are patches of the shader source of three.js ([grade.ts](../src/look/grade.ts)). The game stops with a clear error in the unit tests when an update changes the patched lines.

**More time for the light (owner, 2026-12-29).** Question: may the prettier light cost up to 1.5 ms per picture? Answer: yes. Before, the light had to save what it added. The time counts on high at 1920 × 1080 on an Intel Iris Xe; the aim is 1.0 ms. Low quality and phones do not change. The night keeps its look and its limit. Six things were ranked by what a player sees for each 0.1 ms. The times are estimates for one picture, not measurements:

| Rank | Point | Estimate | Verdict |
|---:|---|---:|---|
| 1 | Fences and hedges cast a shadow near the player. | below 0.01 ms | built: only in the cached near map, so most pictures do not pay for it |
| 2 | The cars and the people cast a shadow. Only the player did; all others had a dark patch below them. This shows most. | 0.05 ms | built: simple closed forms for the cars, the own mesh for the people |
| 3 | The shadows of what moves are as sharp as those of the houses: 4 cm in place of 8 cm for each pixel. | 0.05 ms | built, because the cars and people are in this map now |
| 4 | The far shadows are softer and sharper: four reads in place of one, and 16 cm in place of 21 cm for each pixel. | 0.1 to 0.3 ms | built, with map centres in whole pixels, so that no edge jumps |
| 5 | Shadows beyond 160 m for the view from the airplane. | 0.3 to 0.5 ms | left out: one more map in every material, and the photo of the ground already has shadows there |
| 6 | Soft shade in all corners from the depth of the picture. | 16 ms ([measured](#d-023-look-quality-setting-sky-light-and-post-processing)) | left out: far above the limit |

Each built point has a switch of its own in [extras.ts](../src/look/extras.ts). Three details have none, because they cost no time: the map centres in whole pixels, the soft rim of the map of what moves, and no read beyond the far map. The [counts and the measurement](perf.md#the-time-that-the-light-may-take-req-079) are in the performance document. Measured on the graphics card on 2026-12-29: 0.4 ms more at 1280 × 720 at most, so all points stay on.
