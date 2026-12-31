# MVP plan

**Goal of the MVP:** walk and drive a red car through the real 1 km circle around Turnerstraße 46 in a desktop browser, on GitHub Pages.

The scope follows the owner decisions in [decisions.md](decisions.md) (D-001 to D-004) and the setup in [tech.md B15](tech.md#b15-feasibility-of-the-first-prototype-walking-mode--one-car-on-the-turnerschule-slice). The motorbike is out (D-003). The cats came after the MVP, in v0.10.0.

## How the work runs

- Each milestone is split into tasks.
- **Branch review (owner 2026-12-15, "review yourself"):** before each merge, the coordinator also runs a risk-based branch review of the branch against `main`. It ranks up to ten findings (severity, file, line) for code and architecture. This comes in addition to the fresh-context review below. You can see it is done when the findings and their fixes or reasons are written in [reviews/](reviews/2026-12-14.md) before the merge commit.
- **Clean up after each merge (owner 2026-12-15, "clean up temporary files in between"):** the coordinator removes the task worktree, the packages installed in it (`node_modules`, Python virtual environment, browser caches made for the task) and the scratch downloads of the task. You can see it is done when `git worktree list` shows no `wip/` entry, the worktree folder is gone, and the scratch folder holds no download of that task. If the sandbox blocks `git worktree remove`, the coordinator tells the owner the command to run.
- Each task runs as a **subagent** in its own git worktree and gets a written brief: outcome, files it may touch, checks that must pass. Up to four tasks run at the same time when their files do not overlap.
- Subagents never commit. The coordinator then does three things:
  1. reviews the diff in a fresh context;
  2. re-runs `./localPipeline.sh`;
  3. commits on the `wip/<task>` branch with a Conventional Commit that names the requirement ID; `main` moves to it when CI is green.
- After each milestone, a review in a fresh context checks the result against this plan and [requirements.md](requirements.md). Findings go to [reviews/](reviews/2026-12-14.md).
- **You can see that a milestone is done when** its acceptance check below passes in `./localPipeline.sh` and in GitHub Actions.

## Decisions made in this plan

- **D-005: MVP world data in git.**
  - The pipeline builds the slice locally from the LDBV and OSM downloads. The output (under 50 MB since [D-019](decisions.md); first 20 MB) is committed under `web/public/world/` with its licence notice.
  - Reason: Pages deploys without large downloads in CI. Tests use small fixtures.
  - Release-asset hosting ([tech.md B11](tech.md#b11-hosting-and-cicd-github)) comes when the area grows.
- **D-006: One linter or formatter per language.**

  | Language | Tools |
  |---|---|
  | Python | Ruff + Black, types with mypy |
  | TypeScript, JSON, YAML, CSS, HTML | ESLint + Prettier |
  | Markdown | markdownlint-cli2 |
  | Shell | ShellCheck + shfmt |
  | YAML | yamllint |
  | Workflows | actionlint + zizmor |
  | Spelling in all text | typos |

  All versions are pinned. Node 24 LTS and Python 3.14.
- **D-007: Coverage scope.**
  - 99 % line coverage (since then raised to 100 % of the lines, [testing.md](testing.md#coverage-gates)) applies to Python pipeline code, to the pipeline `.mjs` scripts (`node --test`, [D-009](decisions.md#d-009-meshopt-compression-for-the-turnerschule-slice)) and to TypeScript logic modules (physics, collision, input mapping, loaders, world maths).
  - Thin Three.js scene-glue files are excluded. They are listed by name in `vitest.config.ts` with the reason "needs a GPU". The end-to-end test covers them instead.

## Iterations and releases

Each iteration ends with a release. A version tag `v0.N.0` triggers the [release workflow](../.github/workflows/release.yml) to publish the release and deploy it to [GitHub Pages](https://marcelpetrick.github.io/trudering-open-world/).

| Release | Content | What you can see on Pages |
|---|---|---|
| v0.2.0 (released 2026-12-14) | Rough preview, M0, M1 | the real Turnerschule area with a free camera |
| v0.3.0 (owner request 2026-12-15) | current main: release-triggered Pages deploy | walking and fly mode, same as v0.2.18 |
| v0.4.0 | M3 + M4 + nicer trees + sources dialog = **MVP gameplay** | walk, fly (V), drive the red car (F), sources dialog |
| v0.5.0 (first priority, owner 2026-12-15) | M8 roads (REQ-017) + M7 signs wired in (REQ-016) + M12 street life and speed trap (REQ-021, REQ-022) + look first pass (REQ-023, with facade attributes) | real streets with asphalt, kerbs, sidewalks and markings; fancy street-name sign posts; traffic lights that cycle; street lamps; speed trap that flashes red above 50 km/h; sky, fog, textured ground, facades and roofs |
| v0.6.0 | M13 car 200 km/h, 6 gears and damage with car crashes and dents (REQ-006, REQ-020) + M16 traffic cars and pedestrians (REQ-026) + M14 audio (REQ-019) + M15 realistic trees and bushes, new walking animation (REQ-024, REQ-025) + M11 performance | fast car with engine sounds, tree crashes (10 %), car crashes (5 %) with dents and explosion, traffic cars and pedestrians that stop at red lights, footsteps, natural walking, smooth frame rate |
| v0.7.0 | M3b touch controls + M10 scene tests | playable on phones and tablets |
| v0.8.0 | M9 rich city (REQ-018) | benches, bins, fences, hedges and parked cars (street lamps and bus stops already come with M12) |
| v0.9.0 (not published; came with v0.10.0) | M6 | two cats follow you |

Every deploy adds an entry to [timeline.md](timeline.md): a screenshot, the version and a UTC timestamp.

## Milestones

| # | Milestone | Content | Requirements | Acceptance check |
|---|---|---|---|---|
| M0 | Skeleton and pipeline | `localPipeline.sh` (installs pinned deps, lints every language, checks SPDX headers and the version, runs unit, integration and e2e tests, coverage gate); Vite + TypeScript + Three.js app that shows an empty scene and sets `window.__ready`; Playwright smoke test; `ci.yml` calls the script; `release.yml` deploys the tagged build | REQ-001, REQ-010–REQ-014 | Clean clone + `./localPipeline.sh` exits 0; CI green; Pages URL shows the scene |
| M1 | World data pipeline | Python package `pipeline/`: terrain grid from DGM1, ground texture from DOP40 (0.8 m, graded), LoD2 buildings to GLB (walls + roofs, roof colour from DOP), trees to a compact binary, collision footprints, manifest with counts and licences; fixtures for tests | REQ-002, REQ-003, REQ-004, REQ-009 | Counts equal the measured 7,343 buildings and 12,062 trees; 20 sampled heights within 0.1 m; output under 20 MB |
| M2 | World rendering | Load the manifest; terrain with the orthophoto drape; buildings; instanced trees (conifer and broadleaf, LOD by distance); sky, sun, fog, AgX tone mapping (D-004) | REQ-001, REQ-003, REQ-004 | e2e screenshot of the start view; `renderer.info` draw calls ≤ 150 and triangles ≤ 1.5 M |
| M3 | Walking | Third-person camera, WASD + mouse, capsule vs. footprints, ground height from the terrain grid, CC0 character with idle and walk | REQ-005 | Unit: 10 sampled walls stop the player within 0.35 m; e2e: a scripted walk moves the player and never enters a footprint |
| M2b | Look polish and fast fly (first pass in v0.5.0: sky, image-based lighting, tone mapping, fog, ambient occlusion, textured ground, facades with windows and roofs) | Nicer trees (spruce, broadleaf, pine archetypes, colour variation, wind sway); sky with sun and soft fill light; shadows that follow the player; facade shader with windows by storey; **facade attributes** (D-010: CC0 materials, per-building OSM colour, material and storeys, roof colour from the orthophoto); graded orthophoto; fly speed 25 m/s with Shift ×4 boost, faster when high | REQ-001, REQ-023, D-004 | Before/after screenshots in the timeline; 60 fps on Iris Xe at 1080p (manual); draw calls ≤ 150 |
| M3b | Touch controls | Virtual joystick (left), drag to look (right), buttons run / car / fly; Pointer Events; shown only on coarse pointers; safe-area insets; best practices researched first | REQ-015 | e2e with touch emulation: joystick moves the player; buttons work; hidden on desktop |
| M4 | Red car | CC0 sedan tinted red, bicycle-model physics from a vehicle spec, oriented box vs. footprints, chase camera, **F** to enter and leave | REQ-006 | Unit: top speed and braking distance within ±5 % of the spec; e2e: enter, drive 100 m, hit a wall and stop |
| M5 | MVP release | In-game sources page (REQ-009), README screenshot, tag `v0.4.0` released by the pipeline (from M0 on, every release attaches the build, SHA-256 sums, an SBOM and a changelog) | REQ-009, REQ-001 | Release page has all four attachments; the Pages URL plays the MVP |
| M6 | After the MVP | Two cats (REQ-008), phone tier (mutation testing is deferred by the owner, D-030) | REQ-008 | per requirement |
| M7 | Signs | Fancy Munich-style blue-and-white street-name sign posts at corners of named streets (pipeline `signs.json`, instanced posts and plates); name of the nearest named road in the HUD | REQ-016 | Unit: the three placement rules of REQ-016 (merge under 8 m, 1-plate post at an unnamed road, the 2 facing streets where 3+ names meet), no post at an unnamed driveway or a footway, at most 2 plates, no posts closer than 8 m, posts outside the road edge; e2e: the HUD shows "Turnerstraße" at a fixed test point, no name more than 25 m from every named road, and the street name while driving |
| M8 | Roads | Carriageway, kerbs and sidewalks from OSM widths and class defaults; junction polygons; shared surface heights for walking and driving ([research.md §15](research.md#15-roads-kerbs-and-sidewalks-from-data-req-017)) | REQ-017 | Unit and integration on the six check scenes with the expected results in REQ-017; e2e screenshot of a junction |
| M9 | Rich city | Extend the OSM download query ([research.md §15.5](research.md#155-street-objects-in-the-download-query)); street lamps, benches, bins, bicycle parking, post boxes, bus stops, fences and hedges where mapped; parked cars on mapped parking lanes and along residential kerbs without a parking ban | REQ-018 | Count above 0 for each of the 8 types that the independent live count finds in the circle; nodes in footprints dropped; nodes on the carriageway moved to the sidewalk edge within 3 m or dropped; parked cars never in junctions or crossings; on a fixture, at least one parked car on a residential side without a parking ban and none on a side with a ban (A-10); draw calls ≤ 150 (assumption A-8) |
| M12 | Street life and speed trap | Road markings; traffic lights with a working two-phase cycle (42 s since 0.37.33: the main road has green for 20 s, the crossing road for 12 s; amber 3 s; then 2 s in which no road drives, with red-amber in the last one); street lamps with glowing heads; street furniture and bus stops from the REQ-018 data; speed trap with red flash and HUD message | REQ-021, REQ-022 | Unit: marking rules, light cycle at the listed clock values, trap trigger at 49.9, 50.0 and 50.1 km/h; e2e [streetlife-world.spec.ts](../tests/e2e/streetlife-world.spec.ts) |
| M13 | Car feel and damage | Top speed 200 km/h, 6 gears, rpm and load model, spec table; tree crash damage (10 % each), car crash damage (5 % each) and body dents, health bar, explosion, respawn | REQ-006, REQ-020 | Unit: spec table within ±5 %, 10 tree crashes or 20 car crashes end at 0 %, dent depth by distance and the 0.4 m cap; e2e [car_feel.spec.ts](../tests/e2e/car_feel.spec.ts) and [car_damage.spec.ts](../tests/e2e/car_damage.spec.ts) |
| M14 | Audio | Procedural Web Audio: engine by rpm and load, gear shifts, brakes and skid, wind, footsteps by surface; key U mutes; muted in tests | REQ-019 | Unit tests in tests/unit/audio/ (parameter functions, mute); e2e: U toggles the muted flag |
| M15 | Trees and walking | Realistic trees and bushes; new walk and run cycles | REQ-024, REQ-025 | e2e [trees.spec.ts](../tests/e2e/trees.spec.ts) and [walk_anim.spec.ts](../tests/e2e/walk_anim.spec.ts) |
| M16 | Traffic and pedestrians | Task `npc`. Lane graph from the REQ-016 and REQ-017 road data; traffic cars with IDM car following and stops at the REQ-021 lights; one car at a time through unsignalled junctions; pedestrians on sidewalks and crossings; seeded spawn and removal (at most 20 cars and 30 pedestrians; today 10 cars, and 100 or 200 people); instanced meshes; contact with the player's car (feeds the car crash of M13). Needs M8 roads and M12 lights, so it merges after them | REQ-026 | Unit: the 10 checks of REQ-026 in tests/unit/npc/; e2e [traffic.spec.ts](../tests/e2e/traffic.spec.ts); draw calls ≤ 150 |
| M10 | Scene tests | Short end-to-end scenes (up to 5 s each) that check the picture and the behaviour, such as collisions | REQ-001, REQ-005, REQ-006 | Each scene runs in `./localPipeline.sh`; the picture is compared with a reference image by Playwright `toHaveScreenshot` with `maxDiffPixelRatio: 0.01` under SwiftShader; a missed collision fails the scene |
| M11 | Performance | Profile the game; cut draw calls, triangles and frame time; keep it pretty | REQ-001 | p95 frame time ≤ 16.7 ms at 1080p on the reference laptop (Iris Xe, manual), before and after in the timeline; CI checks draw calls ≤ 150 and triangles ≤ 1.5 M |

## Status (updated with each step)

**v0.31.0 is released on 2026-12-27.** The owner had paused the work on 2026-12-26 from 18:50 to about 20:25 UTC.

| Part of v0.31.0 | Versions | State |
|---|---|---|
| Ten CI jobs (step 47) | 0.30.2, 0.30.11 | on `main` |
| `main.ts` in parts, first cuts (step 36) | 0.30.3 to 0.30.8 | on `main` |
| Closed roofs (step 44) | 0.30.9, 0.30.10 | on `main` |
| Far trees, fences and hedges only in view (step 25) | 0.30.12 to 0.30.17 | on `main` |
| Decals (step 46) | 0.30.18, 0.30.19 | on `main` |
| Horns with a reason (step 19) | 0.30.20 to 0.30.22 | on `main`; the owner judges the sound |
| Small points (step 44) | 0.30.23 to 0.30.32 | on `main` |
| Findings of the release review, and new npm packages (steps 44 and 23) | 0.30.33 to 0.30.35 | on `main` |
| Light (step 28) | 0.30.36 | on `main` |
| Calm display (step 34) | 0.30.37 | on `main` |

**v0.43.0 is the latest release** ([2026-12-31](timeline.md)): cars drive round blocked roads, about 1,500 bicycles to borrow, a tiny city car and fewer vans, a free place for each vehicle, hedges and fences that fall at a small bump, and a solid arrow and wider arches in the race for two ([steps 85 to 95](#after-v0420)). **v0.42.0** came the day before: chequered arches, bars with names, a garage tank that fires in the race, police that hunt the worse of two racers harder, races by day or at night, and a faster picture ([steps 76 to 84](#after-v0410)). **v0.41.0**, earlier on the same day: a race for two on one computer, own keys, the red car, the buggy, the bus and two larger vans in the traffic, and a tank in a garage ([steps 68 to 75](#after-v0400)). **v0.40.0** came the evening before: a sound for each kind of engine, the voice of an old man, sun shadows of cars and people, a picture size that follows the load, and cars that turn round at the edge ([steps 62 to 67](#after-v0390)). **v0.39.0**, earlier on the same day: busy main streets (step 60) and wider tests (step 58). **v0.38.0**, earlier on the same day: the night, the prettier world, taking cars, races, bicycles to borrow, the question of the police, steeper ramps, the red line and traffic lights with phases ([steps 48 to 61](#wishes-of-the-owner-of-2026-12-28)). **v0.37.0** came the evening before. **v0.35.0**, earlier on the same day, closes most of what [the check of all 23 change requests](reviews/2026-12-28.md#all-23-change-requests-against-v0340) found open in v0.34.0 (62 of 80 criteria met): look around while driving, hedges with a fence behind them, the pogo stick that crushes hedges, "What's new" in four languages, bubbles inside the picture, larger far splashes, and shade below everybody.

**v0.34.0**, earlier on the same day, adds the boost, the horns, people who ride in the school bus, a crowd that follows the time of the computer, and cheaper streets. With it all 23 [change requests](#change-requests-of-2026-12-26) are in the game. v0.33.0, earlier on the same day, brought most of them:

| Part of v0.33.0 and v0.34.0 | Requirement | State |
|---|---|---|
| Four languages, subtitles for spoken lines | REQ-084 | in the game |
| School bus and bicycle with the grey cat | REQ-090, REQ-093 | in the game; guests of the bus since v0.34.0 |
| Balloons with water and paint, paint from the tank | REQ-096, REQ-097 | in the game |
| Speed checks, up to ten police cars, an officer at the tank | REQ-094, REQ-061, REQ-095 | in the game |
| Dogs, near misses, drivers who complain, fawns and a wolf | REQ-087, REQ-088, REQ-092 | in the game |
| Twice the people and cars on high quality | REQ-091 | in the game; the numbers follow the computer since v0.34.0 |
| Tap S to call the car, repair in 3 s, a parachute to steer, a crowd at the ramps, the blue car with stripes | REQ-071, REQ-036, REQ-067, REQ-083 | in the game |
| Boost and horns | REQ-085, REQ-086 | in the game since v0.34.0 |

**v0.36.0** brings the first [answers of the owner](#change-requests-of-2026-12-26): a voice for the cigarette, a boost for the bicycle, and checked texts. **v0.37.0** brings the rest of them: fences that stop people on foot, and the small points after v0.35.0. **v0.38.0** brings the night (step 16), the prettier world (steps 30 to 33) and the [new features](#wishes-of-the-owner-of-2026-12-28) of the owner's last wishes. **Open, low, after v0.35.0:** one or two long pictures at the junction ([numbers](perf.md#people-and-cars-apart-and-the-finished-game-against-the-first-numbers-req-091)).

State before that, on 2026-12-26 at about 14:00 UTC. **v0.30.0** is the current release: bark damage, cars that fold under the tank, a start without long stops, and far streets without dots (REQ-073, REQ-076, REQ-082; steps 17, 41, 45 and the first half of 44). **v0.31.0** follows with the light, `main.ts` in parts, less to draw, decals on the car and the tank, and a faster pipeline (steps 25, 28, 36, 46, 47 and the rest of 44). Each release with its picture is in the [timeline](timeline.md); the next steps are in the [plan for v0.27.0 to v0.33.0](#plan-for-v0270-to-v0330-owner-wishes-of-2026-12-24).

| Step | State |
|---|---|
| Rough preview, M0, M1 | done, released as v0.2.0 |
| M3 walking + fly mode | done (0.2.5) |
| Maintenance cycle (deps, docs, badges, Dependabot) | done (0.2.18); deferrals in [maintenance-deferrals.md](maintenance-deferrals.md) |
| Release-triggered Pages deploy | done (0.2.20), first used for v0.3.0 |
| Pipeline speed (parallel lint, configurable e2e port) | done (0.3.2) |
| Requirements REQ-016 to REQ-018, road and facade research, D-010 | done (0.3.3) |
| M4 car, new trees with LOD, Sources dialog | done (0.3.4), released as v0.4.0 |
| M2b pretty pipeline data (format 2, Meshopt D-009) | done (0.4.4) |
| M7 street signs (REQ-016) | done (0.4.6), released in v0.5.0 |
| M14 audio (REQ-019) | done: module (0.4.8), wired into the game (0.10.7): engine, gears, brakes, wind, footsteps, NPC horn, U to mute (M until 2026-12-23) |
| Facade attributes from OSM (REQ-018) | done (0.4.9) |
| M10 scene tests, M15 walking animation (REQ-025) | done, released in v0.5.0 |
| M12 street life and speed trap (REQ-021, REQ-022) | done (0.11.11): markings, two-phase lights (32 s; 42 s since 0.37.33), lamps, furniture, bus stops, speed traps; world rebuilt with the look |
| Teaser clips of v0.5.0 in [docs/media/](media/README.md) | done (0.5.3) |
| README history chart, English only | done (0.5.4) |
| M13 car 200 km/h, damage, dents, explosion, respawn (REQ-006, REQ-020) | done (0.5.5), released in **v0.6.0** |
| M2b look client (REQ-023) | done (0.11.5): sky, sky light, fog, streamed ground tiles, facades with windows, roof textures; quality setting (low on phones and software renderers); start view 93 calls, 1.34 M triangles ([perf.md](perf.md)) |
| M8 roads (REQ-017) | done (0.8.9): carriageway, kerbs, sidewalks and crossings from data, wheels on the road surface; crossing links over short asphalt stretches (A-26) |
| M17 NPC AI (REQ-028) | done (0.8.8): cars pass, wait and honk; people flee, look and greet; the honk is silent until audio is wired |
| REQ-027 street acceleration | done (0.9.1): full drive force on the carriageway, half elsewhere; 0–50 km/h takes 2.08 times as long off the road |
| M11 performance (first round) | done (0.10.5): profiling run, terrain tiles culled per view (start view 126 → 118 draw calls), road lookup twice as fast; [docs/perf.md](perf.md) |
| M16 traffic cars and pedestrians (REQ-026) | done (0.6.2): junction claim, spawn out of view, removal at 200 m, wired into the game; differences in D-020 |
| M15 realistic trees (REQ-024) | done (0.10.12), released in v0.11.0 |
| M3b touch controls (REQ-015) | done (0.10.6): stick, look drag, pinch zoom, buttons incl. Fix (repair), portrait and landscape |
| M11 streaming | open: load the world in tiles around the player |
| M6 cats (REQ-008) | done (0.8.4): two cats follow the walker, hide in the car; they keep 0.68 m from walls, so a gap under about 1.4 m makes them catch up by recovery |
| M9 rich city | done (0.14.21) |
| REQ-032 streets from ALKIS, phase 1 (D-022), and no trees in the road (REQ-037) | done (0.13.2): ten review findings fixed, lanes 0.9 m inside the asphalt, 104 trees moved and 99 left out (A-41) |
| Picnic on P (REQ-035) | done (0.12.1) |
| Realistic damage model (REQ-036) | done (0.12.15) |
| Dragging bumper with sparks, dangling wheel, flying doors (REQ-038) | done (0.13.4); holding a dangling-wheel car straight above 42 km/h goes to REQ-042 |
| Traffic cars fly away when rammed (REQ-039) | done (0.13.12): rammed cars shove, spin, fly, roll and pile up; up to six wrecks; camera shake (A-36) |
| Posts, signs and traffic lights that break (REQ-041) | done (0.13.9): two hits bend and break posts, lamps and lights; dark lights switch the junction off (A-38) |
| Car physics with real tyre slip, body roll, better sounds (REQ-042) | done (0.13.11): tyre slip forces, suspension pitch and roll, 0–100 km/h in 7.7 s, 41 m braking, engine, tyre and crash sound made in code; a dangling-wheel car holds straight with counter-steer |
| Realistic walking and running of the player's figure (REQ-043) | done (0.13.3): skinned figure with face, hands and clothes; heel-to-toe walk, run with flight phase, smooth blends (A-42) |
| Testing strategy and a pipeline check that every requirement has tests (REQ-044) | done (0.12.14): [testing.md](testing.md), tools/check_requirement_tests.py |
| 100 % line coverage gates (REQ-045) | done (0.13.6): lines 100 % for TypeScript, Python and .mjs; Python branches 100 % |
| Best-practice linters in the pipeline (REQ-046) | done (0.14.4): type-aware ESLint, broad Ruff rules, mypy strict, shfmt, ShellCheck, typos, zizmor, pip-audit and npm audit in all pipelines (D-027) |
| Pogo stick on J, cats follow (REQ-047) | done (0.13.8): J rides, Space charges jumps up to 8 m, cats bound along (A-44) |
| Help on H and About on I: controls, project, maker, mail, repo, libraries (REQ-048, REQ-053) | done (0.15.3): H shows the controls and what the project is; I or the About button opens About |
| Second area: 1 km around the Markgrafenschule (REQ-049) | done (0.15.4), cold load 9.5 s on an idle machine: two circles, 45.1 MB world data, 26,027 trees, 12 signal junctions; start view 175 calls and 2.05 M triangles, budget raised by the owner's option C; a far building level (0.15.5) lowers it to 1.39 M ([perf.md](perf.md#far-building-level-req-001)) |
| Options menu (REQ-052) | done (0.16.6): O or the touch Game options button turns car damage and police chases on and off |
| Police chase (REQ-051) | done (0.16.13): four hits within 30 s start a chase with blue lights and a recorded siren; rules in README and Help; since 0.21.2 they drive round queues and into yards (A-53) |
| Missions (REQ-050) | done (0.17.8): timed errands to 13 real shops and home, a way to school from pedestrians, points and a high score, shop signs, and a paint shop at seven car repair shops (A-51) |
| What's new: every release with date, time and bullets (REQ-055) | done (0.18.1): L or the What's new button in Help (A-52) |
| Minimap of the streets around the player (REQ-054) | done (0.15.6): 2D map in the lower right corner, north up (it turns with the player since 0.23.5), with the player and the car; N or the touch Map button shows and hides it |
| House textures, doors, windows, facade details, roofs (REQ-033, REQ-034) | done (0.13.10): brick, clinker, wood, concrete and plaster walls, front and garage doors, shutters, balconies, gutters, chimneys, dormers (A-43); real CC0 images since 0.21.3 (A-55) |
| More tree types, needle trees in gardens and a mixed forest (REQ-040) | done (0.12.17): 13 types, about 30 % needle trees near the start; frame budget 206 calls (D-025, [perf.md](perf.md)) |
| CI in ten parallel jobs (REQ-012, D-026) | done: two jobs each for driving, touch and scenes since 2026-12-26; six jobs since 0.22.8, five jobs since 0.17.2, four since 0.12.8 |
| Test isolation from inherited git variables (REQ-012) | done (0.11.12) ([incident](reviews/2026-12-16.md#incident-tests-wrote-into-the-real-repository)) |

### Built or started, not yet in the game (inventory, updated 2026-12-17)

The owner asked: "Check what was investigated and started but not followed through." Each item stays here until it is in a release.

| Item | State on 2026-12-17 | Next action |
|---|---|---|
| Sound (REQ-019) | wired (0.10.7) | released in v0.11.0 |
| Street life and speed trap (REQ-021, REQ-022) | merged (0.11.11) | released in v0.12.0 |
| Look: sky, light, fog, textures, facades (REQ-023) | merged (0.11.5) | released in v0.12.0 |
| Realistic trees and bushes (REQ-024) | merged (0.10.12) | released in v0.11.0 |
| Touch controls (REQ-015) | wired (0.10.6) | released in v0.11.0 |
| Performance and streaming (M11) | first round done (0.10.5) | streaming later |
| Browser tests skipped on CI (`walk_anim`, car shadow) | fixed: wait on the game clock (0.10.15) | drop the CI retry if hosted CI stays green |
| Rich city (REQ-018, M9) | done (0.14.21) | 20 parked cars under option B (A-45) |
| NPC horn sound (REQ-028) | plays (0.10.7) | released in v0.11.0 |
| Pedestrians dodge and shout (REQ-031) | done (0.11.3) | released in v0.12.0 |
| Mute on touch screens | Sound box in the touch settings (0.11.7) | released in v0.12.0 |
| Real streets from ALKIS (REQ-032) | merged (0.13.2) | in v0.14.0; phase 2: German markings |
| Picnic on P (REQ-035) | merged (0.12.1) | released in v0.13.0 |
| Realistic damage model (REQ-036) | merged (0.12.15) | released in v0.13.0 |
| No trees in the road (REQ-037) | merged (0.13.2) | in v0.14.0 |
| House materials, facade details, roofs (REQ-033, REQ-034) | merged (0.13.10) | in v0.14.0; CC0 image sets merged (0.21.3) |
| Owner decisions | Node 26 (MD-002), car tuning (A-11), crossing links (A-26); damage curve (A-32 to A-34) to judge on Pages | waiting for the owner |

### Next steps

Up to four subagents run at the same time when their files do not overlap; the coordinator works alongside, reviews, and takes over when an account reaches its limit.

#### Plan for v0.20.0 to v0.23.0 (owner wishes of 2026-12-22)

| Step | Task | Done when | State |
|---|---|---|---|
| 1 | Three review rounds of everything since v0.16.0: code, architecture and documentation, up to twenty findings each, each round in a fresh context | every finding is fixed or answered in [reviews/](reviews/2026-12-22.md) | done: 7, 10 and 7 findings, all fixed, see [2026-12-23](reviews/2026-12-23.md) |
| 2 | Police drive around queues and follow the player's real car (REQ-051) | a queue does not stop the police on the real map; the escape stays possible | done (0.21.2), review findings fixed (0.21.6) |
| 3 | Review of the driving physics, then better driving (REQ-042) | a table compares the car with a real one before and after | done (0.20.3) |
| 4 | Better looking houses, and a list of free textures (REQ-033, REQ-034) | the same eight views before and after; the owner has the list with licence and size | done (0.21.3) |
| 5 | Traffic lights that are easy to find and see (REQ-021) | pictures at three junctions show them from the driver's seat | done (0.19.4) |
| 6 | Toy airplane in fly mode that cannot pass through ground, trees or houses (REQ-057) | tests fly it against each of them | done (0.20.2) |
| 7 | Only houses are indestructible: fences, hedges, trees, benches, bins, shelters and garden walls break (REQ-059) | tests drive through each kind; the house stops the car | done (0.21.1); real hedges and fences, trees that fall aside and parked cars that slide (0.22.6) |
| 8 | More pedestrians (REQ-026) and slang shouts (REQ-031) | the count is the highest that keeps the frame budget | done: shouts (0.19.3), up to 200 people (0.22.8) |
| 9 | Check of all buildings (REQ-033) | a script lists floating, sunken, overlapping and doorless buildings, and the list is worked off | done (0.22.2, 0.22.5); what needs a new world build is in [B43](tech.md#b43-world-audit-what-stands-wrong-req-033-and-req-059) |
| 10 | Release v0.20.0 with step 5 and the shouts; v0.21.0 with steps 3 and 6; v0.22.0 with steps 2, 4 and 7; steps 8 and 9 move to v0.23.0 | live, with What's new and a timeline entry | small releases, so the owner sees results early; a step that is not green moves on |
| 11 | Vehicle menu with red car, buggy and tank, and the colour (REQ-056, REQ-058) | each has a realistic model, its own driving feel and its own sound | done (0.22.1), review findings fixed (0.22.7) |
| 12 | Review rounds 2 and 3, then release v0.23.0 | no open finding; live | done |

The owner approved the 16 CC0 textures for step 4 on 2026-12-22. **Risks:** frame time (each step measures it), the CI time limit (next step 2), and police that are too hard to escape (chases are simulated before and after).

#### Plan for v0.24.0 (owner wishes of 2026-12-23)

| Step | Task | Done when | State |
|---|---|---|---|
| 1 | One or two police cars in a chase, and officers who get out and beat up the player's figure (REQ-061) | the escape stays possible on the real map; the player is free again after 15 s at the latest; pictures of each phase | done (0.23.2), in v0.24.0 |
| 2 | The minimap turns with the player (REQ-062), and M opens a big map with the route to the goal (REQ-063) | tests turn it through all headings; the route follows the streets to the errand's next stop | done (0.23.5), in v0.24.0 |
| 3 | A speedometer with dial, needle, gear and odometer (REQ-064) | it shows in all vehicles, covers nothing on desktop, tablet and phone | done (0.23.9), in v0.24.0 |
| 5 | Recorded engine, driving and gear shift sounds with a free licence (REQ-042) | the engine follows the engine speed without audible steps, a shift sounds like a real gear lever; the credits are in the game | done (0.25.3), in v0.27.0 |
| 6 | Walk into buildings; the rooms are made when the door opens, always the same for the same house (REQ-065) | each kind of building has its own rooms; E to the first picture in under 0.5 s; leaving frees everything | done (0.24.6), in v0.25.0; the owner raised the size limit ([D-029](decisions.md#decisions)) |
| 7 | The Feldbergschule and its sports ground (REQ-069) | a third area, 1 km around the school like the other two (owner, 2026-12-23), joins the world; the pitches and the school can be recognised | built ([B34a](tech.md#b34a-the-sports-ground-and-the-school-req-069)), in v0.25.0; the level bridge of the Schmuckerweg over the railway came in v0.27.0 |
| 8 | Crows on the sports ground that eat peanuts (REQ-070) | E throws peanuts; the crows come, eat and call | done (0.26.7), in v0.27.0 |
| 9 | Real crashes of the traffic cars (REQ-068) | the push fits the hit; the damage shows where the hit was; no new jams | done (0.25.4), in v0.27.0; runs with a jam of 60 s or more fell from 39 to 7 of 72 |
| 10 | Drift with the handbrake, and jumps over ramps (REQ-066, REQ-067) | a drift can be held and caught; the car flies and lands | done (0.25.2), in v0.27.0 |
| 11 | Leave the airplane on foot, and call the car (REQ-071) | no way out of the flight ends in the car; the called car stops within 4 m | done (0.24.3), in v0.25.0 |
| 12 | Text size option, and an FPS box with a graph of 10 s (REQ-072) | everything is readable from a phone to a 4K screen; no overlap at any size | done (0.27.7), in v0.28.0 |
| 13 | Performance in three iterations: benchmark of typical scenes, ranked bottlenecks, fixes (REQ-073) | before and after numbers for each scene; the looks stay the same | iteration 1 done (0.23.6), in v0.24.0; iteration 2 done (0.27.10): 60 instead of 30 pictures per second on the graphics card; iteration 3 is step 22 |
| 14 | Maintenance: each requirement has an automated test that runs in the pipeline, 99 % branch coverage, checked documents and dependencies (REQ-074) | the pipeline fails when a requirement has no test | done (0.23.3, 0.23.4); the outside links and the Mermaid pictures were checked on 2026-12-24 ([result](reviews/2026-12-24.md#links-and-diagrams)) |
| 15 | Review of each step in a fresh context, then release v0.24.0 | no open finding; live, with What's new and a timeline entry | done; the steps that are not done yet follow in the next releases |

**Risks:** two police cars can make a chase unfair (chases are simulated with one and with two), the search for a route can cost a frame (it is split), and players know M as mute (What's new names the new key).

#### Plan for v0.27.0 to v0.33.0 (owner wishes of 2026-12-24)

Order: work on the same files runs one after the other; everything else runs at the same time, with at most four subagents. Each release gets a review of its whole branch, and every finding is fixed first.

| Step | Task | Done when | Release and order |
|---|---|---|---|
| 8, 14 | Crows, maintenance and the kill guard | as in the plan above | done, in v0.27.0. v0.26.0 was tagged but never published: its release build was very slow and one test ran into its time limit. So v0.27.0 also brings the drifts, jumps, sounds, crashes and the bridge |
| 12, 13 | Text size and FPS box, performance iteration 2, and the nine findings of the review of v0.26.0 | as in the plan above | done (0.27.18), in v0.28.0 |
| 16 | Day and night in the options (REQ-075) | stars, moon, sun and clouds in the right places; lit lamps, headlights and windows; the frame budget holds | built (0.37.3 to 0.37.34), in v0.38.0: sky, lit windows, lamps, and the row in the options. The time on a graphics card was measured on 2026-12-29 ([numbers](perf.md#v0380-against-v0370)), and the pictures were compared side by side |
| 17 | Trees with wounds in the bark, and more things that break (REQ-076) | the damage adds up and shows; a list of all solid things | done (0.29.3), in v0.30.0 |
| 18 | Realistic traffic cars and parked cars (REQ-077) | six body types that stand the comparison with the red car in pictures side by side; crashes still work on all of them | done (0.28.8 to 0.28.12) with eight types, in v0.29.0 |
| 19 | Honking with a reason, a horn per type of car, patient and impatient drivers (REQ-078) | each reason has a test; no concert in a traffic jam | done (0.30.20 to 0.30.22), in v0.31.0. The owner still judges the sound by ear; quieter at night comes with step 16 |
| 20 | Release and pipeline: the release tests in the same six parallel jobs as CI (REQ-012, REQ-013) | a release takes about 30 minutes instead of 75 | done (0.26.16), in v0.27.0 |
| 21 | 100 % of lines and branches in the unit tests; the browser-only files are measured (REQ-045) | the gates stand at 100 % | done (0.39.29), in v0.40.0 |
| 22 | Performance iteration 3 with the new cars and the night (REQ-073) | one table "before and now" since v0.23.0 | done in another form: most releases since v0.33.0 have a table against the one before ([the newest](perf.md#v0400-against-v0390)); v0.36.0 and v0.37.0 have none of their own |

**How it runs:** the [working style in AGENTS.md](../AGENTS.md#working-style-owner-2026-12-24). Subagents do the work, up to eight at a time; the plan is attacked in a fresh context before the night and the horns start; a release follows each group of steps.

**Decisions:** the night is one fixed winter night with Orion and the moon, the same for everybody. The stars come from the open list of the d3-celestial project (BSD licence). **Risks:** the new cars and the night both cost time on the graphics card, so each is measured before it is merged. The crash tests expect the outlines and masses of today's cars, so the new bodies stay close to them.

#### Prettier, faster and crash-free (owner wishes of 2026-12-24)

**How the game looks now** (seen in the pictures of [README](../README.md) and the reference pictures of the tests): the picture is milky and has little contrast; shadows are blue and soft; the sky is almost white; near the houses the ground is a blurry aerial photo with white patches; lawns are flat stripes; trunks are grey stripes; the people of the town are plainer than the red car (so were the other cars until step 18); a large box with technical text covers the view.

**How fast it was then:** about 30 pictures per second on the owner's laptop, limited by the graphics card. Each picture drew 1.2 to 1.5 million triangles, wherever the camera looked ([table](perf.md#on-a-graphics-card-iteration-1)). Since v0.28.0 it is up to 60 ([why](perf.md#why-30-pictures-per-second-and-60-now)).

**What could end the game then:** nothing handled a lost graphics context, and nothing caught an unexpected error in the picture loop. Both are repaired since v0.28.0 (step 23).

| Step | Task | Done when | Release |
|---|---|---|---|
| 23 | Crash-free (REQ-080): lost graphics context, errors kept inside one part, missing files, a robot that plays with random keys, memory over a long time | the six points of REQ-080 have tests | done (0.27.21 to 0.27.23), in v0.28.0 |
| 24 | Speed 1 (REQ-073): culling. Only squares of the world inside the view and inside the shadow box are drawn | step 13, iteration 2: triangles per scene fall; a limit in CI | done (0.27.10 to 0.27.13), in v0.28.0 |
| 25 | Speed 2 (REQ-073): far trees, fences and hedges are drawn only where the camera looks. The first idea was a table of the squares that the houses hide. It is not built: it needs 0.5 MB or more and leaves holes in the picture ([measured](perf.md#squares-for-far-trees-and-fences-req-073), 2026-12-26) | the picture stays the same in 200 views on the ground and 20 from the air, also after a sudden turn; the gain is measured before it is kept | done (0.30.12 to 0.30.16), for v0.31.0 |
| 26 | Speed 3 (REQ-073): made beforehand. Pictures of far trees and houses, simple shapes at a distance, light and shade of still things stored once, near things drawn first, cheaper surfaces far away | same pictures; 60 pictures per second on the owner's laptop in most scenes, or a ranked list of what still prevents it | v0.33.0 |
| 27 | Speed 4 (REQ-073): the picture size follows the load, only when all else is not enough, with a switch in the options | standing still is always sharp; it never swings up and down | done (0.39.18), in v0.40.0 ([how it works](tech.md#b67-the-size-of-the-picture-follows-the-load-req-073)) |
| 28 | Pretty 1 (REQ-079), light: contrast and colour, warm sun, near shadows with sharp edges and a second, coarser map for far ones, dark contact below cars, houses and trees | pictures of 12 places before and after | done (0.30.36), in v0.31.0 |
| 29 | Pretty 2, sky: a visible sun and moving clouds, together with the night (step 16) | as REQ-075 | built (0.37.3) with step 16, in v0.38.0 |
| 30 | Pretty 3, ground: grass, gravel, soil and paving with detail near the player; the photo gives only the colour; no white patches at the houses | as step 28 | built (0.37.1, 0.37.32), in v0.38.0. The time on a graphics card was measured on 2026-12-29 ([numbers](perf.md#v0380-against-v0370)), and the pictures were compared side by side |
| 31 | Pretty 4, plants: blades of grass and flowers near the player, bark with relief, crowns with depth and light that shines through | as step 28; together with the wounds of step 17 | built (0.37.8, 0.37.9, 0.37.14), in v0.38.0. Compared and measured as in step 30 |
| 32 | Pretty 5, streets and houses: worn asphalt, patches, drain covers, dirt at the kerb, fallen leaves; gutters, chimneys, balconies, windows that reflect the sky | as step 28 | built (0.37.7, 0.37.16, 0.37.32), in v0.38.0; gutters, chimneys and balconies are older. Compared and measured as in step 30 |
| 33 | Pretty 6, cars, people and cats: paint and glass that reflect the street, smoother people and cats (after step 18) | as step 28 | built (0.37.4, 0.37.14), in v0.38.0. Compared and measured as in step 30 |
| 34 | Pretty 7, display: a small box instead of the technical text; the keys move to the help, the details to an option. Also the two overlaps in small windows that [the review](reviews/2026-12-25.md) left open: the note of the called car and the police banner over the minimap | nothing covers the middle of the view on any screen; the credits stay visible as the licences ask | built, both overlaps are gone ([A-82](requirements.md#assumptions-to-confirm), [tech.md B57](tech.md#b57-the-calm-display-req-079)); done (0.30.37), in v0.31.0 (moved forward from v0.33.0) |
| 35 | First fixes of the [architecture review](reviews/2026-12-24.md#between-v0270-and-v0280-code-and-architecture): one list of solid things, one owner for the place of the player, and the three small findings | each has a test; nobody leaves a house into a parked car | done (0.27.6), in v0.28.0 |
| 36 | `main.ts` in parts: seven cuts, one commit each, without a change in behavior; a C4 component view of the frame; the car code that traffic, parked, police and player cars share (`carShapes`, `carFleet`, `collision`, `flight`) in a folder of its own; one owner for the cars with a shape of their own, one contract for each drawn part ([review of v0.30.0](reviews/2026-12-26.md#before-v0300-the-whole-release-and-its-architecture)) ([review](reviews/2026-12-25.md#between-v0280-and-v0290-code-and-architecture)) | the scene pictures and the browser tests stay the same; the new modules count for the coverage | cuts 7, 1 and 3 and the folder `src/cars` are done (0.30.3 to 0.30.8), for v0.31.0; the rest in v0.33.0 |
| 37 | Review of all code, in two halves, and of all assets: rights, quality, size (owner, 2026-12-25) | every file is read; findings of high or medium severity are fixed, the others stand here with their step | done (0.27.31), in v0.28.0; the low points are in steps 25, 42, 43 and 44 |
| 38 | The software bill of materials names everything that ships, also map data, textures, sounds and the code that three.js copied from others, in SPDX and in CycloneDX form; the pipeline checks both (REQ-060) | both files pass the check of their standard; a shipped file without an entry fails a test | done (0.27.31), in v0.28.0 |
| 39 | More silly remarks of the player in the arrest scene (REQ-061) | no remark comes again before all have been said | done (0.27.27), in v0.28.0 |
| 40 | Tracks on grass (REQ-081) behind the red car, the buggy and the tank, which go away by themselves | none on the street; no more than one more draw call | done (0.28.1), in v0.29.0 |
| 41 | Traffic cars that crumple, fold and get squashed under the tank (REQ-082) | the tank gets over a parked car and leaves it flat; no scene is slower | done (0.29.10), in v0.30.0 |
| 42 | Smaller and checked world files (REQ-073, REQ-080): better packing of buildings, terrain and roads, a size and a hash for each file; from the [asset review](reviews/2026-12-25.md#all-assets) | the first load is about 7 MB smaller with the same pictures; a wrong file is found | done (0.28.13), in v0.29.0 |
| 43 | No stutter (REQ-073, REQ-068), from the review of the code: scratches are rebuilt one by one, no search of the whole street network in one step, wall hits of thrown cars at the right place and only once | tests count the work of a step; the numbers before and after are in [perf.md](perf.md) | done (0.28.4, 0.28.5), in v0.29.0 |
| 44 | Small points of the [review of all code](reviews/2026-12-25.md): sharp picture after a browser zoom or on another monitor, a test that walks through every inner door, double code, a silent start of the engine on every path, no squeal that stays after an error in the effects, short origins of copied code in the SBOM, map labels that do not depend on rounding, a browser test that the first crash and the first near car add no shader, a hint to load the page again when a photo of the ground belongs to a newer release, the faults seen in the pictures for v0.29.0 (a roof that hangs in a point over the wall at Turnerstraße / Scheibenwiesenweg, streets that break up into dots seen from the air, tyre smoke with a hard edge at the ground, dotted shadows of flying crows, lamps that hang in the air on a damaged car, the arrow keys on two lines in the help), fewer steps to catch up when the processor is slowed down by heat ([measured](perf.md#before-v0290-compared-with-v0280)), the wounds of the trees load in idle time; with step 25 also two of the four savings per picture: empty effects are not uploaded, and the place of the speedometer is measured only after a change. The other two: the fences are in squares now, and the upload of a single scratch wins too little. Open: in a very small desktop window (640 × 360) the sign with the street name breaks "Heimgartenstraße" in the middle | each has a test | v0.31.0. Done in 0.29.14: the inner doors, the SBOM, the map labels, the arrow keys, the smoke, the crows and the streets seen from the air. Done in 0.30.23 to 0.30.32: the [sharp picture](tech.md#b37-minimap-req-054-and-req-062) after a zoom or on another monitor, the silent start of the engine, no squeal that stays, [no new shader](../tests/e2e/first_crash.spec.ts) with the first crash and the first near car, the [hint to load again](tech.md#b51-the-game-does-not-crash-req-080), the torn bark in idle time, [fewer steps to catch up](perf.md#fewer-steps-to-catch-up-req-073), and the names on the backs of the street signs, which made two plates look like one inside the other. Open: the lamps that hang in the air on a damaged car, and the double code. A scan found four places: `fx/index.ts` and `npc/steam.ts`; `npc/bubbles.ts` and `street/signFaces.ts`; twice in `police/space.ts`; `tools/cut_car_sounds.py` and `tools/cut_crow_calls.py`. In 0.30.9 and 0.30.10: the roofs. A roof edge above a lower neighbour has its overhang and gutter, two overhangs never cut into each other, and the world is built anew. Still without: edges above a lower part of the same house, and flat roofs beside a lower neighbour |
| 45 | A faster start (REQ-073): the picture of the sky is turned into light on the graphics card while the page stands still, all buildings are cut into single triangles, and all textures go to the graphics card in the first picture. On the owner's graphics card, under heavy load of other programs, the start took 32 to 46 s, most of it in single tasks of up to 14 s | the same pictures; the longest task and the whole start are shorter in [perf.md](perf.md), both versions measured at the same time | done (0.29.6), in v0.30.0 |
| 46 | Decals (REQ-083): white racing stripes for the first car, hearts for the tank, chosen where the colour is chosen | each vehicle has "none" and at least two decals; the choice stays after a reload; no new draw call | done (0.30.18, 0.30.19), in v0.31.0 |
| 47 | A faster pipeline (REQ-012, [D-026](decisions.md#decisions)): more and smaller jobs, and no wasted minutes in the tests | every job takes at most about 12 minutes on a normal runner; every test still runs once | done (0.30.2), in v0.31.0: the run takes 14 minutes instead of 28, the longest job (`drive 1/2`) 14.1 |

**Corrected on 2026-12-25** after a check of the plan in a fresh context, which found four high points:

1. **Smaller releases.** v0.28.0 comes as soon as the crash-free work (step 23) is on `main`. v0.29.0 has what is ready: the new traffic cars, the tracks on grass, no stutter and the smaller world files (owner, 2026-12-25: "get it all merged and cut the release"). v0.30.0 has the wounds of the trees, the squashed cars and a faster start, because they are ready (changed on 2026-12-26; the light was planned for it, too). v0.31.0 has the light, the horns and the calm display; the night was planned for v0.32.0, but is not in it.
2. **One after the other:** cuts of `main.ts`, horns, light, night. Light and night both change `src/look` and `src/shadows.ts`. The traffic cars are finished before the night, because both change how a car looks. The wounds of the trees run beside the light, because the two need different files.
3. **Night without new lights.** Each new light makes the graphics card translate every surface again. So the moon uses the light of the sun, and headlights and street lamps are a part of the surfaces that is always there and only switched on.
4. **Limits.** The [triangle limit of each scene](../tests/perf/triangleLimits.ts) counts, by day and by night, not the old common limit, which is almost three times what a scene draws today. On the owner's graphics card the mean work per picture stays at or below 13 ms at 1280 × 720.
5. **The sky of the night** is that of 2026-12-18, 21:30 in Trudering: the moon is 67 % lit and 42.3° high in the south-west (compared with two almanacs on 2026-12-26), Orion stands in the south-east. North in the game is north of the map grid, 1.99° east of true north, and the places of the stars count that.

| Cut of `main.ts` (step 36) | To | Checked by |
|---|---|---|
| 1 Hooks of the scene tests and of the profiling | `src/perf/hooks.ts` | scene pictures |
| 2 `__game` and `__teleport` | `src/game/debug.ts` | all browser tests |
| 3 Menus and maps | `src/ui/menus.ts` | `journeys.spec.ts` |
| 4 Touch, keys, pointer | `src/game/input.ts` | `touch.spec.ts` |
| 5 Police and arrest | `src/police/scene.ts` | `arrest.spec.ts` |
| 6 Events of the car | `src/car/events.ts` | stunt and crash tests |
| 7 One step and one picture as a list of parts | `src/game/frame.ts` | scene pictures, speed test |

**Answered by the owner on 2026-12-28**, and one question that is still open:

| Question | Answer |
|---|---|
| May walkers go through whole fences? (CR-09) | no: fences stop people on foot ([D-050](decisions.md#decisions)), v0.37.0 |
| Who records the line "erstmal eene rochn"? (CR-08) | it shall sound like an old German man, 50 years or more; made by a speech program, v0.36.0 |
| Ten police cars follow at 30 to 40 km/h; at 50 km/h about 7 are near. Is that enough? (CR-03) | yes |
| May the bicycle stop at a hedge, and be without a boost? (CR-14, CR-05) | it may stop at a hedge, but it gets the boost ([D-051](decisions.md#decisions)), v0.36.0 |
| Nobody gets on or off at 7 of 80 stops. All right? (CR-13) | yes |
| Which phone is the target, and who measures on it? (CR-20) | the owner played it on their phone: it runs well there; checked |
| Who reads the Croatian, Chinese and Polish texts? (CR-06) | nobody from outside; the project cross-checks them itself ([D-052](decisions.md#decisions)), v0.36.0 |
| May the prettier light cost up to 1.5 ms per picture? | yes (2026-12-29, [D-054](decisions.md#decisions)) |

**Order:** speed before beauty, because the new details need the time that speed 1 to 3 win. Each step works in rounds: measure or look, change, compare, review in a fresh context, and again until the review finds nothing. A step that makes the game slower than the release before is not merged.

**Assumptions:** the look stays that of the real Trudering on a bright day, not a cartoon. New textures are CC0 or made by code. **Risks:** steps 28 to 31 change every reference picture, so the pictures are renewed only after a person or a reviewer has compared them. The start may not take longer than today (REQ-001), so step 25 adds no data to load.

#### Change requests of 2026-12-26

The owner gave 23 change requests ([the text](change-requests-2026-12-26.md)). Each checkbox is a criterion in the [requirements](requirements.md#requirements). The designs were compared with each other and with the text before the work started. The work runs in five waves; after each wave come the speed scenes, the new limits ([D-040](decisions.md#decisions)), a review in a fresh context and a release.

| Wave | What it brings | Release |
|---|---|---|
| 0 | The light (L0) and the calm display (H0), both built. These rows (D0), the baseline of the speed (G1), the limit of the start code (Q0) | – |
| 1 | The ground for all: `main.ts` in parts (B2, C5, C6, C9 to C12), texts in four languages, one table of actions (B4), places for notes and gauges (B5), the schools, and rules, sounds and models that the game does not use yet | v0.32.0 |
| 2 | Driving, flying, the maps, the horns, the speed checks, the animals and the bus as a vehicle. Before it, two more CI jobs ([D-039](decisions.md#decisions)) | v0.33.0 |
| 3 | Life in the streets, ten police cars, the riders of the bus, balloons, shots of paint and the bicycle | v0.34.0 |
| 4 | More people and cars by the measured time, and the review of the whole | v0.34.0 |

State on 2026-12-28, version 0.35.0. *Built* means: committed with its tests. *Not in the game yet* means: the game does not use the built parts. *In work* means: a work branch for it exists. All else is *open*.

| Request | Requirements | Waves | State | Built | In work | Open | Release |
|---|---|---|---|---|---|---|---|
| CR-01 · Hold to repair in three seconds | REQ-030, REQ-036 | 2 | in the game since 0.32.27 | T1 | – | – | v0.33.0 |
| CR-02 · Random roadside speed checks | REQ-094, REQ-022 | 1, 2 | in the game since 0.32.37 | PO2, PO4 | – | – | v0.33.0 |
| CR-03 · Escalating police reinforcements | REQ-061, REQ-051, REQ-082 | 1, 2, 3 | in the game since 0.32.45; the player can look back at the cars since 0.34.18 | AU2, PO1, P3 | – | – | v0.34.0, v0.35.0 |
| CR-04 · Officers can pull the player from a stopped tank | REQ-095, REQ-051 | 1, 3 | in the game since 0.32.47; the view of the arrest is free of leaves since 0.34.17 | PO3 | – | – | v0.34.0, v0.35.0 |
| CR-05 · Shift boost and tachometer gauge | REQ-085 | 1, 2 | in the game since 0.33.6 | T2, B5, T3 | – | – | v0.34.0 |
| CR-06 · Language selection and complete localization | REQ-084 | 1 | in the game since 0.32.43; What's new since 0.34.14 | B1, B3, B6, B7 | – | – | v0.33.0, v0.35.0, v0.36.0 |
| CR-07 · Pedestrians walking dogs | REQ-087, REQ-026 | 2, 3 | in the game since 0.32.35 | P4, P5, P8 | – | – | v0.33.0 |
| CR-08 · Near-miss heckles, angry motorists and witnesses to damage | REQ-088, REQ-028, REQ-031 | 1, 2, 3 | in the game since 0.32.35, with the drivers who yell and smoke; the pogo stick crushes hedges since 0.34.9 | P1, P2, P3, P6, P7, P8, AU0 | – | – | v0.33.0, v0.35.0, v0.36.0 |
| CR-09 · Recheck aerial and map features around all three schools | REQ-089, REQ-018, REQ-049, REQ-069, REQ-070 | 1 | in the game, with [the check of the three schools](schools.md) | SC1 to SC9 | – | – | v0.32.0, v0.37.0 |
| CR-10 · A horn for every vehicle type | REQ-086 | 1, 2, 3 | in the game since 0.33.8, and people near it look | S1, S3, S7 | – | – | v0.34.0 |
| CR-11 · Blue regular car with twin white stripes | REQ-083 | 2 | in the game since 0.32.28 | S4 | – | – | v0.33.0 |
| CR-12 · Tap S on foot to summon the car | REQ-071, REQ-006, REQ-030 | 1 | in the game since 0.32.44 | B4, B8 | – | – | v0.33.0 |
| CR-13 · Drive a school bus and carry passengers between bus stops | REQ-090, REQ-058 | 1, 2, 3 | the bus drives since 0.32.48; people ride in it since 0.33.14 | AU3, R1, R3, R5, R6, R8 | – | – | v0.34.0 |
| CR-14 · All cars can crush hedges at 10 km/h | REQ-059 | 1, 2 | in the game, with the bus; a fence close behind a hedge gives way with it since 0.34.10 | T4 | – | – | v0.32.0, v0.33.0, v0.35.0 |
| CR-15 · Steer the parachute and animate the landing | REQ-071 | 2 | built, in the game since 0.32.22 | A2, A3 | – | – | v0.33.0 |
| CR-16 · Drop water or paint balloons from the airplane | REQ-096 | 1, 2, 3 | in the game since 0.32.50; larger far splashes since 0.34.9 | A4, A5, AU1, P2, SP, A7 | – | from 60 m up the splash lies below the picture | v0.34.0, v0.35.0 |
| CR-17 · Fire paint balloons from the tank | REQ-097, REQ-058 | 1, 3 | in the game since 0.32.50 | A4, A5, A6, AU1, A8 | – | – | v0.34.0 |
| CR-18 · Make map markers larger and easier to spot | REQ-063, REQ-054 | 2 | in the game: the big map in v0.32.0, the minimap since 0.32.29 | S5, S6 | – | – | v0.33.0 |
| CR-19 · Raise the airplane’s top speed to 200 km/h | REQ-057, REQ-064 | 2 | in the game | A1 | – | – | v0.32.0 |
| CR-20 · Add pedestrians and civilian traffic when performance allows | REQ-091, REQ-026 | 0, 1, 3, 4 | twice the people and cars on high quality since 0.32.31; cars use gaps between people since 0.32.8; the numbers follow the time of the computer since 0.33.7; [measured at the end](perf.md#people-and-cars-apart-and-the-finished-game-against-the-first-numbers-req-091), except on a phone | N0, G1 | – | G2 to G6: the measurements at the end | v0.33.0, v0.34.0 |
| CR-21 · Frequent fawns and occasional wolves in wooded areas | REQ-092 | 1, 2 | in the game since 0.32.33; the animals follow the load of the computer since 0.34.8 | W1 to W5, AU1 | – | – | v0.33.0, v0.35.0 |
| CR-22 · Higher ramps and applause for each new ramp jump | REQ-067 | 1, 2 | in the game: the ramps in v0.32.0, the crowd since 0.32.30 | T5, T6, T7 | – | – | v0.33.0 |
| CR-23 · Kids’ bicycle with a cat on the rear rack | REQ-093, REQ-058, REQ-068 | 1, 3 | in the game since 0.32.48; the rider and the cat since 0.32.51; seen from the side on the way since 0.34.18 | R2, AU3, R4 | – | – | v0.34.0, v0.35.0 |

This paragraph is the state of version 0.32.44: all of wave 1 is built. v0.32.0 did not have all of it; since then came B1, B3 to B8 (texts, actions, notes and gauges, languages, subtitles, the tap of S) and the cuts C5, C6 and C9 to C12. Of wave 2 the boost (T3), the horns (S3) and the bus as a vehicle (R5) are open. These parts are built, and the game does not use them yet: PO1 (ten police cars), PO3 (the officer at the tank), R1 (stops), T2 (boost), R3 (bus), R4 and the riding rules of R2 (bicycle), and the sounds S1 (horns) and AU3 (bus, bell). Of AU2 (two sirens) the game uses only the first siren. A7 and A8 (balloons) are in the game, but only the tests can throw one: the keys and buttons are not joined to them yet.

The letters: B and C the ground, T driving, P people, PO police, R bus and bicycle, SC schools, S horns and maps, A airplane and balloons, AU sounds, W animals, G numbers of people and cars, LC more places for the contact shade, SP people hit by water and paint.

**Order that must hold:** B2 before all other cuts of `main.ts`. The new world files of the schools (SC8) before every test with fixed numbers from the map. The filter for the crows (SC2) before SC8. The baseline (G1) before any higher number of people or cars. If time is short, S7 goes first, then the open benchmark page (G5).

**Risks:** the start code, the draw calls and the triangles grow with each wave, so each wave is measured. Ten police cars and more traffic both cost processor time; the numbers of people and cars wait for that measurement. No native reader checks Croatian, Chinese and Polish; the project does it itself ([D-052](decisions.md#decisions)). The game runs well on the phone of the owner (2026-12-28); in the tests a phone is only simulated.

**Older steps:** steps 16 and 29 (night and sky) and steps 30 to 33 (prettier world) come with v0.38.0. The state of steps 21, 22, 26, 27 and 36 is in [their table](#prettier-faster-and-crash-free-owner-wishes-of-2026-12-24).

#### Wishes of the owner of 2026-12-28

**Order (owner): "Focus on new functionalities. Then expand testing. First get it to work."** Each step is built, looked at in the running game and merged with the tests of its main way. The wider tests are step 58. No brand names anywhere.

| Step | What | Done when | State |
|---|---|---|---|
| 48 | Take a stopped car of somebody else with F (REQ-098). The driver gets out and complains; the player drives this very car, with its type, colour, plate and damage. The old vehicle stays where it stood | a car at a light, a parked car and a police car can be taken; the traffic flows on | done (0.37.19, 0.37.26, 0.37.35, 0.37.36), in v0.38.0 |
| 49 | Each type of car drives differently (REQ-098): one starts fastest, one has the highest top speed, one corners best, a van rams well | a table of the types, checked with the real physics | done (0.37.22, 0.37.36), in v0.38.0: [the table](tech.md#cars-of-the-street-req-098), checked by [a test](../tests/unit/car/takenSpecs.test.ts) |
| 50 | The police car is the best prize (REQ-098): faster than all others, with the siren and the blue lights on the horn key. Taking it starts a chase | it beats the red car in speed and from 0 to 100 km/h | done (0.37.22), in v0.38.0: 250 km/h, and 100 km/h after 4.5 s; the red car has 200 km/h and 7.7 s |
| 51 | Better sounds for driving, accelerating and changing gear, for all cars (REQ-042), from recordings with a free licence | each kind of engine has a sound of its own: small car, sports car, diesel van, bus, electric car | done (0.39.13), in v0.40.0: seven CC0 recordings are used, four are left out ([why](assets.md#which-engine-recordings-were-taken)); the taxi is the electric car, its motor is made in code. The voice of "erstmal eene rochn" is new too |
| 52 | Steeper ramps for better flights (REQ-067) | about twice as steep; at 100 km/h a jump at least 1.7 times as high; the car still lands on free ground | done (0.37.18), in v0.38.0 |
| 53 | A racing mode (REQ-099): tracks with gates, a full round against the clock | three tracks; every gate in order; the best time stays | done (0.37.27, 0.37.28, 0.37.35, 0.37.36), in v0.38.0: rounds of 1,060 m, 3,330 m and 830 m |
| 54 | Bicycles to borrow (REQ-101): they stand at several places, and the player gets on by walking up to one | getting off leaves the bicycle there; nobody gets on again by accident | done (0.37.29, 0.37.35), in v0.38.0: 41 bicycles in 21 groups |
| 55 | A times-table question after each catch by the police (REQ-100), up to 10 × 10. A wrong answer sends the player to the start, on foot | works with keys and by touch, in four languages | built (0.37.20, 0.37.26), in v0.38.0. The browser tests by touch, after the arrest scene and in a tank came with step 58 |
| 56 | Day and night (REQ-075, steps 16 and 29): lamps, headlights, lit windows, the menu | the menu row shows | built (0.37.3, 0.37.15, 0.37.25, 0.37.34), in v0.38.0; the row shows; at night a picture takes 1 to 6 % more of the graphics card |
| 57 | Prettier world (REQ-079, steps 30 to 33): ground, grass, bark, streets, houses, cars, people, cats | the pictures are compared and the speed is measured | built and [reviewed](reviews/2026-12-29.md) (reviews 18 and 19), in v0.38.0; compared and measured |
| 58 | More tests for steps 48 to 55 | the open tests that each step has listed are written | done for the ten highest risks. Written: [one journey through all of them](../tests/e2e/car_journey.spec.ts), [taking a car and the question by touch, in German](../tests/e2e/car_touch.spec.ts), [the question after the arrest scene in the tank](../tests/e2e/quiz.spec.ts), [a race with a taken police car](../tests/e2e/race.spec.ts), [the red line on the bicycle, on the pogo stick and in the airplane](../tests/e2e/border.spec.ts), [the memory after ten rounds](../tests/e2e/car_long.spec.ts), and [the grass after a lost graphics card](../tests/e2e/meadow.spec.ts) and [none on the ramps](../tests/unit/meadow/meadow.real.test.ts). The five that were left came with v0.40.0 (step 65) |
| 59 | The edge of the map throws the player back (REQ-102): a red marker 5 m before the invisible wall; whoever crosses it flies about 100 m backwards, with the car | the vehicle always lands on a free place inside the map | done (0.37.30, 0.37.35), in v0.38.0 |
| 60 | Main streets full of life (REQ-026, REQ-091): cars appear where real traffic is, stay in view along a long street, and there are more of them and more people | Wasserburger Landstraße is busy in both directions; the time for each picture holds | done (0.38.1, 0.38.5), in v0.39.0: about twice as many cars near the player, in both directions ([numbers](perf.md#main-streets-full-of-life-req-026-req-091)). Open, low: 60 cars at once do not occur |
| 61 | Traffic lights change visibly, one side after the other (REQ-021, REQ-026) | each junction with lights is checked in the running game: one road drives while the other waits | done (0.37.33), in v0.38.0: at all 29 junctions of the map [a test](../tests/unit/npc/lights.test.ts) finds one clock, and each lane obeys the light at its stop line in every second. On 2026-12-29 two pictures of each of the 33 places with lights were taken in the running game: no jam and no car in a wrong place. Some pictures do not show the lamps. That cars stop at red is [measured](perf.md#main-streets-full-of-life-req-026-req-091): none entered a junction at red |

**Releases:** v0.38.0 brings the prettier world, the night and steps 48 to 50, 52 to 55, 59 and 61. Step 51 came with v0.40.0, and step 58 with v0.39.0 and v0.40.0.

**Choices that apply without an answer:** nobody is hurt when a car is taken. A taken car that the player leaves stays parked; at most two stand around. A wrong answer keeps the car impounded for 60 s. The question has no time limit.

**Risks:** steps 48 to 55 all touch `src/main.ts`, so each keeps its lines there few, and they are merged one after the other. Each taken car needs a model that the player can sit in; its draw calls are counted.

#### After v0.39.0

What was left open, for v0.40.0. A hard shutdown of the computer on 2026-12-29 at 11:10 UTC lost no work.

| Step | What | Done when | State |
|---|---|---|---|
| 62 | The light uses the time that the owner gave it (REQ-079, [D-054](decisions.md#decisions)) | at most 1.5 ms more for each picture on a graphics card, on high quality only; pictures before and after | done (0.39.22, 0.39.24): cars, people, fences and hedges cast shadows; 0.4 ms more at 1280 × 720 at most, [measured](perf.md#v0400-against-v0390) |
| 63 | The picture size follows the load (step 27, REQ-073) | standing still is always sharp; it never swings up and down | done (0.39.18) |
| 64 | Cars at the two cut road ends, and cars that appear on top of somebody (step 60, REQ-026) | no car vanishes in view; the waits do not grow | done (0.39.21): cars turn round at five of the six ends, and nobody stands under a new car. Open, low: at (-624, -782) a car can still vanish; stops above 150 s at the start point came in 19 of 76 runs, 12 before, which can be chance |
| 65 | The open tests of step 58: [a crash, a catch and the vehicle menu on a borrowed bicycle](../tests/e2e/borrow.spec.ts), [the paint shop with a taken car](../tests/e2e/car_taken.spec.ts), [a reload during the question](../tests/e2e/quiz.spec.ts), [people and left turns at a light](../tests/e2e/scenes/lights.spec.ts), [a picture of each type of car](../tests/e2e/scenes/taken_cars.spec.ts) | each one is seen to fail once | done (0.39.12) |
| 66 | The browser test of the school bus failed twice in one run (REQ-090) | the cause is found and mended | done (0.39.11): the test put the bus on top of a car, which pushed it out of the stop |
| 67 | Small faults that the plan and the reviews left open, and the findings of [review 25](reviews/2026-12-29.md#review-25-what-no-review-had-seen-and-the-architecture) | each is mended, or written down with the reason | done (0.39.8 to 0.39.31): the findings of the [reviews 25 to 32](reviews/2026-12-29.md) are mended |

#### After v0.40.0

The wish of the owner of 2026-12-29, released with v0.41.0 on 2026-12-30. Bicycles to borrow (REQ-101) and F at a standing car (REQ-098) are in the game since v0.38.0, so only the three vehicles are new.

| Step | What | Done when | State |
|---|---|---|---|
| 68 | The red car, the buggy and the school bus in the traffic (REQ-103) | each one drives, is hit, and is taken with F in a browser test; the scenes are not slower | done (0.40.16, 0.40.21): all three drive, and F takes them. The red car, the buggy and the bus look as in the menu |
| 69 | Two larger transporters in the traffic (REQ-103) | as step 68 | done (0.40.24): a high van and a box van of 6.5 m, on the lanes where they fit. Their sizes, colours and number are an assumption (A-400) |
| 70 | The game for several players: tasks T1 to T12 of [the design](split-screen-design.md#8-the-tasks) (REQ-104, [D-058](decisions.md#decisions)) | the recorded run, the reference pictures and the speed for one player are as before | done (0.40.17 to 0.40.29): players, city, views and modes are layers of their own, and the crowd lives in fixed steps. The recorded runs of the crowd get new texts |
| 71 | Own keys in the options: T5 and T17 (REQ-106) | they are the same after the page is opened again | done: the keys of one player, of red and of blue, each with its own set |
| 72 | The split-screen race that can be played: T13 to T15 | two people drive three laps on one computer, by day and at night | done (0.40.25 to 0.40.28): the race runs by day and at night, with an engine and a police case for each player. The findings of the [reviews](reviews/2026-12-30.md) are mended |
| 73 | The tank garage: T16 (REQ-105) | E opens it, also in free roam | done (0.40.25): red and blue open it, and E opens it in free roam |
| 74 | Names, best times and Race Again: T18, T19 | the best times stay, and the city is fresh | done (0.40.25): names, ten best times in the browser, and Race Again loads the page again, so the city is fresh |
| 75 | Speed and acceptance of the race: T20, T21 | each sentence of [the wish](split_screen_mode.md) has a check | done (0.40.33 to 0.40.42): measured, documented and reviewed ([reviews](reviews/2026-12-30.md)). Open: the race of the owner on a real keyboard |

**Order:** the owner wants to race on the morning of 2026-12-30. So steps 70 to 72 come first; steps 73 to 75 may follow in the next release. A part that is not adapted yet stays off in the race.

**Risks:** all traffic cars share one mesh with the same triangles, and neither an open buggy nor a bus of 10 m fits into it, so they need a mesh of their own. The bus is twice as long as the longest car: bends, junctions, queues and the places where cars appear all reckon with the length.

#### After v0.41.0

The wishes of the owner of 2026-12-30, after the release of the race for two. They go into v0.42.0.

| Step | What | Done when | State |
|---|---|---|---|
| 76 | The garage tank fires in the race (REQ-104, REQ-097): red **T**, blue the comma key | both fire in a browser test, and the start screen and the options show the keys | done (0.41.7) |
| 77 | The police hunt the worse of two racers harder (REQ-104, A-416): both are hunted when both have done enough, and the ten cars are shared by what each one did | unit tests with two players; equal records give five cars each | done (0.41.10) |
| 78 | Each race begins by day or at night, by chance (REQ-104, A-417) | unit test of the choice; the address can still choose | done (0.41.2) |
| 79 | Review of all that v0.41.0 added, at most twenty findings, and all of them mended | [the review](reviews/2026-12-30.md) has a commit for each finding | done (0.41.10): ten findings, all mended |
| 80 | Profile the game and the race, and mend the worst bottlenecks, also in the architecture when that is the cause (REQ-073) | numbers before and after in [perf.md](perf.md); no scene is slower | done (0.41.20): red car, choices for each view, police, ground; two rows of the profile stay as they are, with the reason in [perf.md](perf.md) |
| 81 | Two clips of the race for two for LinkedIn, and a GIF of it in the README | both clips with their credits are in [docs/media](media/README.md) | done (0.41.24) |
| 82 | Facts about the race as bullet points for a post | [li_splitscreen_notes.md](li_splitscreen_notes.md) | done (0.41.23) |
| 83 | README, all documents, pictures and GIFs match the game | the document checks pass, and each picture was looked at | done (0.42.1) |
| 84 | The arches are chequered in black and white, the bars of each half have names, and one half shows the frame rate (REQ-104, REQ-029) | unit tests of the arches and the half; pictures by day and at night | done (0.41.5) |

**Order:** 76 to 79 first. The clip with the tank waits for 76, and the exact measurements of step 80 wait until the machine is quiet.

**Risks:** a repair for speed can change the looks or the recorded runs, so each one is measured and compared alone. A new standard key can meet a key that a player has chosen: the choice of the player wins, as before.

#### After v0.42.0

The wishes of the owner of 2026-12-31. They go into v0.43.0.

| Step | What | Done when | State |
|---|---|---|---|
| 85 | The arrows of the race for two are solid 3D bodies (REQ-104) | pictures of both halves by day and at night show the volume and the way; unit tests | done (v0.43.0) |
| 86 | Cars drive around a blocked road, and jams are short (REQ-028, REQ-068) | with a way round, no car stands longer than 45 s for a blockage, and a queue has at most 5 cars per lane after 2 minutes | done (v0.43.0): 14 of 86 test runs still have a longer stop, 12 of them at junctions ([numbers](perf.md#blocked-streets-and-cars-everywhere-req-026-req-028)); the rest is step 97 |
| 87 | A similar density of moving cars wherever the player drives (REQ-026, REQ-091) | the moving cars within 300 m stay within a factor of 2 of the mean of the road class for 90 % of the time | done (v0.43.0): 99 % of the time on main and side streets |
| 88 | Fewer vans and trucks, more regular cars (REQ-026, REQ-018) | a count over many seeds shows large vehicles about half as frequent | done (v0.43.0) |
| 89 | A tiny city car drives, stands parked and can be taken (REQ-026, REQ-103) | unit tests of its size, mass and share; pictures by day and at night | done (v0.43.0) |
| 90 | The arches of the race for two are wider (REQ-104) | a test on the real map: each arch has more clear way, and nothing stands in it | done (v0.43.0) |
| 91 | A chosen or called vehicle always finds a place nearby, without a warning (REQ-058, REQ-071) | at 500 seeded places on the real map each vehicle finds a place that fits | done (v0.43.0) |
| 92 | The frame rate shows by default (REQ-029, REQ-079) | a new player sees the small box; a choice made before stays | done (v0.43.0) |
| 93 | Bushes and fences fall at a small bump (REQ-059) | each hedge and fence gives way at 3 km/h and costs little speed | done (v0.43.0) |
| 94 | Ten times as many bicycles to borrow (REQ-101) | one within about 60 m on streets with houses, which needs about 1,500 ([A-279](requirements.md#assumptions-to-confirm)), and no slower picture | done (v0.43.0) |
| 95 | The text about the project on GitHub and the README match the game | each claim was checked against the game | done (v0.43.0) |
| 96 | Small points from [the reviews](reviews/2026-12-31.md): one rule for "may a vehicle stand here", so that nobody who crosses the red line lands on the railway; the shadow shader of the airplane is built while loading; `traffic.ts` is cut into the way round things and the rules at junctions (REQ-102, REQ-073) | a test for each; no other change for the player | open |
| 97 | What still jams (REQ-028, REQ-068): single cars at the junction near (499, −143) that stand for up to 233 s; a parked car across the lane near (157, −304) that holds 17 cars; streets with two wrecks that still hold a car (9 of 240); the 45 s after which a left turn goes first count only the time in which somebody comes towards it | the jam runs of [perf.md](perf.md#blocked-streets-and-cars-everywhere-req-026-req-028) have at most 5 runs with a stop over 45 s | open |

**Order:** 85, 86 with 87, 88 with 89, and 90 to 94 run side by side, because their files differ. 86 and 87 are one task: cars in a jam may use up the places of the moving ones. Then all are merged into one branch, reviewed and measured.

**Risks:** a new mix changes reference pictures and recorded runs. More moving cars cost time in each step. A car that turns round can start a new jam. A wider arch can meet a house, a fence or a tree.

#### After v0.24.0

1. Load time over a 50 Mbit/s line (REQ-001): 17.2 s measured on a busy laptop with a graphics card, the goal is 15 s ([perf.md](perf.md#cold-load-with-the-markgrafenschule-area-req-049)); load the far area after the start. Then fewer draw calls (D-025): the start view needed 175 on 2026-12-21 and 153 on 2026-12-25; merging the undamaged car into one mesh is the next option in [perf.md](perf.md#where-the-time-goes-2026-12-21), after the owner's choice.
2. CI time (D-026): the touch devices run in a job of their own (0.17.2), since 0.29.15 with the driving and movement scenes. The scenes run in a sixth job since 0.22.8, because the longest job took 27 of its 30 minutes on 2026-12-22. The release ran every test in one job until 2026-12-24 (72 minutes for v0.25.0); now it runs the same jobs as CI. Since 2026-12-26 there are ten jobs; a next saving is `test_build.py`, whose builds each draw the same 26 ground pictures (about 4 minutes of the `checks` job).
3. Car sound recordings (REQ-042): done (0.25.3), in v0.27.0.
4. ALKIS streets phase 2: German markings by rule (centre lines, stop lines, turn arrows).
5. Done in 0.39.29: TypeScript branch coverage is 100 % (18,951 of 18,951 branch outcomes), and the gate stands there ([testing.md](testing.md#coverage-gates)).
6. Drop the CI retry in `playwright.config.ts` once CI stays green.
7. M11 streaming: load the world in tiles around the player.
8. Questions for the owner: may fences and hedges also hold the player on foot (today only houses do; closed yards would then be out of reach)? Shall the people get finer models (they look blocky beside the new houses and cars)? Shall the `drive`, `touch` and `scenes` jobs become required checks (D-026)? Today a red vehicle, police, touch, movement or picture test does not block a merge on GitHub; the coordinator merges only when every job is green. Which numbers in A-51 to A-60 need a change?

## Owner feedback log

| Date | Feedback | Where it goes |
|---|---|---|
| 2026-12-14 | Get a rough Pages deploy first, to see it | done: v0.1.41 |
| 2026-12-14 | Allow moving and flying on the map | M3 (walk default, V = fly) |
| 2026-12-14 | Trees are ugly | M2b trees |
| 2026-12-14 | A pedestrian or a car | M3 pedestrian, M4 car |
| 2026-12-14 | Touch controls for phones and tablets | M3b, REQ-015 |
| 2026-12-14 | Make it nicer and shinier | M2b look polish |
| 2026-12-14 | Fly mode is too slow | M2b fast fly |
| 2026-12-14 | Run the maintenance cycle, without mutation testing and coverage work, no Docker image | done (0.2.18) |
| 2026-12-15 | Random pedestrians and traffic cars, procedural, so you always meet some | done: M16 (0.6.2), REQ-026, D-020 |
| 2026-12-15 | Crashes into other cars dent them and cost us 5 % | done: car (0.5.5) and M16 (0.6.2), REQ-020 |
| 2026-12-15 | Teaser clips for LinkedIn, named with the version | done: docs/media/ (0.5.3) |
| 2026-12-15 | At most two subagents at once; a release about every five commits | AGENTS.md, done |
| 2026-12-15 | Raise the 20 MB limit | done: 50 MB, D-019 (0.6.1) |
| 2026-12-14 | About text in English only, with a tree emoji | done (GitHub settings) |
| 2026-12-14 | Pretty like the Kudowa game, not naked polygons | M2b pipeline data + look polish (v0.5.0) |
| 2026-12-14 | Trigger the deployment via the release pipeline | M0, [release and deploy](workflow.md#release-and-deploy) |
| 2026-12-15 | Resume and get all open work done; run independent tasks in parallel | status table below |
| 2026-12-15 | Profile the game and make it as smooth as possible, and pretty | M11 performance, after M2b (v0.5.0) |
| 2026-12-15 | Short end-to-end scene tests (up to 5 s) that check the picture and the behaviour, such as collisions | M10 scene tests (v0.6.0) |
| 2026-12-15 | Pick frameworks and tools by current best practice | every step; choices go to [decisions.md](decisions.md) |
| 2026-12-15 | Make the local pipeline faster | done (0.3.2) |
| 2026-12-15 | Cut a release now to see the latest state on Pages | v0.3.0 |
| 2026-12-15 | Make the trees and bushes pretty and realistic | v0.6.0 (trees and bushes step) |
| 2026-12-15 | The walking animation is ugly | v0.6.0 (character step) |
| 2026-12-15 | Keep the researched walking turn. A 180° turn settles within 2° after 28 steps (0.47 s at 60 Hz). | v0.6.0 (character step, REQ-005), [walker turn tests](../tests/unit/walker.test.ts) |
| 2026-12-15 | A pretty car, with real acceleration | v0.6.0 (car look and feel step) |
| 2026-12-15 | Streets shall be real streets: first priority | v0.5.0 (M8 roads) |
| 2026-12-15 | Pause the work, document the state, and reclaim disk space | status above (10:22 UTC) |
| 2026-12-15 | Blue-and-white street-name signs at the corners, as common in German cities | M7 signs, REQ-016 (v0.4.0) |
| 2026-12-15 | Show the current street name in the HUD, so we know where we are | M7 signs, REQ-016 (v0.4.0) |
| 2026-12-15 | Real streets with carriageway, kerbs and sidewalks from data | M8 roads (v0.6.0), REQ-017, [research.md §15](research.md#15-roads-kerbs-and-sidewalks-from-data-req-017) |
| 2026-12-15 | A more detailed and rich city (street lamps, benches, bins, bus stops, fences and hedges, parked cars) | M9 rich city (v0.7.0), REQ-018 |
| 2026-12-15 | Textures for the houses; reuse public imagery and Creative Commons material | M2b facade attributes, [D-010](decisions.md#d-010-procedural-facades-with-cc0-materials-and-per-building-data), [research.md §16](research.md#16-facade-imagery-and-data-for-houses-d-010) |
| 2026-12-15 (afternoon) | "The result is currently quite ugly. Make it pretty with textures and shaders, and stuff." | M2b look polish first pass, REQ-023 (v0.5.0): sky, image-based lighting, tone mapping, fog, ambient occlusion, textured ground, facades with windows, roofs |
| 2026-12-15 (afternoon) | "We need the car, which can drive faster." and "The car can drive to 200 km/h." | M13, REQ-006 (200 km/h, 6 gears, acceleration feel), [D-013](decisions.md#decisions) (v0.6.0) |
| 2026-12-15 (afternoon) | "I want to see the street signs. Where are the street names? Why not as sign posts at the corner of street crossings like in Germany. Add this. Make them fancy and nice." | M7 signs wiring, REQ-016 in force with the Munich-style look (v0.5.0) |
| 2026-12-15 (afternoon) | "The car needs motor sounds, for acceleration and braking, be creative. Also for shifting gears. And the walking shall make sounds as well." | M14 audio, REQ-019 (v0.6.0) |
| 2026-12-15 (afternoon) | "The car shall have a collision model. One crash with a tree: 10 % damage, each time. When at zero, let the car explode." | M13, REQ-020 (v0.6.0) |
| 2026-12-15 (afternoon) | "Make it real streets, with pavement and stuff, this does not look like real streets." | M8 roads surfaces, REQ-017 (v0.5.0) |
| 2026-12-15 (afternoon) | "Think and plan for making the streets more lively, with traffic lights and the street name signs and so on. Get this done." | M12 street life, REQ-021 (v0.5.0) |
| 2026-12-15 (afternoon) | "Also a speed trap (Blitzer): when you drive more than 50 km/h it flashes red for a short moment." | M12, REQ-022 (v0.5.0) |
| 2026-12-15 (afternoon) | Random pedestrians and traffic cars: procedural, with a lane graph, IDM car following and traffic lights | M16 traffic and pedestrians, task `npc`, REQ-026, [D-014](decisions.md#decisions) (v0.6.0; v0.5.0 is full with roads, signs and street life, and the lane graph needs them) |
| 2026-12-15 (afternoon) | Collisions with other cars dent the car model; 5 % damage to the player per car crash (a tree crash stays 10 %) | M13, REQ-020 (car crash 5 %, dents; A-22, A-23) (v0.6.0) |
| 2026-12-15 (afternoon) | "Review yourself": the coordinator reviews each branch too | process: branch review before each merge, see [How the work runs](#how-the-work-runs) |
| 2026-12-15 (afternoon) | "Clean up temporary files in between" | process: clean up after each merge, see [How the work runs](#how-the-work-runs) |
| 2026-12-15 (afternoon) | "Note this all down, get this done first now, then do the rest of the tasks. Use subagents." | release mapping: v0.5.0 and v0.6.0 first, then the earlier queue; status section above |
| 2026-12-16 | "Do we have proper streets now, where the car accelerates twice as fast as on other grounds?" | M8 roads first (rebase and finish), then REQ-027 (surface acceleration, A-24) |
| 2026-12-16 | "Where are my cat companions, if I walk as human?" | M6 cats, REQ-008, built next to the roads |
| 2026-12-16 | "Plan ahead and delegate work"; use subagents again, at most two at once | process: next steps below |
| 2026-12-16 | "The other NPC cars and pedestrians shall have some rudimentary AI, to interact and drive." | M17 NPC AI, REQ-028 (A-25), after the roads merge |
| 2026-12-16 | "Consider a profiling run to see performance bottlenecks and fix them. Always improve graphical quality, never decrease it until I say so." | M11 (profiling first); owner rule for every step: no drop in graphics quality without owner approval |
| 2026-12-16 | "Make me a new playable release for the browser" | v0.9.0 with cats, roads and NPC AI |
| 2026-12-16 | "Plan and design a user interface for input on the smartphone: rotate it, walk with a virtual joystick. Implement it in one of the very next releases." | M3b touch controls, REQ-015 (rotation, car pedals, A-27), v0.11.0 |
| 2026-12-16 | "The game needs a frames per second counter, to show that it runs properly." | REQ-029, HUD, v0.11.0 |
| 2026-12-16 | "Can we repair the car? Hold R: each second plus 10 % health, for free." | REQ-030 (A-28), v0.11.0 |
| 2026-12-16 | "I asked for sound and still have not heard any. Investigate and fix." | Finding: the audio module (REQ-019, 0.4.8) was never wired into the game; `src/main.ts` does not load it. M14 wiring, v0.11.0 |
| 2026-12-16 | "Check what was investigated and started but not followed through; list it, then get them ALL done." | inventory table above |
| 2026-12-16 | "If we ram pedestrians, they jump aside and yell at us. No real human car accidents; only car versus obstacles, other cars and items." | REQ-031 (A-29), done in 0.11.3 |
| 2026-12-16 | "We really need streets from the Landesvermessungsamt data, which look like real streets, not some grey thing; junctions good as well. Paint the middle line like usual in Germany. Can this be extracted from the data?" | Answer: street area and junctions yes (ALKIS), markings by rule. Owner chose ALKIS + rules: D-022, REQ-032 |
| 2026-12-16 | "Clean up temporary files from fixed and merged work to reclaim disk space." | cleanup after each merge (AGENTS.md step 8), done 2026-12-16: about 1 GB freed |
| 2026-12-16 | "Make a Markdown file improvement_ideas.md, without typos, where you store the ideas where we could gather more data." | [improvement_ideas.md](improvement_ideas.md) |
| 2026-12-16 | "Pause and don't start new subagents." Then: "Document what we have." | work paused; state in this plan and in [reviews/2026-12-16.md](reviews/2026-12-16.md) |
| 2026-12-17 | "Continue, delegate as much as possible" (with a choice of which subagent accounts to use). | subagent runs on two accounts, at most two at a time |
| 2026-12-17 | "Where are the textures for the houses? Are there open data sources for photos or textures, so the stuff looks like the real buildings? And the roofs shall be more modelled." | Owner chose CC0 materials with real colours, and all four roof details: D-024, REQ-033, REQ-034 |
| 2026-12-17 | "A picnic mode: on P the walker puts out a checkered red and white blanket and a picnic basket, settles himself and the cats and has a tea party." Then: "It can be triggered by P also on streets (hilarious)." | REQ-035 |
| 2026-12-17 | "We need more deformable cars and damage, like removed sheets of the car." | REQ-036 |
| 2026-12-17 | "Let's get this done in realistic style. If too performance heavy, we reduce later; for now, impressive graphics." | D-025 |
| 2026-12-17 | "The damage model of our car: parts should fall off or be scrambled; scratches when sliding along walls; more smoke; a bumpy wheel when drifting too hard. Damage for hitting trees and houses based on how fast you ram them: highest speed almost an instant kill, a 5 km/h bump just a scratch. Doors can be ripped off to show the interior, windows shatter, so model the inside of the car too, with transparent windows. Repair with R repairs those damages too. If the front is hit, the car accelerates slower." Then: "Document this all, plan and get this done." | REQ-036 extended (A-32 to A-34); replaces the fixed amounts of REQ-020 |
| 2026-12-17 | "Fix also misplaced trees: sometimes, with 0.11, there are trees inside the road. Check this as well." | REQ-037, in the ALKIS street work (the road edges move there) |
| 2026-12-17 | On the ALKIS street results: "This shall be top-notch quality." | REQ-032: fix every review finding before the merge |
| 2026-12-17 | "And we need the house textures and stuff." | REQ-033, REQ-034 right after the ALKIS merge (both rebuild the world) |
| 2026-12-17 | "And visible windows, doors, etc." | REQ-033 facade details: window frames, sills, shutters, front doors, garage doors, balconies |
| 2026-12-17 | On the explanation of ALKIS: "Put this into the documentation as well, so we can use it later, git versioned." | [glossary.md](glossary.md) |
| 2026-12-17 | "Check and fix why the badge says the pipeline failed; a run was cancelled after 30 minutes. Maybe limit GitHub to the necessary tests and run all locally; be creative. We want automated testing on GitHub, but within the time limits." | D-026: CI split into four parallel jobs, nothing dropped |
| 2026-12-17 | Stop using the second subagent account. Update plan.md and AGENTS.md, and make sure it is not used. | one account only; AGENTS.md subagent rules 7, 10 and 11; the local runner refuses the second account |
| 2026-12-17 | Make sure the public documentation on GitHub never names the tools or accounts used for subagents. | checked: files, history, commit messages, tags, releases and branch names |
| 2026-12-17 | "Pause the work. Document all that we have done and what is pending; update the plan." Then: "We need to finish up today." | work paused; the running subagent stopped, its partial work kept on local branches; [reviews/2026-12-17.md](reviews/2026-12-17.md) |
| 2026-12-20 | "Resume the session", "get all done": use at most one subagent, delegate as much as possible, and continue in the main session when the subagent account reaches its limit. | status and next steps above |
| 2026-12-20 | "The picnic feature shall be inside the game, destructible cars, where the doors fly off, or the bumper scratches the asphalt and makes sparks. Or a wheel is dangling and the car drives wobbly." | Picnic: merged (0.12.1), in v0.13.0. Doors: REQ-036. Sparks and dangling wheel: REQ-038 (A-35) |
| 2026-12-20 | "Let the other cars fly away when hit sideways. Realistic crash dynamics, or maybe slightly hilarious ones, where the crashes are exhilarating. And we can repair our car with R, don't forget this." | REQ-039 (A-36); repair: REQ-030, extended by REQ-036 and REQ-038 |
| 2026-12-20 | "Also work on the house textures. And doors." | REQ-033, REQ-034, step 3 |
| 2026-12-20 | "Should we not have more different tree types, not just foliage ones? Also needle trees?" | Finding: needle trees stand only in the forest, none within 300 m of the start. REQ-040 (A-37), step 4 |
| 2026-12-20 | "Update the plan.md, then work through all of it." | next steps above |
| 2026-12-20 | "Use appropriate models for the tasks and get the stuff done. Tomorrow 08:00 I want a new release, at the latest." Then: use two subagents at once. | next steps above |
| 2026-12-20 | "Also review the readme.md." | with the release |
| 2026-12-20 | "Think about better sounds: are there realistic car sounds, Creative Commons, for accelerating and braking? Review the whole car physics engine." | REQ-042. CC0 recordings found; the owner allowed the download on 2026-12-29 (step 51) |
| 2026-12-20 | "We need traffic lights." | They exist since v0.12.0 (REQ-021): 112 signal heads where the map has them, the nearest 271 m from the start |
| 2026-12-20 | "When you hit a sign post, like street names or a traffic light, you can destroy it with two hits. But it damages your car too." | REQ-041 (A-38) |
| 2026-12-20 | "Work on the avatar running and walking more realistic, at least on par with the car. The other pedestrians can stay." | REQ-043 |
| 2026-12-20 | "Make a testing strategy up, unit tests and end-to-end tests, get all covered, and make it part of the pipelines." | REQ-044 |
| 2026-12-20 | "Get all stuff implemented and reviewed. Fix the findings. Also make it testable." | every step: tests first, review in a fresh context or by the coordinator, findings fixed before the merge ([reviews/2026-12-20.md](reviews/2026-12-20.md)) |
| 2026-12-20 | "100 % test coverage." | REQ-045: line coverage gates at 100 % for TypeScript, Python and the pipeline scripts, step 10 |
| 2026-12-20 | "Add best-practice linters for the chosen toolchain, part of the local and GitHub Actions pipeline." | REQ-046: type-aware ESLint, broader Ruff rules, mypy, shfmt, typos (in place of codespell, for its licence), zizmor, pip-audit and npm audit in localPipeline.sh, step 11 |
| 2026-12-20 | "Update the README as well, with fresh screenshots." | with the release (step 5) |
| 2026-12-20 | "How much would it be to include the area around the Markgrafenschule, 1 km around it as well? Can you do this?" | REQ-049: second 1 km circle around Markgrafenstraße 33, about 1.5 km west-southwest; area 3.1 → 5.8 km², world data about 24 → 45 MB; 10 raw tiles to download (waits for the owner's yes), step 12 |
| 2026-12-20 | "Add a pogo stick mode for wide jumps of the avatar, cats follow along, like Commander Keen 4." "P for pogo stick", then "find nice shortcuts yourself". | REQ-047: J for the pogo stick, Space for a charged jump; P stays the picnic, step 13 |
| 2026-12-20 | "Add a help menu, with H. It shows also the maker, mail address, project URL to go to the repo, and the used libraries." | REQ-048, step 14 |
| 2026-12-20 | "Get all done and add it to the plan.md." | this log and the steps above |
| 2026-12-21 | "Prepare the unit testing stuff, but don't run mutation tests. We focus on the functionality of the game first." | StrykerJS set up, not run ([MD-007](maintenance-deferrals.md)); branch coverage work goes on |
| 2026-12-21 | "Yes, turn on branch protection and Dependabot security updates." | done on GitHub: `main` needs the four pipeline jobs, no force-push or deletion, linear history; Dependabot security updates on |
| 2026-12-21 | "Update the README as well." | live line and branch coverage badges, protection and mutation notes (0.14.12) |
| 2026-12-21 | "The new download for the Markgrafenschule maps shall be done too." | REQ-049: 5 DGM1 and 5 DOP40 tiles downloaded (107 MB), step 1 |
| 2026-12-21 | "How much effort is it to add more map? Describe it with steps and an effort estimate." | [tasks_add_more_map.md](tasks_add_more_map.md) |
| 2026-12-21 | "Delegate to subagents first; two subagents at most." | rich city (REQ-018) runs as a subagent task; REQ-049 pipeline work follows |
| 2026-12-21 | "Measure performance with a benchmark and document it. We shall get faster over time, not much slower. Discuss features that add drag." | `npm run bench`, [benchmark history](perf.md#benchmark-history) for v0.10.0 to main, 10 % budget check in the pipeline (REQ-001, D-025) |
| 2026-12-21 | Parked cars stood in the traffic lanes: "Go with B." | A-45: park only where the free width leaves room for traffic; lanes and lane lines move into it (0.14.21) |
| 2026-12-21 | "Investigate the performance, but don't cut anything yet. Just measure and document what we can improve." | measurement task after rich city: v0.11.0 slow-frame step, v0.13.0 draw calls, download size; findings in [perf.md](perf.md#benchmark-history) |
| 2026-12-21 | Markgrafenschule area: "Also OK and accepted", including about 50 MB of world data. | REQ-049 steps 3 to 7 start after rich city |
| 2026-12-21 | "Shops and car repair shops like the real ones; missions such as 'buy one bread' against the clock, on foot or by car; points and a high score; tasks from pedestrians; paint the car yellow." | REQ-050, [issue #5](https://github.com/marcelpetrick/trudering-open-world/issues/5) |
| 2026-12-21 | "Police come and hunt you down after you hit too many cars or sign posts; they need a siren; when they catch you, your car stops." | REQ-051, [issue #6](https://github.com/marcelpetrick/trudering-open-world/issues/6) |
| 2026-12-21 | "Make it optional via a config menu: car damage on/off, police chases on/off, both on by default." | REQ-052, [issue #7](https://github.com/marcelpetrick/trudering-open-world/issues/7) |
| 2026-12-21 | The Markgrafenschule area raises the start view to 175 calls and 2.05 M triangles: option C, "accept now, LOD after"; "get it implemented first, then we refine". | REQ-049 merged with a raised budget (0.15.4); far building level done (0.15.5) |
| 2026-12-21 | "Split the help menu into the real help with shortcuts and a short insight what this project is, button H, and an about section: who created this, the URL to the project and the dependency list, as a different menu." | REQ-053, done (0.15.3) |
| 2026-12-21 | "Maybe we need a minimap feature, a 2D view of the medium distance map with streets." | REQ-054, done (0.15.6): N or the touch Map button |
| 2026-12-21 | "Parallelize work; delegate, plan and review." | two subagents at a time: help split and the review of REQ-049, then the far building level |
| 2026-12-21 | "Cut me a new release before tomorrow morning 07:10." | v0.16.0 |
| 2026-12-22 | The open Pillow advisory: "ok, ignore". | done (0.16.5): the audit ignores this one ID until a fixed Pillow is out ([MD-009](maintenance-deferrals.md)) |
| 2026-12-22 | "Start with the options menu and get it done", then police and missions. | options menu done (0.16.6, REQ-052): O or the touch Game options button; police chases done (0.16.13, REQ-051), missions done (0.17.8, REQ-050) |
| 2026-12-22 | "Write the police rules down so people can follow along", and a police chase photo in the README. | done (0.16.12): a table in README and in the Help overlay, and a picture |
| 2026-12-22 | "Police cars shall get a siren, use Creative Commons sounds." The owner approved the file WWS Policecarsiren (CC BY 4.0). | done (0.16.12): a loop cut from the recording, the generated siren as fallback |
| 2026-12-22 | "Document where the sources came from, the sounds and assets, and their licence, with links." | done: [assets.md](assets.md) |
| 2026-12-22 | "Get all green and clean temporary files too." | done after v0.18.0 and v0.19.0: CI is green, and the worktrees, branches and scratch files of the tasks are gone |
| 2026-12-22 | "We also want a changelog with short bullet points for each release in the deployed game, so that I can review quickly what is new, with the date and time of the release." | done (0.18.1, REQ-055), comes with v0.19.0 |
| 2026-12-22 | "Three times a branch review with up to twenty findings for code, architecture and documentation, and fix all findings." | step 1 |
| 2026-12-22 | "Use up to four subagents", with a suitable model for each task. | [AGENTS.md](../AGENTS.md), subagent workflow, point 7 |
| 2026-12-22 | "Make the houses less ugly, try to perfect the textures, and find real textures under a usable licence. No copyright breaking." | step 4 |
| 2026-12-22 | "Where are the traffic lights? I did not see them." | step 5: the nearest stand about 300 m from the start and 350 m from the Markgrafenschule |
| 2026-12-22 | "Make the cops drive around queues and follow the real car." | step 2 |
| 2026-12-22 | "Review the car's driving physics. Make it better." | step 3 |
| 2026-12-22 | "Add an offroad buggy. It does not drive as fast as the red car, but has great offroad capabilities." | step 11, REQ-056 |
| 2026-12-22 | "For the fly mode a toy airplane, not just bodyless flying; and clipping at trees or the ground, no going through them." | step 6, REQ-057 |
| 2026-12-22 | "Make the pedestrians yell something when you try to drive over them, more funny youth sayings like 6-7." | done (0.19.3, REQ-031) |
| 2026-12-22 | "A menu where you select the car: red car, buggy or a tank. Model them all realistically, with a different driving feeling, and you can choose the colour." | step 11, REQ-058 |
| 2026-12-22 | "More pedestrians, if the engine allows." | step 8, REQ-026 |
| 2026-12-22 | "Review all buildings. Fences and hedges are destructible by car, not like hard walls. Only houses are indestructible." | steps 7 and 9, REQ-059 |
| 2026-12-22 | "Create an SBOM in SPDX format and check if it is valid." | done (0.19.7), REQ-060: each release carries it, and the pipeline stops when it is not valid |
| 2026-12-22 | "Review the pipeline and the GitHub Actions and get all up to date." | done (0.19.8): the eight actions were up to date; two packages updated, the rest is on hold for a reason ([MD-001, MD-002, MD-008](maintenance-deferrals.md)) |
| 2026-12-22 | "Plan ahead and get all my wishes done, and release a new version online." | the plan above; v0.20.0 first, the vehicles come with v0.23.0 |
| 2026-12-22 | "Write a plan, update plan.md and AGENTS.md, and review yourself." | the plan above |
| 2026-12-23 | "When the police hunts you, make one or two cars appear. When they stopped you, policemen get out of the car and beat your avatar, which also gets out of the car." | REQ-061 in v0.24.0, step 1; slapstick as in a cartoon, no blood, with an option to turn it off |
| 2026-12-23 | "Make the small minimap turn head up, like a ship, so you know where to turn." | REQ-062 in v0.24.0, step 2 |
| 2026-12-23 | "With button M show the big zoomed map with the route to the goal." | REQ-063 in v0.24.0, step 2; mute moves from M to another key |
| 2026-12-23 | "Add a speed head-up display with a scale like cars have, odometer, Geschwindigkeitsmesser, which shows how fast you drive." | REQ-064 in v0.24.0, step 3 |
| 2026-12-23 | "Also show which gear is used. The gear change sound has to be improved, the sound is awful. Check Creative Commons for car gear shift and driving sounds." | the gear is in step 3; the sounds are step 5 (REQ-042), after the owner's yes to the files |
| 2026-12-23 | "Make it possible to enter a building. The inside is made ad hoc, not pre-existing. Assign a key, like E, to use the door." | REQ-065, step 6 |
| 2026-12-23 | "More police cars." | REQ-061, step 1: two to four cars |
| 2026-12-23 | "Add the Feldbergschule and the sports ground, with a flock of crows. Key E throws peanuts, the crows fly down, peck them up and make happy noises. With real crow sounds." | REQ-069 and REQ-070, steps 7 and 8 |
| 2026-12-23 | "More realistic crashes for the other cars." | REQ-068, step 9 |
| 2026-12-23 | "The car flies when it drives over a small hill or ramp. Fast, a bit of steering and the handbrake give a drift with drift dynamics and sound." | REQ-066 and REQ-067, step 10 |
| 2026-12-23 | "Leaving the airplane always leaves you on foot. With S you can summon the car." | REQ-071, step 11; S walks backwards on foot, so S is tapped twice |
| 2026-12-23 | "Make the FPS display more visible, with a graph of the last 10 seconds, updated once per second. Let the user set the font size of all menus, for high-resolution screens." | REQ-072, step 12 |
| 2026-12-23 | "Review the whole architecture and code, profile, plan the bottlenecks of typical scenes, make it testable, and remove them in three iterations. Report before and now. The same kind of pretty, but more fluid." | REQ-073, step 13; the numbers of v0.23.0 are the "before" |
| 2026-12-23 | "Run the repository maintenance and the dependency update. Make sure the whole game is testable and the pipeline covers this. Fix everything the branch review finds." | REQ-074, step 14; the review is step 15 |
| 2026-12-24 | "Raise the limit, still reasonable and good." (for the size of the scripts) | [D-029](decisions.md#decisions); the rooms ship in v0.25.0 |
| 2026-12-24 | "No mutation tests, let's focus on the game first! Write this into a rule. But do the rest of the maintenance." | rule in [AGENTS.md](../AGENTS.md) and [D-030](decisions.md#decisions); the maintenance goes on without it |
| 2026-12-24 | "Make sure our code is safe and can't crash anything. Review the branch and fix all. Get the rest of the functionality done." | kills are guarded (0.26.3); the branch review of v0.27.0 follows when its parts are merged |
| 2026-12-24 | "We need a night mode, switched in the options: dark, a starry sky realistic to Trudering, the moon; by day a visible sun and clouds; at night light cones of cars and street lights, and some windows lit." | REQ-075, step 16 |
| 2026-12-24 | "More destructible things: ram a tree and the bark is visibly damaged; with enough damage the tree falls." | REQ-076, step 17 |
| 2026-12-24 | "The model of the other cars has to be improved. Realistic cars like ours. And they are sometimes honking; make them more realistic." | REQ-077 and REQ-078, steps 18 and 19 |
| 2026-12-24 | "Write a really big plan and get all done. Review the branch yourself and fix the issues." | [the plan for v0.27.0 to v0.33.0](#plan-for-v0270-to-v0330-owner-wishes-of-2026-12-24) |
| 2026-12-24 | "Delegate as much as possible, up to four subagents, fitting models. Update the plan and AGENTS.md, cut releases step by step, and fix the GitHub pipelines." | [working style](../AGENTS.md#working-style-owner-2026-12-24); all red runs were on old work branches and are fixed there; the slow release is step 20 |
| 2026-12-24 | "Make the game as pretty as possible. Think how it looks right now, make a list of improvements, put them to the plan and get them done." | REQ-079; [steps 28 to 34](#prettier-faster-and-crash-free-owner-wishes-of-2026-12-24) |
| 2026-12-24 | "Review the performance and check what can be changed so that we get more fps with the same quality. Think about culling and viewports, or pre-rendering, so that we have the fastest game." | REQ-073; [steps 24 to 27](#prettier-faster-and-crash-free-owner-wishes-of-2026-12-24) |
| 2026-12-24 | "Review yourself, work in iterations, and make the game crash free." | REQ-080; [step 23](#prettier-faster-and-crash-free-owner-wishes-of-2026-12-24) |
| 2026-12-24 | "Get the functional aspects done, like the three schools, the crows and the sports ground." | the schools and the sports ground are live since v0.25.0 (REQ-049, REQ-069); the crows are done (0.26.7) and come with v0.27.0 (REQ-070) |
| 2026-12-24 | "Also do intermediate code and architecture reviews." | [working style, point 10](../AGENTS.md#working-style-owner-2026-12-24); the first one runs on the candidate of v0.28.0 |
| 2026-12-24 | "Get the quality up, the performance has to get better." | REQ-073 and REQ-079, [steps 24 to 34](#prettier-faster-and-crash-free-owner-wishes-of-2026-12-24); [working style, point 11](../AGENTS.md#working-style-owner-2026-12-24): no release may be slower or look worse than the one before |
| 2026-12-25 | "Review if we have a proper SBOM as part of the release page, in SPDX format and also CycloneDX." | REQ-060, step 38: the releases have both files already, but they name only the game and three.js, and only the SPDX file is checked |
| 2026-12-25 | "Review all the code and the assets." | step 37 |
| 2026-12-25 | "Make the cars and the tank also leave temporary tracks when you drive over grass or lawn." | REQ-081, step 40 |
| 2026-12-25 | "More funny sayings of the avatar when the police beats him." | REQ-061, step 39 |
| 2026-12-25 | "The other cars shall be more destructible, fold, and get squished when the tank drives over the bonnet." | REQ-082, step 41 |
| 2026-12-25 | "Get it all merged and cut the v0.29.0 release." | v0.29.0 has steps 18, 40, 42 and 43; the other steps that were planned for it move to v0.30.0, and each later release moves by one |
| 2026-12-25 | "Make sure all docs are up to date, and update AGENTS.md and the plan." | every document is compared with the game before v0.29.0; [working style, point 12](../AGENTS.md#working-style-owner-2026-12-24) makes this a step of each release |
| 2026-12-26 | "Check how to get the pipelines done faster." | step 47. Measured in run 51919500957: 17 to 21 minutes of each browser job are tests; nothing waits for a runner |
| 2026-12-26 | "Is culling implemented for a faster game?" | yes, for houses, ground, roads and near trees; far trees and hedges follow in step 25 |
| 2026-12-26 | "Can stuff be pre-rendered?" | far trees are baked pictures already. A table of hidden squares, made beforehand, was measured and is not worth it (step 25); step 26 looks at far houses |
| 2026-12-26 | "Decals for the car and the tank: white stripes for the first car, like the blue cheat car of Age of Empires, or hearts for the tank." | REQ-083, step 46 |
| 2026-12-26 | "Stop the work, stop the background worker, I must hibernate." | all work stopped; the state and the next steps are in [Status](#status-updated-with-each-step) |
| 2026-12-26 | "Store and document what you did." | this status, the [reviews of the day](reviews/2026-12-26.md) and the measurements in [perf.md](perf.md) |
| 2026-12-26 | "Resume", with subagents as before. | the work goes on in the order of [Status](#status-updated-with-each-step) |
| 2026-12-26 | "Up to eight subagents. Use thinking before brute forcing." | thinking first is a rule in [AGENTS.md](../AGENTS.md#subagent-workflow-this-project); the number holds only until the next row |
| 2026-12-26 | 23 change requests for the game, and "get all done". | each one is designed; the designs were attacked in a fresh context. They get requirements and steps here before the work on them starts, after v0.31.0 |
| 2026-12-26 | "Maybe we raise the limit" (of the start code). "We shall allow more pedestrians and cars. It is my wish." | measured on the owner's laptop while it is idle, then the limits follow |
| 2026-12-26 | "Go back to four subagents max." | rule 7 in [AGENTS.md](../AGENTS.md#subagent-workflow-this-project) |
| 2026-12-27 | "Use up to eight subagents, and plan ahead. Get all done." | rule 7 in [AGENTS.md](../AGENTS.md#subagent-workflow-this-project); the change requests of 2026-12-26 are built side by side |
| 2026-12-27 | "Put that clip into the repo." | the clip of the police chase, with its credits, is in [docs/media](media/README.md) |
| 2026-12-27 | "Make a workflow.md that describes the work, research, implement, review and release workflow, with Mermaid diagrams." | [How the work runs](workflow.md#how-the-work-runs) |
| 2026-12-28 | "Merge the features faster. A risk-based approach; the full test suite just for the release. More releases, more features done." | [D-049](decisions.md#decisions): tests by risk for each task; v0.33.0 takes no more features, the others follow in small releases |
| 2026-12-28 | Answers to the open questions: fences stop people; an old German voice for "erstmal eene rochn"; a boost for the bicycle; 7 stops without guests and 7 police cars at 50 km/h are fine; the game runs well on the owner's phone; cross-check the texts yourself. "Make a plan, then get them done, and push for a new release." | [the questions](#change-requests-of-2026-12-26), D-050 to D-052, v0.36.0 |
| 2026-12-28 | "Check if there are more and better car driving sounds, for gear shifting and accelerating, with a Creative Commons license, for all cars." | step 51, [wishes of 2026-12-28](#wishes-of-the-owner-of-2026-12-28) |
| 2026-12-28 | "Make it possible to rob other people's cars: near a stopped car, take it with F. The driver gets out. Different attributes per car type." | steps 48 and 49, REQ-098 |
| 2026-12-28 | "Best is a police car: super fast, and a siren instead of a horn." | step 50, REQ-098 |
| 2026-12-28 | "Do not use any known brand names." | rule for all steps of the [wishes of 2026-12-28](#wishes-of-the-owner-of-2026-12-28) |
| 2026-12-28 | "The ramps in the park have to be steeper, so better flights are possible." | step 52, REQ-067 |
| 2026-12-28 | "A racing mode with tracks and gates; you have to drive a full round." | step 53, REQ-099 |
| 2026-12-28 | "More bikes somewhere; when you walk near, the avatar gets on them, like temporary borrowing." | step 54, REQ-101 |
| 2026-12-28 | "When the police catch you, you have to solve a calculation, up to 10 × 10; else you are reset to the start, without a car." | step 55, REQ-100 |
| 2026-12-28 | "Focus on new functionalities, then expand testing. First get it to work." | order of the [wishes of 2026-12-28](#wishes-of-the-owner-of-2026-12-28); step 58 |
| 2026-12-28 | "Put a red marker 5 m before the invisible wall where the map ends. Who drives over it flies backwards by 100 m, with car and all, as in an old motocross game." | step 59, REQ-102 |
| 2026-12-28 | "More pedestrians and cars. Wasserburger Landstraße was almost empty." | step 60. Cause: the cars spread evenly over all streets near the player, so a main street got no more than a side street |
| 2026-12-28 | "Make the traffic lights switch phases, so one side drives, then the next one." | step 61. The two phases exist in the code; what shows in play is checked first |
| 2026-12-29 | "Yes" to the ten free car sounds from freesound.org and to a free German voice with its speech program. | step 51, REQ-042, REQ-088; downloaded on 2026-12-29, all CC0, for v0.40.0 |
| 2026-12-29 | "Yes": painting a taken car also paints your own car. | stays as it is, [D-053](decisions.md#decisions) |
| 2026-12-29 | "Yes": the prettier light may cost up to 1.5 ms for each picture. | step 62, REQ-079, [D-054](decisions.md#decisions) |
| 2026-12-29 | "Add also the bus and the buggy and our 'red car' as regular cars to the traffic. We will be able to pull people out with F and use their car. And there are bicycles standing around and we can use them." | step 68, REQ-103. The bicycles are in the game since v0.38.0 (REQ-101) |
| 2026-12-29 | "Add also vans and transporters to the game." | step 69, REQ-103. Two small vans are in the game already |
| 2026-12-29 | "A new racing mode. Split screen. For two people on one computer." "Do a huge and big redesign, and then we have to adapt all implementations." "And the night mode works as well?" | steps 70, 72, 74 and 75, REQ-104, [D-058](decisions.md#decisions), [the wish](split_screen_mode.md) |
| 2026-12-29 | A tank garage in the city (in the same text) | step 73, REQ-105 |
| 2026-12-29 | "We have to be able to map the keys, via option menu. Local storage in browser. Persistent." | step 71, REQ-106 |
| 2026-12-29 | "Tomorrow morning I want to do the racing game, on one computer." | step 72: a build of the branch was ready to play in the morning of 2026-12-30 |
| 2026-12-29 | "Get all done": what was left after v0.39.0, the maintenance, the documents and the release. | [steps 62 to 67](#after-v0390) |
| 2026-12-30 | "The garage tank shall be able to fire." | step 76, REQ-104, REQ-097 |
| 2026-12-30 | "No choice of cars first." "The rival may take an empty car." | stays as it is: every empty vehicle, but not the car in which the rival started, as [the wish](split_screen_mode.md) says |
| 2026-12-30 | "The police catch you and beat you, no question. They hunt the player who did more damage. If both players are criminals, they hunt both." | step 77, A-416 |
| 2026-12-30 | "Start the split screen randomly in day and night." | step 78, A-417 |
| 2026-12-30 | "Review the last release changes and fix all of the up to twenty findings." | step 79 |
| 2026-12-30 | "Run a performance profiling, fix the worst bottlenecks, even adjust the architecture." | step 80, REQ-073 |
| 2026-12-30 | "Render two videos of the split-screen race for LinkedIn", and facts for the post as bullet points | steps 81 and 82 |
| 2026-12-30 | "Make sure the README, all documents and the GIFs and videos are updated." "Update the plan and AGENTS.md." | step 83, rules 12 and 15 in [AGENTS.md](../AGENTS.md#working-style-owner-2026-12-24) |
| 2026-12-30 | "Turn on all Dependabot alerts and helps for this project." | alerts, security updates, secret scanning and weekly updates were on already; since 0.41.4 the fixes for alerts come [in one pull request for each kind of package](../.github/dependabot.yml). The one open alert (Pillow) has no fixed version yet: [MD-009](maintenance-deferrals.md) |
| 2026-12-30 | "The gates for the race shall have the white and black checkerboard, not a red and blue ribbon. Typical racing styling." | step 84, REQ-104 |
| 2026-12-30 | "The bars for boost and speed shall have a name on them. Only one split screen shows the frame rate." | step 84, REQ-104, REQ-029 |
| 2026-12-30 | "Clean up locally and remove what we do not need." | after the release: worktrees, branches and scratch files of the finished tasks. The 55 old local branches are deleted too, with a backup outside the repository |
| 2026-12-30 | "The police is OK, it is fitting. The vans look OK too." | confirms A-416 (points and shares of the police) and the size of the larger vans in A-400; no change |
| 2026-12-26 | "Hold to repair in three seconds" (CR-01) | REQ-030, REQ-036; tasks T1 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Random roadside speed checks" (CR-02) | REQ-094, REQ-022; tasks PO2, PO4 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Escalating police reinforcements" (CR-03) | REQ-061, REQ-051, REQ-082; tasks AU2, PO1, P3, PO5 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Officers can pull the player from a stopped tank" (CR-04) | REQ-095, REQ-051; tasks PO3, PO6 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Shift boost and tachometer gauge" (CR-05) | REQ-085; tasks T2, B5, T3 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Language selection and complete localization" (CR-06) | REQ-084; tasks B1, B3, B6, B7 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Pedestrians walking dogs" (CR-07) | REQ-087, REQ-026; tasks P4, P5, P8, P9 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Near-miss heckles, angry motorists and witnesses to damage" (CR-08) | REQ-088, REQ-028, REQ-031; tasks AU0, P1, P2, P3, P6, P7, P8, P9 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Recheck aerial and map features around all three schools" (CR-09) | REQ-089, REQ-018, REQ-049, REQ-069, REQ-070; tasks SC2, SC3, SC6, SC7, SC1, SC4, SC5, SC8, SC9 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "A horn for every vehicle type" (CR-10) | REQ-086; tasks S1, S3, S7 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Blue regular car with twin white stripes" (CR-11) | REQ-083; tasks S4 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Tap S on foot to summon the car" (CR-12) | REQ-071, REQ-006, REQ-030; tasks B8 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Drive a school bus and carry passengers between bus stops" (CR-13) | REQ-090, REQ-058; tasks AU3, R1, R3, R5, R6, R8 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "All cars can crush hedges at 10 km/h" (CR-14) | REQ-059; tasks T4, R5 (the bus) in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Steer the parachute and animate the landing" (CR-15) | REQ-071; tasks A2, A3 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Drop water or paint balloons from the airplane" (CR-16) | REQ-096; tasks A4, A5, AU1, P2, SP, A7, A9 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Fire paint balloons from the tank" (CR-17) | REQ-097, REQ-058; tasks A4, A5, A6, AU1, A8, A9 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Make map markers larger and easier to spot" (CR-18) | REQ-063, REQ-054; tasks S5, S6 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Raise the airplane’s top speed to 200 km/h" (CR-19) | REQ-057, REQ-064; tasks A1 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Add pedestrians and civilian traffic when performance allows" (CR-20) | REQ-091, REQ-026; tasks N0, G1 to G6, LC in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Frequent fawns and occasional wolves in wooded areas" (CR-21) | REQ-092; tasks W4, AU1, W1, W2, W3, W5 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Higher ramps and applause for each new ramp jump" (CR-22) | REQ-067; tasks T5, T6, T7 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-26 | "Kids’ bicycle with a cat on the rear rack" (CR-23) | REQ-093, REQ-058, REQ-068; tasks R2, AU3, R4, R7, R8 in the [plan of the change requests](#change-requests-of-2026-12-26) |
| 2026-12-31 | "The arrows shall be 3d arrows in split mode." | step 85 |
| 2026-12-31 | "Due to crashes and stuff there were blocked roads, the cars shall try to drive around. Not so long traffic jams." | step 86 |
| 2026-12-31 | "Nowhere else are cars driving, there shall be always some similar density of cars everywhere, when you drive." | step 87 |
| 2026-12-31 | "A bit less trucks and vans. More regular cars." | step 88 |
| 2026-12-31 | "We need a tiny car", a very small city car | step 89 |
| 2026-12-31 | "The gates over the streets for the race have to be wider. More space." | step 90 |
| 2026-12-31 | "By default the fps measurement is always on by configuration." | step 92 |
| 2026-12-31 | "Make a fix for the 'car or tank can't be placed here, not enough space'. Place it nearby where there is space. The warning is annoying." | step 91 |
| 2026-12-31 | "Bushes and fences are less obstacles. Small bump with car and they fall, that's it. No fast speed needed." | step 93 |
| 2026-12-31 | "The bicycles for stealing are seldom. Add tons of bikes." | step 94 |
| 2026-12-31 | Update the text about the project on GitHub, along with the README | step 95 |

## Risks

- **Python 3.14 wheels for GDAL-based libraries.** Fallback: read GeoTIFF with `tifffile`.
- **SwiftShader speed in CI.** CI checks only the counts and the ready flag; fps is measured by hand.
- **LoD2 polygons that fail to triangulate.** Fallback: extrude the footprint to the measured height.
