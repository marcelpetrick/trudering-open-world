# Performance

[REQ-001](requirements.md#requirements) · [Decision D-021](decisions.md#d-021-cull-terrain-tiles-and-tighten-road-contact-queries)

## Run the profile

1. Run `npm ci` and `npx playwright install chromium` from the repository root.
2. From the repository root, run `PW_PORT=48771 PERF_OUT=/path/to/results npm run perf -- profile.spec.ts`.
   Use an empty results directory for each build. Leave `PERF_OUT` unset to use `test-results/perf`.
3. Wait for `4 passed`. Open each pose's `.json` for the camera, frame counts, timings, heap,
   layer probes and 15 largest sampled self times. Open each `.cpuprofile` in Chrome DevTools
   for the full main-thread profile. Use the paired PNGs to check the picture.

The profiler uses a Vite production-mode build with minification disabled to keep JavaScript
function names. It runs one headless Chromium worker, using SwiftShader at 1280 × 720 and DPR 1.
The profile is opt-in. The local pipeline continues to run the existing built-game smoke tests.

The capture runs seeded traffic and player updates at 60 Hz with the game clock paused after a
fixed number of ticks. It waits for the road worker at each capture position. The live window then
runs for about 20 seconds. The drive restarts from the Turnerstraße car spawn every three seconds
with full throttle and an initial speed of 50 km/h. The fly camera looks down from 240 m above
the spawn target. The junction camera looks northwest from x = 6 m, z = −360 m.

CPU timings record update callbacks and submitted frames separately. Streets covers the street
signs and HUD. Roads covers the main-thread view update and request. The Chrome profile samples
the page's main thread. The road worker, GPU process and texture and buffer memory are outside
that profile. The reported heap is V8 used heap after garbage collection. Draw calls and submitted
triangles include shadow passes. Submission interval measures the spacing between frames that pass
the GPU fence. SwiftShader timings compare these runs on this machine. Use the reference Iris Xe
laptop at 1080p to check the 16.7 ms target.

### Rebuild the baseline

The paired profiles use `main` at `93669e63b7bbeeeb7b4f0d610a68da63c07382ef` and the M11
candidate based on `2afb194a5eb65118b743ad2e31b050a069a662c6`. Between those commits, the
game files differ only in the version label. The captures hide the HUD. Run these commands from
the checkout with the profiler to give the baseline the same probes. The terrain and contact lookup
come from the archived commit.

```sh
perf_baseline=$(mktemp -d)
git archive 93669e63b7bbeeeb7b4f0d610a68da63c07382ef | tar -xf - -C "$perf_baseline"
ln -s "$PWD/node_modules" "$perf_baseline/node_modules"
sed '/world\.layers\.terrain\.updateVisibility(camera);/d' src/main.ts > "$perf_baseline/src/main.ts"
cp src/env.d.ts src/world.ts "$perf_baseline/src/"
cp src/signs/wire.ts "$perf_baseline/src/signs/"
cp -r src/perf "$perf_baseline/src/"
PW_PORT=48771 PERF_APP="$perf_baseline" PERF_OUT="$perf_baseline/results" npm run perf -- profile.spec.ts
```

## Results

Measured on a Dell Precision 5570 with an Intel Core i9-12900H and 32 GB RAM, running
Manjaro Linux x86-64, Node 24.22.3 and Chromium 160.0.8195.19 with ANGLE SwiftShader.
Each cell reads baseline → candidate. The fixed views use a cached static shadow map. The
separate redraw probe and live peaks include all passes those frames draw.

| Pose | Fixed calls | Fixed triangles | Live peak calls | Live peak triangles | Submits / skips |
|---|---:|---:|---:|---:|---:|
| Start | 126 → 118 | 1,441,287 → 1,281,287 | 126 → 118 | 1,441,859 → 1,281,859 | 18 / 1,186 → 20 / 1,184 |
| Turnerstraße drive | 118 → 116 | 1,381,432 → 1,341,432 | 137 → 134 | 1,504,604 → 1,465,162 | 17 / 1,188 → 18 / 1,188 |
| Traffic junction | 61 → 61 | 1,102,328 → 1,102,328 | 61 → 61 | 1,102,792 → 1,102,792 | 22 / 1,182 → 20 / 1,184 |
| High fly view | 115 → 111 | 1,619,513 → 1,539,513 | 116 → 112 | 1,619,977 → 1,539,977 | 20 / 1,185 → 22 / 1,182 |

| Pose | CPU update p95 (ms) | CPU render submission p95 (ms) | Submit interval p50 (ms) | Submit interval p95 (ms) | Used JS heap at end (MiB) |
|---|---:|---:|---:|---:|---:|
| Start | 0.90 → 0.60 | 2.40 → 2.10 | 1,117 → 1,017 | 1,367 → 1,133 | 73.7 → 73.3 |
| Turnerstraße drive | 1.10 → 0.90 | 16.70 → 4.80 | 1,167 → 1,133 | 1,250 → 1,367 | 73.1 → 73.4 |
| Traffic junction | 0.80 → 0.60 | 1.90 → 1.90 | 933 → 967 | 983 → 1,283 | 73.0 → 72.9 |
| High fly view | 0.80 → 0.60 | 2.90 → 2.30 | 1,033 → 867 | 1,183 → 1,250 | 72.8 → 73.0 |

| Pose | Car p95 (ms) | NPC p95 (ms) | Cats p95 (ms) | Streets p95 (ms) | Roads p95 (ms) |
|---|---:|---:|---:|---:|---:|
| Start | 0.10 → 0.10 | 0.50 → 0.40 | 0.10 → 0.10 | 0.10 → 0.10 | 0.00 → 0.10 |
| Turnerstraße drive | 0.60 → 0.40 | 0.60 → 0.50 | 0.00 → 0.00 | 0.10 → 0.10 | 0.20 → 0.10 |
| Traffic junction | 0.10 → 0.10 | 0.50 → 0.40 | 0.10 → 0.10 | 0.10 → 0.10 | 0.00 → 0.00 |
| High fly view | 0.10 → 0.10 | 0.60 → 0.40 | 0.00 → 0.00 | 0.10 → 0.10 | 0.00 → 0.00 |

A recorded zero can mean the callback finished within the timer's 0.1 ms resolution.
The separate CPU timings use samples from different calls and their percentiles do not add up.
Live CPU submission samples are sparse under SwiftShader. The start submission interval fell.
The drive, junction and fly p95 intervals rose. Use the fixed-frame counts to compare the
submitted workload and the reference laptop to establish frame pacing.

### Hotspots and changes

- **Terrain.** The start probe attributed 780,000 triangles to terrain. The terrain-only
  experiment cut the start by 8 calls and 160,000 triangles at the same camera. A forced
  static shadow refresh at that camera fell from 141 calls and 1,491,511 triangles to 133 calls
  and 1,331,511 triangles. The fixed traffic junction saw all the same tiles, so its counts held.
- **Road contact.** The lookup function `top` fell from 106.4 ms with terrain culling alone to
  54.2 ms after eliminating coordinate-array creation, across 1,204 update callbacks in each
  start window. The full baseline → candidate self times were 115.8 → 54.2 ms at the start,
  106.6 → 32.3 ms on the drive, 140.0 → 45.4 ms at the junction and 106.2 → 38.0 ms in fly mode.
  The remaining leading sampled game functions included the lane lookup `nearestOnLane` and
  the footprint test `insideFootprint`.
- **Road rendering.** At the baseline start the road batch submitted 89,409 triangles in 5 calls.
  The bigger gain was culling terrain. The high fly view still peaked at 1,539,977 triangles.
  The 1.5 M smoke budget checks the start and a short drive, with a static shadow refresh.

### Matched views

All four pairs have identical camera eye, target and FOV, and identical simulation tick counts.
The traffic junction capture has four drawn NPC cars in each build. ImageMagick pixel comparison
returned zero changed pixels for each of the four 1280 × 720 pairs. Click a picture to open it at
full size.

| Pose | Before | After |
|---|---|---|
| Start | [![Start before](img/perf/start-before.png)](img/perf/start-before.png) | [![Start after](img/perf/start-after.png)](img/perf/start-after.png) |
| Turnerstraße drive | [![Drive before](img/perf/drive-before.png)](img/perf/drive-before.png) | [![Drive after](img/perf/drive-after.png)](img/perf/drive-after.png) |
| Traffic junction | [![Junction before](img/perf/junction-before.png)](img/perf/junction-before.png) | [![Junction after](img/perf/junction-after.png)](img/perf/junction-after.png) |
| High fly view | [![Fly before](img/perf/fly-before.png)](img/perf/fly-before.png) | [![Fly after](img/perf/fly-after.png)](img/perf/fly-after.png) |

## Look (D-023)

[REQ-023](requirements.md#requirements) · [Decision D-023](decisions.md#d-023-look-quality-setting-sky-light-and-post-processing)

Measured on 2026-12-16 on the same machine with `npm run perf` (SwiftShader, 1280 × 720, DPR 1).
"Before" is `main` at `50e32d8`. "Low" is the default on a software renderer. Run "high" with
`PERF_QUERY="&quality=high"`. Each cell reads before → low → high. The fixed view uses the cached
static shadow map; the redraw probe forces a static shadow refresh.

| Pose | Fixed calls | Fixed triangles | Redraw calls | Redraw triangles | Live peak calls |
|---|---:|---:|---:|---:|---:|
| Start | 85 → 82 → 83 | 1,099,129 → 1,214,349 → 1,239,449 | 97 → 94 → 95 | 1,150,345 → 1,318,790 → 1,343,890 | 85 → 82 → 83 |
| Turnerstraße drive | 83 → 73 → 74 | 1,197,560 → 1,177,332 → 1,196,160 | 95 → 85 → 86 | 1,249,608 → 1,282,605 → 1,301,433 | 95 → 86 → 86 |
| Traffic junction | 57 → 52 → 53 | 1,013,020 → 1,224,152 → 1,266,796 | 70 → 65 → 66 | 1,058,647 → 1,327,578 → 1,370,222 | 57 → 52 → 53 |
| High fly view | 76 → 64 → 65 | 1,307,969 → 1,041,581 → 1,108,041 | 88 → 76 → 77 | 1,365,486 → 1,153,126 → 1,219,586 | 77 → 65 → 66 |

What changed, at the start view (meshes and triangles of each layer, before → high):

- **Terrain:** 31 tiles with 620,000 triangles → 81 ground patches with 445,894 triangles. Each
  patch draws one of three levels of detail, and three.js culls the patches outside the view.
- **Buildings:** 2 meshes with 198,370 triangles → 3 meshes (walls, roofs, plinths) with 719,638
  triangles: eaves, plinths and the facade layout of world format 2.
- **Trees, roads, signs, traffic and movers:** unchanged.

The built-game budget tests (both ≤ 150 calls and ≤ 1.5 M triangles) read before → after:
[smoke.spec.ts](../tests/e2e/smoke.spec.ts) start frames 83 → 92 calls, driving 83 → 80 calls,
driving with a static shadow refresh 92 → 84 calls and 1,225,890 → 1,311,197 triangles.
[look.spec.ts](../tests/e2e/look.spec.ts) high start frames: 93 calls, 1,341,850 triangles.
The counters now cover every pass of a frame. The game compiles its shaders and converts the
car's reflection map before the first frame; before, that conversion ran in the first frame
(42 draws) and the per-render counter hid it.

| Drive (high) | High fly view (high) |
|---|---|
| [![Drive on high](img/look-drive.png)](img/look-drive.png) | [![Fly view on high](img/look-fly.png)](img/look-fly.png) |

The other captures of the same poses (before, low, high) were checked by eye and are not kept.

## Tree types (REQ-040, D-025)

Thirteen tree types give one instanced mesh per type and level of detail. The street scene
([scenes/street.spec.ts](../tests/e2e/scenes/street.spec.ts)) measured 208 draw calls together with the
furnished car of REQ-036 (180 before). As D-025 says, the look stays and the limit of that scene is raised to 229, the
measured value plus 10 %. The overhead start view of
[scenes/look.spec.ts](../tests/e2e/scenes/look.spec.ts) went from 160 to 188 calls; its limit is 207. The start view needs 111 calls and 1.25 M triangles. Together with the furnished car, the other built-game budget tests measured 152 to 187 calls;
their shared limit in [helpers/budget.ts](../tests/e2e/helpers/budget.ts) is 206. Merging the tree meshes into one
batched mesh per level is the way back below 150 when performance work starts.

## Vehicles (REQ-056, REQ-058)

One vehicle of the player is in the scene at a time. The buggy costs less than the red car. The tank has 1 % fewer triangles and a fifth of the draw calls; its turret and gun move. The limits of the browser tests stay as they are. The counts come from the meshes of each model at rest, without the shadow pass.

| Model | Draw calls | Triangles |
|---|---:|---:|
| Red car | 55 | 38,556 |
| Buggy | 30 (25 before its panels came off, 2026-12-29) | 29,958 |
| Tank | 10 | 38,354 |

The [browser test](../tests/e2e/vehicles.spec.ts) drives each vehicle from the start point at 640 × 400 and checks the frame against the shared limits (206 calls, 1,689,036 triangles). Measured on 2026-12-23 with SwiftShader, one frame each, shadows included. What is in view differs a little from run to run.

| Vehicle | Draw calls | Triangles |
|---|---:|---:|
| Red car | 186 | 1,469,600 |
| Buggy | 158 | 1,472,742 |
| Tank | 142 | 1,527,290 |

## Police cars and the arrest scene (REQ-061)

Outside a chase nothing is drawn and no step is taken, so a frame costs the same as before. All police cars are instances of the same meshes: one for each level of detail and one for each blue light. Since [REQ-077](requirements.md#requirements) they have the bodies of the traffic. On low they have no shadow pass; on high they are in the map of [what moves](#the-time-that-the-light-may-take-req-079), one more draw call for each mesh. Counted from the meshes, without that map:

| What shows | Draw calls | Triangles |
|---|---:|---:|
| 1 police car, closer than 20 m | 3 | 7,554 |
| 1 police car, farther away | 3 | 1,466 |
| 4 police cars, near and far | at most 4 | at most 30,216 |
| 1 officer | 2 | 16,338 |
| Stars and 3 bubbles | 2 | 56 |

- **The scene in the game:** at most 182 draw calls and 1,458,446 triangles, with the red car, two police cars, four officers, traffic and people at the start point (Chromium with SwiftShader, 720 × 405, 2026-12-24). The limits are 206 and 1,689,036. The [browser test](../tests/e2e/arrest.spec.ts) checks each frame of the scene against them.
- **Step time:** four cars take about three times as long as one. In Node, on the shipped map at 90 km/h, two runs gave 0.27 and 0.48 ms per step on average for one car, and 0.82 and 1.47 ms for four. The slowest 1 % took 3.6 and 6.5 ms for one car, and 4.6 and 11.7 ms for four. The machine was busy in both runs, so this is a hint and not a proof. A step has 16.7 ms.
- **Download:** the scripts are 19 kB larger without gzip. No file is loaded.

### Up to ten police cars (REQ-061)

The rules are in [tech.md](tech.md#more-police-cars-req-061). Measured on 2026-12-27 on the real map, with 12 starts for each speed (4 starts at 90 km/h). The player has rammed four police cars. The table counts the police cars within 80 m from second 60 to second 90.

| Player | Mean | Worst start | Time with 8 or more |
|---|---:|---:|---:|
| 30 km/h | 9.3 | 6.7 | 89 % |
| 40 km/h | 8.3 | 5.2 | 78 % |
| 50 km/h | 7.4 | 5.2 | 52 % |
| 90 km/h | 3.0 | 1.4 | not measured |

- **Goal:** 8 cars at 50 km/h ([REQ-061](requirements.md#requirements)). It is missed by 0.6.
- **Fair:** of 16 starts of a player who never rams, ten cars caught 1, 0 and 1 at 60, 90 and 140 km/h. Four cars caught 5, 1 and 1.
- **Step time** at 50 km/h, with all cars on the road: 0.48 ms with four cars and 0.97 ms with ten; another run gave 0.52 and 1.36 ms. The machine was busy (load 15 to 25), so this is a hint and not a proof.
- **In the browser** (v0.35.0, 2026-12-28, graphics card, high quality, `--scenes tenCars`): 60 s at 40 km/h after four rammed police cars, four runs. In the two runs that counted them, ten police cars were on the road at the peak. The processor takes 5.8 ms per picture in the mean and 7.9 ms at 95 %; the police need 1.9 ms of it. The median interval is 16.67 ms, and the longest picture took 33 ms.
- **Draw calls:** the same four meshes hold all ten cars.

### Speed checks (REQ-094)

Measured on 2026-12-27.

- **Search for the places:** it has 1,637 steps, and the slowest took 0.77 ms (best of 10 runs for each step). Before the change, a typical slow step took 2.3 ms.
- **Draw calls,** in a plain scene: 7 for a check near the player, and 8 while the lamp is lit. In the full game they are not measured.

## Damaged traffic cars (REQ-068)

Five damaged cars in one view against the same five undamaged, in Chromium with SwiftShader (640 × 360, 2026-12-24):

| | Undamaged | Damaged |
|---|---:|---:|
| Draw calls | 102 | 114 |
| Triangles | 1,395,033 | 1,412,543 |
| Step of the game | 0.3 ms | 0.5 ms |

- **Frame time:** the new draw calls take 157 ms of 9,099 ms, or 1.7 % of the frame. SwiftShader draws on the processor, so only the share is of use. It is not measured on a graphics card.
- **Limits:** at most 8 cars lie or slide (6 when this was measured, [the step with more](#more-wrecks-at-once-req-088)), and 4 damaged ones drive in the traffic. All loose parts share one draw call (160 parts), as do the skid marks (480 pieces) and the steam (180 puffs). None of the three costs a draw call while it is empty.
- **Download:** the scripts are 21 kB larger without gzip. No file is loaded.

### More wrecks at once (REQ-088)

Step of the traffic in ms with 6 wrecks before the change, and with room for ten after it. Old and new code in turn, median of 3 runs each, on a busy machine on 2026-12-27:

| Wrecks | Before | After |
|---:|---:|---:|
| 0 | 0.26 to 0.28 | 0.26 to 0.29 |
| 6 | 0.54 to 0.55 | 0.53 to 0.56 |
| 10 | 0.63 to 0.64 | 0.60 to 0.70 |

In the test scene, without the shadow pass, 6, 8 and 10 wrecks take 11, 13 and 15 draw calls. The cigarette of a driver takes one more while it shows. The game has room for 8 ([D-048](decisions.md#decisions)).

### Traffic after a crash

A sweep on the shipped map plays 240 s after a crash with the car nearest to the player: six places, four random seeds and three kinds of hit, so 72 runs. The player's camera stays at the place. The table counts the runs with a car that stands for 60 s or longer.

| Hit | Before | After |
|---|---:|---:|
| From behind, 40 km/h | 12 of 24 | 0 of 24 |
| From the side, 25 km/h | 21 of 24 | 0 of 24 |
| From the side, 70 km/h | 6 of 24 | 7 of 24 |
| All | 39 of 72 (73 cars) | 7 of 72 (13 cars) |
| Mean speed of the traffic | 15.1 km/h | 19.8 km/h |

The sweep was a single measurement and is not in the pipeline; [crashJam.real.test.ts](../tests/unit/npc/crashJam.real.test.ts) repeats six of its cases there. Without a crash no car stands so long, before or after. The seven runs that are left have a car that cannot drive any more. It stays on the lane while the player looks at it, as before.

## Bodies of the traffic cars (REQ-077)

[REQ-077](requirements.md#requirements) · [How it works](tech.md#b54-bodies-of-the-traffic-cars-req-077)

Triangles and vertices of one car, counted from the mesh data (2026-12-25). Before, each car had 464 triangles at every distance, those of all four types in one mesh.

| Level | From | Triangles | Vertices | Draw calls for all cars of the level |
|---|---:|---:|---:|---:|
| Near | 0 m | 7,530 | 6,354 | 1 |
| Far | 20 m | 1,442 | 1,520 | 1 |
| Hit car, at any distance | – | 7,530 | 6,354 | 1 for each car |

The traffic is drawn in the meshes of the parked cars, so all cars together take at most 2 draw calls. That is as many as before the change.

The [typical scenes](#typical-scenes-req-073) before (0.27.22, commit `c453c7e`) and after, on high, 1280 × 720. Draw calls and triangles are the mean of all frames, the shadows included:

| Scene | Draw calls | Most in one frame | Triangles | Limit of triangles |
|---|---:|---:|---:|---:|
| Start | 157.0 → 156.4 | 199 → 157 | 609,483 → 616,143 | 669,868 |
| Junction | 82.0 → 82.0 | 124 → 83 | 517,528 → 520,904 | 568,329 |
| Drive at 50 km/h | 142.5 → 142.7 | 191 → 174 | 612,382 → 615,366 | 654,988 |
| Police chase | 144 → 143 | 191 → 177 | 623,124 → 625,923 | – |
| Crash | 140 → 140 | 171 → 171 | 623,090 → 625,986 | – |

The traffic starts at random places, so the draw calls of the first three rows are the mean of four starts. In one of the four the scripted drive hits a traffic car by chance, and its glass, steam and tyre marks take 1.3 calls more. That is the whole rise of the drive: the other three starts need 142.5 → 142.3. No triangle limit had to change.

Processor time of a frame (ms), mean of each run. The runs of the two builds took turns on a computer that others used too, so compare only the runs of one row:

| Scene | Before | After |
|---|---:|---:|
| Start | 3.72, 4.91 | 3.56, 3.64 |
| Junction | 3.46, 3.48, 4.41 | 3.23, 3.21, 3.31 |
| Drive at 50 km/h | 3.64, 4.58 | 3.63, 3.95 |
| Police chase | 6.09, 5.81, 5.74 | 4.81, 5.53, 4.71 |
| Crash | 4.53, 4.64 | 4.09, 4.06 |

The time of the police chase depends on the cars that stand in the way of the police car by chance: over five starts it looked 3.2 to 5.0 million times for the place of a car on a lane before, and 3.9 to 5.4 million times after. Now it does this only for cars that are close enough to be on its way, which takes the police from 1.5 to 0.6 ms in a frame.

The [crash scenes](../tests/e2e/scenes/traffic_crash.spec.ts), one picture each:

| Picture | Draw calls | Triangles |
|---|---:|---:|
| Car in the air | 200 → 200 | 777,481 → 788,415 |
| Rolled car at rest | 142 → 141 | 614,029 → 623,964 |
| Pile-up | 186 → 182 | 613,159 → 609,884 |
| Driver beside the car | 182 → 182 | 503,856 → 514,640 |

- **Many cars.** With 20 more cars in the view at the start, the busiest frame has 182 draw calls and 793,906 triangles ([traffic.spec.ts](../tests/e2e/traffic.spec.ts), 2026-12-25). The limits are 206 and 1,689,036.
- **Nothing new for each frame.** The numbers of a car (type, paint, plate, wheels, lamps) lie in one buffer that is made once. So the cars of a level are two uploads in a frame.
- **First frame with a car.** It has 42 more draw calls, once: Three.js filters the picture of the sky for the reflections. The red car did this before as well; now all cars share one picture.
- **Time to build.** Each type of a level is built in a task of its own while the game loads. The longest task takes 35 to 53 ms on the processor, and 35 to 109 ms on the clock (6 cold runs in Node.js 26, load average 20 on 20 threads). All 16 bodies of the traffic together take 106 to 160 ms; the police car adds two. An idle machine and a browser are not measured.
- **Download.** The start code grew from 1,420,549 to 1,462,886 bytes, above the limit of 1,462,099 ([D-029](decisions.md#decisions)). The build now takes the lines of remarks and the indentation out of the shader text ([slimShaders.ts](../src/look/slimShaders.ts)): 1,452,821 bytes, with the same pictures. No file is loaded.
- **Nothing waits for the first near car.** The first picture belongs to loading. It draws each kind of car once, 500 m below the ground: both levels of the parked and the moving cars and of the police car, and a car with damage. That adds 4 draw calls and 30,144 triangles to this one picture. The shader of the hit car is there at the start (61 programs, before 60).
- **Drawn by the processor.** In SwiftShader, as in CI, a picture of the arrest scene takes the same processor time before and after the change, about 20 s. Single pictures take three to five times as long, in all versions. The cars do not cause this: [the computer slows itself down](#a-slow-picture-in-the-arrest-scene).
- **Graphics card.** The frame time on a graphics card is not measured.

### A slow picture in the arrest scene

Some pictures of the arrest scene took several times as long as their neighbours. Two causes were possible: the first near car, or a near car that fills much of the picture. Neither is right.

**What was measured** (2026-12-25, SwiftShader, 640 × 360, 16 drawing threads, a computer that others used too). The game went from the start through the chase to the beating, with the same steps in each run. Each logged picture was drawn to its end. The log has the processor time of the browser's graphics process, the cars in each near mesh and the distance of the nearest car.

| Build | Pictures | Usual picture of the beating (median) | Slow pictures |
|---|---:|---:|---|
| Before the bodies (`7c0ffb3`) | 65 | 19.9 s | 75, 44, 53 and 104 s |
| With the bodies (`5845892`), run 1 | 29 | 19.4 s | 88 s |
| With the bodies (`5845892`), run 2 | 29 | 21.9 s | none |
| Cars drawn once while loading, run 1 | 49 | 21.8 s | 98 and 61 s |
| Cars drawn once while loading, run 2 | 69 | 21.2 s | 75, 61 and 68 s |

The very first picture is not in the last column. It uploads the whole world and takes 31 to 55 s.

- **Not the first near car.** Before the fix, the picture in which the near mesh of the parked cars goes from 0 to 1 took 21.7 and 18.9 s, and the one with the first near police car 21.1 and 20.0 s. The pictures around them took 18.9 to 21.3 s. After the fix they took 20.8 and 22.3 s in run 1. In run 2 one of them was slow by chance, see below.
- **Not the size of a near car.** All pictures of the beating have one parked car and two police cars in the near meshes, and the nearest is 7.6 m away. The slow ones are among them, at other steps in each run.
- **Not the cars at all.** The build without the new bodies has slow pictures too. The three runs without one, in the first measurement, were too short to show it.

**The cause is the clock of the processor.** In the last run a fixed calculation outside the browser was timed every 0.7 s:

| Picture | Processor time | Clock (median) | Fixed calculation: median, longest |
|---|---:|---:|---:|
| Usual | 17 to 23 s | 1,955 to 2,640 MHz | 0.37 to 1.06 s, 1.12 s |
| First near parked car | 75 s | 400 MHz | 2.6 s, 4.8 s |
| Beating, step 1138 | 61 s | 1,980 MHz | 1.0 s, 4.9 s |
| Beating, step 1139 | 68 s | 400 MHz | 4.0 s, 4.9 s |

The computer runs at its limit of heat all the time. Now and then it goes down to 400 MHz for some ten seconds, and everything on it takes four to five times as long. The picture after that is quicker than usual, at 2,640 MHz. Draw calls, triangles, programs and uploads stay the same. So compare times on this computer only together with its clock, and never judge by a single picture.

### Garbage of the bodies

New objects per picture (KiB), from the [scene benchmark](#typical-scenes-req-073) on 2026-12-25: 1280 × 720, high, without draw calls. The builds before the bodies (`7c0ffb3`) and with all changes took turns, two runs each. The amount does not depend on the clock.

| Scene | Before | After | Change of the mean |
|---|---:|---:|---:|
| Start | 609, 527 | 618, 537 | +1.8 % |
| Junction | 492, 491 | 500, 487 | +0.4 % |
| Drive at 50 km/h | 687, 671 | 719, 712 | +5.4 % |
| Police chase | 1911, 2024 | 1304, 1303 | −33.8 % |
| Crash | 1000, 996 | 1032, 1022 | +2.9 % |

- **Police chase:** a third less. This fits the change above: the police car now looks only at cars that can be on its way.
- **Drive:** the two builds have other traffic in this scene (9 and 10 cars at the end of one run). In the heap profile the rise is spread over the code that both builds have. None of the 25 functions with the most garbage belongs to the new bodies.
- **Crash:** both builds end in the same state. The largest rises in the heap profile are in the renderer of three.js and in the part of the code with the hit cars. Which line makes them is not measured.
- **Shaders in play:** the crash scene adds 1 shader program, before 2.

## Cars that crumple and get pressed flat (REQ-082)

[REQ-082](requirements.md#requirements) · [How it works](tech.md#b55-cars-that-crumple-and-get-pressed-flat-req-082)

- **Draw calls and triangles stay the same** while no car is damaged. On high, 1280 × 720, mean of all frames, 2026-12-26: start 157 calls and 616,126 triangles, junction 82 and 520,891, drive at 50 km/h 139 and 615,340, police chase 144 and 625,949, crash 141 and 625,800, tank 107 and 637,896. All five [triangle limits](#the-limit-on-triangles) hold.
- **A damaged car** is one draw call with 7,530 triangles, as before. At most eight have a mesh of their own, all kinds together. Before, each shoved parked car had one until it was towed away.
- **A new mesh** takes 5 to 8 ms on the processor (one car in Node.js, load average 34 to 40 on 20 threads). So the traffic makes at most one for each picture, and so do the parked cars and the police cars. The tank changes a car in every second step; that shows about 15 times a second. Without this rule it was up to 30 meshes in one slow picture.
- **A pile-up:** a row of five cars, hit from behind at 100 km/h, in Node.js, old and new code in turns in the same run, 9 runs, load average about 35, 2026-12-26:

  | | Each hit makes a mesh | One mesh for each picture |
  |---|---:|---:|
  | Most new meshes in a step | 4 | 1 |
  | New meshes in 3 s | 12 | 7 |
  | Longest step, median | 24.7 ms | 9.2 ms |
  | Longest step, worst run | 44.3 ms | 11.8 ms |

- **The press grid** takes 0.01 to 0.03 ms for each step and each car under the tank.
- **Not measured:** the processor time next to v0.29.0 at the same time on the same machine, and a graphics card.
- **Download:** the scripts of the start are 1,403,495 bytes without gzip, 15,373 bytes more than without this feature. The [limit](#check-a-performance-budget) is 1,462,099 ([D-029](decisions.md#decisions)). No file is loaded.

### Cars that slide on a slope (REQ-082)

A hit car of every type, from behind and from the side, at 20, 50 and 90 km/h, uphill, downhill and across, in the 60 Hz simulation, 2026-12-26. The table shows the worst case. Before, the car crept until the limit of 12 s stopped it. All cars rest on their wheels.

| Car and slope | Until it rests, before | After | Rolls back, before | After | Most lean, after | Off the ground, after |
|---|---:|---:|---:|---:|---:|---:|
| parked, 0 % | 3.4 s | 3.5 s | 0.00 m | 0.11 m | 6.3° | 0.02 m |
| parked, 0.5 % | 12.0 s | 3.5 s | 1.43 m | 0.13 m | 6.7° | 0.03 m |
| parked, 2 % | 12.0 s | 3.5 s | 3.86 m | 0.15 m | 7.7° | 0.04 m |
| parked, 4 % | 12.0 s | 3.5 s | 3.61 m | 0.19 m | 8.9° | 0.05 m |
| pressed, 0 % | 3.7 s | 3.3 s | 0.00 m | 0.02 m | 3.2° | 0.04 m |
| pressed, 0.5 % | 12.0 s | 3.3 s | 1.29 m | 0.03 m | 3.2° | 0.05 m |
| pressed, 2 % | 12.0 s | 3.7 s | 3.58 m | 0.06 m | 4.0° | 0.04 m |
| pressed, 4 % | 12.0 s | 3.5 s | 3.53 m | 0.12 m | 6.6° | 0.07 m |

A steep edge of 1.5 m or more can still take 6 to 8 s at 20 km/h. The [test](../tests/unit/npc/slopes.test.ts) also covers a kerb, a bridge, a hill top, a jump ramp, an edge of 1 m and a house wall on level ground and on 4 %. No car enters the house. At 150 km/h into the wall a pressed car lifts up to 13 cm on slopes up to 4 %.

## Horns of the traffic (REQ-078)

Measured on 2026-12-26 in Node, one step of the simulation at 60 Hz, with ten cars and more in a jam behind the player on the shipped map, 120 s after a first run of 60 s, on a busy machine (load average 30), two runs each:

| Part | Time in a step |
|---|---|
| The whole people layer | 0.15 to 0.30 ms |
| The rules of the horns with 15 cars near a player who stands | 0.03 to 0.06 ms |
| The same with a player at 43 km/h | 0.05 to 0.10 ms |

- **Where the time goes:** for each car within 60 m the driver looks along the lanes ahead. Cars farther away cost next to nothing. The middle of the road is needed only when the player comes towards a car; the first question on a lane then takes about 0.7 ms once. No frame allocates a mesh, a texture or a draw call for it.
- **Sound:** a honk has 2 oscillators, 3 filters, 2 gains and a panner, and frees them at its end. At most two cars honk at once within 60 m. Without a honk a frame does nothing.
- **Download:** the start code has 1,415,233 bytes, less than 5,000 more than without this feature. The [limit](#check-a-performance-budget) is 1,462,099 ([D-029](decisions.md#decisions)). The sound of the horns is a script of its own of 2.6 kB (1.4 kB with gzip) that loads when the audio starts.
- **Not measured:** the time in a browser on a graphics card.

## Paint, glass, people and cats (REQ-079)

[REQ-079](requirements.md#requirements) · [Paint and glass](tech.md#b54-bodies-of-the-traffic-cars-req-077)

No new draw call, render pass, texture file or download. Counted on 2026-12-28 on high, before → after:

| What | Before | After |
|---|---:|---:|
| Corners for each person (runs of the shader) | 360 | 207 |
| Triangles for each person | 120 | 280 |
| Corners for each cat | 924 | 2,012 |
| Looks into the mirror picture for each pixel of paint or glass | 3 | 3 |
| Start code, minified | 828.13 kB | 830.28 kB |

| Triangles per picture (the test of the limits) | Measured | Limit |
|---|---:|---:|
| start | 584,221 | 611,393 |
| junction | 456,624 | 483,109 |
| forest | 421,996 | 449,698 |
| drive50 | 560,746 | 597,030 |
| planeHigh | 462,067 | 509,369 |

- At the start of the game on low: 154 draw calls before and after, 512,431 → 519,247 triangles (+1.3 %).
- **Not measured:** the time on a graphics card. The machine of this change gave the browser no card. Run `npm run bench:scenes -- --gpu` with both builds in turn before the release.

## Light of a summer day (REQ-079)

[REQ-079](requirements.md#requirements) · [How it works](tech.md#b25-look-world-format-2-client-sky-light-and-post-processing-d-023) · [D-035](decisions.md#d-035-the-light-of-a-summer-day)

The new light may not take more time than the old one. What it adds is saved in the light itself. Counted on 2026-12-26 on high, version 0.30.33 without and with it, before → after:

| For each pixel in the light | Before | After |
|---|---:|---:|
| Times the sun is worked out | 2 | 1 |
| Reads of shadow maps, near the player | 15 | 5 or 10 |
| in the 4 m where the near map fades into the far one | 15 | 6 or 11 |
| farther away | 15 | 1 or 6 |
| on a side that the sun does not reach | 15 | 0 |

The lower number of a pair counts where a wall or a tree already takes the sun away: the map of what moves is not read there.

| Redraws of the cached maps in a second | Before | After (near + far) |
|---|---:|---:|
| Drive at 50 km/h | 1.1 | 1.3 + 0.5 |
| Drive at 120 km/h | 2.7 | 3.1 + 1.3 |
| Triangles for each redraw at 50 / 120 km/h | 131,282 / 123,701 | 116,334 / 108,642 |

The triangles before are from version 0.30.8; the roofs of the houses have a few more since then.

| Scene | Draw calls | Triangles, mean | Triangles, most in one picture |
|---|---:|---:|---:|
| start | 157 → 158 | 560,907 → 561,731 | 564,523 → 565,347 |
| drive50 | 139 → 140 | 552,870 → 554,920 | 780,389 → 806,083 |
| drive120 | 141 → 143 | 568,298 → 571,666 | 821,503 → 892,369 |
| planeHigh | 60 → 62 | 383,419 → 387,615 | 720,639 → 746,465 |
| forest | 49 → 50 | 411,368 → 411,913 | 537,109 → 527,444 |

- **The start:** the first picture draws the near map and the second one the far map. So the most draw calls in a picture stay the same (188 → 187 at 640 × 360 with traffic; the limit is 206). The first picture has all shaders (65 → 66, one for the contact shade), and no later picture builds one.
- **Processor:** the drive at 50 km/h, both builds in turn on a busy machine (load average 27 to 35). In parts of the time that the rest of the game takes in the same run, a picture takes 7.1 before and 7.1 after. The contact shade needs about 0.05 ms of it, and one upload.
- **Time of the drawing:** the same picture in both builds in turn, 1280 × 720 in software (SwiftShader), fastest of 12: the street 6,134 → 5,355 ms, the ground close by 2,418 → 2,335 ms, from the plane 3,678 → 3,156 ms. Measured with version 0.30.8 on a busy machine, so read it as a hint. The graphics card is not measured yet.
- **Graphics memory:** the shadow maps have 7.6 million pixels in place of 2.1 million, about 30 MB in place of 8 MB (calculated with 4 bytes for each).
- **Download:** the start code grew by 5,874 bytes to 1,427,934 (limit 1,462,099). The contact shade is a part of 4,008 bytes that only high loads.
- **Low quality:** the same two maps, one light fewer for each pixel and the cheaper tone curve.

### The time that the light may take (REQ-079)

On 2026-12-29 the owner allowed the light up to 1.5 ms per picture on high at 1920 × 1080 on an Intel Iris Xe ([D-035](decisions.md#d-035-the-light-of-a-summer-day)). The aim is 1.0 ms. Each part has one switch in [extras.ts](../src/look/extras.ts). To take a part out, set it to its second value and build again. **On the graphics card the limit holds:** in seven scenes by day v0.40.0 takes at most 0.41 ms more than v0.39.0 at 1280 × 720, at the junction ([table](#v0400-against-v0390)). At 1920 × 1080 that is 0.9 ms at most (calculated, 2.25 times as many pixels). At night the mean is 10.5 ms at most, and the limit is 13 ms. So all parts stay on. Counted without and with all parts:

| Part | Switch | Work for each picture |
|---|---|---|
| Shadows of cars and people | `crowdShadows`: `true` or `false` | one draw call for each mesh of cars or people in use, 44 triangles for each car, and 280 for each person within 60 m |
| Shadows of fences and hedges | `barrierShadows`: `true` or `false` | none; one draw call and 12 triangles for each stretch, when the near map is drawn again |
| Soft edges far away | `farReads`: 4 or 1 | 3 reads more for each pixel in the light from 38 m to 160 m |
| Finer far map | `farPixels`: 2048 or 1536 | none; 4.2 million pixels in place of 2.4 million, when the far map is drawn again |
| Finer map of what moves | `moverPixels`: 2048 or 1024 | 4.2 million pixels to clear in place of 1.0 million |

| Reads of shadow maps for each pixel in the light | Before | Now |
|---|---:|---:|
| near the player | 5 or 10 | the same |
| in the 4 m where the near map fades into the far one | 6 or 11 | 9 or 14 |
| farther away | 1 or 6 | 4 or 9 |
| beyond 160 m, where no map reaches | 1 | 0 |
| on a side that the sun does not reach | 0 | 0 |

| Scene | Draw calls, mean | Triangles, mean | Triangles, most in one picture |
|---|---:|---:|---:|
| start | 161 → 163 | 605,037 → 605,392 | 610,697 → 612,617 |
| drive50 | 144 → 145 | 566,210 → 567,675 | 815,205 → 817,045 |
| junction | 90 → 92 | 493,899 → 495,192 | 507,771 → 511,331 |
| planeHigh | 63 → 63 | 384,448 → 384,526 | 756,902 → 756,902 |
| forest | 52 → 52 | 423,896 → 423,675 | 539,398 → 539,398 |

The last two rows are from a build in which all people of the picture were in the map, so they are the upper end.

- **The night** has the same work, because the moon uses the same maps. **Low** draws the same pixels as before: the pictures of two places have the same colour in each pixel.
- **People:** in the first try each person in the picture was drawn into the map. That was 27,000 triangles more at the start, most of them for people far outside the map. Now only those within 60 m are. Their list needs two small uploads for each picture with somebody near, and the fences one after each 8 m.
- **Redraws:** how often the cached maps are drawn again did not change. Their middle now moves in whole pixels, so the edge of a standing shadow stays where it is. Two pictures of one view, before and after the player walks 4 m, differ in 1.7 % of the pixels in place of 3.8 %. A part of the rest is the seam where the near map fades into the far one, because it goes with the player.
- **Graphics memory:** the shadow maps have 12.6 million pixels in place of 7.6 million, about 50 MB in place of 30 MB (calculated with 4 bytes for each).
- **Shaders:** three more (38 → 41 at a crossing), one each for the cars, the people and the fences in the shadow maps. They are built while the game loads: a new stand-in goes through the shadow pass once with nobody in it. The [test of the first crash](../tests/e2e/first_crash.spec.ts) fails when play needs a new one.
- **Download:** the start code grew by 245 bytes. The part with the contact shade and the shadows, which only high loads, grew from 6,939 to 12,356 bytes.

**Measure it again on the graphics card:**

1. Build both versions, each from its own checkout: `npx vite build --outDir /tmp/light-before --emptyOutDir` and the same with `/tmp/light-now`.
2. Run both in turn, four times each, on an idle machine. Change the names of the files with each turn:

   ```sh
   npm run bench:scenes -- --gpu --dist /tmp/light-before --scenes start,drive50,junction,forest,planeLow --out /tmp/before-1.json
   npm run bench:scenes -- --gpu --dist /tmp/light-now --scenes start,drive50,junction,forest,planeLow --out /tmp/now-1.json
   npm run bench:scenes -- --compare /tmp/before-1.json /tmp/now-1.json
   ```

3. Repeat step 2 with `--query "time=night"`. The mean at night must stay at or below 13 ms.
4. Compare the lowest run of each build. The benchmark draws 1280 × 720 pixels, and 1920 × 1080 has 2.25 times as many. Take 2.25 times the difference as the upper end: the maps themselves do not grow with the picture. So a difference of 0.67 ms or less keeps the limit of 1.5 ms, and 0.44 ms or less meets the aim.

The measurement is complete when the numbers stand in a table like [this one](#v0400-against-v0390).

## The ground near the player (REQ-079)

[REQ-079](requirements.md#requirements) · [How it works](tech.md#b25-look-world-format-2-client-sky-light-and-post-processing-d-023)

Measured on 2026-12-28 on high, the unchanged game of the same day → with the new ground.

| Reads of pictures for each pixel of the ground | Before | After |
|---|---:|---:|
| up to 70 m, lawn or paving | 17 | 12 |
| up to 70 m, gravel or soil | 17 | 9 |
| 70 m to 110 m, one part | 17 | 10 |
| 110 m to 150 m | 17 | 2 |
| farther away | 1 | 2, one of them small and plain |

Where parts meet, each further picture adds 3 reads.

| Ground alone, processor time of the software renderer in ms | Median | Fastest |
|---|---:|---:|
| from the plane, 95 m high | 4,970 → 4,060 | 4,320 → 3,600 |
| start junction | 17,070 → 13,580 | 15,680 → 12,260 |
| down at a lawn | 1,240 → 1,050 | 1,110 → 860 |
| garden beside a house | 16,660 → 12,550 | 14,790 → 10,250 |
| forest | 14,940 → 9,850 | 13,120 → 8,450 |

- **How:** 1280 × 720 in software (llvmpipe), both builds in turn with changing order, 18 pictures of each. The machine was busy (load average 47 to 77), so the processor time of the drawing process counts, not the clock. Read it as a hint: **the graphics card is not measured yet.**
- **What did not work:** a first version read the wide patches with the full filter at every distance and faded out at 150 m. The ground from the plane then took 26 % longer than before, and the start junction 11 %.
- **Draw calls and triangles:** the same; only the shader changed.
- **Graphics memory:** one more picture of 512 × 512 pixels, 1.4 MB with its smaller copies (calculated).
- **Start:** the game makes this picture once while it loads, in 120 to 360 ms on the busy machine. It is made in 43 steps of at most 24 ms, measured in Node.js, so the page can answer in between.
- **Download:** the start code grew by 2894 bytes (1.4 kB with gzip). No new file.
- **Low quality:** the shader is the same as before.

To measure on the card, build both versions and run this for each in turn, at least four times:

```sh
npm run bench:scenes -- --gpu --dist /path/to/build --scenes start,drive50,forest,planeLow,planeHigh --out /path/to/result.json
```

## Streets and houses (REQ-079)

[REQ-079](requirements.md#requirements) · How it works: the [worn street](tech.md#b24-road-surfaces-and-ground-contact-req-017-req-032) and the [glass and downpipes](tech.md#b30-house-facades-and-roofs-req-033-and-req-034)

The dust, leaves, drain covers and repairs are one strip beside the kerbs, 60 cm wide: one more draw call, and 460 to 1,230 triangles in the views below. Everything else is worked out in the shaders that draw the asphalt and the walls already. There is no new texture and no new download. Counted on 2026-12-28 on high at 1280 × 720, before → after:

| View | Draw calls | Triangles |
|---|---:|---:|
| on foot at the start | 153 → 154 | 557,662 → 558,174 |
| on foot in the street | 146 → 147 | 484,883 → 485,484 |
| driving | 137 → 138 | 463,368 → 464,097 |
| junction of the main road | 80 → 81 | 427,919 → 429,143 |
| house front | 87 → 88 | 576,966 → 577,687 |
| balconies | 149 → 150 | 559,994 → 560,457 |

Processor time of the browser's graphics process for one picture, SwiftShader, 1280 × 720, high, old and new build in turns on a very busy machine. Each run gives the median change of its pairs:

| View | Runs (pairs) | Median before → after, last run | Change in each run |
|---|---:|---:|---:|
| street | 5, 12, 12 | 40.2 → 39.8 s | +3.1 %, +7.3 %, −1.5 % |
| kerb close by | 5, 12 | 44.1 → 42.4 s | +2.9 %, −2.3 % |
| house front | 5 | 43.5 → 43.1 s | +3.3 % |
| balconies | 5 | 49.6 → 51.5 s | +1.7 % |
| row of houses | 5 | 43.3 → 43.2 s | −3.2 % |
| low flight | 5 | 40.5 → 44.1 s | +3.7 % |

The runs of one view differ by up to 9 points, so this only rules out a large loss. The second run of the street had the unit tests beside it. An earlier run of the same walls, on a calmer machine, gave −0.4 to +0.2 % for the three views of the houses. **The time on a graphics card is not measured yet.** Measure it before the release, both builds in turns, at least four times each: `npm run bench:scenes -- --gpu --scenes start,drive50,junction,planeLow --dist <build>`.

The JavaScript of the start grows by 1.7 kB compressed, and the road worker by 0.7 kB. Low quality builds no strip and has none of the new shader code: two pictures on low are the same pixel for pixel, with the same draw calls and triangles.

The slots of a drain cover become one dark grey before they are thinner than two pixels. With the camera moved by 1 cm, the mean change of the pixels around a cover 9 m away falls from 3.7 to 2.3 levels; the same place without a cover has 1.9. That was measured with a slightly lighter grey.

## Fences, hedges and shoved cars (REQ-059)

On 2026-12-23 fences and hedges got boards, pickets, wires and leaves from a shader. Fixed views on high, before and after, in Chromium with SwiftShader:

| View | Draw calls before and after | Triangles before and after |
|---|---:|---:|
| 5 m in front of a fence | 163 | 1,438,591 |
| 5 m in front of a hedge | 157 | 1,409,496 |
| 5 m in front of a board fence | 89 | 1,171,264 |

- **Graphics memory:** one more vertex attribute in the mesh of the street furniture, 16 bytes per vertex. The boxes of the fences and hedges with the spare ones take 0.8 MB of it (calculated).
- **Download:** the scripts are 5 kB larger with gzip, together with the shoved cars and felled trunks. No image is loaded.
- **Shoved cars:** the nearest damaged ones have a mesh of their own, [at most eight with all other cars](#cars-that-crumple-and-get-pressed-flat-req-082): one draw call each. The others are instances again. Since [REQ-077](#bodies-of-the-traffic-cars-req-077) such a mesh is not drawn in the shadow map.
- **Frame time:** a fence or hedge that fills the picture costs more per pixel than a plain box. On the laptop's Intel Iris Xe the frame time with them in view was the same before and after, about 17 ms at 60 Hz. A phone is not measured.

### Streets that fade without dots (REQ-017)

Between 85 m and 115 m the streets dropped single pixels (`alphaHash`), so a street seen from the air broke up into dots. Since 2026-12-26 they are blended over the photo. Processor time of the browser's graphics process for one picture, SwiftShader, 1280 × 720, high, old and new build in turns on a busy machine, median:

| View | Pairs | Before | Now |
|---|---:|---:|---:|
| 55 m above the crossing | 8 | 24.5 s | 24.7 s |
| 45 m above the crossing | 20 | 36.1 s | 36.0 s |
| 14 m above the street | 8 | 31.1 s | 31.4 s |
| on foot at the crossing | 8 | 34.1 s | 34.0 s |

The mean change of the 20 pairs is −0.7 % with a standard error of 1.0 %. In `npm run bench:scenes`, draw calls, triangles, shader programs and uploads per frame are the same in all twelve scenes. The time of the page code follows the other load of the machine. In a first run, one build after the other, nine scenes took 14 to 108 % longer with the new build, the untouched simulation too; start, forest and the high flight took 11 to 26 % less. So those nine ran again with both builds in turns. Mean time per frame, lowest run:

| Scene | Runs of each build | Before | Now |
|---|---:|---:|---:|
| drive50 | 4 | 3.35 ms | 2.90 ms |
| junction | 4 | 2.84 ms | 2.26 ms |
| planeLow | 4 | 3.02 ms | 2.66 ms |
| drive120 | 2 | 7.41 ms | 6.61 ms |
| police | 2 | 8.77 ms | 8.22 ms |
| crash | 2 | 8.67 ms | 7.42 ms |
| menus | 2 | 6.95 ms | 6.56 ms |
| tank | 8 | 7.11 ms | 6.71 ms |
| lawn | 8 | 6.60 ms | 6.54 ms |

Read this as "not slower", not as a gain. The time on a graphics card is not measured. The table was measured before the lane markings were blended in the same way; they add no draw call and no triangle.

### Many felled trees

On 2026-12-23 the work for felled trees was cut to those near the vehicle and those on a street. The table shows the mean time per step of 1/60 s for `step`, `clearTrunks` and `lying` of [breakables.ts](../src/street/breakables.ts) together: the fastest of 12 rounds of 2 s in Node on the shipped map. The vehicle moves at 108 km/h and one more tree falls in each round. The machine was busy, so read it as a hint.

| Felled trees | All over the map, before | After | Beside the streets, before | After |
|---:|---:|---:|---:|---:|
| 0 | 0.012 ms | 0.008 ms | 0.007 ms | 0.002 ms |
| 200 | 0.073 ms | 0.007 ms | 0.110 ms | 0.005 ms |
| 500 | 0.171 ms | 0.009 ms | 0.501 ms | 0.008 ms |
| 1,000 | 0.320 ms | 0.010 ms | 0.895 ms | 0.013 ms |

The [unit tests](../tests/unit/street/trunk.test.ts) count the work and not the time: with 60 felled trees and the car at one of them, one trunk is tested.

People keep out of every piece of a felled trunk, also beside the streets. Until 0.23.2 each person tested all pieces within 200 m. Now each one looks into one cell of a grid. The table shows the median time of one simulation step with 156 people and 10 cars around the start, in Node on the shipped map. The trees nearest to the start fall first, which is the worst case. Both versions ran in turn on 2026-12-24 on a busy machine (load average 22 to 27 on 20 threads); the second run is in brackets.

| Felled trees | Pieces within 200 m | Before | After |
|---:|---:|---:|---:|
| 0 | 0 | 0.46 ms (0.82) | 0.47 ms (0.79) |
| 50 | 311 | 0.88 ms (1.64) | 0.50 ms (0.90) |
| 200 | 1,116 | 2.14 ms (4.04) | 0.68 ms (1.28) |
| 500 | 2,467 | 3.61 ms (4.23) | 0.83 ms (1.03) |
| 1,000 | 2,491 | 5.20 ms (5.66) | 1.12 ms (1.28) |

The [test with 500 felled trees](../tests/unit/npc/pieces.real.test.ts) counts the looks: about 34 for each person in a step, before about 4,900.

### Wounds in the bark (REQ-076)

The [scene](../tests/e2e/scenes/bark.spec.ts) looks at one tree from 2 m, before and after each hit, in Chromium with SwiftShader on 2026-12-26.

| Picture | Draw calls | Triangles |
|---|---:|---:|
| The whole tree | 106 | 582,392 |
| The whole tree, shadows kept from the picture before | 86 | 471,185 |
| After the first hit (22 %), with 35 pieces, shadows kept | 88 | 473,063 |
| After the second hit (68 %), with 98 pieces | 108 | 586,340 |
| The felled tree, with 218 pieces | 105 | 643,965 |

- **Shadows kept:** the shadows of what stands still are drawn again only when the player moves on or a tree leans or falls. The first hit does neither, so its picture is compared with one that keeps them too.
- **Draw calls:** one for all wounds of the world and one for all flying chips and leaves. Without a hurt tree there is none.
- **Triangles:** the wound of this tree has 340 after the first hit and 394 after the second. The nearest 24 wounds together have at most 12,000; 24 trees with 90 % damage have 9,644. Each flying piece costs 32 triangles, because all forms (box, leaf, twig, needles) are in one mesh and the shader shows one of them. So 240 pieces have 7,680, for 30 s. The second hit adds 3,948 triangles in all. The test allows less than 4,000, so more pieces or a finer wound need fewer triangles elsewhere.
- **Processor:** in Node on a busy machine (load average 26 on 20 threads), a picture with 24 drawn wounds takes no longer than one without. The picture after a new hit writes the mesh again, which takes 1.8 ms (median of 300) and the same with 500 hurt trees. While one tree leans or falls, only its own wounds are written. On a graphics card nothing is measured yet.
- **Download:** the code that draws the wounds is a script of 6.6 kB (3.3 kB with gzip) that loads in idle time after the first picture. The code of the flying pieces is one of 5.4 kB (2.7 kB with gzip) that loads after the first picture. With the wounds in the start code, that had 1,467,576 bytes, which is over the [limit](#check-a-performance-budget) of 1,462,099. As a part of its own it left 1,231 bytes free in version 0.29.3. The [menus](#room-in-the-start-code-req-073) have been a later part since then.

## Walk-in houses (REQ-065)

The inside of a house is a scene of its own ([tech.md B48](tech.md#b48-walk-in-houses-req-065)). Measured on 2026-12-23 at the home 13352427 near the start, in Chromium with SwiftShader:

| Picture | Draw calls | Triangles |
|---|---:|---:|
| In front of the door | 102 | 1,330,315 |
| In the hall | 22 | 177,384 |

- **Frame time:** with SwiftShader on a very busy machine the game showed 12.6 s per frame in front of a door and 0.3 to 1.3 s in 13 views of eight houses (`?quality=high&npc=1`, 1280 × 720). Traffic, people and trees take no step inside. On a graphics card it is not measured yet.
- **From E to the first picture:** the fade takes 0.16 s. Making a house took a median of 0.29 s of processor time over 56 houses, measured in Node.js on a very busy machine (load 50 to 80). The slowest took 0.72 s, and the very first one 1.2 s, because its code runs for the first time. A big house or the first one may therefore miss the target of 0.5 s. The game measures the whole time: read `__game.inside.stats.enterMs` in the browser console. On a graphics card it is not measured yet.
- **Start of the game:** finding the 11,337 doors in the wall mesh took 0.12 s in Node.js on the busy machine. No file is loaded for it.
- **Memory:** a house has about 10 geometries and 8 textures of at most 1024 × 256 px. All of them are freed when the player leaves; a [test](../tests/unit/inside/house.test.ts) counts them over 50 visits.
- **Download:** the inside is a script of 77 kB (32 kB with gzip) that loads when the first door is near. The start scripts grow by about 11 kB.

The inside has its own size limit, because it does not load at the start ([D-029](decisions.md#decisions)).

## House facades and roofs (REQ-033 and REQ-034)

Measure the high-quality start at 1280 × 720, DPR 1, in Chromium with SwiftShader. The world still has 7,343 buildings in three merged meshes. The start view keeps the same draw-call count and adds 156,666 triangles. D-025 sets the 150-call and 1.5 million-triangle reporting targets.

| View | Draw calls before | Draw calls after | Triangles before | Triangles after |
|---|---:|---:|---:|---:|
| Start, static shadows cached | 154 | 154 | 1,331,261 | 1,487,927 |

The roof batch adds 122,070 triangles. The entrance steps add 34,596 triangles to the plinth batch. The full roof and step batches draw when the start camera sees any part of either batch. The rebuilt building mesh and appearance table add 2,594,652 bytes to the slice.

The fixed [parked-car scene](../tests/e2e/scenes/street.spec.ts) rendered 1,535,646 triangles. Its check uses 1,689,211 triangles, the measured count plus 10 % rounded up.

On 2026-12-23 the houses got image finishes, deeper windows and calmer colours ([A-55](requirements.md#assumptions-to-confirm)). Ten fixed views at 1280 × 720 on high have the same draw calls and triangles as before, for example 150 calls and 1,399,228 triangles in the street view. The change costs:

- **Download:** 928 kB for 14 images on high, 468 kB for 7 images on low. It starts with the first frame. Two older house images (220 kB) are gone.
- **Graphics memory:** about 28 MB on high and 14 MB on low (calculated: RGBA with mipmaps).
- **Texture units:** 6 for walls and plinths, 7 for roofs, of 16. Since then the lamps of the night and a table of three.js came: 8 and 9, counted in the linked programs on 2026-12-29.
- **Frame time:** walls that fill the picture cost more per pixel. The table shows the fastest of 9 alternating frames in SwiftShader at 960 × 540. The machine was busy and single frames varied by a factor of up to twelve, so read it as a hint. On the laptop's Intel Iris Xe v0.22.0 needs 10 ms per frame on average at three places with houses in view ([more pedestrians](#more-pedestrians-req-026)). A phone is not measured.

| View | High before | High after | Low before | Low after |
|---|---:|---:|---:|---:|
| 5 m in front of a block of flats | 4,616 ms | 4,790 ms | 2,185 ms | 2,349 ms |
| Terraced houses across the street | 3,957 ms | 4,865 ms | 2,453 ms | 2,368 ms |

The [high-quality start check](../tests/e2e/look.spec.ts) saw 175 calls and 1,608,034 triangles while the first static shadow map was built. The [shared browser budget](../tests/e2e/helpers/budget.ts) allows 1,768,838 triangles under D-025. The reporting targets stay at 150 calls and 1.5 million triangles.

## Typical scenes (REQ-073)

[REQ-073](requirements.md#requirements) · [How it works now](tech.md#b46-work-only-for-what-changes-req-073) · [What "fluid" is measured by, A-73](requirements.md#assumptions-to-confirm)

The owner asked for three iterations of review, benchmark and repair (2026-12-23). Iteration 1 covers work on the processor and single slow frames. [Iteration 2](#iteration-2-the-graphics-card) covers what the graphics card draws and the single slow frames that were left.

### Run the scene benchmark

1. Run `npm run bench:scenes -- --out /tmp/now.json`. It builds the game and plays all scenes. The last line is `Written: /tmp/now.json`.
2. On a computer with a graphics card, add `--gpu`. Then the pictures are really drawn and the real time between two frames counts.
3. To compare two files, run `npm run bench:scenes -- --compare docs/perf/scenes-v0.23.0.json /tmp/now.json`. It prints one table.

| Option | Use |
|---|---|
| `--scenes start,forest` | Plays only these scenes. |
| `--runs 3` | Plays each scene three times and keeps the lowest value of each time. Other work on the machine only adds time. |
| `--dist folder` | Plays a build made before, for example that of an older commit. |
| `--label text` | Writes this text into the file instead of the commit. |
| `--query "people=200&cars=30"` | Adds this to the address, for other numbers of people and cars. |
| `--layers` | Also prints a table of the layers: triangles in the picture and in both shadow maps, draw calls, and how often the picture is filled. The times of such a run do not count, because the count itself takes time. |
| `--profile` | Also writes a `.cpuprofile` per scene for Chrome DevTools and lists the functions with the most time and the most garbage. It slows the frames down. |

Set `PW_PORT` to another port when 4173 is in use.

Compare only runs from the same machine. To compare two builds on a busy machine, run both at the same time, so that both meet the same other work.

**What is measured.** Each [scene](../tests/perf/scenes.ts) has a fixed seed, a fixed route and a fixed number of frames at high quality, 1280 × 720. Three seconds pass before the first measured frame. Without `--gpu` the draw calls are left out, and each frame moves the game by 1/60 s. So every run does the same work, and the time is that of the processor alone: game, scene, Three.js and uploads. With `--gpu` the clock is the real one.

| Scene | What happens |
|---|---|
| start | The player stands at the start. |
| drive50, drive120 | The red car drives a fixed route at 50 and 120 km/h. |
| junction | A junction with full traffic and up to 200 people. |
| police | A police chase. |
| tenCars | A chase at 40 km/h with up to ten police cars. New with the change requests, so the tables below do not have it. |
| planeLow, planeHigh | The airplane flies low and high. |
| forest | The player stands and then walks in the densest forest. |
| crash | Six runs at 60 to 70 km/h: at a fence, a hedge, a tree, a lamp, a parked car and a sign. |
| menus | Help, the map and the vehicle menu open, and the vehicle changes. |
| tank | The tank drives through hedges. |
| lawn | The red car drives curves over the pitches of the sports ground and leaves tracks ([REQ-081](requirements.md#requirements)). New with that requirement, so the tables below do not have it. |

### Before and now, iteration 1

"Before" is v0.23.0 (commit `c37f242`, whose file `VERSION` says 0.23.1) with the probes of this benchmark added, because the released build has no probes. "Now" is iteration 1. Both are built with `npx vite build --minify false`. Both builds ran at the same time on an Intel i9-12900H with SwiftShader, three runs per scene; each time is the lowest of the three. The machine was busy with other work, so the absolute times are high. Read the change, not the level.

| Scene | Mean (ms) | p99 (ms) | Longest (ms) | Frames over 33 ms (%) | Long tasks | Upload per frame (KiB) | Garbage (MiB/s) |
|---|---:|---:|---:|---:|---:|---:|---:|
| start | 7.3 → 6.9 | 17.9 → 17.2 | 27 → 22 | 0.00 → 0.00 | 0 → 0 | 56 → 34 | 26 → 26 |
| drive50 | 10.6 → 8.9 | 29.9 → 22.7 | 168 → 41 | 0.83 → 0.19 | 8 → 0 | 757 → 306 | 64 → 35 |
| drive120 | 12.1 → 9.6 | 43.7 → 30.6 | 140 → 69 | 2.19 → 0.81 | 34 → 5 | 1181 → 603 | 83 → 47 |
| junction | 6.7 → 6.9 | 17.9 → 17.2 | 27 → 28 | 0.00 → 0.00 | 0 → 0 | 56 → 34 | 20 → 20 |
| police | 13.2 → 10.1 | 39.4 → 24.0 | 166 → 79 | 1.75 → 0.33 | 15 → 3 | 830 → 361 | 111 → 72 |
| planeLow | 12.9 → 9.1 | 41.0 → 25.5 | 204 → 53 | 2.67 → 0.33 | 22 → 2 | 1303 → 626 | 72 → 37 |
| planeHigh | 12.8 → 9.1 | 38.0 → 23.8 | 173 → 74 | 1.94 → 0.28 | 19 → 3 | 1266 → 609 | 72 → 37 |
| forest | 5.4 → 3.9 | 19.4 → 14.3 | 137 → 20 | 0.25 → 0.00 | 1 → 0 | 234 → 35 | 15 → 9 |
| crash | 11.8 → 10.1 | 44.9 → 33.2 | 224 → 75 | 2.11 → 1.06 | 17 → 7 | 879 → 422 | 74 → 46 |
| menus | 6.7 → 6.5 | 14.0 → 12.8 | 139 → 123 | 0.22 → 0.22 | 2 → 2 | 68 → 45 | 27 → 26 |
| tank | 8.6 → 6.8 | 22.9 → 16.6 | 72 → 26 | 0.25 → 0.00 | 2 → 0 | 648 → 200 | 98 → 49 |

- The scenes that move got the most: the longest frame of drive50 fell from 168 to 41 ms, that of forest from 137 to 20 ms.
- The scenes that stand still did not change beyond the noise: start and junction. Their time is Three.js, people and traffic (rows 11 to 13 below).
- menus did not change either: its longest frame builds a vehicle (row 8).
- The load time is within the noise: the three runs took 20.9 to 33.3 s before and 22.3 to 33.7 s now.
- Up to two more pictures are in graphics memory at the end of a scene, because the road pictures are uploaded while loading.

### On a graphics card, iteration 1

Measured on 2026-12-24 with `--gpu` on the owner's laptop (Iris Xe, 1280 × 720, high quality), the same two builds in turn, three runs each. The table shows the median of the three runs. The times are from picture to picture, so they are what the player sees. The machine was busy (load 22 to 40).

| Scene | Mean (ms) | p99 (ms) | Longest (ms) | Pictures over 50 ms (%) | Triangles now (million) |
|---|---:|---:|---:|---:|---:|
| start | 33.8 → 34.0 | 50.1 → 50.1 | 53 → 58 | 1.4 → 1.1 | 1.42 |
| drive50 | 37.1 → 34.5 | 66.8 → 51.4 | 199 → 270 | 9.7 → 2.1 | 1.42 |
| drive120 | 43.3 → 35.0 | 93.9 → 53.9 | 300 → 164 | 24.5 → 4.1 | 1.37 |
| junction | 34.0 → 33.7 | 50.4 → 49.8 | 67 → 54 | 1.2 → 0.7 | 1.53 |
| police | 38.1 → 35.2 | 69.6 → 60.5 | 150 → 71 | 12.5 → 4.6 | 1.43 |
| planeLow | 38.8 → 36.1 | 75.0 → 63.0 | 183 → 84 | 13.8 → 6.5 | 1.28 |
| planeHigh | 40.2 → 35.5 | 77.2 → 52.1 | 199 → 84 | 17.6 → 4.7 | 1.17 |
| forest | 34.3 → 33.6 | 51.8 → 49.1 | 183 → 67 | 1.9 → 0.8 | 1.29 |
| crash | 37.0 → 35.4 | 92.8 → 66.8 | 204 → 117 | 7.3 → 4.8 | 1.42 |
| menus | 35.5 → 35.5 | 66.8 → 61.8 | 200 → 200 | 4.3 → 4.0 | 1.43 |
| tank | 36.9 → 35.1 | 68.2 → 61.9 | 117 → 84 | 10.5 → 4.7 | 1.48 |

- **The graphics card is the limit now.** Every scene runs at about 30 pictures per second, also the forest, where the processor needs only 5 ms.
- **Too much is drawn.** Every scene draws 1.2 to 1.5 million triangles, wherever the camera looks. This is the first task of iteration 2.
- **Fewer slow pictures.** At 120 km/h the share over 50 ms fell from 24.5 to 4.1 %, and the longest one from 300 to 164 ms.
- **Not better:** the longest picture of drive50 (199 → 270 ms) and of menus (200 ms). Iteration 2 looks for the cause.

The files of the table without a graphics card are [scenes-v0.23.0.json](perf/scenes-v0.23.0.json) and [scenes-iteration-1.json](perf/scenes-iteration-1.json). In them `cpu.longest` is the lowest over the three runs, but the list `worst` comes from the run with the lowest mean. So a frame in `worst` can be longer than `cpu.longest`.

**The picture is the same.** 18 views and their minimaps were captured with both builds at 1280 × 720 on high. ImageMagick counts 0 different pixels in all 36 pairs. The most draw calls in a frame are the same in all scenes, and every scene ends in the same state.

### Iteration 2: the graphics card

The question: every scene drew 1.2 to 1.5 million triangles, wherever the camera looked. Which ones, and can they be left out without a visible change?

#### Where the triangles came from

Counted per layer at high quality. The table [below](#before-and-now-iteration-2) has the numbers before and now; the left ones answer this question.

- **The houses were half of it.** All 527 squares of the map were drawn in every picture, also those behind the camera.
- **The shadows are small.** The map of what moves takes 260 to 27,000 triangles in each frame. The map of what stands still takes 100,000 to 128,000 triangles, but only when it is drawn again: 68 times in the 3,600 frames of drive50. It leaves out what stands outside its box already.
- **Few pixels are drawn twice.** The picture is filled 1.4 to 1.8 times in the five scenes that were counted, and 19 to 28 % of the pixels are drawn more than once.

#### Ranked list, by gain and risk

| # | What | Triangles or work per picture, before | Risk for the look | Decision |
|---:|---|---|---|---|
| 19 | Houses outside the view | 777,000 of 1,424,000 (start) | none | repaired |
| 20 | Ground outside the view, and fine ground in the distance | 242,000 (start) | low: the far ground gets coarser | repaired |
| 21 | Roads outside the view or beyond their fade; the whole street uploaded again every 10 m | 119,000 (start), 307,000 (junction); up to 5.5 MB per 10 m | none | repaired |
| 22 | Near trees outside the view | 174,000 (start), 428,000 (forest) | none: their shadows stay | repaired |
| 8 | The buggy and the tank are built when they are chosen | 90 and 60 ms once | none | repaired: built ahead in small steps |
| 9 | A dent copies and uploads all parts of the car | 38 copies and 10 to 18 ms per hit | none | repaired for the own car: 10 copies, 1 to 3 ms |
| 23 | Shaders that compile in play | the scratches of the first crash, 3 for the tank, 1 for a wreck | none | repaired, the wreck with [REQ-077](#bodies-of-the-traffic-cars-req-077) |
| 24 | The start of a picture waited for the end of the last one | see [below](#why-30-pictures-per-second-and-60-now) | none | repaired: up to two pictures on their way ([D-031](decisions.md#decisions)) |
| 15 | The shadow of what stands still is drawn again after 12 m | 125,000 triangles in one frame, up to 3 times per second | medium: spreading it over frames can show an edge | open: measure on the card first |
| 28 | The first look at a new place uploads all its ground patches at once | 24 MB in one frame after a jump in crash, seen while the patches were made wider | none | repaired: one unseen patch per picture is uploaded ahead, the nearest first |
| 25 | A ground tile of 1280 × 1280 pixels is uploaded in one frame | 6.4 MB, the largest upload that is left | low | open: measure on the card first |
| 26 | Order from front to back | start 1.7 and forest 1.8 fills per picture; start now 1.5 | none | houses, ground and roads draw their near squares first; more gains little |
| 27 | Cheaper materials far away | not measured | medium | not done: triangles first |

#### Before and now, iteration 2

Triangles and draw calls count all passes, also the shadows. "Before" is iteration 1 (commit `577bf61`). Both builds played the same frames. A second run differs by less than 0.1 %.

| Scene | Triangles, mean | Triangles, most | Change of the mean (%) | Draw calls, mean |
|---|---:|---:|---:|---:|
| start | 1,424,317 → 586,307 | 1,424,594 → 586,584 | −59 | 179 → 156 |
| drive50 | 1,414,588 → 553,466 | 1,643,213 → 772,497 | −61 | 156 → 135 |
| drive120 | 1,367,634 → 538,889 | 1,656,359 → 796,063 | −61 | 156 → 136 |
| junction | 1,526,970 → 444,855 | 1,527,562 → 445,447 | −71 | 98 → 79 |
| police | 1,423,677 → 573,041 | 1,650,229 → 785,170 | −60 | 163 → 142 |
| planeLow | 1,271,123 → 476,055 | 1,579,303 → 750,674 | −63 | 99 → 78 |
| planeHigh | 1,168,430 → 383,467 | 1,570,137 → 707,976 | −67 | 86 → 57 |
| forest | 1,289,820 → 475,858 | 1,410,494 → 601,706 | −63 | 64 → 48 |
| crash | 1,413,888 → 598,804 | 1,573,804 → 815,344 | −58 | 160 → 139 |
| menus | 1,427,070 → 588,450 | 1,448,374 → 609,220 | −59 | 174 → 151 |
| tank | 1,478,357 → 610,970 | 1,763,848 → 849,674 | −59 | 122 → 106 |

Triangles in the picture per layer, before → now:

| Scene | Houses | Ground | Roads | Trees | Street | The rest |
|---|---:|---:|---:|---:|---:|---:|
| start | 776,938 → 169,327 | 241,824 → 169,928 | 119,182 → 9,675 | 174,216 → 125,808 | 21,146 → 20,558 | 66,215 → 66,215 |
| drive50 | 772,407 → 196,463 | 260,233 → 154,339 | 150,220 → 18,169 | 157,686 → 111,262 | 20,829 → 20,020 | 45,113 → 45,113 |
| drive120 | 750,273 → 182,588 | 249,820 → 154,802 | 149,325 → 18,847 | 140,464 → 105,852 | 22,595 → 21,642 | 44,353 → 44,353 |
| junction | 748,376 → 104,418 | 250,928 → 122,440 | 307,376 → 43,114 | 143,382 → 100,190 | 24,480 → 22,265 | 33,364 → 33,364 |
| police | 776,805 → 205,939 | 260,850 → 159,150 | 143,235 → 16,992 | 167,067 → 116,072 | 20,937 → 20,106 | 45,678 → 45,678 |
| planeLow | 724,597 → 173,314 | 252,443 → 154,561 | 112,337 → 8,959 | 145,110 → 103,283 | 21,429 → 20,729 | 8,115 → 8,115 |
| planeHigh | 724,597 → 165,718 | 207,574 → 120,057 | 111,899 → 564 | 91,645 → 65,205 | 20,568 → 19,775 | 5,838 → 5,838 |
| forest | 596,004 → 31,963 | 191,444 → 86,771 | 18,031 → 0 | 427,965 → 300,752 | 18,136 → 18,132 | 19,076 → 19,076 |
| crash | 782,341 → 221,515 | 247,951 → 159,650 | 119,536 → 13,536 | 192,003 → 132,767 | 20,539 → 19,819 | 44,577 → 44,577 |
| menus | 778,139 → 168,666 | 241,824 → 170,589 | 119,182 → 9,635 | 174,450 → 126,672 | 21,103 → 20,515 | 65,637 → 65,636 |
| tank | 796,373 → 200,661 | 264,475 → 156,357 | 134,809 → 12,728 | 179,218 → 138,317 | 22,383 → 21,809 | 53,285 → 53,285 |

- The draw calls fall by 16 to 29. The ground is drawn in patches of 512 × 256 m, twice as wide as before, which saves about 20. The roads are one mesh per material. The budget test counts 153 calls in the start view; the limit is 192.
- **One picture has about 40 calls more.** When the buggy is finished ahead of time, three.js converts the picture that its paint reflects, once. Before, this happened when the buggy was chosen.
- **The ground needs less memory.** All levels of a patch share their points, and all patches of one size share their index: 84 MB for the whole map instead of 150 MB. A patch is at most 1.7 MB.
- **The processor does about the same work as before.** Both builds played two scenes at the same time on the busy machine. The median of a frame went from 22.4 to 18.9 ms in start and from 21.8 to 22.1 ms in drive50. That is within the noise.

Uploads of the scenes with a number from before:

| Scene | Upload per frame (KiB) | Upload, most in a frame (MiB) |
|---|---:|---:|
| start | 34 → 34 | 0.1 → 0.1 |
| drive50 | 306 → 51 | 8.7 → 6.3 |
| drive120 | 613 → 74 | 10.9 → 6.6 |
| forest | 35 → 34 | 2.4 → 2.4 |
| crash | 432 → 130 | 11.2 → 8.8 |
| menus | 45 → 42 | 7.5 → 4.4 |
| tank | 193 → 77 | 7.2 → 2.3 |

- What is left is a tile of the ground picture with 6.3 MiB (row 25). In crash it comes right after the jump to the place of the crash, together with the first ground patches there.
- The buffers of the roads get their full size while the game loads ([surface.ts](../src/roads/surface.ts)). A first version let them grow on the way, and one picture of drive50 uploaded 17.6 MiB.

**The picture is the same.** 20 views were captured with both builds at 1280 × 720 on high, and six of them on low. A pixel counts as different when a colour differs by more than 6 %.

- Every ground tile in view was shown before a picture was taken, in both builds.
- On high, 14 of 20 views have at most 5 different pixels of 921,600. The most are 152, in a view from 120 m above the ground. There the ground in the distance is coarser.
- On low, the most are 455, in a view over the roofs.
- The pictures were taken before the roads became one mesh per material. That step moves no corner: a [unit test](../tests/unit/roads/mesh.test.ts) compares every corner that is drawn with its tile.

The place with the most differences, enlarged twice, before on the left and now on the right:

![The view from 120 m over the houses, before and now; no difference can be seen](img/perf-iteration-2-far-ground.webp)

#### The single long frames

| Cause | Where it was seen | Now |
|---|---|---|
| The street in view was uploaded again every 10 m, up to 5.5 MB | drive50, drive120 | Only the tiles that are new; one tile ahead of time per 10 m |
| Index lists of 9 to 11 MB | drive50, police, airplane | Uploaded once while loading |
| New shaders | crash: the scratches; menus: 3 for the tank | They compile while loading or in the background, since [REQ-077](#bodies-of-the-traffic-cars-req-077) also that of the first shoved car. |
| Building a vehicle | menus: 90 and 60 ms | 14 steps for the buggy and 8 for the tank, one in every 15th picture: both are ready about 330 pictures after the start. A step takes 0.5 to 8 ms once the code is warm, up to 40 ms the first time on the busy machine. |
| A dent | crash: up to 18 ms | 1 to 3 ms |

Without a graphics card it cannot be said which of these made the 270 ms of drive50. The run with `--gpu` now also writes the time of the card and the pictures that were skipped.

#### Why 30 pictures per second, and 60 now

Up to iteration 1 the game did not start a picture before the card had finished the last one. The browser asks for a picture 60 times per second. If the card needs 17 ms instead of 16, every second question is skipped, and the game falls from 60 to 30 pictures per second.

Two changes solve it:

1. The card needs about 10 ms per picture instead of 16, because it draws fewer triangles.
2. A second picture may start while the card still draws the first ([framesInFlight.ts](../src/look/framesInFlight.ts), [D-031](decisions.md#decisions)). It may do so only while pictures arrive within 70 ms. A slower computer draws one after the other, as before.

Measured on 2026-12-25 with `--gpu` on the owner's laptop (Iris Xe, 1280 × 720, high quality), one run per scene. "Before" is iteration 1 (commit `577bf61`). The times are from picture to picture.

| Scene | Pictures per second | Mean (ms) | p99 (ms) | Longest (ms) | Work of the card, mean (ms) |
|---|---:|---:|---:|---:|---:|
| start | 30 → 60 | 33.3 → 16.7 | 34 → 17 | 35 → 33 | 16.5 → 10.3 |
| drive50 | 30 → 60 | 33.6 → 16.7 | 44 → 17 | 184 → 94 | 16.2 → 10.2 |
| drive120 | 31 → 60 | 32.5 → 16.7 | 34 → 17 | 149 → 100 | 15.3 → 9.8 |
| junction | 30 → 60 | 33.6 → 16.7 | 34 → 17 | 250 → 17 | 16.3 → 10.2 |
| police | 30 → 60 | 33.0 → 16.7 | 34 → 17 | 50 → 48 | 16.0 → 10.0 |
| planeLow | 32 → 60 | 31.4 → 16.7 | 34 → 17 | 38 → 23 | 15.1 → 9.9 |
| planeHigh | 30 → 60 | 33.1 → 16.7 | 34 → 17 | 43 → 20 | 15.5 → 9.8 |
| forest | 30 → 60 | 33.3 → 16.7 | 34 → 17 | 35 → 26 | 16.5 → 10.3 |
| crash | 30 → 60 | 32.8 → 16.7 | 50 → 17 | 67 → 64 | 16.1 → 9.7 |
| menus | 30 → 60 | 33.1 → 16.7 | 34 → 17 | 83 → 37 | 16.2 → 10.3 |
| tank | 33 → 60 | 30.4 → 16.7 | 34 → 17 | 50 → 20 | 14.9 → 10.1 |

- Four scenes (start, drive50, junction, forest) were measured twice with each change alone, in both orders. With fewer triangles alone they reached 34 to 58 pictures per second. With both changes they had 60 in every run.
- The browser asks no more than 60 times per second here, so the table cannot show more. The work of the card shows what is left: about 6 ms per picture.
- Seven views in high and low quality were compared before and after: at most 0.001 % of the pixels differ by more than 8 of 255.
- Not measured: the time between a key and its picture. By the numbers above it does not grow on this laptop, because the pictures follow each other twice as fast.

#### Yards without a stop

Measured on 2026-12-27 on the laptop of the tables above, while other programs kept the processor busy. The scene is planeLow, one run for each version, with the profile on. The school yards came with 0.31.62; the repair is in 0.31.70.

| Version | Longest frame, processor (ms) | Longest time between two pictures (ms) |
|---|---:|---:|
| v0.31.0, without yards | 52 | 52 |
| first version of the yards | 136 | 552 |
| now (0.31.70) | 40 | 167 |

- **The cause.** The page itself laid a ground on the terrain, in one block of up to 0.6 s beside the frames. Then the first picture with the ground waited for its shaders.
- **The repair.** The road worker lays the grounds, and a ground shows only when its shaders are built ([how](tech.md#b34a-the-sports-ground-and-the-school-req-069)). The block of 0.6 s is gone.
- **What is left.** Now and then 150 to 490 ms pass between two pictures in this flight. The page does no work in that time, and v0.31.0 has such gaps too (150 to 247 ms).

**Compared with v0.31.0.** Three pairs of runs with the graphics card, also on a busy computer, between 19:45 and 20:05. The repair is newer: it was built at 20:15, so these runs do not have it. The numbers are the middle one of the three medians, v0.31.0 → candidate, in ms per picture.

| Scene | Processor | Graphics card |
|---|---|---|
| start | 14.0 → 13.9 | 12.3 → 11.5 |
| drive50 | 14.0 → 13.6 | 12.0 → 11.3 |
| junction | 8.4 → 8.6 | 14.9 → 16.3 |
| planeLow | 9.0 → 9.5 | 17.9 → 18.3 |
| crash | 11.4 → 11.9 | 11.5 → 11.9 |
| tank | 14.9 → 15.3 | 17.5 → 17.0 |

- **The processor needs the same time,** within 0.7 ms in all six scenes.
- **The junction** cost the graphics card 0.4 to 2.0 ms more in these three pairs. Six more pairs did not confirm it.

**Six more pairs, with the repair** (0.31.71, 20:47 to 21:01, the same busy computer). Middle values of the six runs in ms, v0.31.0 → candidate.

| Scene | Processor | Graphics card | Longest frame, processor |
|---|---|---|---|
| junction | 6.1 → 6.1 | 15.9 → 14.4 | 40.1 → 43.0 |
| planeLow | 6.5 → 6.7 | 17.1 → 17.6 | 94.3 → 78.9 |

The airplane flies 22 % farther in the same minute, so the scene draws more new ground than before. The longest block of the page in it is 52 to 130 ms (v0.31.0: 76 to 124 ms).

#### Before v0.31.0: compared with v0.30.0

Measured on 2026-12-27 on the laptop of the tables above, with its graphics card, while other programs kept the processor very busy (load average 62 to 73 on 20 threads). One browser drew the same picture with both versions in turn, 150 times in each view; the first 9 do not count. A time runs from the start of the picture until the card has finished it. Times are ms, v0.30.0 → v0.31.0.

| View | Fastest tenth | Median |
|---|---|---|
| junction | 30.5 → 29.6 | 34.0 → 33.6 |
| wide view over the houses | 30.4 → 30.1 | 34.0 → 34.3 |
| street | 33.1 → 34.1 | 55.7 → 53.3 |
| ground close by | 30.8 → 29.8 | 36.4 → 34.6 |
| from the airplane | 30.5 → 30.2 | 36.5 → 35.0 |

Counted in the scenes, where the load of the computer changes nothing:

| Scene | Triangles | Draw calls | Data to the card per picture |
|---|---:|---:|---:|
| start | 616,339 → 562,130 | 157 → 158 | 111 → 60 KiB |
| drive50 | 618,124 → 553,118 | 136 → 137 | 106 → 93 KiB |
| junction | 520,928 → 442,117 | 82 → 83 | 83 → 32 KiB |
| police | 640,624 → 575,714 | 146 → 147 | 205 → 130 KiB |

- **Not slower.** The new light with its second shadow map costs no more than the hidden fences, hedges and far trees save.
- **No new shader starts during play** in these four scenes; before, there were up to two.
- **Only a comparison.** The absolute times are far longer than on an idle computer (about 9 ms at the start), because of the load. The next table has the times of whole drives.

The whole drives were measured after the release, on 2026-12-27, with the graphics card and both versions **at the same time** (load average 13 to 24, a build of another project ran beside it). Times are ms per picture, v0.30.0 → v0.31.0. The processor time is the work for one picture. The interval is the time from one picture to the next.

| Scene | Processor, mean | Processor, 95 % | Interval, mean | Intervals over 33 ms |
|---|---|---|---|---|
| start | 5.8 → 6.0 | 8.1 → 7.6 | 18.6 → 17.3 | 11.3 → 3.9 % |
| junction | 7.0 → 6.0 | 16.5 → 8.3 | 20.7 → 18.4 | 20.7 → 9.1 % |
| police | 8.1 → 7.7 | 12.4 → 11.7 | 19.1 → 18.1 | 13.1 → 7.6 % |
| drive50, first run | 13.3 → 14.4 | 25.6 → 30.0 | 21.4 → 22.3 | 8.5 → 8.9 % |
| drive50, second run | 10.1 → 10.4 | 19.4 → 19.0 | 19.9 → 19.3 | 9.8 → 8.0 % |
| drive50, third run | 10.5 → 10.5 | 25.4 → 24.7 | 20.6 → 19.7 | 10.2 → 7.3 % |
| drive50, fourth run | 11.8 → 11.3 | 22.6 → 22.0 | 23.1 → 21.6 | 22.6 → 16.9 % |
| drive50, fifth run | 7.6 → 7.2 | 13.0 → 11.8 | 18.6 → 17.6 | 8.6 → 4.0 % |

- **The pictures come a little faster** in seven of the eight runs. The first drive50 run was 4 % slower, so the drive at 50 km/h was repeated four times.
- **Measure both versions at the same time.** Three more pairs, one version after the other, gave −41 to +86 % for the same drive, because the load of the computer changed in between. They say nothing and are not listed.

#### Before v0.30.0: compared with v0.29.0

Measured on 2026-12-26 on the laptop of the tables above. Both versions ran **at the same time**, processor alone, load average 21 to 72 on 20 threads. Times are ms per picture, v0.29.0 → v0.30.0.

| Scene | Mean | 95 % | 99 % | Longest | Triangles |
|---|---|---|---|---|---:|
| start | 9.3 → 9.0 | 16.7 → 16.4 | 22.2 → 21.5 | 46 → 41 | 0 % |
| junction | 5.4 → 5.1 | 8.1 → 7.8 | 10.0 → 8.9 | 21 → 23 | 0 % |
| drive50, first run | 7.1 → 7.3 | 14.9 → 16.1 | 22.2 → 23.6 | 70 → 75 | 0 % |
| drive50, second run | 6.1 → 5.9 | 9.6 → 9.1 | 15.1 → 14.2 | 58 → 63 | 0 % |
| police | 7.2 → 7.1 | 11.8 → 12.1 | 17.5 → 18.7 | 51 → 41 | 0 % |
| crash | 7.6 → 7.5 | 12.7 → 12.4 | 23.3 → 23.3 | 66 → 85 | +1 % |
| tank | 9.0 → 8.8 | 18.1 → 17.5 | 24.5 → 25.1 | 42 → 61 | +1 % |

- **No slower on average.** The single longest picture in the crash and tank scenes is about 20 ms longer. These scenes hold the new wounds, folded cars and leaves. One run each, so the difference can also be chance.
- **On the graphics card** the drive with 50 km/h holds 60 pictures per second in both versions, in two rounds (16.7 ms from picture to picture). The processor time of the two rounds contradicts itself (−2 % and +47 %), because these runs came one after the other. The work of the card itself was not measured.
- **Start code:** 1,403,768 bytes, 58,331 below the limit.
- **Pictures:** no reference picture had to be renewed since v0.29.0.

#### Before v0.29.0: compared with v0.28.0

Measured on 2026-12-25 on the laptop of the tables above, with its graphics card, while other programs kept the processor busy (load average 23 to 47 on 20 threads). Times are ms per picture, v0.28.0 → v0.29.0.

The drive with 50 km/h ran in both versions **at the same time**, so that heat and load hit both alike:

| Round | Processor, median | Processor, 95 % | Graphics card, median | Longest picture |
|---|---|---|---|---|
| 1 | 7.2 → 7.1 | 18.8 → 18.5 | 19.9 → 19.8 | 313 → 107 |
| 2 | 12.3 → 12.2 | 28.8 → 27.5 | 14.0 → 14.0 | 97 → 75 |
| 3, processor down to 399 MHz | 13.0 → 12.5 | 32.8 → 31.1 | 13.8 → 14.3 | 5,178 → 2,863 |

One after the other, median of three runs: the police chase needs 16.9 → 9.9 ms on the processor, and its slowest 1 % of the pictures 111 → 41 ms. The start needs 14.3 → 16.8 ms there, but its runs differ from 9.3 to 17.2 ms, so this says nothing. Draw calls stay the same (157 at the start, 138 on the drive); the new cars add 1 % triangles.

- **Runs one after the other mislead on this laptop.** Two of four such drives of v0.29.0 had pictures of more than 1 s (up to 2.6 s), and none of five of v0.28.0. In round 3 above both versions had them. The processor falls to 400 MHz from heat, a picture then has to catch up 30 steps, and that makes the next one late too. Since step 44 the [steps of a picture have a limit](#fewer-steps-to-catch-up-req-073).
- **Pictures:** of the reference pictures without trees only `richcity-parked-car.png` differs. It shows a real car now.

#### Before v0.28.0: compared with v0.27.0

Measured on 2026-12-25 with `--gpu` on the same laptop, both builds in turns, two rounds. Other programs kept the machine very busy (load average 63 to 82), so only the comparison counts, not the single number. Each cell has round 1 / round 2.

| Scene | Picture to picture, median (ms), v0.27.0 | Now | p99 (ms), v0.27.0 | Now | Work of the card, median (ms), v0.27.0 | Now |
|---|---:|---:|---:|---:|---:|---:|
| start | 52 / 58 | 22 / 20 | 114 / 103 | 95 / 58 | 17.0 / 18.5 | 10.4 / 10.2 |
| drive50 | 53 / 50 | 19 / 18 | 1175 / 136 | 70 / 63 | 18.4 / 17.7 | 9.5 / 9.2 |
| crash | 54 / 51 | 30 / 24 | 236 / 166 | 674 / 168 | 20.9 / 19.3 | 14.0 / 11.5 |
| tank | 50 / 50 | 28 / 24 | 102 / 116 | 95 / 99 | 19.8 / 17.9 | 13.7 / 11.7 |

- The card stood still for up to a second once in each build (drive50 before, crash now). Neither came back in the other round.
- Processor alone, all 11 scenes, both builds at the same time: 59 to 68 % fewer triangles and, while driving and flying, 82 to 90 % less upload per picture. The mean time per picture is about the same: three scenes at 120 km/h, in crashes and in the tank were measured again and lie between 0 and +7 %. The update of the scene takes 0.3 to 0.7 ms longer under this load, because it now chooses what to draw.
- In the first seconds single pictures take longer, because the vehicles that the player has not chosen are built ahead, one step every 15 pictures. A change of the vehicle no longer stops the picture for that: the longest picture of the scene `menus` went from 245 to 94 ms.
- Seven fixed views in high quality: at most 0.03 % of the pixels differ by more than 8 of 255.

#### The limit on triangles

[triangleLimits.ts](../tests/perf/triangleLimits.ts) holds the most triangles per picture for five scenes: the measured mean plus 10 %. [budget.spec.ts](../tests/perf/budget.spec.ts) plays them in the pipeline, without a graphics card.

1. Run `npm run build`.
2. Run `npx playwright test -c tests/perf/bench.config.ts budget.spec.ts`. The run prints the triangles of each scene and ends with `6 passed`.
3. If a scene has more triangles than its limit, run `npm run bench:scenes -- --layers --scenes start` with the name of the scene. The table names the layer that has grown.
4. Raise a limit only on purpose. Write the old value, the new value and the reason here.

**2026-12-25: new limits for the wider world (REQ-069).** The first limits were measured in the world with two schools.

| Scene | Old limit | Measured now | New limit |
|---|---:|---:|---:|
| start | 644,376 | 608,971 | 669,868 |
| junction | 488,391 | 516,663 | 568,329 |
| forest | 521,267 | 491,201 | 540,321 |
| drive50 | 629,341 | 595,444 | 654,988 |
| planeHigh | 462,016 | 527,298 | 580,028 |

A count of the layers in junction and planeHigh, two schools → three, shows what has grown:

| Layer | junction | planeHigh | Reason |
|---|---:|---:|---|
| Houses | 104,418 → 151,481 | 164,616 → 200,808 | 40 % more houses in the world; those in view are drawn |
| Trees | 100,190 → 112,350 | 65,123 → 77,376 | more trees in the world |
| Street furniture | 22,265 → 26,951 | 19,825 → 24,516 | more streets |
| Ground | 122,440 → 124,888 | 119,908 → 123,462 | more ground |
| Other | 232 → 6,536 | 1,236 → 6,534 | the ten ramps (REQ-067) |

The ramps are one mesh with one draw call. It is drawn also when no ramp is in view. This stays: it is about 1 % of the triangles, and squares of their own would need a second way for their shadows.

**2026-12-26: lower limits (REQ-073).** [Far trees, fences and hedges](#squares-for-far-trees-and-fences-req-073) are drawn only in view.

| Scene | Old limit | Measured now | New limit |
|---|---:|---:|---:|
| start | 669,868 | 555,812 | 611,393 |
| junction | 568,329 | 439,190 | 483,109 |
| forest | 540,321 | 408,817 | 449,698 |
| drive50 | 654,988 | 542,755 | 597,030 |
| planeHigh | 580,028 | 463,063 | 509,369 |

### Squares for far trees and fences (REQ-073)

[Step 25 of the plan](plan.md#prettier-faster-and-crash-free-owner-wishes-of-2026-12-24) · [How it works](tech.md#b46-work-only-for-what-changes-req-073)

Measured on 2026-12-26 with software drawing (SwiftShader), 1280 × 720, high quality, from 200 places on streets, paths and in yards and 20 in the air. The places come from a fixed seed.

#### What a picture draws, and what is seen

Mean of the 200 views on the ground before the change, in thousand triangles, without shadows:

| Part | Today | In the view | Not hidden by houses and ground | Really seen |
|---|---:|---:|---:|---:|
| Houses | 166.5 | 166.5 | 21.8 | 15.5 |
| Ground | 136.9 | 136.9 | 38.5 | 34.1 |
| Roads and markings | 14.3 | 14.3 | 7.8 | 7.4 |
| Trees near | 58.0 | 29.1 | 14.8 | 11.6 |
| Trees far (flat pictures) | 72.3 | 9.6 | 0.9 | 0.1 |
| Hedges and fences | 20.7 | 5.9 | 0.3 | 0.2 |
| Street things | 7.5 | 4.5 | 1.1 | 0.8 |
| Traffic and people | 10.5 | 10.5 | 3.7 | 3.5 |
| Player and vehicles | 29.4 | 29.4 | 26.6 | 23.1 |
| Rest | 7.5 | 7.1 | 0.4 | 0.2 |
| **Sum** | **523.7** | **413.9** | **116.0** | **96.5** |

**Why there is no table of hidden squares.** The first idea was a table that says for each section of street which squares the houses hide. Four reasons speak against it:

- **Size.** Sections of 50 m need 0.5 to 1.2 MB of data, shorter ones up to 4.5 MB.
- **Holes.** A table for the height of a driver left out something that shows in 24 to 31 of 100 views. With a camera up to 13 m high it was still 12 of 100. A missing square is a hole of 100 m of houses.
- **Camera.** The player can turn the camera up to about 13 m high. A table that allows for this saves only 26 % on streets, and nothing in yards or from the airplane.
- **Work.** The pipeline would need 5 hours or more with software drawing. A CI job may take 45 minutes.

So the game leaves out what is beside the picture: far trees, fences and hedges. This needs no data and changes no picture.

#### Before and now

Mean per picture. "Turned" is the first picture after the camera has jumped by 60 to 300 degrees. There the standing shadows are drawn again and count too.

| Views | Triangles | Far trees | Fences and hedges | Draw calls |
|---|---:|---:|---:|---:|
| 200 on the ground | 536,476 → 462,999 | 72,344 → 13,710 | 20,746 → 5,904 | 106.5 → 106.5 |
| the same, turned | 598,182 → 524,142 | 72,344 → 13,343 | 20,746 → 5,707 | 102.5 → 102.5 |
| 20 in the air | 519,018 → 448,520 | 72,715 → 16,204 | 20,746 → 6,759 | 78.8 → 78.8 |
| the same, turned | 533,038 → 455,170 | 72,715 → 10,090 | 20,746 → 5,503 | 88.6 → 88.6 |

- **The picture.** 416 of the 440 pictures are the same in every pixel. In the other 24, of which 20 are from the air, 1 to 73 of 921,600 pixels differ. There two trees or two fences are at the same depth, and the one that is drawn first wins. In nine of these views the new build also drew in the order of the old one: then no pixel differed. The old order was no rule either: it followed the way of the player.
- **The shadows.** The triangles of every shadow pass are the same in all 440 pictures. Trees cast their shadows through meshes of their own, which are not touched. Fences and hedges cast none; since 2026-12-29 they do on high ([numbers](#the-time-that-the-light-may-take-req-079)).
- **Processor.** Both builds side by side in one browser, in short turns, 20 views, script time of one drawing: standing 2.58 → 2.52 ms, turning 2.69 → 2.64 ms (means of the medians). So it costs nothing that can be measured. Runs of one build after the other had shown up to 0.4 ms more, but there the same build differed by up to 0.8 ms from run to run, because other programs kept the machine busy. In Node.js the choice of the squares takes about 0.02 ms for the trees and 0.01 ms for the fences.
- **Uploads.** The squares add none, also when the camera turns: in 23 of 24 pictures from 4 places the new build had exactly the four uploads of the empty effects less (below), in the other one seven less. A tree that changes its level writes its own six numbers, and at most those of one more tree.
- **Graphics card.** Not measured. By the numbers of iteration 1 and 2, 73,000 triangles are worth 0.4 to 0.6 ms.
- **Start code.** 1,990 bytes more.

**Why squares of 192 m.** Smaller squares leave out hardly more, but each one costs time. Least time per picture in Node.js:

| Squares | Far trees | Fences and hedges |
|---|---:|---:|
| 50 m | - | 0.038 to 0.048 ms, 7,900 triangles left |
| 128 m | 0.05 ms more than before | 0.015 to 0.021 ms, 8,300 triangles left |
| 192 m (200 m for the fences) | 0.02 ms more than before, 1,000 triangles more than with 128 m | 0.008 to 0.013 ms, 8,500 triangles left |

These numbers come from other views than the table above, so they do not match it. The poles of the signs (about 3,200 triangles) are in the same mesh as the fences and are always drawn.

#### Fewer sizes read from the page, and empty effects

- **Speedometer.** It measured ten sizes in every picture. Now it measures only after a change of the page: 0.2 per picture while the car stands, about 1 to 2.7 while it drives, because the text of the HUD changes. The time falls from about 0.06 to below 0.01 ms per picture while the car stands. While it drives no gain can be measured: five runs per build gave 0.12 to 0.26 ms before and 0.06 to 0.21 ms now, and the slowest 5 % did not get faster. The text of the HUD changes in about every fourth picture, and then the browser lays out the page anyway.
- **Effects.** Without smoke, sparks or pieces nothing is uploaded. Before, it was 20,096 bytes per picture.

#### The far houses: measured, not changed

Beyond 600 m a picture draws about 80,000 triangles of houses, and on the ground hardly one of them is seen. Two simpler forms were tried in 10 views on the ground and 8 in the air. Pixels are of 921,600; "clearly" is more than 8 of 255.

| Beyond 600 m | Saves, ground / air | Pixels that change, ground: mean / most | Air: mean / most | Air, clearly: mean / most | Costs |
|---|---:|---:|---:|---:|---|
| Without triangles under 1 m² | 26,000 / 25,400 | 1 / 13 | 1,050 / 3,160 | 131 / 438 | no data; another order of the index |
| Without triangles under 2 m² | 40,200 / 39,300 | 1 / 13 | 2,970 / 7,820 | 477 / 1,276 | the same |
| Without triangles under 4 m² | 51,700 / 50,700 | 1 / 13 | 4,780 / 12,920 | 879 / 2,434 | the same |
| One box per house | 65,700 / 64,700 | 2 / 13 | 24,800 / 66,500 | 8,080 / 22,030 | no download when the boxes are made while loading, but about 1,600 bytes of graphics memory per house |

- **Would one see it?** On the ground no. From the airplane boxes show: the coloured roofs are gone, and the far town gets paler. Without the triangles under 1 m² at most 0.05 % of the pixels change clearly.
- **Advice.** Leave out the triangles under 1 m² beyond 600 m. They can stand at the end of the plain part of each square, as the small parts do today ([buildingLod.ts](../src/look/buildingLod.ts)). That saves almost a third of the far triangles and needs no data. Boxes are not worth it. The time on the graphics card is not measured, and the cost in the start code is not known.

### Review of the architecture

- **One owner of the frame.** `start()` in [main.ts](../src/main.ts) is one function of about 2,050 lines (2,800 at the time of the review). The order of the parts is in [frame.ts](../src/game/frame.ts) since step 36 of the [plan](plan.md); the [input](../src/game/input.ts), the [driving](../src/game/driving.ts), the [change of the vehicle](../src/car/change.ts) and the [overlays](../src/ui/menus.ts) have modules of their own. `start()` still connects them and moves the camera. All state is in its closures. No part can run alone in a page, so the benchmark measures the parts with probes ([frameProfile.ts](../src/perf/frameProfile.ts)).
- **Catch-up steps.** The game moves in steps of 1/60 s. After a slow frame up to 30 steps run in one frame (`MAX_FRAME`, [main.ts](../src/main.ts)). Traffic, people and police run in every step. So one slow frame made the next one slow too, until the steps got a [limit](#fewer-steps-to-catch-up-req-073).
- **Work by event, but in one frame.** Crossing a border (a map cell, 12 m for the shadows, 16 m for lamps) starts all its work in that frame. Before iteration 1 nothing spread it over frames.
- **What is not measured alone.** The time of the graphics card, the memory of the graphics card, and the road worker, which runs beside the page.

### Ranked list of bottlenecks

The order follows A-73: first single slow frames, then the mean time. "Look" is the risk that the picture changes. Times come from `--profile` runs on this machine; read them as sizes, not as exact values.

**Iteration 1: repaired**

| # | Bottleneck | Before → now | Repair | Look |
|---:|---|---|---|---|
| 1 | A ground tile is decoded and uploaded in the frame it arrives | drive50: longest time in upload calls in one frame 153 → 14 ms; planeLow 210 → 24 ms; forest 141 → 6 ms | Decoded beside the frames, one tile per frame ([look/tileImage.ts](../src/look/tileImage.ts), [look/ground.ts](../src/look/ground.ts)) | same pixels; when several tiles arrive together, the later ones show some frames later |
| 2 | A hit on a footprint with many triangles works out the way out in every step towards it | crash, one step of the car: up to 19.4 → 3.9 ms; the longest car part in a frame 66 → 41 ms | Worked out once, only for near edges ([car/collision.ts](../src/car/collision.ts)) | none |
| 3 | All trees are sorted and uploaded after every 2 m | trees per frame: planeLow 3.80 → 0.23 ms, drive120 2.44 → 0.18 ms, crash 1.18 → 0.13 ms | Only trees at a distance limit ([trees/index.ts](../src/trees/index.ts)) | none |
| 4 | The street in view is packed and uploaded in every frame | street per frame: police 0.92 → 0.12 ms, drive50 0.74 → 0.12 ms, tank 0.73 → 0.17 ms | Only changed slots ([street/packing.ts](../src/street/packing.ts)) | none |
| 5 | The car measures the distance to things it cannot reach | car per frame: drive50 0.53 → 0.31 ms, tank 1.17 → 0.73 ms (together with row 2) | Left out first ([car/collision.ts](../src/car/collision.ts)) | none |
| 6 | Cars and people that are not drawn are uploaded too | start and junction: 56 → 34 KiB per frame | Only drawn ones ([npc/index.ts](../src/npc/index.ts)) | none |
| 7 | A road picture is uploaded when a path first comes into view | 2 pictures move from the drive to the load: 29 → 31 at the start of drive50, 35 at its end in both. Their time alone is not measured. | Uploaded while loading ([roads/materials.ts](../src/roads/materials.ts)) | none |

**Processor and garbage, open**

Rows 8 and 10 and the first half of row 9 are repaired in [iteration 2](#ranked-list-by-gain-and-risk).

| # | Bottleneck | Evidence | Expected gain | Look |
|---:|---|---|---|---|
| 9 | A shoved car gets all its normals again ([wrecks.ts](../src/cars/wrecks.ts)). Its shader compiles while loading since [REQ-077](#bodies-of-the-traffic-cars-req-077). | crash: 18 ms per hit, measured before REQ-077 | one slow frame less per crash | low |
| 10 | Index lists of house details and road markings are written and uploaded whole on a cell change ([buildingLod.ts](../src/look/buildingLod.ts), [markings.ts](../src/street/markings.ts)) | up to 9 to 11 MB in one frame; driving, police, airplane | the largest upload that is left | low |
| 11 | Garbage of traffic and people ([traffic.ts](../src/npc/traffic.ts), [pedestrians.ts](../src/npc/pedestrians.ts), [signs/instances.ts](../src/signs/instances.ts)) | drive120: `obstacleGap` alone makes 352 MiB in the scene; one pause of 23 ms | fewer pauses; half the garbage of drive120 | none |
| 12 | Three.js walks all objects and builds the matrices of things that never move | about half of the mean frame; 0.4 ms for matrices alone | 0.3 to 0.4 ms per frame; no matrix update for static things | none |
| 13 | The height of the road is looked up per person and frame ([height.ts](../src/roads/height.ts)), then the lane ([graph.ts](../src/npc/graph.ts)) and the houses ([collision.ts](../src/game/collision.ts)) | among the largest own functions of junction | part of people and traffic; look up only after a move | none |
| 14 | Help is laid out when it first opens | menus: 38 to 64 ms once | one slow frame less | none |

**Graphics card and structure, open**

Row 25 of [iteration 2](#ranked-list-by-gain-and-risk) belongs here too.

| # | Bottleneck | Evidence | Expected gain | Look |
|---:|---|---|---|---|
| 15 | The shadow of all static things is drawn again after every 12 m ([shadows.ts](../src/shadows.ts)) | one frame with extra passes per 12 m; at 120 km/h about 3 per second | needs the `--gpu` run | medium |
| 16 | Shader checks block the page while loading (`getProgramInfoLog`) | about 2 s of the load in SwiftShader | shorter load; needs the `--gpu` run | none |
| 17 | Up to 30 catch-up steps in one frame ([main.ts](../src/main.ts)) | by the code; no scene without `--gpu` reaches it | no second slow frame after a slow one; the game slows down instead. Done: a [limit of 150 ms](#fewer-steps-to-catch-up-req-073) | none |
| 18 | `start()` cannot be measured in parts | review | makes 8 to 14 easier to test; split into vehicle, overlay and frame modules. Done: the frame, the overlays and the hooks (step 36 of the [plan](plan.md)) | none |

The police take 1.3 ms per frame in a chase and up to 25 ms in one frame (police scene). The police code is not part of this list.

### Fewer steps to catch up (REQ-073)

**The fault.** The game moves in steps of 1/60 s. When a step needs about as long as the time it plays, a late picture never catches up: it has 30 steps, takes half a second for them, and the next one has 30 again.

**The repair.** The steps of one picture take 150 ms at most, by what a step of the picture before has cost ([frame.ts](../src/game/frame.ts)). Up to 9 steps always run. The time that no step plays is left out. `MAX_FRAME` stays 0.5 s.

**What the player notices.** While the pictures come at least every 0.15 s, nothing: the game keeps its speed. When the processor is so slow that they come later, everything moves a little slower for as long as it lasts, and the picture and the keys answer sooner. After a single long stop the game goes on from where it was, instead of a jump and a row of late pictures. A slow graphics card changes nothing: the steps are cheap then, and up to 30 of them run.

**Measured** on 2026-12-26 on the laptop with other programs at work (load average 23 to 27): a drive with traffic in high quality, no drawing, and the processor slowed down by the browser (`Emulation.setCPUThrottlingRate`). Both builds in turns, three rounds, before → after. The rounds differ much, so only the direction counts:

| Processor | Time between pictures, median (ms) | Speed of the game | Longest of the three pictures after a stop of 600 ms (ms) |
|---|---|---|---|
| 4 times slower | 33, 33, 33 → 50, 50, 33 | 1.00, 1.00, 1.00 → 0.98, 1.00, 1.00 | 367, 367, 200 → 133, 283, 233 |
| 8 times slower | 250, 83, 150 → 100, 67, 233 | 1.00, 1.00, 1.00 → 1.00, 1.00, 0.79 | 317, 200, 283 → 283, 167, 250 |
| 12 times slower | 433, 133, 550 → 283, 100, 200 | 0.95, 1.00, 0.89 → 0.65, 0.95, 0.81 | 717, 650, 400 → 300, 267, 233 |

A limit of 100 ms with at least 6 steps was tried too. It gave no sooner pictures, but a speed of only 0.55 to 0.60 at 8 and 12 times. On the graphics card and at 400 MHz it is not measured. The scenes of the tests and of the benchmark play one step at a time and stay the same. The [test](../tests/unit/game/frame.test.ts) plays a slow processor with a clock of its own.

### Single long steps: scratches, errands, the call and wall hits

Measured on 2026-12-25 in Node, on the shipped map, with the same scripts on the old and the new code, one after the other. The counts are exact. The times are from a busy machine (load 45 to 53 on 20 cores): compare them, do not take them as limits. They are not measured in a browser or on a quiet machine.

**Counted work**

| What | Before | Now |
|---|---:|---:|
| Scratches cut in one step of a slide, 24 on the car | 24 | 0 or 1 |
| Scratches cut in one picture of a repair, 24 on the car | 24 | at most 1 |
| Old scratches cut in one picture after a hit, 24 on the bent panels | 24 | at most 1 |
| Meshes of 24 scratches | 24 | 24 |
| Corners of the street network searched when a pedestrian asks | all, twice | none |
| Corners searched in any other step | all, when an errand starts | at most 200 |
| Tests of a place in one step of a call, red car / tank | up to 4,165 / 7,224 | up to 484 / 488 |
| Wall hits reported below 5 km/h by five wrecks in crashes at 90 km/h | 24, 238, 200, 22, 18 | 0 in all five |
| Lamps and bumpers that break at a house, nose first at 59 km/h | none | both front lamps and the front bumper |

**Times in ms: median / longest**

| Step | Before | Now |
|---|---:|---:|
| A slide with 8 scratches | 4.6 / 10.3 | 0.1 / 5.4 |
| A slide with 24 scratches | 11.5 / 20.3 | 0.1 / 8.6 |
| One health point of a repair, 24 scratches | 13.4 / 25.1 | 0.1 / 0.1 |
| A pedestrian asks for help | 22.3 / 103.5 | 2.4 / 9.5 |
| The first call of the car | 44.8 | 5.6 |
| Longest step of 250 calls, red car / tank | 24.5 / 25.1 | 21.1 / 13.9 |
| The same in the calmest run | 5.8 / 6.1 | 1.8 / 1.4 |

- **The search for a place under the parachute** ([REQ-071](requirements.md#requirements)), measured on 2026-12-27 in Node on a busy machine: it stops after 2 ms in a picture and goes on in the next one. Of 4,492 such pieces 99.9 % took at most 2.1 ms, one took 5.4 ms. The first searches of a visit had single peaks of 4.6 and 17 ms; with a limit by number of tests they took 12 to 30 ms.
- **Three drives of 2 minutes against walls:** showing the damage took more than 8 ms in 287 steps before and in 16 now.
- **Draw calls:** a scratch was a mesh of its own before too, so there are no more of them. Joining them was not needed.
- **The called car comes from the same place.** 250 random places, with the red car and the tank, with a free and with a full view: the old and the new code gave the same 1,000 answers. Of these calls, 899 have the answer at once and the longest takes 16 steps (0.27 s).
- **The school errand** measures its distance on the way to the school. At the limits of the distance, 5 of 900 pairs of a person and a school get another answer than before.
- **Loading** does this work ahead: the ways to the start and the three schools, and the order of the lanes. In Node that took up to 0.1 s more than before on the busy machine, in three runs. In a browser the time to load was too uneven to compare.

## Benchmark history

[REQ-001](requirements.md#requirements) · [D-025](decisions.md#decisions)

On 2026-12-21 the owner asked for repeatable measurements and a record of how performance
changes over time. Review larger workloads before accepting them. Keep the timing history and
use the deterministic start view and file sizes for the regression check.

### v0.33.0 against v0.32.0

On 2026-12-28 both builds ran side by side on a very busy machine (load about 80), without a graphics card, one run each. The values are the middle time of the processor per picture in ms; an idle machine needs about a third of them. v0.33.0 has twice the people and cars ([REQ-091](requirements.md#requirements), a wish of the owner), dogs, wild animals and speed checks.

| Scene | v0.32.0 | v0.33.0 |
|---|---|---|
| start | 17.9 | 21.1 |
| drive50 | 15.0 | 19.6 |
| junction | 11.7 | 15.7 |
| police | 20.4 | 25.9 |
| planeLow | 14.1 | 16.8 |
| forest | 8.5 | 10.2 |
| crash | 14.4 | 22.5 |
| menus | 12.8 | 18.0 |
| tank | 14.3 | 17.8 |

The processor has more to do in every scene, most of it in the groups people and traffic. On the idle machine the processor took 5.0 ms with 400 people and 20 cars, and the graphics card 10.5 ms, so there the card sets the pictures per second. That measurement is from before the dogs, the wild animals and the speed checks; it was not repeated for the release. Making the streets cheaper came next, in v0.34.0.

### Cheaper streets in v0.34.0

Dogs, people and cars look only at what is near them now, each path is measured once, and places for new cars are searched once in a check. The behaviour is the same: old and new code gave the same places of all cars, people and dogs in each of 3,600 steps, in 13 runs. The work for traffic and people in ms per picture, without drawing, on 2026-12-28 (the lowest of 6 rounds in turn):

| Scene | v0.32.0 | v0.33.0 | v0.34.0 |
|---|---|---|---|
| start | 0.40 | 1.09 | 0.79 |
| junction | 0.42 | 1.31 | 0.92 |
| drive50 | 0.44 | 1.18 | 0.81 |
| crash | 0.47 | 1.26 | 0.87 |
| forest | 0.06 | 0.13 | 0.08 |

### v0.34.0 against v0.33.0

On 2026-12-28 both builds ran in turn on the idle laptop (Intel i9-12900H, Iris Xe graphics, 1280 × 720, high quality), two runs each. Mean of the runs, in ms per picture:

| Scene | Processor, median: v0.33.0 → v0.34.0 | Traffic and people | Graphics card |
|---|---|---|---|
| start | 5.21 → 5.21 | 2.06 → 1.78 | 10.97 → 10.59 |
| drive50 | 5.00 → 4.60 | 2.09 → 1.62 | 10.41 → 10.38 |
| junction | 5.19 → 4.77 | 2.10 → 1.54 | 10.46 → 10.71 |
| crash | 5.03 → 5.04 | 1.79 → 1.40 | 10.23 → 9.98 |

Both hold 60 pictures per second in all four scenes: the median interval is 16.67 ms, and 95 % are below 16.9 ms. Each run of the crash has one long picture in both versions: 74 and 89 ms in v0.33.0, 73 and 68 ms in v0.34.0.

### v0.35.0 against v0.34.0 and v0.33.0

On 2026-12-28 three builds ran in turn on the same idle laptop (load about 1), three runs each, with the graphics card. v0.35.0 is the build of 0.34.18. Mean of the runs, in ms per picture:

| Scene | Processor, median: v0.33.0 → v0.34.0 → v0.35.0 | 95 % | Graphics card |
|---|---|---|---|
| start | 5.24 → 5.36 → 5.25 | 7.8 → 8.0 → 7.3 | 10.6 → 10.7 → 10.8 |
| drive50 | 5.04 → 5.05 → 5.01 | 7.1 → 7.6 → 7.1 | 10.5 → 10.3 → 10.4 |
| junction | 5.32 → 5.20 → 5.18 | 8.1 → 7.5 → 7.6 | 10.5 → 10.5 → 10.6 |
| police | 5.04 → 5.02 → 4.92 | 7.5 → 7.6 → 7.4 | 10.2 → 10.2 → 10.2 |
| forest | 4.67 → 4.60 → 4.55 | 5.8 → 5.7 → 5.7 | 10.7 → 10.6 → 10.6 |

All three hold 60 pictures per second in all five scenes: the median interval is 16.67 ms, and 95 % are below 17 ms. The gain of v0.34.0 is smaller here than in the two runs above: traffic and people need about 0.35 ms less in the streets, and other parts take most of that again. In a third round of the night before, the junction once took 7.36 ms with v0.34.0 while other programs ran; it did not come back in these three rounds.

### The race for two, before v0.42.0 (REQ-073)

A profile on 2026-12-30 looked for the parts that cost most. Two halves draw most things twice, so few draw calls count twice. All times come from software drawing on a busy machine, old and new in turns in the same run. A real graphics card was not measured.

**The red car in 11 draw calls instead of 55.** [carDrawing.ts](../src/car/carDrawing.ts) draws all parts of one material as one mesh. The parts keep their stretch of its arrays, so a dent needs no copy. A loose panel draws itself.

| Run | Load | Draw calls in a picture | Work of the renderer (ms) | Whole picture (ms) |
|---|---|---|---|---|
| Day 1 | 62 | 379 → 235 | 12.98 → 12.07 | 28.8 → 28.1 |
| Day 2 | 69 | 375 → 237 | 14.36 → 12.67 | 33.0 → 30.9 |
| Night | 45 | 389 → 245 | 13.50 → 12.19 | 26.6 → 24.9 |

**A choice of what is drawn for each view.** The street, the signs and the near shadows had one memory for "the camera". With two views each view threw away the choice of the other one, so all of it was worked out and uploaded anew, twice for each picture. The rule for all parts is now at the top of [view.ts](../src/views/view.ts). Ranges of the medians of three pairs of runs, load 24 to 77:

| Scene | Street (ms) | Near shadows (ms) | Upload in a picture (kB) |
|---|---|---|---|
| Day | 2.57–3.43 → 0.87–0.89 | 0.48–0.50 → 0.10 | 1,111 → 36 |
| Night | 2.48–2.70 → 0.76–0.95 | 0.48–0.50 → 0.08–0.11 | 1,144 → 64 |

By day the whole picture took 11 to 15 % less time in each pair. At night the load hides the result. With one view nothing changes: the pictures are the same to the pixel. The scenes `race` and `raceNight` of [scenes.ts](../tests/perf/scenes.ts) repeat this.

In 49 pairs of pictures of the red car (day, night, new, dented, wrecked, repaired) at most 20 of 518,400 pixels differ.

**The police look at people and traffic at less cost.** [ahead.ts](../src/police/ahead.ts) asks the cheap distance first and looks for the place of a car on a lane once. In Node.js, in a chase with five rammed police cars, 60 cars and 60 people on the real map, one step of all police cars took 0.59 to 0.73 of the time before (four pairs of runs, load 5 to 40), for example 0.84 → 0.55 ms. In 14 whole chases none of 1.2 million numbers of their poses changed.

**No long picture for the ground.** While somebody drives, the ground ahead gets its finest level. Before, one picture built a whole patch. Now all patches of one size share one list of triangles ([groundPatch.ts](../src/look/groundPatch.ts)), which is made while the world loads, and each picture reads a small share of the heights, the nearest patch first. The grass works out the direction of each ramp once. Medians of three pairs, load 17 to 42, processor time without draw calls:

| Part | Mean (ms) | Longest picture (ms) |
|---|---|---|
| Ground, 120 km/h | 0.137 → 0.076 | 38.5 → 6.5 |
| Grass, 120 km/h | 0.77 → 0.45 | 14.2 → 6.5 |
| Ground, race with two views | 0.072 → 0.052 | 25.1 → 7.0 |

The work is now spread, so 99 of 100 pictures of the race spend up to 0.79 ms on the ground (before: 0.11 ms). The points and triangles are the same; of 42.5 million numbers, 731 differ in the last digit.

**A shader that came late.** The joined tyres of the red car use another shadow shader than before, so the first ramp in sight had to build the old one in the middle of the game. A browser test found it. The steering wheel now brings that shader at the start.

**Found and not changed:**

- **The vehicles of the menu** are built in the page while the game is idle, about 12 s of work in small pieces. A worker could do it, but that is a large change for no visible gain: nobody waits for it.
- **The height of the ground under each person** is asked anew in each step, 0.4 ms at most. A memory for it could change the ways of the people by the last digit, and with them all recorded runs.

### More than a thousand bicycles (REQ-101)

On 2026-12-31 the bicycles to borrow went from 41 to 1,491 ([how](tech.md#b64-bicycles-to-borrow-req-101)). Both builds ran one after the other, once in each scene, on a busy computer (load about 20). The times therefore say nothing; the counts do. Mean of a picture:

| Scene | Draw calls | Triangles |
|---|---|---|
| start | 119 → 119 | 610,047 → 610,761 |
| drive50 | 100 → 101 | 571,871 → 573,595 |
| junction | 92 → 95 | 497,712 → 499,996 |

**Draw calls of the bicycles,** counted at the graphics interface at six kinds of places, 6 m before a bicycle: one for the full shapes, one for the simple ones, and one for the full ones in the shadow map. That is three at most. Before, a row close by took five.

**Finding the places** takes 0.8 to 1.2 s in Node.js, in 4,803 steps, after the first picture and in turns of 4 ms. In seven runs in a row (load about 5) the longest step took 4.4 to 10.4 ms, and one to three steps of each run took more than 4 ms. They were not the same steps: the shortest time of each step over the seven runs is 1.3 ms at most. So the work of a step is small, and the rest comes from the start of the code, the memory and the computer. After that, the two shapes are made in one step of 7 to 13 ms in a fresh process. In the browser, neither was measured.

**No shader comes late.** The shadow of the full shape has a shader of its own. At first it was built when the player came to the first bicycle. Now the mesh is in the picture from the start with nothing in it. A count of all shaders in the browser, before and after a walk to a house, the station and a school, shows no new one of the bicycles.

**The recorded runs** ([how](testing.md#the-recorded-run)) differ in the places of the bicycles only, except `bicycle`, which starts at another bicycle, and `chase-1`. There a police car that backs up takes a way up to 0.6 m beside the old one from step 1,740 on, and a few people near it do so too. The cause are the solid bicycles near the player: they were those within 160 m then, and with 30 m the old run comes back to the last digit.

### v0.43.0 against v0.42.0

On 2026-12-31 both builds ran on the same laptop with its graphics card, one after the other, once in each scene, at 1280 × 720 (load 1 to 2, nothing else ran). v0.42.0 is the build of 0.41.23, and v0.43.0 that of 0.42.31. In ms per picture, and the draw calls of a picture:

| Scene | Graphics card | Processor, mean | Processor, 99 of 100 below | Draw calls |
|---|---|---|---|---|
| start | 10.8 → 10.6 | 5.19 → 5.06 | 9.3 → 9.3 | 119 → 120 |
| drive50 | 10.2 → 10.2 | 5.30 → 5.34 | 9.2 → 9.5 | 101 → 105 |
| drive120 | 9.8 → 9.9 | 4.98 → 5.19 | 8.9 → 9.8 | 106 → 111 |
| junction | 10.4 → 10.6 | 5.24 → 5.18 | 9.6 → 9.0 | 94 → 95 |
| police | 10.2 → 10.3 | 5.19 → 5.44 | 8.2 → 9.1 | 106 → 111 |
| tenCars | 10.3 → 10.5 | 5.91 → 6.05 | 10.1 → 9.7 | 108 → 111 |
| planeLow | 9.7 → 10.2 | 4.68 → 4.70 | 8.5 → 8.5 | 82 → 83 |
| forest | 10.8 → 10.9 | 4.04 → 4.15 | 6.4 → 6.7 | 52 → 52 |
| crash | 10.2 → 10.0 | 5.31 → 5.18 | 10.9 → 9.8 | 116 → 117 |
| race, by day | 11.1 → 11.2 | 6.36 → 6.23 | 9.4 → 9.1 | 236 → 236 |
| race, at night | 11.5 → 11.2 | 7.08 → 7.13 | 9.9 → 10.2 | 244 → 245 |

Both builds hold 60 pictures per second in all scenes. The differences go both ways and are as large as those between two runs of the same build: in four runs each, the mean of the processor in `drive120` was 4.46 to 5.14 ms before and 5.15 to 5.30 ms after, and in `junction` 4.18 to 5.38 ms before and 5.02 to 5.20 ms after. A ride at 120 km/h may cost 0.2 ms more, as more cars drive there. The bicycles add one to five draw calls.

**One stop while the game loads.** When the last two shaders are built, one picture takes about 130 ms. Both builds have it. In v0.43.0 it comes about 0.9 s later, because the places of the bicycles are searched before it, and so it falls into the measured time of `start`.

### v0.42.0 against v0.41.0

On 2026-12-30 both builds ran on the same laptop with its graphics card, one after the other, once in each scene, at 1280 × 720 (load 1 to 2, nothing else ran). v0.41.0 is the build of 0.40.41, and v0.42.0 that of 0.41.23. In ms per picture, and the draw calls of a picture:

| Scene | Graphics card | Processor, mean | Processor, 99 of 100 below | Draw calls |
|---|---|---|---|---|
| start | 10.2 → 10.4 | 5.17 → 5.08 | 9.1 → 8.9 | 164 → 119 |
| drive50 | 10.1 → 10.1 | 5.25 → 5.37 | 9.6 → 10.0 | 147 → 101 |
| drive120 | 9.9 → 9.8 | 5.10 → 5.01 | 9.9 → 9.2 | 155 → 107 |
| junction | 10.7 → 10.6 | 5.08 → 5.14 | 9.1 → 8.9 | 94 → 94 |
| police | 10.0 → 9.7 | 5.37 → 5.21 | 9.2 → 8.6 | 152 → 106 |
| tenCars | 10.6 → 10.5 | 6.36 → 5.84 | 9.9 → 9.1 | 154 → 108 |
| planeLow | 9.8 → 9.8 | 4.54 → 4.59 | 8.7 → 8.8 | 86 → 82 |
| forest | 10.0 → 10.7 | 4.04 → 4.02 | 6.8 → 6.6 | 52 → 52 |
| crash | 9.9 → 10.2 | 5.33 → 5.19 | 12.5 → 10.4 | 155 → 116 |
| race, by day | 11.2 → 11.2 | 7.19 → 6.49 | 10.3 → 9.3 | 376 → 236 |
| race, at night | 11.3 → 11.3 | 7.86 → 7.27 | 12.3 → 10.3 | 384 → 244 |

Both builds hold 60 pictures per second in all scenes. The race for two needs about a tenth less of the processor by day and 8 % less at night. The graphics card needs the same time: the differences go both ways. Earlier runs on this day, while clips were recorded on the same computer, gave numbers up to twice as high for both builds, so they do not count here.

### v0.41.0 against v0.40.0

On 2026-12-30 both builds ran in turn on the same laptop with its graphics card, three runs each by day and one at night (load 1 to 10, because tests of another task ran in some of them). v0.41.0 is the build of 0.40.39. The columns are as in the [section on v0.38.0](#v0380-against-v0370), in ms per picture:

| Scene | Graphics card: v0.40.0 → v0.41.0 | Processor, lowest run |
|---|---|---|
| start | 10.6 → 10.3 | 4.1 → 4.6 |
| drive50 | 10.0 → 10.2 | 4.7 → 5.2 |
| junction | 10.9 → 10.6 | 4.4 → 5.1 |
| tenCars | 10.3 → 10.4 | 6.2 → 6.3 |
| planeLow | 9.7 → 9.9 | 4.4 → 3.9 |
| forest | 10.5 → 10.7 | 2.9 → 2.5 |
| crash | 9.7 → 10.0 | 5.2 → 5.1 |
| start, at night | 10.2 → 11.1 | 6.1 → 5.1 |
| drive50, at night | 10.7 → 10.5 | 4.7 → 5.3 |
| junction, at night | 11.1 → 10.9 | 4.3 → 4.8 |

Both builds hold 60 pictures per second in all scenes. The graphics card needs the same time: the differences go both ways. The processor needs up to 0.8 ms more where many people and cars are near, because the crowd takes [fixed steps](split-screen-design.md) now and the code asks for each player. The memory that the code uses and drops grew by 13 %, from 225 to 255 KB for each picture at the start.

**The race for two** on the same laptop (Intel Iris Xe) in a window of 1920 × 1080, 15 s with both cars on the way:

| Light | Pictures per second | Middle | Slowest 5 % over | Longest |
|---|---:|---:|---:|---:|
| day | 59.8 | 16.7 ms | 21.4 ms | 52.5 ms |
| night | 59.9 | 16.7 ms | 23.5 ms | 41.4 ms |

This was measured by hand with a script outside the repository; [scenes.ts](../tests/perf/scenes.ts) has no scene with two views yet.

Measured so far, on 2026-12-30 with the build of 0.40.29:

| What | Bytes | How |
|---|---:|---|
| Code of the start | 1,601,902 | `codeBytes` in [metrics.ts](../tests/perf/metrics.ts); the [limit](#check-a-performance-budget) is 1,620,772, so 18,870 are free |
| Largest part that loads later | 77,244 | the same; the limit for each part is 200,000 |

The menu vehicles in the traffic have [their own numbers](tech.md#how-they-are-drawn), and the start code has [a list of what loads later](#more-room-in-the-start-code-after-v04021-req-073).

### v0.40.0 against v0.39.0

On 2026-12-29 both builds ran in turn on the same laptop with its graphics card, three runs each by day and two at night, with nothing else running (load about 1). v0.40.0 is the build of 0.39.31. The columns are as in the [section on v0.38.0](#v0380-against-v0370), in ms per picture:

| Scene | Graphics card: v0.39.0 → v0.40.0 | Processor, lowest run |
|---|---|---|
| start | 10.5 → 10.3 | 4.9 → 5.2 |
| drive50 | 10.1 → 10.2 | 5.0 → 5.0 |
| junction | 10.3 → 10.7 | 5.1 → 5.1 |
| tenCars | 10.3 → 10.5 | 5.9 → 6.0 |
| planeLow | 9.8 → 9.8 | 4.4 → 4.4 |
| forest | 10.5 → 10.6 | 4.3 → 4.1 |
| crash | 9.9 → 9.9 | 5.3 → 5.3 |
| start, at night | 10.7 → 10.4 | 5.3 → 5.3 |
| drive50, at night | 10.5 → 10.4 | 5.0 → 5.1 |
| junction, at night | 10.8 → 10.5 | 5.1 → 5.3 |

The largest difference is at the junction: 0.4 ms more of the graphics card, for the [new shadows](#the-time-that-the-light-may-take-req-079). In all other scenes it is below 0.2 ms, which is less than two runs of one build differ. Both builds hold 60 pictures per second in all scenes. One fault is still open and the same in both: at the junction one picture comes 66 to 84 ms after the one before ([known since v0.35.0](#people-and-cars-apart-and-the-finished-game-against-the-first-numbers-req-091)). In all other scenes the work for each picture stays below 27 ms.

### v0.39.0 against v0.38.0

On 2026-12-29 both builds ran in turn on the same laptop with its graphics card, three runs each (load 2 to 7). v0.39.0 is the build of 0.38.5. The columns are as in the [next section](#v0380-against-v0370), in ms per picture:

| Scene | Graphics card: v0.38.0 → v0.39.0 | Processor, lowest run |
|---|---|---|
| start | 10.9 → 10.5 | 4.2 → 3.8 |
| drive50 | 10.0 → 10.1 | 4.4 → 4.7 |
| junction | 10.4 → 11.4 | 3.8 → 3.7 |
| planeLow | 9.6 → 9.8 | 3.6 → 3.0 |

The junction takes about 1 ms more of the graphics card, because more cars are in view. The runs of the processor differ more from each other (4.4 to 7.5 ms while driving) than the two builds do. Both builds hold 60 pictures per second in all four scenes.

### v0.38.0 against v0.37.0

On 2026-12-29 both builds ran in turn on the same laptop with its graphics card, four runs each. v0.38.0 is the build of 0.37.44. Other programs ran at the same time (load 9 to 13), so the times of the processor jump from run to run. The table shows the median of the runs for the graphics card, and for the processor the lowest run, in ms per picture:

| Scene | Graphics card: v0.37.0 → v0.38.0 | Processor, lowest run |
|---|---|---|
| start | 10.6 → 10.3 | 3.9 → 4.2 |
| drive50 | 10.5 → 9.4 | 3.9 → 4.3 |
| junction | 10.9 → 11.1 | 3.9 → 4.0 |
| planeLow | 10.0 → 9.3 | 3.3 → 4.4 |

A profile of 36 s for each build says the same: 6.7 → 7.3 ms of the processor per picture while driving, and 5.9 → 7.0 ms at the start. No single part is large; the fences for people, the lamps and the traffic lights take the most of it. Both builds hold 60 pictures per second in all four scenes.

At night a picture takes 1 to 6 % more of the graphics card than by day (limit: 10 %).

### Day sky and night, first part (REQ-075)

On 2026-12-28 the build before and the build with the new sky were compared on a busy machine (load about 100), without a graphics card. So this section has counts and sizes only. The times on the graphics card are still to be measured.

| What | Before | Now | Now, at night |
|---|---:|---:|---:|
| Code of the start, `codeBytes` in [metrics.ts](../tests/perf/metrics.ts), bytes | 1,520,461 | 1,522,196 | the same |
| Code of the day sky, loads during the start, bytes | 0 | 3,768 | the same |
| Code of the night, loads when it is chosen, bytes | 0 | 0 | 7,370 |
| Stars, load when the night is chosen, bytes | 0 | 0 | 25,667 |
| Street on foot, draw calls and triangles | 239, 836,656 | the same | 245, 887,490 |
| Driving | 233, 812,669 | the same | 240, 869,858 |
| Houses | 140, 582,765 | the same | 141, 582,765 |
| Low flight | 217, 799,601 | the same | 221, 815,948 |
| High flight | 185, 767,160 | the same | 192, 835,710 |
| Looking up on a field | 39, 87,964 | the same | 40, 87,964 |

By day on high the new sky takes the place of the old one, so nothing is added. At night the stars are one more draw call. The moon stands lower than the sun, so a few more things reach the shadow maps. The views are drawn at 960 × 540 on high. The sky stands behind everything, so only the pixels that show the sky pay for it.

Low had only one colour behind the houses. It now draws a sky with the sun and clouds: one more draw call and 12 more triangles (houses: 137 to 138 calls), and a second call for the stars at night.

Code makes the picture of the clouds once at the start, 256 pixels wide on high and 128 on low. On high that took 156 to 177 ms of the processor on the busy machine when each pixel looked at nine puffs, and 1,107 ms in the first run. Now each puff writes only the pixels that it covers: 104 to 124 ms, and 165 ms in the first run. The picture is the same.

### Results on 2026-12-21

All six rows ran one after another on the same idle laptop (Intel i9-12900H, Linux), with
Chromium 161 and SwiftShader. SwiftShader draws on the CPU, so one frame takes about a second.
Compare the rows with each other. Do not read the frame times as frame rates on a real GPU.
Each value is the median of three runs. The [history JSON](perf/history.json) holds every run.

![Benchmark history: frame interval, draw calls and cold load per release](img/perf-history.png)

Start view and downloads:

| Version | Cold load (s) | Update p50 / p95 (ms) | Frame interval p50 / p95 (ms) | Draw calls | Triangles | Heap (MiB) | JavaScript bytes | World bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v0.10.0 | 4.43 | 0.40 / 0.60 | 883 / 4433 | 126 | 1,441,395 | 71.8 | 965,011 | 14,668,582 |
| v0.11.0 | 5.04 | 0.30 / 0.50 | 1067 / 17033 | 85 | 1,099,129 | 74.4 | 1,004,544 | 14,668,582 |
| v0.12.0 | 6.03 | 0.40 / 0.50 | 933 / 16133 | 96 | 1,240,737 | 78.7 | 1,089,820 | 24,493,236 |
| v0.13.0 | 6.31 | 0.40 / 0.60 | 1000 / 17166 | 155 | 1,250,965 | 81.5 | 1,129,584 | 24,493,229 |
| v0.14.0 | 6.83 | 0.40 / 0.60 | 1083 / 17816 | 155 | 1,464,867 | 90.7 | 1,196,562 | 27,660,994 |
| main (0.14.17) | 6.88 | 0.40 / 0.60 | 1083 / 17849 | 155 | 1,464,867 | 90.9 | 1,196,432 | 27,660,994 |

Frame interval p50 / p95 in ms for the other views:

| Version | Drive | Fly | Junction |
| --- | ---: | ---: | ---: |
| v0.10.0 | 867 / 4350 | 633 / 3800 | 683 / 3666 |
| v0.11.0 | 1133 / 17949 | 683 / 11750 | 833 / 13116 |
| v0.12.0 | 1017 / 17133 | 583 / 11033 | 817 / 13850 |
| v0.13.0 | 1150 / 17699 | 600 / 11450 | 883 / 14583 |
| v0.14.0 | 1183 / 18866 | 700 / 12600 | 967 / 15816 |
| main | 1216 / 18549 | 700 / 12433 | 967 / 15799 |

What changed from v0.10.0 to main:

- Cold load grew by 55 %, from 4.4 s to 6.9 s. The world files nearly doubled, from 14.7 MB to
  27.7 MB. In v0.12.0 the building model grew by 3.6 MB and 14 ground photo tiles added
  4.5 MB. In v0.14.0 the building model grew by 2.5 MB (roofs and entrance steps) and the road
  file by 0.6 MB.
- The median frame interval grew by 23 % in the start view and by 40 % in the drive view.
- The slowest frames (p95) became about four times slower in v0.11.0 and stayed there. Find
  the cause of this step first.
- Draw calls in the start view rose from 96 to 155 in v0.13.0. Triangles rose by 214,000 in
  v0.14.0.
- The heap after garbage collection grew by 27 %, from 72 MiB to 91 MiB.

Points to discuss with the owner before more content is added: the p95 step in v0.11.0, the
draw-call step in v0.13.0, and the world download size. The [budget check](#check-a-performance-budget)
now stops growth of more than 10 % in draw calls, triangles and bytes.

### Where the time goes (2026-12-21)

The owner asked to measure and document what can be improved, without removing anything yet.
The profile run (`npm run perf`) draws each view with one layer hidden at a time. For this
investigation a scratch build also timed each of those renders: the median of five renders,
each finished with a one-pixel read (not committed). Same machine and SwiftShader as above,
1280 × 720. Renders that change nothing differ by about ±15 %, so only larger changes count.

Frame time in ms, and draw calls, with one layer hidden:

| View | All | No trees | No buildings | No terrain | No player, cats and car |
| --- | ---: | ---: | ---: | ---: | ---: |
| Start | 1530 (154 calls) | 1003 (118) | 1196 (151) | 1254 (127) | 1619 (89) |
| Drive | 1795 (147) | 965 (110) | 1346 (144) | 1469 (122) | 1756 (87) |
| Junction | 1372 (84) | 1077 (51) | 1004 (81) | 1084 (66) | 1483 (78) |
| Fly | 1020 (121) | 820 (106) | 507 (118) | 829 (88) | 936 (65) |

Findings:

1. **Trees cost the most frame time**: 35 % of the start view and 46 % of the drive. The
   leaf and needle cards are drawn with transparency, so many layers of leaves cover the same
   pixel. The realistic trees came in v0.11.0, the release where the slow frames (p95) became
   about four times slower. That the trees cause the slow frames is likely but not yet proven.
2. **Buildings** hold 60 % of the triangles (876,000 of 1.46 million) in 3 draw calls. They
   cost 22 % of the start view and half of the fly view.
3. **Draw calls** grew from 96 to 155 in v0.13.0. The player figure, the cats and the
   player's car make 65 of the 154 calls in the start view (57 meshes), mostly the car's
   separate damage parts. Under SwiftShader they cost little time; on a real GPU each call
   costs CPU time in the browser.
4. **Download**: the building model grew from 6.9 MB (v0.11.0) to 13.0 MB, and the ground photo
   tiles add 4.5 MB. Together they explain most of the 2.4 s longer cold load.

What we can improve, largest expected gain first. Row 2 is done since 2026-12-22 (the
[far building level](#far-building-level-req-001)). The others are not changed yet; each needs the
owner's yes:

| # | Change | Expected effect | Cost to the look |
| --- | --- | --- | --- |
| 1 | Trees: switch to impostors earlier, fewer leaf cards in the far level, no shadows from far trees | up to a third less frame time | far trees look flatter |
| 2 | Buildings: a far level without roof details, steps and chimneys | less triangle work, mainly when flying | far roofs look plainer |
| 3 | Car: draw the undamaged car as one mesh and split it only when it is damaged | about 50 fewer draw calls | none |
| 4 | Download: load the building model in two parts (near first) and the ground photo tiles only around the player | shorter cold load | far buildings appear a moment later |
| 5 | Slow frames: record a browser trace of one slow frame to find its cause | finds the cause of the p95 step | none |

1. Run `npm ci` and `npx playwright install chromium`.
2. Run `npm run bench`. Set `PW_PORT` to a free port if 4173 is in use. Set `BENCH_OUT` to choose
   the results directory. The default is `test-results/benchmark`.
3. Wait for the three `run-*.json` files and `median.json`. Read the machine, renderer, browser,
   time and commit in each run. Compare each metric using its median across the three runs.

The command builds the minified production game once and uses one headless Chromium worker,
SwiftShader, a 960 × 540 viewport, DPR 1 and low quality. Chromium runs with audio muted. Each
cold load uses a fresh browser context and measures navigation start to the game's
`world-ready` mark, which it sets immediately before `window.__ready`. The server runs locally.
Use the acceptance conditions in REQ-001 for the separate 50 Mbit/s test.

The four scenes use fresh browser contexts and the game's seeded traffic. The profiler sets the
start, fly and junction poses and advances the game by fixed steps before measurement.
The drive starts at 50 km/h on Turnerstraße with full throttle and restarts the segment after
180 simulation ticks. The junction settles for 360 ticks. The other views settle for 60 ticks.
The benchmark waits for the setup draws to finish before it starts the live sample of at
least 12 submit intervals. CPU update samples include callbacks that skip a draw. Submit interval measures the spacing between frames that pass the GPU fence.
The JSON records median and p95 for both, median draw calls and triangles, and V8 used heap in
bytes after garbage collection. Render time, traffic during the live window and heap vary with
scheduling. File sizes are raw bytes, summed across `dist/assets/**/*.js` and
`web/public/world/`.

### Far building level (REQ-001)

[REQ-001](requirements.md#requirements) · [D-025](decisions.md#decisions) ·
[How it works](tech.md#b36-level-of-detail-of-the-buildings-req-001-d-025)

The Markgrafenschule area raised the building model to 1,371,146 triangles. About 865,000 of them are
small parts: chimneys, gutters, eave boards, parapets, plinths and steps. Since 2026-12-22 the
game draws these parts only within 600 m of the camera.

Built game, start view, 1280 × 720, low quality, traffic off:

| | Before | After | Change |
| --- | ---: | ---: | ---: |
| Draw calls | 175 | 175 | 0 |
| Triangles | 2,048,346 | 1,390,280 | −32 % |
| JavaScript bytes | 1,200,841 | 1,204,672 | +0.3 % |
| World bytes | 45,050,330 | 45,050,330 | 0 |

**Choice of the distance.** Each view was drawn with all parts and then with each distance, on
high quality at 1280 × 720 (921,600 pixels). The table shows the triangles and, in brackets, the
pixels that differ by more than 24 of 255 in a colour channel. Two pictures with all parts were
identical in every view. A scratch build with an adjustable distance made these pictures (not
committed).

| View | All parts | 300 m | 400 m | 500 m | 600 m | 700 m |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Start | 2,069,254 | 1,231,913 (2) | 1,280,166 (2) | 1,341,694 (2) | 1,411,188 (2) | 1,485,887 (2) |
| Drive | 2,054,976 | 1,217,635 (0) | 1,265,888 (0) | 1,330,016 (0) | 1,399,111 (0) | 1,471,609 (0) |
| Roofs, 55 m up | 2,006,207 | 1,179,670 (218) | 1,227,244 (106) | 1,287,117 (41) | 1,344,868 (10) | 1,419,204 (2) |
| Fly, 70 m up | 2,102,358 | 1,272,375 (345) | 1,315,999 (141) | 1,379,627 (50) | 1,446,386 (9) | 1,523,015 (3) |
| Fly, 250 m up | 1,923,618 | 1,085,677 (969) | 1,136,522 (330) | 1,198,658 (65) | 1,267,753 (13) | 1,337,584 (4) |

The build before this change and the final build were compared too, at 960 × 540 (518,400 pixels).
The start, parked-car and brick views are identical. The street-front view differs in 8 pixels,
the roof close-up in 27 and the roofs view in 957, by at most 31 of 255.

From the street even 300 m would do. From the air 600 m is the first distance with at most 13 such
pixels, and it keeps all five views below 1.5 million triangles.

**Cost.** Sorting the triangles takes about 1.0 s while the game loads, measured in Node.js on
the real model with a load average of 50 to 80 on 20 threads (scratch script, not committed). The other steps that prepare the
buildings took 6 s to 8 s in the same runs. An idle machine is not measured. The indices take
16.5 MB on the GPU and in memory, next to 214 MB of building vertex data, and the lists of small
parts take 10 MB more in memory. An update that moves the camera by 5 m takes 0.3 ms (median) and
12 ms at worst on the busy machine.

When a cell changes, the game uploads the near part of all three indices again, not only the
changed cell. That is about 2.8 MB per change, with 9 changes per second at 200 km/h (calculated
in the review, not measured). The GPU cost of these uploads is not measured.

**Draw calls.** The count did not change in any measured view; the three building meshes stay one
call each.

**Test limits**, each the measured triangles plus 10 %. The call limits stay.

| Test | Measured before | Measured after | New limit |
| --- | ---: | ---: | ---: |
| [Shared limit](../tests/e2e/helpers/budget.ts), highest start frame on high quality | 2,193,553 | 1,535,487 | 1,689,036 |
| [Start with street life](../tests/e2e/streetlife-world.spec.ts) | 2,048,346 | 1,390,280 | 1,529,308 |
| [Parked car close-up](../tests/e2e/scenes/street.spec.ts) | 2,119,539 | 1,463,674 | 1,610,042 |
| [Look scene](../tests/e2e/scenes/look.spec.ts) | 2,070,425 | 1,413,171 | 1,554,489 |

### More pedestrians (REQ-026)

[REQ-026](requirements.md#requirements) · [A-59](requirements.md#assumptions-to-confirm) ·
[How it works](tech.md#b23-npc-reactions-small-state-machines-req-028-2026-12-16)

Up to 100 people walk around the player on low quality and 200 on high (400 [since 0.32.31](#twice-the-people-and-the-cars-on-high-quality-req-091), 125 and 500 [today](#main-streets-full-of-life-req-026-req-091)). Before this change there
were 16. The table shows the time of the traffic and people per frame in ms (median): one simulation
step and the packing for the picture. It reads 0.21.0 → the same version with this change, with 10 cars.

Built game (not minified), low quality, 1280 × 720, SwiftShader, 2026-12-23. In brackets: the number of people
where the streets hold fewer than asked for.

| People | Start | Wasserburger Landstraße (x 144, z −293) | Markgrafenschule (x −1456, z 474) |
| ---: | ---: | ---: | ---: |
| 16 | 0.37 → 0.39 | 0.35 → 0.32 | 0.35 → 0.27 |
| 30 | 0.55 → 0.39 | 0.45 → 0.37 | 0.43 → 0.34 |
| 60 | 0.68 → 0.63 | 0.70 → 0.50 | 0.88 → 0.51 |
| 100 | 1.15 → 0.68 | 1.00 → 0.56 | 1.32 → 0.63 |
| 150 | 1.80 → 0.90 | 1.33 → 0.81 (116) | 1.85 → 0.71 (110) |
| 200 | 1.77 → 1.11 (179) | 1.41 → 0.96 (116) | 2.78 → 0.76 (110) |

High quality:

| People | Start | Wasserburger Landstraße | Markgrafenschule |
| ---: | ---: | ---: | ---: |
| 16 | 0.30 → 0.34 | 0.30 → 0.31 | 0.35 → 0.26 |
| 30 | 0.34 → 0.36 | 0.40 → 0.34 | 0.44 → 0.34 |
| 60 | 0.45 → 0.47 | 0.62 → 0.47 | 0.69 → 0.49 |
| 100 | 1.15 → 0.72 | 0.84 → 0.58 | 1.08 → 0.65 |
| 150 | 1.24 → 0.96 | 1.19 → 0.82 (116) | 1.85 → 0.77 (110) |
| 200 | 1.99 → 1.07 (179) | 1.53 → 0.88 (116) | 2.58 → 0.79 (110) |

Low quality with the CPU slowed down four times, as a stand-in for a phone:

| People | Start | Wasserburger Landstraße | Markgrafenschule |
| ---: | ---: | ---: | ---: |
| 16 | 0.91 → 0.95 | 1.09 → 1.10 | 1.07 → 1.16 |
| 30 | 1.05 → 0.83 | 1.54 → 1.05 | 1.85 → 1.31 |
| 100 | 4.01 → 2.02 | 3.52 → 2.33 | 5.50 → 2.67 |
| 200 | 7.29 → 4.18 (179) | 8.12 → 3.67 (116) | 11.89 → 3.15 (110) |

Measured again on 2026-12-23 on 0.22.1, which has the vehicles and the breakable things. The two builds took
turns, so both had the same load (22 to 46 before, 20 to 41 after):

| Quality | People | Start | Wasserburger Landstraße | Markgrafenschule |
| --- | ---: | ---: | ---: | ---: |
| Low | 16 | 0.34 → 0.31 | 0.33 → 0.28 | 0.30 → 0.27 |
| Low | 100 | 1.12 → 0.65 | 1.01 → 0.66 | 1.25 → 0.65 |
| Low | 200 | 2.57 → 1.04 (179) | 1.56 → 0.88 (116) | 2.85 → 0.77 (110) |
| High | 16 | 0.39 → 0.30 | 0.35 → 0.27 | 0.31 → 0.26 |
| High | 100 | 1.29 → 0.66 | 1.06 → 0.67 | 1.24 → 0.66 |
| High | 200 | 2.08 → 1.03 (179) | 2.21 → 0.86 (116) | 6.04 → 0.75 (110) |
| Low, CPU slowed 4 times | 16 | 0.94 → 0.85 | 1.18 → 1.03 | 1.25 → 1.05 |
| Low, CPU slowed 4 times | 100 | 3.78 → 1.79 | 4.26 → 2.60 | 5.96 → 2.56 |
| Low, CPU slowed 4 times | 200 | 7.47 → 3.74 (179) | 6.63 → 3.23 (116) | 11.92 → 2.88 (110) |

- **After the last changes** (people keep to busy streets, and a queue of cars no longer blocks itself) the cost is the same: 200 people
  on high quality take 1.06, 0.89 and 0.76 ms, 100 on low quality with the slowed CPU 1.22, 2.68 and 2.87 ms.
- **People near the player.** Nobody starts within 60 m (REQ-026), so a street fills up in the first minute. Mean
  number within 60 m of a standing player after 10 s and after 60 s, 3 seeds, simulated:

  | Limit | Start | Wasserburger Landstraße | Markgrafenschule |
  | ---: | ---: | ---: | ---: |
  | 16 | 1, then 5 | 1, then 2 | 1, then 5 |
  | 100 | 6, then 23 | 2, then 9 | 5, then 33 |
  | 200 | 7, then 35 | 3, then 8 | 5, then 36 |

- **Loading.** To work out how busy each of the 20,293 places on the map is takes 15 ms to 27 ms once, at the start
  (Node on the same laptop). The first version took 52 ms to 71 ms.
- **Noise.** Other work ran on the laptop. The load average on 20 threads was 15 to 29 for 0.21.0 and
  30 to 63 for the new build, so the load does not explain the gain. In the slowed runs it was 22 to
  53 for 0.21.0, with the highest values at 100 and 200 people, and 27 to 42 for the new build. There the gain at 200 people
  is partly the load.
- **Picture.** The people stay one draw call. The highest frame at the start needs
  1,538,143 triangles with 16 people in 0.21.0 and 1,539,763 with 179 people now, on high quality. The limit of the browser tests is
  1,689,036. The draw calls are the same.
- **Choice for high quality: 200.** This is the most that was measured. At the start point the people and cars take
  1.07 ms of the 16.7 ms of a frame.
- **Choice for low quality: 100.** On the slowed CPU 100 people take 2.02 ms to 2.67 ms, 200 up to 4.18 ms. Phones
  need that time for the other work of the frame.
- **Main streets.** 60 s to 150 s after the start the simulation has 4.0 people per 100 m of side street, 8.3
  on main streets and at bus stops, and 11.4 at shops and schools (limit 200, mean of 12 places along the main streets, 2 seeds). The
  numbers are below the 3 and 4 times of A-59, because people still walk on into the side streets. At
  Wasserburger Landstraße the factor is only 1.4 to 2: just 252 m of its walking paths within 180 m are close to a lane.
- **Traffic.** More people cross the streets, so cars wait more often. In 4 simulated minutes (3 seeds,
  no player in the way, version 0.22.1) the mean speed fell with 16, 100 and 200 people from 21 to 17 to 16 km/h at
  the start, from 23 to 19 to 18 km/h on the Landstraße and from 18 to 14 to 14 km/h at the school.
- **Long stops.** Runs of 4 minutes are too short to find cars that wait for each other for good. So 36 places on the
  map ran for 30 simulated minutes each, with 200 people, 10 cars and 3 seeds: 108 runs, no player in the way
  ([rules](tech.md#b23-npc-reactions-small-state-machines-req-028-2026-12-16)).

  | 108 runs of 30 minutes | 0.22.10 | Now |
  | --- | ---: | ---: |
  | Runs with a stop longer than 120 s | 9 | 0 |
  | Runs with cars that stand at the end since more than 120 s | 9 | 0 |
  | Longest stop | 1,712 s | 77 s |
  | Mean speed, all runs | 16.1 km/h | 17.2 km/h |
  | Mean speed, the 99 runs that never locked in 0.22.10 | 17.0 km/h | 17.5 km/h |
  | Pairs of cars that overlapped by more than 0.3 m | 314 | 178 |
  | People inside a car that drives (looked at once per second) | 2,637 | 9 |
  | Steps of a person longer than 0.3 m | 743,588 | 0 |

  Three of the 108 runs still had a stop of more than 60 s. Single runs became slower, at most by 1.8 km/h (x −1967,
  z 807). These are at large junctions with lights, where cars now wait at the first red light more often.
- **People at a thing.** 8 simulated minutes, 200 people, 6 runs each with a tank across and along the sidewalk, a trunk
  and a shoved car. Pairs closer than 0.35 m, counted in every step: 41,831, 24,124, 399 and 1,376 before, none
  now. The longest step was 4.4 m and is 0.24 m. The longest time that somebody stands there was 50 s and is 6 s. In
  215 runs at 43 places it is 12.4 s, still without a pair closer than 0.35 m.
- **Cost of these rules.** One simulation step at the start point with 200 people and 10 cars takes 0.22 to 0.23 ms,
  it was 0.13 to 0.14 ms (Node.js, median, the two versions took turns three times). With 300 pieces of trunks around it takes
  0.66 ms, it was 12.9 ms.
- **On a real graphics card.** On 2026-12-23 on the laptop's Intel Iris Xe (headless Chromium, 1280 × 720, no
  vertical sync), v0.22.0 with 16 people and 0.22.19 with up to 200 (high) or 100 (low) ran in turn, three
  times each, 700 frames per place:

  | Place | High, 16 people | High, 200 people | Low, 16 people | Low, 100 people |
  |---|---:|---:|---:|---:|
  | Start | 10.0 to 10.1 ms | 10.2 to 10.4 ms | 9.9 to 10.1 ms | 10.0 to 10.6 ms |
  | School | 9.9 to 10.8 ms | 10.1 to 10.4 ms | 9.9 to 10.0 ms | 10.0 to 10.1 ms |
  | Shops | 9.8 to 9.9 ms | 10.0 to 10.1 ms | 9.7 to 9.9 ms | 9.9 to 10.0 ms |

  The table shows the mean time between two frames. The 95th percentile was 19 to 22 ms in both versions. The
  browser seems to stop at about 100 frames per second, so the crowd costs less than what is left at that
  rate. A phone is not measured.

### Twice the people and the cars on high quality (REQ-091)

Measured on 2026-12-27 with version 0.32.30 and the scene benchmark on the graphics card (`--gpu`):
Intel Core i9-12900H with Iris Xe, 1,280 × 720 pixels, high quality, nothing else running. Four builds
differ only in the two limits. "Most people" and "most cars" are limits; a quiet street holds fewer. Each
value is the time of the processor per picture in ms, mean and 95th percentile (95 of 100 pictures
take no longer). Each build ran twice, the third one once. The table holds the mean of the runs.

| Most people, most cars | Start, on foot | Drive at 50 km/h | Busy junction | Card, junction |
| --- | --- | --- | --- | --- |
| 200, 10 (before) | 4.9, 7.2 | 4.6, 6.7 | 4.7, 6.9 | 10.4 |
| 400, 20 | 5.2, 8.1 | 5.0, 7.2 | 5.0, 7.4 | 10.5 |
| 600, 20 | 5.6, 8.8 | 4.9, 6.8 | 5.4, 8.1 | 10.4 |
| 600, 30 | 5.4, 8.4 | 5.0, 7.3 | 5.4, 8.3 | 10.5 |

A picture at 60 pictures per second may take 16.7 ms. No picture of these runs came late because of
the processor. The larger crowds cost 0.2 to 0.7 ms more than before, and the card sees no difference.

How the traffic flows, in the simulation of 4 minutes at three places around the start:

| Most people, most cars | People in the ring | Cars that stand | Longest stop |
| --- | --- | --- | --- |
| 200, 10 | 132 to 146 | 1 to 3 % | 9 s |
| 400, 20 | 263 to 291 | 7 to 18 % | 27 s |
| 600, 30 | 395 to 436 | 16 to 24 % | 33 s |

So high quality has 400 people and 20 cars since 0.32.31. Low quality keeps 100 and 10: no phone was
measured. Since 0.33.7 a part watches the time of a picture and chooses larger numbers (CR-20.3,
[governor.ts](../src/npc/governor.ts)); the numbers of today are in [the next sections](#main-streets-full-of-life-req-026-req-091). The
triangles stay within their limits (start 558,219 of 611,393). To measure other numbers, add
`?profile&people=600&cars=30` to the address.

### People and cars apart, and the finished game against the first numbers (REQ-091)

Measured on 2026-12-28 with v0.35.0 on the same laptop and in the same way as the table above, two runs each, load about 1. Each value is the time of the processor per picture in ms, mean and 95th percentile. The last column is the most time that one picture took on the screen at the junction.

| Most people, most cars | Start, on foot | Drive at 50 km/h | Busy junction | Card, junction | Longest picture, junction |
| --- | --- | --- | --- | --- | --- |
| 200, 10 | 5.2, 7.7 | 4.8, 7.0 | 4.8, 7.0 | 10.3 | 100 |
| 200, 20 | 5.0, 7.4 | 4.8, 7.0 | 4.9, 7.1 | 10.4 | 83 |
| 200, 30 | 5.1, 7.8 | 4.8, 7.2 | 4.8, 7.1 | 10.5 | 63 |
| 400, 10 | 5.3, 8.0 | 5.1, 7.7 | 5.0, 7.4 | 10.7 | 83 |
| 400, 20 | 5.4, 8.1 | 5.0, 7.3 | 5.2, 7.7 | 10.4 | 65 |
| 600, 30 | 5.3, 8.0 | 5.2, 7.9 | 5.4, 8.3 | 10.4 | 83 |

- **Cars alone** make no difference that these runs can show: with 200 people, 10 and 30 cars differ by less than 0.1 ms in the mean.
- **People** cost more: 400 instead of 200 take 0.1 to 0.3 ms more.
- **All six** hold 60 pictures per second: the median interval is 16.67 ms, and 95 % are below 17 ms.
- **Against the first numbers** (version 0.32.30 with 200 people and 10 cars: 4.9, 4.6 and 4.7 ms): the finished game with its normal 400 people and 20 cars takes 5.1, 5.0 and 5.0 ms (three runs, [table](#v0350-against-v0340-and-v0330)). That is 0.2 to 0.4 ms more, for twice the people and cars and all that came since.
- **Open:** in each run at the junction, one or two pictures take 60 to 100 ms, also with the smallest crowd. In most runs the graphics card is busy with one of them for 66 to 79 ms; the processor never took longer than 19 ms for a picture. The cause is not known; the number of people and cars does not change it.
- **Phone:** the owner played the game on their phone on 2026-12-28 and found that it runs well. No numbers were taken.

### Main streets full of life (REQ-026, REQ-091)

The owner found Wasserburger Landstraße almost empty. Measured on 2026-12-29 in the simulation on the shipped map, 5 minutes with 3 seeds for each place ([rules](tech.md#b23-npc-reactions-small-state-machines-req-028-2026-12-16)). Each cell reads before → after. "Start of the game" is the first level of high quality: 400 people and 20 cars before, 500 and 40 after. "Last level" is 600 and 30 before, 750 and 60 after.

| Place, start of the game | Cars within 100 m | Cars within 300 m | Cars in view | People within 100 m | People within 300 m |
| --- | --- | --- | --- | --- | --- |
| Wasserburger Landstraße, standing | 10.5 → 15.1 | 20.0 → 34.5 | 2.2 → 8.2 | 82 → 97 | 231 → 288 |
| The same, end to end at 50 km/h | 4.9 → 8.0 | 18.3 → 27.8 | 0.5 → 9.7 | 37 → 42 | 215 → 237 |
| The same, end to end at 120 km/h | 3.5 → 8.4 | 15.0 → 29.0 | 0.5 → 12.0 | 24 → 25 | 146 → 151 |
| Start point | 11.8 → 12.5 | 19.9 → 20.8 | 4.7 → 3.6 | 187 → 227 | 358 → 447 |
| Side street | 8.5 → 14.0 | 19.9 → 31.4 | 2.9 → 9.2 | 86 → 101 | 232 → 290 |
| Markgrafenschule | 6.3 → 6.2 | 19.2 → 19.6 | 9.3 → 9.4 | 137 → 171 | 275 → 343 |

| Place, last level | Cars within 100 m | Cars within 300 m | Cars in view | People within 100 m | People within 300 m |
| --- | --- | --- | --- | --- | --- |
| Wasserburger Landstraße, standing | 16.1 → 16.8 | 29.9 → 38.9 | 3.6 → 9.3 | 117 → 141 | 346 → 432 |
| The same, end to end at 50 km/h | 5.5 → 8.6 | 20.7 → 29.3 | 0.6 → 10.1 | 45 → 47 | 251 → 263 |
| The same, end to end at 120 km/h | 3.6 → 8.5 | 15.2 → 30.1 | 0.4 → 12.3 | 25 → 25 | 156 → 158 |
| Start point | 18.6 → 12.8 | 29.6 → 20.8 | 5.3 → 4.0 | 274 → 310 | 537 → 671 |
| Side street | 11.3 → 16.5 | 29.6 → 44.1 | 4.5 → 11.1 | 118 → 147 | 348 → 435 |
| Markgrafenschule | 7.5 → 7.1 | 25.1 → 19.6 | 8.6 → 8.7 | 200 → 239 | 409 → 501 |

- **In view** counts up to 250 m before and up to 350 m after, because cars are now drawn that far.
- **On the main street** are 73 % of the cars around a player who stands there, 24 % before. At five places along the street, with a look in both directions, 6.4 of its cars are in view within 150 m, 1.5 before. Nobody is within 100 m ahead in 10 % of the time, 35 % before: a red light still makes gaps.
- **Quiet places** have no room for more cars ([A-342](requirements.md#assumptions-to-confirm)). The start point holds 21 cars on every level, and the Markgrafenschule 20. On the last level this is less than the 30 and 25 of before.

**Cost of a step.** The builds took turns, 5 rounds of 30 s in Node. The values are the lowest and the middle median of a step in ms.

| Place | 600 people, 30 cars before | 750 people, 60 cars at most after | Cars after | Ratio |
| --- | --- | --- | --- | --- |
| Wasserburger Landstraße | 0.61, 0.68 | 0.75, 0.78 | 45 | 1.24, 1.13 |
| Start point | 0.88, 0.95 | 0.92, 0.94 | 21 | 1.04, 0.98 |
| Busy junction | 0.78, 0.85 | 0.88, 0.91 | 48 | 1.13, 1.07 |

The goal was at most 1.3. It holds with the cars that the streets have room for (45 on Wasserburger Landstraße); 60 cars at once came at no measured place. The search for free places takes most of the added time: 0.16 → 0.48 ms per check on Wasserburger Landstraße, four checks in a second. One car cost 13 µs without people and 27 µs with 600 people, most of it to look for what is in its way. So a far car decides in every third step only.

**Cost of the picture** in the scene benchmark, mean of a scene, last level: the draw calls stay within 4 (junction 88, start 162 → 161, drive at 120 km/h 148 → 152), and the triangles change by −0.1 to +2.6 % (start 624,074 → 623,534, junction 488,880 → 501,463, drive at 120 km/h 582,323 → 594,143). The machine was too busy for times of a picture; they are not measured on the graphics card.

**Long stops.** The longest stop of a car in 20 minutes, 4 seeds for each place:

| Place | Start of the game | Last level |
| --- | --- | --- |
| Start point | 93 s → 92 s | 273 s → 322 s |
| Wasserburger Landstraße at (144, −293) | 262 s → 97 s | 566 s → 89 s |
| The same street at (600, −60) | 62 s → 505 s | 68 s → 341 s |

At (499, −143) one to three cars waited for minutes in a gap between the two directions. While their light was green, the street behind the junction was full: the cars of the main street took every free place there in each cycle. People are not the reason: with nobody on foot a car waited there for up to 515 s in 10 minutes. Now [whoever has waited longer than 45 s gets the next place](tech.md#b23-npc-reactions-small-state-machines-req-028-2026-12-16). Measured again with the lights of the game, last level, 10 minutes, seeds 1 to 6:

| Place | Longest stop before, s | Longest stop after, s |
| --- | --- | --- |
| (620, −76) | 152, 398, 304, 85, 279, 487 | 71, 72, 74, 68, 64, 79 |
| (600, −60) | 71, 353, 89, 160, 72, 40 | 82, 73, 66, 66, 65, 87 |
| (300, −212) | 111, 74, 130, 187, 163, 97 | 77, 77, 81, 68, 86, 90 |

These runs also had a rule that new cars keep 4 m from people. The game has [another one](#cars-that-turn-round-at-the-edge-and-cars-on-top-of-people-req-026-req-091). No car entered a junction at red. The step costs the same: 0.93 → 0.85 ms at (620, −76) and 0.85 → 0.83 ms at the start point (median of 6 runs).

Two points stay open:

- **Start point.** People cross one after another where there is no light, near (−20, −130) and (−40, −120). The place in the queue changes nothing there: with 76 seeds the median of the longest stop is 114 s, and it is above 200 s in 6 runs.
- **The link at (156, −304).** It has one place, and two streets take turns for it, about one car in each cycle. With people on foot the longest stop near (144, −293) is 70 to 111 s, but with nobody on foot the second car of a queue stood for 182 s (255 s without the rule).

More cars stand at any moment at the start of the game: 37 % instead of 24 % at the start point, 42 % instead of 26 % on Wasserburger Landstraße. Two cars were never in one place on the main street.

### Cars that turn round at the edge, and cars on top of people (REQ-026, REQ-091)

Measured on 2026-12-29 in the simulation on the shipped map, with the lights of the game, the last level (750 people, 60 cars at most) and 10 minutes for each run.

**Ends of streets.** Six lanes of the map end without a next one. Four are main streets that the edge of the map cuts between their two directions, one meets a one-way street, and one has no other side. Cars vanished at all six. Now the [traffic turns round](tech.md#b23-npc-reactions-small-state-machines-req-028-2026-12-16) at five of them. The player stood about 60 m from the end and looked at it. "Vanished" counts the cars that went away in view, seeds 1 to 6. The queue is the most cars that stood at once within 160 m, and the stop is the longest one there; both count the lights nearby, too.

| End | Vanished before | Vanished after | Queue before → after | Longest stop before → after |
| --- | --- | --- | --- | --- |
| (−1050, −705) | 115, 121, 131, 113, 133, 122 | 0 in each run | 4 → 4 | 12 s → 11 s |
| (999, 32) | 117, 121, 120, 114, 115, 118 | 0 in each run | 4 → 3 | 28 s → 18 s |
| (−2809, −1200) | 99, 98, 99, 97, 99, 99 | 0 in each run | 10 → 12 | 28 s → 27 s |
| (−749, −661) | 93, 97, 107, 101, 115, 113 | 0 in each run | 4 → 8 | 19 s → 25 s |
| (−2102, −1443), one-way street | 48, 50, 48, 50, 45, 49 | 0 in each run | 12 → 16 | 23 s → 31 s |
| (−624, −782), no other side | 3, 4, 3, 4, 6, 3 | 1, 0, 0, 0, 1, 2 | 9 → 12 | 30 s → 32 s |

At (−2102, −1443) the cars that wait on the one-way street stop 5 m farther back than the map says. Without that, turning cars drove through the first of them in all six runs, up to 1.7 m deep. With it, two pairs of cars overlap by more than 0.1 m in 12 runs of 10 minutes, by 0.31 m and 0.11 m (seeds 1 to 6, with and without people on foot). On the graph of the map, without turns, it was 67 pairs, up to 1.3 m. Hits by driving cars there went from 8 to 3.

At (−2809, −1200) a light stands right behind the turn. In 0.39.21 only 1 m of lane was left before it, so a car could not stand there and drove on at red. Now this lane starts on the turn and is 14 m long. Version 0.39.23 against that, and shorter lanes for comparison, seeds 1 to 6, 10 minutes each:

| Lane behind the turn | Passed at red, per run | Cars that turned, per run | Longest queue | Longest stop, s |
| --- | --- | --- | --- | --- |
| 1 m, as in 0.39.23 | 32 to 36 | 51 to 53 | 10 to 13 | 24 to 35 |
| 8 m, room for one car | 0 | 29 | 17 to 19 | 25 to 33 |
| 12 m, room for one car | 0 | 29 to 34 | 17 to 20 | 26 to 33 |
| 14 m, room for two cars, **in the game** | 0 | 53 to 56 | 10 to 12 | 21 to 27 |

"Passed at red" counts each car within 80 m of the end that leaves a lane while the light of that lane is red. In 0.39.23 that was 23 to 25 cars behind the turn, and 9 to 11 on the way to it that had driven in at green and crossed the second line of the junction too late. At the other four turns no car passed at red, before or after (seeds 1 to 3).

**Cars on top of people.** Out of view, 360 pairs of a new car and somebody below it came in 76 runs at the start point. Now a new car comes 3 or 6 m before or behind them on its lane, and there were none. Seeds 1 to 76, except the rule of 4 m:

| Rule | On top of people | Median of the longest stop, s | Runs above 150 s | Runs above 200 s | Hits by driving cars per run | Cars within 100 m |
| --- | --- | --- | --- | --- | --- | --- |
| None, as before | 360 | 114 | 12 of 76 | 6 of 76 | 0.74 | 13.7 |
| Another place on the lane, **in the game** | 0 | 113.5 | 19 of 76 | 8 of 76 | 0.61 | 13.7 |
| Another place anywhere | 0 | 115.5 | 21 of 76 | 10 of 76 | 0.58 | 13.8 |
| 4 m to everybody | 0 | 127.5 | 10 of 38 | 4 of 38 | 0.37 | 13.7 |

**Dogs** (REQ-087). A new car also keeps off dogs, and nobody gets a dog that would start in a car or in another thing. At the start point one dog stood in a new car in 6 runs of 5 minutes (574 new cars). Now there is none (583 new cars).

The median moves by chance: without a rule it is 108 s for seeds 1 to 38 and 115.5 s for seeds 39 to 76. So the 114 s and 129 s that once spoke against the rule of 4 m differ hardly more than chance. The rule in the game does not change the median (permutation test, p = 1.0).

**Open: very long stops.** More runs have a stop above 150 s with the rule: 19 of 76, 12 of 76 without. That can be chance (p = 0.2). But the other rule goes the same way, and both together have 40 of 152 (p = 0.09). So a small cost is possible, and 76 runs cannot rule it out. All stops above 150 s are at the crossings beside the start point, less than 60 m from the player, where no car appears.

**Both together** at the four places, seeds 1 to 6. No car entered a junction at red. This counts by the light at which a car got its way into the junction. Cars that got it at green, or where no light was on, still cross a second line inside the junction when that one is red: 385 times before and 317 times after.

| Place | Longest stop before, s | Longest stop after, s | Hits | Cars within 100 m | Cars within 300 m |
| --- | --- | --- | --- | --- | --- |
| (620, −76) | 63, 76, 77, 112, 76, 76 | 96, 88, 59, 107, 118, 72 | 0 → 1 | 15.8 → 17.5 | 41.1 → 41.1 |
| (600, −60) | 71, 67, 89, 71, 72, 84 | 46, 101, 77, 82, 83, 85 | 0 → 1 | 17.0 → 17.9 | 39.2 → 39.8 |
| (300, −212) | 115, 116, 88, 115, 57, 130 | 111, 78, 89, 116, 90, 56 | 0 → 0 | 8.4 → 8.6 | 33.0 → 33.0 |
| Start point | 124, 88, 114, 127, 97, 88 | 78, 98, 82, 119, 121, 285 | 4 → 5 | 13.5 → 13.7 | 21.0 → 21.0 |

With 24 seeds at (620, −76), the median of the longest stop is 80.5 s before and 86 s after, and the longest is 112 s and 118 s. It is above 90 s in 9 runs before and in 5 after.

The step costs the same: 2.33 → 2.29 ms at (620, −76), 2.17 → 2.23 ms at the start point and 0.73 → 0.65 ms at (940, 18), the median of 4 runs that took turns, on a busy machine.

### Blocked streets and cars everywhere (REQ-026, REQ-028)

Measured on 2026-12-31 in the simulation on the shipped map, with the lights of the game. "Before" is the game without the [rules for blocked streets](tech.md#blocked-streets-req-028), with the same map, cars and bicycles.

**Blocked streets.** 9 places (three main streets, three side streets, three junctions) with one wreck, a pile of three, the parked car of the player across the lane, a car that broke down, and a pile that the player sees from the other side. 86 runs of 4 minutes, seeds 1 and 2. A "long stop" is a car that stands for more than 45 s because of the thing.

| | Before | After |
| --- | --- | --- |
| Runs with a long stop | 76 of 86 | 14 of 86 |
| Cars with a long stop, all runs | 1,067 | 38 |
| Longest stop of a run, median | 229 s | 10 s |
| Longest stop of all | 240 s | 233 s |
| Longest queue on one lane after 2 minutes, median | 11 cars | 2 cars |
| Runs with more than 5 cars in that queue | 65 | 19 |
| Cars that got past the thing | 107 | 1,145 |
| Cars on their way round that touch a wreck, a wall or a car by more than 5 cm | 0 | 0 |
| Cars that vanished in view | 0 | 0 |

By place, the median of the longest stop: main streets 232 → 8 s, side streets 213 → 4 s, junctions 226 → 35 s. No side street has a long stop any more.

With 500 people, 10 runs, measured before the last changes of the rules: 9 → 2 runs with a long stop, median 232 → 23 s. In one of the 10 runs the rear of a car that crept past swung 6 cm over somebody who waited behind it, in one sample.

**What still stands.**

- 12 of the 14 runs are at junctions. In four of them, all at the junction near (499, −143), it is one car, which stands for 93 to 233 s. The others drive past.
- The parked car across the lane near (157, −304) still held 17 cars, for up to 154 s (one of two seeds).
- 10 of the 19 long queues are at the junction near (499, −143), where cars also queue at red.
- Cars on their own lanes that overlap at a junction, an older fault, went from 846 to 2,020 samples, as more than ten times as many cars drive there. Without a thing on the street it is 513 before and after.

**Random streets.** 900 runs on a straight test street with wrecks and fences at random places, all types of vehicles: no car in a fence or in a wreck. In one run two cars overlap, because they start that way. Where fences close the street, 52 of 300 runs still have a standing car at the end, mostly a long vehicle. Without fences it is 5 of 600.

**Between two wrecks.** 240 streets with two wrecks that lie 8 to 14 m apart. A car that found its way closed asked for the same way again and again. Now it drops a way that did not move it, takes the next one, and backs up farther before it turns round. Streets with a car that still stands after 100 s: 92 → 9. Nothing touches by more than 5 cm. Thrown cars on the shipped map, 168 runs of 120 s: 5 → 1 of them stand for 60 s or more.

**The longest step.** The search for a way round asked the walls up to 6,112 times in one step. Now it stops after about 60 questions, and one car looks in each step. The runs at three places with side streets and junctions, seed 1, 193,845 steps, on a busy machine:

| | Before this limit | After |
| --- | --- | --- |
| Steps longer than 8 ms | 767 | 4 |
| Longest step | 69.1 ms | 14.7 ms |
| Most questions to the walls in a step | 6,112 | 216 |
| 99.9 % of the steps are shorter than | 26.1 ms | 3.6 ms |
| Median step | 0.06 ms | 0.07 ms |

Two of the 4 long steps ask the walls nothing. A test counts the questions, not the time. This table is from the first version of the limit. Since then a car that rolls keeps the answers for half a metre, and the car passed over longest looks first. While a car rolls up, that asks the walls about a fifth of the questions.

**A jam without a wreck.** Near (157, −304) a car that turns left needs up to nine nodes of the junction at once. It waited without limit for the cars that came towards it, and their row never ended. The queue reached back to (230, −330). Now a car that has waited for 45 s goes next. 12 seeds, 10 minutes each, nobody looks: longest stop 442 → 155 s, mean of the longest stops 195 → 110 s. What is left is a main street with more cars than its lights let through: they wait for two or three greens.

**The police at a queue.** 60 queues on the shipped map: the police catch the player at 59. The chase starts again from elsewhere at 6 of them, 9 times in all. The mean time is 17.4 s, the longest is 71.6 s.

**Cars everywhere.** Measured before the last changes of the rules. Drives of the player on main streets, side streets and far from the start, at 50 and 120 km/h, with and without a jam behind them, and the race for two. Moving cars within 300 m, every 5 s, seeds 1 and 2:

| | Before | After |
| --- | --- | --- |
| High quality, main streets: mean, and share within a factor of 2 of it | 25.6, 99.0 % | 25.8, 99.5 % |
| High quality, side streets | 23.7, 98.8 % | 25.7, 99.7 % |
| Low quality, main streets | 13.0, 99.5 % | 12.4, 99.0 % |
| Low quality, side streets | 14.4, 99.5 % | 13.9, 99.9 % |
| Fewest moving cars within 300 m, side streets, high quality | 1 | 9 |
| Longest time without a moving car within 150 m, high and low quality | 5 s, 2 s | 1 s, 7 s |
| New cars that came more than 200 m away, high quality | 2,676 | 9,908 |
| Nobody ahead in view within 150 m, far from the start at 120 km/h | 43 % | 26 % |

**Cost.** Also measured before the last changes. Processor instructions of the whole simulation without its start, on the same seeds, because clock times differ too much on a busy machine:

| Scene | Moving cars, before → after | Instructions |
| --- | --- | --- |
| Main street, nothing blocked, 3 seeds | 21.1 → 20.4 | × 1.11 |
| Junction, nothing blocked, 3 seeds | 27.9 → 27.8 | × 1.09 |
| Side street, nothing blocked | 19.7 → 19.6 | × 1.04 |
| Side street with a wreck | 19.3 → 19.7 | × 1.17 |
| Junction with a wreck | 28.1 → 27.8 | × 1.05 |
| Main street with a wreck | 13.5 → 20.7 | × 1.19, for half as many more moving cars |

### The player on foot before a waiting car (REQ-026)

Measured on 2026-12-29. A car that has stood for more than 3 s before the player on foot no longer keeps its place [in the queue of the street behind](tech.md#b23-npc-reactions-small-state-machines-req-028-2026-12-16).

- **Small junction.** Two streets take turns for a link with one place, 300 s, and the player stands before the car of the side street. The main street gets 25 cars through instead of 19, and its front car stands for 17 s at most instead of 44 s.
- **Shipped map, nobody on foot.** Nothing changes: 24 seeds at (620, −76) and 24 at the start point, last level, 10 minutes, without the turns at the cut ends, have the same cars, stops and hits before and after. The median of the longest stop is 86 s and 106 s, the longest is 95 s and 285 s.
- **Shipped map, the player at the end of a street.** 8 seeds each, the same settings. The table shows the other street of the junction. No gain can be seen in 10 minutes, and single runs go both ways: at (161, −301) one longest stop fell from 72 to 11 s and another grew from 73 to 130 s. At (164, −311) the player blocks both streets, so that place shows nothing.
- **Cost.** The median step takes 2.07 → 1.99 ms, 1.77 → 1.65 ms and 2.39 → 2.41 ms at the three places, in runs that took turns on a busy machine.

| The player stands at | Cars from the other street, all 8 runs | Median of its longest stop, s | Longest, s |
| --- | --- | --- | --- |
| (161, −301) | 47 → 45 | 72.5 → 91 | 158 → 158 |
| (497, −139) | 347 → 346 | 26.5 → 28.5 | 37 → 35 |

### Cars and people at crossings (REQ-091)

Cars pass people beside the lane slowly, use gaps at crossings and ask for their turn ([rules](tech.md#b23-npc-reactions-small-state-machines-req-028-2026-12-16)). A grid finds the people near a lane. Measured on 2026-12-27: 3 places with 3 seeds each, 60 s, with traffic lights. "1x" is 200 people. The step is the median of 5 runs on a busy machine: old code / with the grid / with the grid and the rules.

| People, cars | Cars that stand | Mean speed, km/h | Step of the traffic, ms |
| --- | --- | --- | --- |
| 1x, 10 | 8.9 → 5.4 % | 16.4 → 19.4 | 0.47 / 0.32 / 0.27 |
| 1x, 20 | 16.3 → 12.5 % | 14.9 → 16.7 | not measured |
| 1x, 30 | 22.7 → 21.5 % | 13.4 → 14.2 | not measured |
| 2x, 10 | 18.1 → 8.2 % | 13.2 → 17.0 | not measured |
| 2x, 20 (the game on high at that time) | 21.8 → 12.5 % | 12.6 → 15.4 | 0.82 / 0.57 / 0.74 |
| 2x, 30 | 27.8 → 22.1 % | 11.0 → 12.9 | not measured |
| 3x, 10 | 21.7 → 9.8 % | 11.9 → 15.0 | not measured |
| 3x, 20 | 24.3 → 15.4 % | 11.2 → 13.7 | not measured |
| 3x, 30 | 25.4 → 20.1 % | 10.8 → 12.7 | 1.78 / 0.94 / 1.35 |

With 30 cars and nobody in the way, 20.0 % still stand. A car stood for people for 28 s at most (48 s before), and people waited for 8.0 s at most.

### People hit by water and paint (REQ-096)

One step of the simulation in ms, median (lowest), on a busy machine on 2026-12-27:

| People | Before | Nobody has a mark | Everybody has paint |
| ---: | ---: | ---: | ---: |
| 200 | 0.425 (0.219) | 0.253 (0.219) | 0.419 (0.229) |
| 584 | 1.032 (0.693) | 0.843 (0.672) | 1.301 (0.725) |

The marks add no draw call. Compare the lowest values: the medians are noisy.

### Animals of the woods (REQ-092)

Measured on 2026-12-27 in Node on the shipped map, with the most animals awake (24 fawns and 2 wolves), 6 visits of 3,300 steps each. The table shows the worst visit.

| Load of the machine | Median | 95 % | 99 % | Steps over 0.3 ms | Longest |
| --- | ---: | ---: | ---: | ---: | ---: |
| 21 to 23, two runs | 0.08 ms | 0.12 ms | 0.20 ms | 0.1 to 0.7 % | 6.1 ms |
| about 31, one run | 0.11 ms | 0.17 ms | 0.66 ms | 0.7 to 1.5 % | 10.1 ms |

The limit of 0.3 ms holds for 95 of 100 steps, not for each one. In the first two runs 195 of 486 slow steps met a pause of the garbage collector. The way through the woods is not part of the [typical scenes](#typical-scenes-req-073) yet.

### Cold load with the Markgrafenschule area (REQ-049)

[REQ-001](requirements.md#requirements) asks for the 3D scene within 15 s.
[REQ-049](requirements.md#requirements) grew the world files from 27.7 MB to 45.1 MB.

Measured on 2026-12-21 with the cold-load steps of `npm run bench`: a fresh browser context,
960 × 540, low quality, traffic on, a local server and SwiftShader, from navigation start to
the `world-ready` mark. The laptop was busy with other work: load average 33 to 37 on 20
threads. The runs alternate between the build before REQ-049 (`72dedaa`, 0.14.24) and the
REQ-049 build.

| Build | Runs in order (s) | Median (s) |
| --- | ---: | ---: |
| `72dedaa`, one circle | 23.0, 25.9, 30.9, 15.6 | 24.5 |
| REQ-049, two circles | 24.6, 29.7, 31.7, 17.2 | 27.1 |

- In each pair the REQ-049 build loaded 0.8 s to 3.8 s later (3 % to 15 %).
- Both medians are above 15 s because the machine was busy. On the idle laptop, main (0.14.17)
  loaded in 6.9 s ([results above](#results-on-2026-12-21)).
- `npm run bench` failed on the busy machine after 4.8 min: one of the four scene views
  waited more than 120 s for 12 frames.

On 2026-12-22 the whole `npm run bench` passed on the idle laptop (load average 1.8 at the start) with
two circles, version 0.16.7. Each value is the median of three runs:

| Measurement | main (0.14.17), one circle | 0.16.7, two circles |
| --- | ---: | ---: |
| Cold load (s) | 6.88 | 9.49 |
| Start view: draw calls | 155 | 177 |
| Start view: triangles | 1,464,867 | 1,392,320 |
| Heap (MiB) | 90.9 | 148.7 |
| World bytes | 27,660,994 | 45,050,330 |

The cold load stays below 15 s with a local server. It does not on a 50 Mbit/s line. Measured on
2026-12-22 with v0.17.0 on the laptop's Intel Iris Xe graphics (ANGLE on OpenGL ES), headless
Chromium, 1280 × 720, default quality, a line of 50 Mbit/s and 20 ms simulated by the browser, other
work running (load average 10 to 11 on 20 threads):

| Line | Runs in order (s) | Median (s) |
| --- | ---: | ---: |
| 50 Mbit/s | 17.2, 15.6, 17.8 | 17.2 |
| local server, no limit | 12.1 | 12.1 |

About 36 MB arrive before the scene is ready. The goal of 15 s (REQ-001) is missed by about 2 s on
this busy laptop. Since then the first load is 7.8 MB [smaller](#smaller-world-files-req-073). Still to
do: repeat it on an idle machine, then load the far area after the start.

### Third circle (REQ-069)

[REQ-069](requirements.md#requirements) adds 1 km around the Feldbergschule. The world has 4,957 more
houses (40 %) and 5,075 more trees. Measured on 2026-12-24 against the build before (0.23.1).

**Bytes.** Three files are packed now ([D-028](decisions.md#decisions)).

| Part | Before | After |
| --- | ---: | ---: |
| Houses (`buildings.glb`) | 21,284,344 | 18,930,317 (packed) |
| Terrain | 4,894,404 | 3,624,523 (packed) |
| Road surfaces | 2,290,540 | 2,151,071 (packed) |
| Far photo (`ground.webp`) | 3,258,696 | 3,556,846 |
| Near photo tiles, loaded around the player | 10,833,160 (48) | 13,887,650 (59) |
| Outlines for collisions | 807,278 | 1,105,656 |
| Traffic and walking graph | 628,820 | 976,573 |
| Street life | 276,322 | 451,109 |
| Land classes | 233,136 | 357,835 |
| House colours, doors and shapes | 245,332 | 337,352 |
| Street signs, shops, manifest | 119,917 | 185,753 |
| Trees and the ground they stand on | 182,189 | 217,714 |
| Sports ground, loaded within 750 m | – | 96,748 |
| **All world files** | **45,054,138** | **45,879,147** (+1.8 %) |
| **Arrives before the scene is ready** | **36,565,623** | **33,683,430** (−7.9 %) |

**Load time.** The first try took 2 s to 3 s longer. So the game now does less at the start:

- It builds the finest ground mesh of a patch only near the player.
- It sorts the houses for the shadows and for the [far level](tech.md#b36-level-of-detail-of-the-buildings-req-001-d-025)
  with plain numbers.
- It joins the house parts without a copy.

Time to the `world-ready` mark: fresh browser, 960 × 540, low quality, SwiftShader. The runs alternate between
the two builds. The laptop was busy with other work (load average 20 to 27 on 20 threads), so
compare only the two rows of a line. The first line was measured before the last of the three steps.

| Line | Build | Runs in order (s) | Median (s) | CPU time of the main thread, median (s) |
| --- | --- | --- | ---: | ---: |
| local server | before | 20.9, 16.9, 23.4, 21.7, 20.5, 23.7 | 21.3 | 9.3 |
| local server | after | 19.3, 21.8, 20.7, 23.7, 20.7, 23.1 | 21.3 | 9.1 |
| 50 Mbit/s | before | 41.1, 31.9, 22.1, 40.9, 50.3, 22.3 | 36.4 | 11.9 |
| 50 Mbit/s | after | 40.4, 37.0, 18.7, 44.8, 34.4, 22.1 | 35.7 | 10.1 |

A longer series at 50 Mbit/s ran before the last step, 11 runs for each build: median 25.6 s before (21.2 to 31.6) and
27.8 s after (21.2 to 48.2). So the build before that step was still slower.

The time on an idle machine and on a real graphics card is not measured.

**Start view.** The budget gate counts 176 draw calls (before 175) and 1,462,850 triangles (before 1,390,280, limit 1,529,308).
Without the 2,200 m limit for the houses and with ground in the empty corners, the junction view of
[roads.spec.ts](../tests/e2e/scenes/roads.spec.ts) needed 233 draw calls; now it needs 219, as before.

**While moving.** Leaving out far houses costs time when the set changes. Measured in Node.js over 1,400 m on three
routes, on the busy laptop:

| Step | How often | Median | Longest | Index data to upload |
| --- | --- | ---: | ---: | ---: |
| Small parts of a cell change | about every 6 m | 0.7 ms | 14.5 ms | 2.4 to 3.0 MB |
| Set of drawn houses changes | about every 280 m | 9 to 16 ms | 20.7 ms | 10.3 to 11.0 MB |

The time of the upload on a real graphics card is not measured.

**Traffic.** 309 runs of six minutes each with 10 cars, in Node.js: 174 around 58 places of the new area and 135 in
the older ones. No jam stays. The longest stop is 63.5 s in the new area, at (−1389, −724), and 37.8 s in the old one.
Before the two new rules in [traffic.ts](../src/npc/traffic.ts), cars locked up at two street ends at the edge of the
circle, at (−1650, −1478) and (−2825, −1179). [A test](../tests/unit/npc/fullLinks.test.ts) drives there.

### The road worker without Three.js (REQ-001)

The road worker prepares the road surface around the player beside the main thread. Until 0.21.7 it
carried a second copy of the Three.js core only for plain arrays, normals and a bounding sphere.
Now [mesh.ts](../src/roads/mesh.ts) computes them itself. [A test](../tests/unit/roads/mesh.test.ts)
compares every value with that of Three.js; they are equal. Do not import Three.js classes into a
file that the worker loads.

| File in `dist/assets` | Before | After |
|---|---:|---:|
| `roadViewWorker` | 157,984 bytes | 10,496 bytes |

### Smaller world files (REQ-073)

[REQ-073](requirements.md#requirements) · [D-034](decisions.md#d-034-smaller-and-checked-world-files) ·
[How the files are packed](tech.md#b34-playable-area-and-raster-bounds-req-049-and-req-069)

Measured on 2026-12-25 against the world of v0.28.0, built from the same raw data.

| File | Before | After |
| --- | ---: | ---: |
| `buildings.glb.gz` | 18,929,124 | 13,726,103 |
| `terrain.bin.gz` | 3,624,170 | 1,941,702 |
| `roads.bin.gz` | 2,151,810 | 1,496,659 |
| `collision.bin`, now `collision.bin.gz` | 1,105,590 | 884,590 |
| `manifest.json`, now with sizes and hashes | 6,369 | 16,530 |
| All other files of the first load | 5,970,256 | 5,970,256 |
| **First load without the near photo tiles** | **31,787,319** | **24,035,840** (−24 %) |
| `building-shape.json.gz`, read by nobody | 106,597 | not shipped |
| **All world files** | **45,874,218** | **38,016,142** (−17 %) |

The [performance budget](#check-a-performance-budget) follows: its world bytes went from 45,050,330 to
38,020,238 (all files of the shipped folder), so that the files cannot grow by 30 % without a word.

At 50 Mbit/s the 7,751,479 bytes less save 1.2 s (calculated). The time until the scene is ready is not measured: the laptop
was too busy (load average 60 to 145 on 20 threads). Measure it with `npm run bench` on an idle machine.

**Time to unpack.** The computer was busy, so this is the time that the processor worked, not the time that passed.
Node.js, the same engine as Chromium, four runs each, without the warm-up of a second call:

| Step | Before | After |
| --- | ---: | ---: |
| Unzip the terrain, beside the page | 82 to 88 ms | 52 to 64 ms |
| Undo the differences of the terrain, once while the game loads | – | 47 to 48 ms |
| Unzip the roads, beside the page | 38 to 42 ms | 28 to 30 ms |
| Read the roads, while the game loads | 30 to 35 ms | 44 to 50 ms |
| Read the sports ground, while the game runs | 3 to 8 ms | 3 to 9 ms |

- The terrain and the roads cost about 65 ms more on the page and about 40 ms less beside it. Their 2,337,619 bytes less
  save 370 ms at 50 Mbit/s and 190 ms at 100 Mbit/s (calculated).
- Only the sports ground is read while the game runs. In Chromium on the busy laptop it took 61 to 100 ms, before 35 to 87 ms;
  that is time that passed, with other programs in between.
- **The hash is not checked.** `crypto.subtle.digest` in Chromium took 35 to 64 ms for the houses, 7 to 22 ms for the terrain and
  8 to 16 ms for the far photo, and the page stood still for all of it.

**The houses are the same.** Every drawn house of both files was compared in Node.js. Places differ by at most 2 mm and wall
coordinates by at most 8 mm. 14 of 142,833 walls get one more window, because their width lies on the limit. 74 door steps stood
up to 26 cm beside their wall in v0.28.0; now they touch it, because the direction of a wall comes from all its triangles.

### The limit of the start code after v0.32.0 (REQ-073)

The owner lets the limit follow the features ([D-040](decisions.md#decisions)): the measured value and 10 %. Measured on 2026-12-27 on
0.32.22 with `codeBytes` in [metrics.ts](../tests/perf/metrics.ts): 1,475,952 bytes. So the limit goes from 1,462,099 to 1,623,547 bytes.
The new bytes are mostly the texts by key, the notes and gauges, the parts that `main.ts` was split into, and the drivers who get out.
The other limits stay.

### Room in the start code (REQ-073)

The code of the start may have 1,620,772 bytes ([limit](#check-a-performance-budget)). The list below is from the time of the limit before, 1,462,099 bytes: v0.29.0 had 1,457,686. Each candidate
below was left out of a build of its own, and the bytes that went are its weight. Measured on 2026-12-26 with the counter of the
budget check, `codeBytes` in [metrics.ts](../tests/perf/metrics.ts).

| Candidate | Bytes in the start | Decision |
| --- | ---: | --- |
| The glTF loader of three.js | 56,039 | replaced by [our own reader](tech.md#b46-work-only-for-what-changes-req-073) of the one file |
| The tank and the buggy | 34,023 | load later ([below](#more-room-in-the-start-code-after-v04021-req-073)) |
| The menus: Help, About, Options, What's new, Vehicles, Paint, Sources | 20,842 | load later ([dialogs.ts](../src/ui/dialogs.ts)) |
| Minimap, big map and route | 18,828 | the big map and the route load later ([below](#more-room-in-the-start-code-after-v04021-req-073)); the minimap stays, it shows in the first picture |
| The arrest scene | 13,586 | open: its figures are in the scene from the start, so that no shader stops the game |
| The big map alone | 8,259 | loads later |
| The texts of What's new alone | 8,240 | load later with the menus |
| The airplane and the parachute | 7,767 | open |
| The picnic | 6,439 | its model loads beside the world ([below](#room-in-the-start-code-after-v0420-req-073)) |
| The pogo stick | 1,339 | too small |

| Build | Start code (bytes) | Won |
| --- | ---: | ---: |
| v0.29.0 | 1,457,686 | |
| Own reader of the houses | 1,402,531 | 55,155 |
| Menus load later as well | 1,388,986 | 68,700 |
| With the [shorter standstills](#shorter-standstills-at-the-start-req-073-and-req-001) | 1,392,103 | 65,583 |

The numbers of this table are without the wounds of the trees, which came to the game at the same time. With them, and with the key
checks of the dialogs in [a file of their own](../src/ui/overlayKeys.ts), so that no dialog is left in the start, version 0.29.6 has
1,388,122 bytes. The part with the menus has 21,725 bytes. 73,977 bytes were free then. The pressed cars came later; the size of each release is in its [comparison](#before-v0300-compared-with-v0290).

### More room in the start code after v0.40.21 (REQ-073)

The start code of 0.40.21 with the split-screen parts was 18,464 bytes over the [limit](#check-a-performance-budget). Now it is 31,391 bytes below. The
limit stays. Measured on 2026-12-30 with `codeBytes` in [metrics.ts](../tests/perf/metrics.ts) after each step:

| Step | Start code (bytes) | Won |
| --- | ---: | ---: |
| Before | 1,639,236 | |
| The shader of the menu vehicles in the traffic comes with [their forms](../src/car/streetModels.ts) | 1,633,851 | 5,385 |
| The [big map and the route](../src/ui/maps.ts) load when the menus are made | 1,613,134 | 20,717 |
| The [profiling run](../src/perf/profileHooks.ts) loads only with `?profile` | 1,611,219 | 1,915 |
| The code of the [buggy and the tank](../src/car/lateVehicles.ts) loads beside the start | 1,589,381 | 21,838 |

- **A choice does not wait.** A player can ask for the map, the buggy or the tank with the first keys. So these files (22 kB and 24 kB) load beside
  the start, and the start does not wait for them. In idle time after the start they would come too late: a [browser test](../tests/e2e/vehicles.spec.ts)
  that chooses the tank right after the first picture failed with that. The vehicle of the last visit stands there from the first picture.
- **When a file does not come.** The old vehicle stays, and the menu says that the new one is on its way, or that it did not load. The next choice
  loads it again.
- **What keeps it so.** [A test](../tests/unit/moduleBorders.test.ts) follows the imports from `main.ts` and fails when one of these files
  comes back into the start. Load it with `import()` then.

### Room in the start code after v0.42.0 (REQ-073)

The start code was 1,175 bytes over the [limit](#check-a-performance-budget). Now it is 13,332 bytes below. The limit stays. Measured on
2026-12-31 with `codeBytes` in [metrics.ts](../tests/perf/metrics.ts) after each step:

| Step | Start code (bytes) | Won |
| --- | ---: | ---: |
| Before | 1,621,947 | |
| The [search for a free place and the drive of a called car](../src/game/places.ts) load beside the start | 1,613,406 | 8,541 |
| The [model of the picnic](../src/picnic/load.ts) loads beside the world | 1,607,440 | 5,966 |

- **The browser still loads these files at each start.** They are only no longer in the part that must be there first. The search has 8 kB, its
  ponds and tracks 2 kB, and the picnic 7 kB.
- **A call or a choice does not get lost.** [lateParking.ts](../src/game/lateParking.ts) asks for the search at the start. A call before it is there
  waits for it and then looks at everything again: the police, the distance, another choice. A vehicle with room where it stands does not wait. The slow
  part, the lanes and the streets in order, is still made while the world loads: 8 to 22 ms in Node.
- **No shader comes late.** The start waits for the picnic together with the world, as for the contact shade. So its model is in the scene before the
  shaders are built, in the same place as before.
- **When a file does not come.** The call says that a file did not load, and the vehicle menu keeps the old vehicle and says the same. The next try
  loads the file again. Without its model the picnic has no blanket and no tea. A [browser test](../tests/e2e/crash_free.spec.ts) takes both files away.
- **Not moved:** the airplane and the parachute. They were not needed for the goal.
- **What keeps it so.** [The same test](../tests/unit/moduleBorders.test.ts) as above.

### Room in the start code before v0.43.0 (REQ-073)

The start code was 96 bytes over the [limit](#check-a-performance-budget). Now it is 18,696 bytes below. The limit stays. Measured on
2026-12-31 with `codeBytes` in [metrics.ts](../tests/perf/metrics.ts):

| Step | Start code (bytes) | Won |
| --- | ---: | ---: |
| Before | 1,620,868 | |
| The [driving of the police cars](../src/police/lateSquad.ts) loads beside the world | 1,602,076 | 18,792 |

- **How the part was found.** A build with a source map, counted for each source file. The largest files of the game that only a chase needs were
  [drive.ts](../src/police/drive.ts) with 13,027 bytes and [detour.ts](../src/police/detour.ts) with 3,201. The new file has 19,521 bytes.
- **What stays in the start.** The rules of the chase, the arrest, and the [body and the slots](../src/police/slots.ts) of a police car: they are
  needed without a chase too, for example for the parked car of a speed check.
- **The browser still loads the file at each start.** The start waits for it together with the world, as for the picnic. So the cars, their random
  numbers and the trial chase at the start are the same as before.
- **No shader comes late.** The file draws nothing. The model of the police car and the figures of the arrest are in the scene from the start.
- **When the file does not come.** The guard hears of it, and the game starts. A chase asks for the file at its start and every 10 s after that. The
  police cars come as soon as it is there, and the parked car of a speed check stays where it is until then. The cars are then made in one
  step of the game (15 to 25 ms in Node on the real lanes), once. A [browser test](../tests/e2e/crash_free.spec.ts) takes the file away.
- **Not moved:** the hooks of the browser tests ([debug.ts](../src/game/debug.ts), 6,420 bytes), and the airplane and the parachute. They were not
  needed for the goal. The touch controls stay: a phone needs them in the first picture.
- **What keeps it so.** [The same test](../tests/unit/moduleBorders.test.ts) as above.

### Shorter standstills at the start (REQ-073 and REQ-001)

The page did much of the start in a few long tasks. While a task runs, the page does not answer. A profile of v0.29.0 on
2026-12-26 (SwiftShader, high quality, load average about 40) showed the causes:

| Task of v0.29.0 | Time (ms) | Now |
| --- | ---: | --- |
| Build the world, mostly the houses | 7,200 | part by part, in turns of about 30 ms |
| First picture: wait for the shaders | 3,223 | the page waits without stopping, then uses one shader per step |
| First picture: turn the reflections of the cars into light | 2,153 | its shaders are ready before |
| First picture: send textures to the graphics card | 1,131 | in turns, each when the card has room |
| Read the colour of the horizon, eight times | 339 | read once, when the card has it |
| Copy the pictures of the walls | 321 | one finish at a time, when the card has room |

Cutting the houses into triangles is still needed. A cut of our own was not faster than that of three.js: 242 to 616 ms
against 323 to 581 ms in six rounds.

**Pairs.** Both versions loaded at the same time, each from its own build and port. Headless Chromium, 1280 × 720, SwiftShader,
traffic on, local server, 2026-12-26, load average 30 to 35 on 20 threads. Seconds from the start of the load; "stop" is the longest
single task, "busy" the sum of all tasks of 50 ms and more.

| Quality, pair | Ready before | Ready after | Stop before | Stop after | Busy before | Busy after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| high 1 | 35.2 | 34.0 | 5.5 | 1.1 | 14.8 | 11.6 |
| high 2 | 59.1 | 53.3 | 7.7 | 1.8 | 21.9 | 20.2 |
| high 3 | 51.7 | 49.0 | 8.3 | 1.7 | 23.6 | 19.3 |
| high 4 | 35.6 | 34.6 | 6.0 | 1.1 | 15.2 | 11.9 |
| low 1 | 27.5 | 26.9 | 5.3 | 0.9 | 13.4 | 9.6 |
| low 2 | 29.1 | 28.0 | 6.0 | 1.0 | 14.9 | 10.7 |
| low 3 | 26.2 | 26.4 | 5.4 | 0.9 | 13.9 | 10.4 |

- The longest stop is a fifth of the one before. The whole start is only 3 % to 10 % shorter on high, and on low between 4 %
  shorter and 1 % longer. Most of what is left is the drawing of the first two pictures without a graphics card.
- **Not measured: a real graphics card.** There the start took 32 to 46 s under heavy load, with tasks of up to 14 s.
- The bar of the loading screen stands for up to 6 s while SwiftShader draws the first pictures. It does not make the
  start longer: 48.8 and 36.8 s without it, 47.2 and 37.1 s with it.
- Asking for the shaders of the world before the people are placed was tried and left out: 1.7 and 2.7 s shorter, then 0.3 s longer.
- The pictures are the same. In all 13 scenes with a reference picture no pixel differs between the two versions.

### House repairs while the game loads (REQ-033 and REQ-001)

[REQ-033](requirements.md#requirements) · [A-60](requirements.md#assumptions-to-confirm) ·
[What they repair](tech.md#b43-world-audit-what-stands-wrong-req-033-and-req-059)

The game repairs the houses on the main thread before the first picture. This adds to a load that
already misses its goal on a 50 Mbit/s line
([17.2 s against 15 s](#cold-load-with-the-markgrafenschule-area-req-049)).

Measured on 2026-12-23 in Node.js on the shipped model with a scratch script (not committed). The
machine was busy: load average 24 to 36 on 20 threads. "Before" is `e80845a`. "After" has the faster
passes, and also the whole sides of the steps and the roof colours of the shafts. All builds took
turns in one process.

| Preparation of the houses, 30 rounds | Median (ms) | Fastest (ms) | More than without repairs (ms) |
| --- | ---: | ---: | ---: |
| Without repairs (`6b1c9a7`) | 2,996 | 1,322 | |
| Before | 3,669 | 2,015 | 956 |
| After | 3,585 | 1,834 | 714 |

The last column is the median of the differences within each round. It is not the difference of
the medians.

| Pass, median of 10 rounds in another run | Before (ms) | After (ms) |
| --- | ---: | ---: |
| Read the outlines (`readFootprints`) | 114 | 29 |
| Take out hidden buildings (`withoutBuildings`) | 93 | 15 |
| Pull the plinths down (`sinkPlinth`) | 72 | 53 |
| Find and plain the shafts (`shaftHosts`, `isolateShafts`) | 44 | 14 |
| Find hidden buildings (`nestedBuildings`), now with every wall | 12 | 28 |
| Colour the roofs of the shafts (`matchShaftRoofs`), new | – | 36 |
| Sum | 335 | 175 |

- The faster passes give the same result. On the shipped model all outlines, styles, vertex
  positions and indices were equal to those of the old passes, bit for bit.
- The whole sides of the steps add 19,540 triangles to the 357,247 of the plinths and steps, two for
  each of the 9,770 steps. They are small parts, so they are drawn only within 600 m.
- The cold load in a browser was not measured again. Measure it on an idle machine.

### Turning minimap and route (REQ-062 and REQ-063)

[REQ-062, REQ-063](requirements.md#requirements) · [Minimap](tech.md#b37-minimap-req-054-and-req-062) ·
[Big map and route](tech.md#b44-big-map-and-route-req-063)

Measured on 2026-12-23 in headless Chromium with a scratch page (not committed). It calls the
minimap 900 times with the real streets, a route of 80 points and a player who moves and turns all
the time. One pixel is read back after each call, so the drawing counts. The machine was very busy:
load average 69 to 77 on 20 threads. All variants took turns, five runs each. The fastest run shows
the cost best, the median the noise.

| Minimap, mean time per frame | Fastest (ms) | Median (ms) |
| --- | ---: | ---: |
| 1 pixel per CSS pixel, before | 0.58 | 0.91 |
| the same, north up | 0.51 | 1.32 |
| the same, turning | 1.29 | 1.67 |
| 2 pixels per CSS pixel, before | 1.17 | 1.58 |
| the same, north up | 0.90 | 1.78 |
| the same, turning | 3.19 | 4.96 |

- With north up the map costs the same as before.
- The turning map costs about 0.7 ms more per frame, and 2 ms more on a dense screen. It draws in
  every frame in which the player moves or turns, and not at all while they stand still.
- Turning the tiles one by one, the first version, took 3.24 ms and 5.09 ms in the fastest run.
- 95 % of the turning frames took less than 6.6 ms, and 11.4 ms on a dense screen; before, 5.6 ms and
  6.9 ms. Much of that is the load of the machine.
- The first picture takes about 100 ms (median), before 28 to 34 ms, because the sheet has up to 36
  tiles. Later the sheet is put together again about every 200 m, with at most a row or a column of
  new tiles.
- Drawing the turned sheet without smoothing took about half the time in a smaller test, but the
  streets then have jagged edges. It is not used.

The route was measured in Node.js on the shipped streets, at a load average of 53:

| Route | By car | On foot |
| --- | ---: | ---: |
| Build the net, once, in steps (ms) | 91 | 290 |
| Look up a way, median (ms) | 0.13 | 0.28 |
| Look up a way, 99 % are faster (ms) | 2.3 | 6.2 |
| Search from a new goal, frames of 2 ms at most | 11 | 14 |

- All of 1,200 random pairs of places had a way, by car and on foot.
- The game has 22 kB more JavaScript, uncompressed. That is within the 10 % of the budget below.
- The frame time on a graphics card and on a phone was not measured.

### Check a performance budget

1. Run `./localPipeline.sh`. The full local run and the first browser shard on GitHub check the
   budget with SwiftShader. The browser check reads the same start-frame counters as the smoke
   test, at 1280 × 720 with traffic disabled and low quality fixed.
2. Read the actual and allowed values if the check fails. The check fails for growth strictly
   above 10 % in draw calls, triangles, JavaScript bytes of the start or world bytes. It also fails
   for a JavaScript part that loads later and has more than 200,000 bytes.
3. The code of the start has a second, smaller limit: `START_JS_LIMIT` in
   [metrics.ts](../tests/perf/metrics.ts), 1,620,772 bytes. That is the size of v0.40.0 (1,593,228 bytes),
   the garage of the tank (REQ-105, 3,189 bytes), the menu vehicles in the traffic (REQ-103,
   16,665 bytes), the own keys (REQ-106, 4,618 bytes) and 3 KB for all tasks of the race together (REQ-104). Load a new part
   with `import()` before you raise it. If a part of another requirement needs the room, raise the
   number by the bytes of that part and write the reason here.
4. If the owner accepts the cost, run `npm run bench -- --update-baseline`. Check the
   [baseline diff](../tests/perf/baseline.json). Add the old values, new values and reason here.
   Run the pipeline again and check that the budget passes.

The first baseline records 153 draw calls, 1,462,827 triangles, 1,196,432 JavaScript bytes and
27,660,994 world bytes on main at `a4fd098`. The Markgrafenschule area (REQ-049) raised it to
175 draw calls, 2,048,346 triangles, 1,200,841 JavaScript bytes and 45,050,330 world bytes. The
owner accepted this on 2026-12-21 (option C: "get it implemented first, then we refine"). The
[far building level](#far-building-level-req-001) lowered the triangles to 1,390,280 and
kept the 175 draw calls, with 1,204,672 JavaScript bytes. For the parachute and the call of the car
(REQ-071) the JavaScript baseline rose from 1,204,672 to 1,329,181 bytes, so the limit rose from
1,325,139 to 1,462,099 bytes. The owner accepted this on 2026-12-24
([D-029](decisions.md#decisions)). On 2026-12-26 the baseline of the
start view fell from 175 to 154 draw calls and from 1,390,280 to 511,092 triangles: it follows the
[squares in view](#squares-for-far-trees-and-fences-req-073), most of them from v0.28.0. The two
sizes stay. The fixed frame limits in the browser
tests use the measured values plus 10 %. This gate uses the built game's start frame. The
history's start pose uses traffic and a fixed warmup, so its counts answer a different question.

### Reproduce a release row

Export the tag with `git archive` into an empty scratch directory. Run `npm ci` and
`npm run build` inside the export. From the current checkout, run the following with the export
path, the full tag commit ID and a fresh results directory.

```sh
BENCH_APP=/path/to/export BENCH_COMMIT=full-commit-id BENCH_OUT=/path/to/results \
  npx playwright test -c tests/perf/bench.config.ts bench.spec.ts
```

For v0.10.0, first build the unchanged export with `npm run build -- --outDir original-dist`.
Apply the [v0.10.0 profiler patch](perf/v0.10.0-profile.patch) to the export with `patch -p1`
and create the export's `src/perf` directory. Copy the profiler there under the same name.
[frameProfile.ts](../src/perf/frameProfile.ts)
Then build its instrumented `dist` and set `BENCH_ASSETS` to the absolute path to the
export's `original-dist/assets`. The v0.10.0 timing samples include the backported probes.
Every row uses the world files and pinned game dependencies from its own revision.

The [history JSON](perf/history.json) contains the three raw runs and the per-metric medians.
To redraw the figure, use the Matplotlib version the pipeline installs alongside the
development requirements. [requirements-pipeline.txt](../requirements-pipeline.txt)

```sh
.venv/bin/python tools/bench_history.py docs/perf/history.json docs/img/perf-history.png
```
