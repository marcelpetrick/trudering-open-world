// SPDX-License-Identifier: GPL-3.0-or-later
// Renders the two teaser clips frame by frame from the scene-test build and encodes them.
// Usage: npm run clip [-- --only a|b] [-- --every N]
//   --only a|b  render one version only.
//   --every N   preview: save every Nth frame as PNG to docs/media/preview/, no video.
// Needs ffmpeg with libx264 on the PATH. Done when it prints "clip: done".
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { argv, env, exit } from "node:process";
import { parseArgs } from "node:util";
import { chromium, type Page } from "@playwright/test";
import { preview } from "vite";
import {
  FPS,
  FRAMES,
  TICKS_PER_FRAME,
  cameraAt,
  farPlane,
  fogDensity,
  keyEvents,
  overlay,
  type ClipVersion,
  type Ground,
  type Pose,
} from "./clipTimeline.ts";

const OUT_DIR = "node_modules/.cache/clip-dist";
const URL_TEXT = "marcelpetrick.github.io/trudering-open-world";
const VERSIONS = {
  a: { width: 1080, height: 1350, file: "trudering-teaser-4x5" },
  b: { width: 1080, height: 1920, file: "trudering-teaser-9x16" },
} as const;
/** The walker starts 2.6 m behind the driver door (car frame, m) and walks 2 s to it. */
const WALK_START = { side: 1.55, along: -2.6 };
/** Foot of the Reiherweg / Turnerstraße sign post next to the spawn (signs.json). */
const SIGN = { x: -81.256, z: -94.671 };
const POSTER_FRAME = FRAMES - 1;

const { values } = parseArgs({
  args: argv.slice(2),
  options: { only: { type: "string" }, every: { type: "string", default: "0" } },
});
const every = Number(values.every);
const versions = (values.only ? [values.only] : ["a", "b"]) as ClipVersion[];
if (!versions.every((v) => v in VERSIONS) || !Number.isInteger(every) || every < 0) {
  console.error("Usage: npm run clip [-- --only a|b] [-- --every N]");
  exit(2);
}
const version = readFileSync("VERSION", "utf8").trim();
const manifest = JSON.parse(
  readFileSync("web/public/world/turnerschule/manifest.json", "utf8"),
) as { spawn: Record<"player" | "car", [number, number, number, number]> };

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${command} failed with status ${result.status}`);
}

/** HUD hidden; the title, closing card and data credit as plain HTML over the canvas. */
const OVERLAY_CSS = `
  .hud, #sources { visibility: hidden !important; }
  .clip { position: fixed; left: 0; right: 0; text-align: center; color: #fff;
    font-family: "Noto Sans", "Inter", system-ui, sans-serif;
    text-shadow: 0 2px 6px rgb(0 0 0 / 55%), 0 0 24px rgb(0 0 0 / 35%); }
  .clip h1 { font-size: 78px; font-weight: 700; margin: 0; letter-spacing: 0.5px; }
  .clip p { font-size: 38px; font-weight: 500; margin: 14px 0 0; }
  .clip .url { font-size: 32px; }
  #clip-credit { font-size: 19px; opacity: 0.8; padding: 0 40px; }
`;

async function setUpPage(page: Page, clip: ClipVersion) {
  const { height } = VERSIONS[clip];
  // 9:16: keep text out of the top 12 % and the bottom 20 % that the feed covers.
  const titleTop = clip === "a" ? 0.1 : 0.16;
  const outroTop = clip === "a" ? 0.17 : 0.2;
  const creditTop = clip === "a" ? 0.955 : 0.765;
  await page.addStyleTag({ content: OVERLAY_CSS });
  await page.evaluate(
    ({ top, outro, credit, version, url }) => {
      const add = (id: string, y: number, html: string) => {
        const box = document.createElement("div");
        box.id = id;
        box.className = "clip";
        box.style.top = `${y}px`;
        box.innerHTML = html;
        document.body.append(box);
      };
      add("clip-title", top, `<h1>Trudering open world</h1><p>early preview · v${version}</p>`);
      add("clip-outro", outro, `<h1>Trudering open world</h1><p class="url">${url}</p>`);
      add(
        "clip-credit",
        credit,
        "Data: Bayerische Vermessungsverwaltung (CC BY 4.0, modified) · © OpenStreetMap contributors (ODbL)",
      );
    },
    {
      top: titleTop * height,
      outro: outroTop * height,
      credit: creditTop * height,
      version,
      url: URL_TEXT,
    },
  );
}

function ground(pose: ScenePose): Ground {
  return { x: pose.x, y: pose.y, z: pose.z, heading: pose.heading };
}

function poseOf(camera: SceneCamera): Pose {
  return { eye: camera.eye, target: camera.target };
}

async function renderClip(baseURL: string, clip: ClipVersion) {
  const { width, height } = VERSIONS[clip];
  // The file name carries the game version the clip was recorded from.
  const file = VERSIONS[clip].file.replace("trudering-teaser", `trudering-teaser-v${version}`);
  const browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
  });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${baseURL}?scene=1`);
  await page.waitForFunction(() => typeof window.__game?.runScene === "function", null, {
    timeout: 240_000,
  });
  await setUpPage(page, clip);

  const [cx, , cz, heading] = manifest.spawn.car;
  const { side, along } = WALK_START;
  const player = {
    x: cx + side * Math.cos(heading) + along * Math.sin(heading),
    z: cz - side * Math.sin(heading) + along * Math.cos(heading),
    heading,
  };
  const [first] = await page.evaluate(
    (spec) => {
      const runScene = window.__game?.runScene;
      if (!runScene) throw new Error("Missing scene-test hook.");
      return runScene(spec);
    },
    { mode: "walk", player, ticks: 1, inputs: [], hz: 60, seed: 1 } as SceneSpec,
  );
  if (!first) throw new Error("The scene returned no state.");
  let state = first;
  let walkCam = poseOf(state.camera);
  const carStart = ground(state.car);
  const sign = { ...SIGN, y: state.player.groundY };

  const encoder =
    every === 0
      ? spawn(
          "ffmpeg",
          [
            ...["-y", "-hide_banner", "-loglevel", "error"],
            ...["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-"],
            ...["-an", "-c:v", "libx264", "-preset", "slow", "-crf", "20"],
            ...["-pix_fmt", "yuv420p", "-profile:v", "high"],
            ...["-vf", "scale=out_color_matrix=bt709:out_range=tv"],
            ...["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"],
            ...["-movflags", "+faststart", `docs/media/${file}.mp4`],
          ],
          { stdio: ["pipe", "inherit", "inherit"] },
        )
      : undefined;
  const encoded = encoder
    ? new Promise<void>((done, fail) =>
        encoder.on("close", (code) =>
          code === 0 ? done() : fail(new Error(`ffmpeg exited with ${code}`)),
        ),
      )
    : Promise.resolve();
  const trace: object[] = [];
  const started = Date.now();
  for (let frame = 0; frame < FRAMES; frame++) {
    const t = frame / FPS;
    if (state.mode === "walk") walkCam = poseOf(state.camera);
    const shot = cameraAt(clip, t, {
      game: poseOf(state.camera),
      walkCam,
      player: ground(state.player),
      car: ground(state.car),
      carStart,
      sign,
    });
    const eye = shot?.eye ?? state.camera.eye;
    const lift = eye.y - state.player.groundY;
    const view = shot
      ? { camera: shot, fogDensity: fogDensity(lift), far: farPlane(lift) }
      : { fogDensity: fogDensity(lift) };
    const fade = overlay(t);
    const capture = every === 0 || frame % every === 0 || frame === POSTER_FRAME;
    if (capture) {
      await page.evaluate(
        async ({ view, fade }) => {
          const title = document.getElementById("clip-title");
          const outro = document.getElementById("clip-outro");
          const capture = window.__game?.capture;
          if (!title || !outro || !capture) throw new Error("Missing clip overlay or hook.");
          title.style.opacity = String(fade.title);
          outro.style.opacity = String(fade.outro);
          await capture.frame(view);
        },
        { view, fade },
      );
      const png = await page.screenshot({ type: "png" });
      if (frame === POSTER_FRAME) writeFileSync(`docs/media/${file}-poster.png`, png);
      if (encoder) {
        if (!encoder.stdin.write(png)) {
          await new Promise((drain) => encoder.stdin.once("drain", drain));
        }
      } else {
        // Numbered 0, 1, 2 … so ffmpeg can read them as one image sequence.
        const index = String(Math.ceil(frame / every)).padStart(3, "0");
        writeFileSync(`docs/media/preview/${file}-${index}.png`, png);
      }
    }
    trace.push({ frame, mode: state.mode, player: state.player, car: state.car, shot });
    for (const keys of keyEvents(frame)) {
      state = await page.evaluate((keys) => {
        const capture = window.__game?.capture;
        if (!capture) throw new Error("Missing capture hook.");
        return capture.tick(keys);
      }, keys);
      if (state.contacts.length > 0) {
        throw new Error(`Unexpected contact at tick ${state.tick}: ${JSON.stringify(state)}`);
      }
    }
    if (frame % 30 === 29) {
      console.log(`clip ${clip}: frame ${frame + 1}/${FRAMES}, ${(Date.now() - started) / 1000} s`);
    }
  }
  encoder?.stdin.end();
  await encoded;
  await browser.close();
  if (errors.length > 0) throw new Error(`Browser errors: ${errors.join("; ")}`);
  writeFileSync(`${env["CLIP_TRACE_DIR"] ?? OUT_DIR}/${file}-trace.json`, JSON.stringify(trace));
  return trace.length / TICKS_PER_FRAME;
}

mkdirSync(every === 0 ? "docs/media" : "docs/media/preview", { recursive: true });
run("npx", ["vite", "build", "--mode", "scene-test", "--outDir", OUT_DIR, "--emptyOutDir"]);
const server = await preview({
  mode: "scene-test",
  logLevel: "warn",
  build: { outDir: OUT_DIR },
  preview: { host: "127.0.0.1", port: Number(env["CLIP_PORT"] ?? 4790), strictPort: false },
});
const baseURL = server.resolvedUrls?.local[0];
try {
  if (!baseURL) throw new Error("The preview server has no local URL.");
  for (const clip of versions) await renderClip(baseURL, clip);
} finally {
  await server.close();
}
console.log("clip: done");
