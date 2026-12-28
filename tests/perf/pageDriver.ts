// SPDX-License-Identifier: GPL-3.0-or-later
// The parts of the scene benchmark that run in the page (REQ-073). Playwright sends each function
// as text, so a function uses only its own names.
import type { LayerWindow } from "./layerCount.ts";
import type { LayerSums } from "./layerTable.ts";
import type { DrivePose } from "./route.ts";
import type { FrameRow } from "./sceneStats.ts";
import type { Action, BenchScene } from "./scenes.ts";

interface Meter {
  /** False: the page does all its work, but the graphics card gets no draw call. */
  drawing: boolean;
  uploads: number;
  uploadBytes: number;
  uploadMs: number;
  longTasks: { start: number; ms: number }[];
}
type MeterWindow = Window & { benchMeter: Meter };

/** Counts and times what goes to the graphics card. Runs before the scripts of the page. */
export function installMeter() {
  const meter: Meter = { drawing: true, uploads: 0, uploadBytes: 0, uploadMs: 0, longTasks: [] };
  Object.assign(window, { benchMeter: meter });
  new PerformanceObserver((list) => {
    for (const { startTime, duration } of list.getEntries()) {
      meter.longTasks.push({ start: startTime, ms: duration });
    }
  }).observe({ type: "longtask" });

  const gl = WebGL2RenderingContext.prototype as unknown as Record<
    string,
    (...args: unknown[]) => unknown
  >;
  const wrap = (name: string, around: (run: () => unknown, args: unknown[]) => unknown) => {
    const original = gl[name] as (...args: unknown[]) => unknown;
    gl[name] = function (this: unknown, ...args: unknown[]) {
      return around(() => original.apply(this, args), args);
    };
  };
  /** Bytes of a buffer or an image; `length` is the count of values of a partial upload. */
  const sizeOf = (source: unknown, length: unknown) => {
    if (typeof source === "number") return source;
    if (ArrayBuffer.isView(source)) {
      const { BYTES_PER_ELEMENT: bytes } = source as Uint8Array;
      return typeof length === "number" && length > 0 ? length * bytes : source.byteLength;
    }
    const { width = 0, height = 0 } = (source ?? {}) as { width?: number; height?: number };
    return width * height * 4;
  };
  const uploads: Record<string, (args: unknown[]) => number> = {
    bufferData: (args) => sizeOf(args[1], args[4]),
    bufferSubData: (args) => sizeOf(args[2], args[4]),
  };
  for (const name of ["texImage2D", "texSubImage2D", "texImage3D", "texSubImage3D"]) {
    uploads[name] = (args) =>
      sizeOf(
        args.findLast((arg) => typeof arg === "object"),
        0,
      );
  }
  for (const [name, bytes] of Object.entries(uploads)) {
    wrap(name, (run, args) => {
      const start = performance.now();
      const result = run();
      meter.uploadMs += performance.now() - start;
      meter.uploads += 1;
      meter.uploadBytes += bytes(args);
      return result;
    });
  }
  for (const name of [
    "drawArrays",
    "drawElements",
    "drawArraysInstanced",
    "drawElementsInstanced",
    "drawRangeElements",
  ]) {
    wrap(name, (run) => (meter.drawing ? run() : undefined));
  }
  // The calls that draw many ranges at once belong to an extension.
  wrap("getExtension", (run, [name]) => {
    const extension = run() as Record<string, (...args: unknown[]) => unknown> | null;
    if (name !== "WEBGL_multi_draw" || !extension || Object.hasOwn(extension, "metered")) {
      return extension;
    }
    for (const call of ["multiDrawArraysWEBGL", "multiDrawElementsWEBGL"]) {
      const draw = extension[call] as (...args: unknown[]) => unknown;
      extension[call] = (...args) => (meter.drawing ? draw.apply(extension, args) : undefined);
    }
    return Object.assign(extension, { metered: true });
  });
  // Without draw calls the last frame is always finished.
  wrap("getSyncParameter", (run) => (meter.drawing ? run() : WebGL2RenderingContext.SIGNALED));
}

export interface PlayOptions {
  readonly scene: BenchScene;
  readonly poses: readonly DrivePose[];
  readonly warmup: number;
  /** True: the real clock and real draw calls. False: one step of 1/60 s per frame, none drawn. */
  readonly gpu: boolean;
  /** True: also counts the work of each layer (layerCount.ts). The times are then too long. */
  readonly layers?: boolean;
}

export interface Played {
  readonly rows: FrameRow[];
  readonly longTasks: number[];
  readonly renderer: string;
  readonly quality: string | undefined;
  readonly isolated: boolean;
  readonly layers: LayerSums | undefined;
  /** Milliseconds of the graphics card for each measured frame; empty when it cannot tell. */
  readonly cardMs: number[];
  /** Animation callbacks in which the game drew nothing, as the last frame was not finished. */
  readonly skipped: number;
  /** The end of the scene, to see that two runs did the same. */
  readonly end: Record<string, unknown>;
}

/** Plays a scene and records each frame. */
export async function playScene({
  scene,
  poses,
  warmup,
  gpu,
  layers = false,
}: PlayOptions): Promise<Played> {
  const game = window.__game;
  const profile = game?.profile;
  const { benchMeter: meter } = window as unknown as MeterWindow;
  if (!game || !profile) throw new Error("The page has no profiling hooks.");
  const { __teleport: put } = window as unknown as {
    __teleport: (who: string, x: number, z: number, heading: number, speed?: number) => void;
  };
  const key = (type: string, code: string) =>
    window.dispatchEvent(new KeyboardEvent(`key${type}`, { code, cancelable: true }));

  function act(action: Action) {
    if (action.do === "put") {
      put(action.who, action.x, action.z, action.heading, action.speed);
    } else if (action.do === "click") {
      document.querySelector<HTMLElement>(action.selector)?.click();
    } else if (action.do === "fourHits") {
      const { x, z, heading } = game?.car ?? { x: 0, z: 0, heading: 0 };
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      for (const id of [90_001, 90_002, 90_003, 90_004]) {
        const point = [x + 2 * sin, z + 2 * cos];
        const detail = { kind: "car", id, point, normal: [-sin, -cos], impactSpeed: 1.6 };
        window.dispatchEvent(new CustomEvent("traffic-crash", { detail }));
      }
    } else if (action.do === "ramPolice") {
      const police = game?.police;
      const slot = police?.slots?.indexOf("car") ?? -1;
      if (slot >= 0) police?.ram?.(slot);
    } else {
      if (action.do !== "up") key("down", action.code);
      if (action.do !== "down") key("up", action.code);
    }
  }

  await profile.settle();
  // The map is on for a player with a mouse, but off with ?profile.
  if (!window.__minimap?.shown) key("down", "KeyN");
  key("up", "KeyN");
  scene.setup.forEach(act);
  meter.drawing = gpu;

  const heapSize = () =>
    (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize;
  const { benchLayers } = window as unknown as LayerWindow;
  const counter = layers ? benchLayers : undefined;
  /** The pixels are counted at the start of the second, fourth and sixth sixth of the scene. */
  const samples = [1, 3, 5].map((sixth) => Math.round((scene.frames * sixth) / 6));

  // The time that the graphics card works on a frame, without any waiting.
  const card = document.querySelector("canvas")?.getContext("webgl2") as WebGL2RenderingContext;
  const timer = gpu
    ? (card.getExtension("EXT_disjoint_timer_query_webgl2") as {
        TIME_ELAPSED_EXT: number;
        GPU_DISJOINT_EXT: number;
      } | null)
    : null;
  const waiting: WebGLQuery[] = [];
  const cardMs: number[] = [];
  let skipped = 0;
  const readTimer = () => {
    if (!timer) return;
    const [query] = waiting;
    if (!query || !card.getQueryParameter(query, card.QUERY_RESULT_AVAILABLE)) return;
    waiting.shift();
    // After a change of its clock the card cannot tell the time of the frame.
    if (!card.getParameter(timer.GPU_DISJOINT_EXT)) {
      cardMs.push(Number(card.getQueryParameter(query, card.QUERY_RESULT)) / 1e6);
    }
    card.deleteQuery(query);
    readTimer();
  };

  const events = [...scene.events];
  const rows: FrameRow[] = [];
  const first = game.ticks + warmup;
  // A little more than 1/60 s, so that rounding never leaves a frame without its step.
  const step = (1000 / 60) * (1 + 1e-9);
  let clock = gpu ? performance.now() : 0;
  const frame = profile.frames(clock);
  let started = Infinity;
  let mostPolice = 0;
  await new Promise<void>((done, fail) => {
    let last = performance.now();
    let ms = 0;
    const next = (now: number) => {
      const at = game.ticks - first;
      const pose = poses[Math.max(0, at)];
      try {
        if (at >= 0) started = Math.min(started, performance.now());
        mostPolice = Math.max(mostPolice, game.police?.cars.length ?? 0);
        const { frames } = game.drawn;
        const start = performance.now();
        while (events[0] && events[0].at <= at) act(events.shift() as Action);
        if (pose) profile.place(pose);
        clock = gpu ? now : clock + step;
        counter?.watch();
        const query = timer && at >= 0 ? card.createQuery() : null;
        if (timer && query) card.beginQuery(timer.TIME_ELAPSED_EXT, query);
        frame(clock);
        if (timer && query) {
          card.endQuery(timer.TIME_ELAPSED_EXT);
          if (game.drawn.frames === frames) card.deleteQuery(query);
          else waiting.push(query);
        }
        const end = performance.now();
        ms += end - start;
        // While the graphics card is busy the game draws nothing; that work counts for the next frame.
        if (game.drawn.frames !== frames) {
          const { calls, triangles } = game.render;
          const row = {
            frame: at,
            ms,
            interval: start - last,
            parts: profile.row(),
            calls,
            triangles,
            programs: game.shaderPrograms,
            textures: profile.memory.textures,
            heap: heapSize(),
            uploads: meter.uploads,
            uploadBytes: meter.uploadBytes,
            uploadMs: meter.uploadMs,
          };
          Object.assign(meter, { uploads: 0, uploadBytes: 0, uploadMs: 0 });
          if (at >= 0) rows.push(row);
          last = start;
          ms = 0;
          const sample = at >= (samples[0] ?? Infinity);
          if (sample) samples.shift();
          counter?.done(at >= 0, sample);
        } else if (at >= 0) skipped += 1;
        readTimer();
        if (at >= scene.frames - 1) done();
        else requestAnimationFrame(next);
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
    };
    requestAnimationFrame(next);
  });
  const gl = document.querySelector("canvas")?.getContext("webgl2");
  const debug = gl?.getExtension("WEBGL_debug_renderer_info");
  const { car, player, plane, npc, police, broken } = game;
  return {
    rows,
    longTasks: meter.longTasks.filter(({ start }) => start >= started).map(({ ms }) => ms),
    renderer: String(debug && gl?.getParameter(debug.UNMASKED_RENDERER_WEBGL)),
    quality: (window as unknown as { __look?: { quality: string } }).__look?.quality,
    isolated: crossOriginIsolated,
    ...{ layers: counter?.sums, cardMs, skipped },
    end: {
      ...{ mode: game.mode, player, vehicle: car.vehicle, police: police?.phase },
      mostPolice,
      car: [car.x, car.z, car.speed * 3.6],
      plane: plane && [plane.x, plane.y - plane.groundY, plane.z],
      npc: npc && [npc.cars, npc.pedestrians, npc.wrecks],
      broken: broken.things.length,
    },
  };
}
