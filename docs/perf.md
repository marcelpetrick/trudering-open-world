# M11 performance profile

[REQ-001](requirements.md#requirements) · [Decision D-021](decisions.md#d-021-cull-terrain-tiles-and-tighten-road-contact-queries)

## Run the profile

1. Run `npm ci` and `npx playwright install chromium` from the repository root.
2. From the repository root, run `PW_PORT=48771 PERF_OUT=/path/to/results npm run perf`.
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
PW_PORT=48771 PERF_APP="$perf_baseline" PERF_OUT="$perf_baseline/results" npm run perf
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
