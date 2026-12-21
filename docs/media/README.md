# Teaser clips

Two 10-second teaser videos of the game at release v0.5.0, made for LinkedIn on
2026-12-15. Each clip shows the same story: the whole slice from high above,
the camera swooping down to the walker on Turnerstraße with the blue street
sign in view, the walker going to the red car, getting in with F and driving
off. The clips have no sound.

| File | Format | Edit |
|---|---|---|
| [trudering-teaser-v0.5.0-4x5.mp4](trudering-teaser-v0.5.0-4x5.mp4) | 1080 × 1350 (4:5), for the LinkedIn feed | One continuous camera move into the game cameras. |
| [trudering-teaser-v0.5.0-9x16.mp4](trudering-teaser-v0.5.0-9x16.mp4) | 1080 × 1920 (9:16), full-screen mobile | Hard cuts: a turning top view, the street sign, the walker at the car, the chase camera and a low roadside camera for the drive-off. |

Both are H.264 (High profile, `yuv420p`, BT.709), 30 frames per second,
300 frames, with `+faststart` for quick start on phones. The poster frames
[trudering-teaser-v0.5.0-4x5-poster.png](trudering-teaser-v0.5.0-4x5-poster.png) and
[trudering-teaser-v0.5.0-9x16-poster.png](trudering-teaser-v0.5.0-9x16-poster.png) are the
last frame of each clip, with the project URL.

The clips show map data. The data credit is drawn into every frame:
Bayerische Vermessungsverwaltung (CC BY 4.0, modified) and
© OpenStreetMap contributors (ODbL). Keep it when you crop or re-edit a clip.

The file names carry the game version the clips were recorded from (here v0.5.0). A new run writes new files named after the current `VERSION`.

## How the clips are made

[tools/capture_clip.ts](../../tools/capture_clip.ts) renders each frame on its
own. It does not record the screen, so every run gives the same pictures.

1. It builds the scene-test build of the game (`vite build --mode scene-test`)
   and serves it on a local port.
2. It opens the game in headless Chromium with software WebGL, at the clip
   size and a device scale factor of 1. The HUD is hidden.
3. For each frame it runs two 60 Hz game ticks with the key presses of the
   script and draws one frame from the camera of the shot.
4. It sends each frame as PNG to ffmpeg, which encodes the MP4.

The timeline (keys, camera shots, fog, text fades) is in
[tools/clipTimeline.ts](../../tools/clipTimeline.ts). Its unit test is
[tests/unit/clipTimeline.test.ts](../../tests/unit/clipTimeline.test.ts).

## Make the clips again

You need Node.js 24.2 or later and ffmpeg with `libx264` on the `PATH`.

1. Install the dependencies: `npm ci`.
2. Install the browser: `npx playwright install chromium`.
3. Run `npm run clip`. It takes a few minutes.
4. The run is complete when the last line reads `clip: done`. Four new files named
   after the current `VERSION` are then in this folder.

To render one clip only, run `npm run clip -- --only a` (4:5) or
`npm run clip -- --only b` (9:16). To check the shots quickly, run
`npm run clip -- --every 10`. It saves every 10th frame as PNG to
`docs/media/preview/` (not tracked by git) and makes no video.

## Check a clip

Run `ffprobe -v error -show_streams docs/media/trudering-teaser-v0.5.0-4x5.mp4`. The
check passes when it lists exactly one stream, `codec_name=h264`, the
expected `width` and `height`, `r_frame_rate=30/1` and `nb_frames=300`.
