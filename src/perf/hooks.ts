// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the tests and the benchmarks play the game with: the scenes of the scene-test build
 * (`runScene`, `capture`) and the profiling run (`?profile`). main.ts makes the hooks of the scenes
 * only in that build, so the game that ships has none of their code (tests/e2e/scenes/production.spec.ts).
 */
import {
  WebGLRenderTarget,
  type DirectionalLight,
  type FogExp2,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type Vector3,
  type WebGLRenderer,
} from "three";
import type { CarPose } from "../car/session";
import type { Frame } from "../game/frame";
import type { ModeState } from "../game/mode";
import type { Orbit } from "../game/orbitCamera";
import { STEP, type WalkerState } from "../game/walker";
import { WAYS } from "../input/keys";
import { STATIC_SHADOW_LAYER } from "../shadows";
import { update as updateTrees } from "../trees";
import type { FrameProfile } from "./frameProfile";
import { inventory, layerNames, measureVariants, type Variant } from "./layers";

type Hooks = NonNullable<Window["__game"]>;
type ProfileState = NonNullable<Hooks["profile"]>;

/** What both kinds of hooks do in the game. */
export interface Stage {
  readonly frame: Pick<Frame, "now" | "step" | "draw">;
  readonly gl: Pick<
    WebGL2RenderingContext,
    "NO_ERROR" | "RENDERER" | "finish" | "getError" | "getExtension" | "getParameter"
  >;
  readonly camera: PerspectiveCamera;
  /** Where the camera looks. */
  readonly lookAt: Vector3;
  /** The keys that are held down. */
  readonly keys: Set<string>;
  readonly carSpawn: CarPose;
  readonly walker: () => Pick<WalkerState, "x" | "y" | "z" | "heading" | "speed">;
  readonly setMode: (mode: ModeState) => void;
  readonly leavePogo: () => void;
  readonly placeWalker: (spot: { x: number; z: number }, heading: number) => void;
  readonly resetCar: (pose: CarPose, speed: number) => void;
  /** Turns the camera round the player. */
  readonly turn: (orbit: Partial<Orbit>) => void;
  /** Points the camera of the fly mode without a plane. */
  readonly placeCamera: (view: SceneCamera) => void;
  /** Loads the roads and the ground around the camera, so a picture is the same in each run. */
  readonly settle: () => Promise<void>;
  readonly ready: () => void;
}

/** The name of the graphics card, or what the browser says in place of it. */
function cardName(gl: Stage["gl"]): string {
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const name: unknown = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  return String(name);
}

/** What the player and the car ran into since the last tick of a scene. */
export function createContacts() {
  let contacts: SceneContact[] = [];
  const by =
    (actor: SceneContact["actor"]) => (obstacle: SceneObstacle, incomingSpeedMps: number) =>
      contacts.push({ actor, obstacle, incomingSpeedMps });
  return {
    player: by("player"),
    car: by("car"),
    get now(): readonly SceneContact[] {
      return contacts;
    },
    clear() {
      contacts = [];
    },
  };
}

export interface SceneOptions extends Stage {
  readonly contacts: Pick<ReturnType<typeof createContacts>, "now" | "clear">;
  readonly state: () => Pick<SceneState, "mode"> & {
    readonly car: CarPose & { readonly speed: number };
    readonly carY: number;
    /** The figure of the player as drawn. */
    readonly figure: SceneVector;
  };
  readonly heightAt: (x: number, z: number) => number;
  readonly spawn: SceneGroundStart;
  readonly fog: FogExp2;
  /** Loads what the game loads after its start, so that a scene has it from its first tick on. */
  readonly load: () => Promise<void>;
  readonly endPicnic: () => void;
  /** The scene waits for a vehicle that loads late. */
  readonly changeVehicle: (id: string) => unknown;
  readonly placeCar: (seconds: number) => void;
  readonly show: SceneCapture["show"];
  readonly second: SceneCapture["second"];
}

/** The hooks of the scene tests: a scene on a clock of its own, then one picture of it. */
export function createSceneHooks(game: SceneOptions) {
  const { frame, gl, camera, lookAt, keys, contacts, fog, heightAt } = game;
  // The clip capture can change the fog density and the far plane; these are the game's.
  const { density } = fog;
  const { far } = camera;
  const errors: number[] = [];
  const pressed = new Set<string>();
  let ran = false;
  let tick = 0;
  /** How far each picture is behind the last step (s). */
  let rest = 0;

  async function present() {
    await game.settle();
    frame.draw();
    gl.finish();
    for (let error = gl.getError(); error !== gl.NO_ERROR; error = gl.getError()) {
      errors.push(error);
    }
    await new Promise<void>((done) => {
      requestAnimationFrame(() => requestAnimationFrame(() => done()));
    });
  }

  const point = ({ x, y, z }: SceneVector): SceneVector => ({ x, y, z });
  function snapshot(at: number): SceneState {
    const { mode, car, carY, figure } = game.state();
    const { x, y, z, heading, speed } = game.walker();
    return {
      ...{ tick: at, mode },
      player: { x, y, z, heading, speed, groundY: heightAt(x, z) },
      car: {
        ...{ x: car.x, y: carY, z: car.z, heading: car.heading, speed: car.speed },
        groundY: heightAt(car.x, car.z),
      },
      drawnPlayer: point(figure),
      camera: { eye: point(camera.position), target: point(lookAt) },
      contacts: contacts.now,
    };
  }

  function press(keyEvents: readonly SceneKey[]) {
    for (const { type, code } of keyEvents) {
      const repeat = type === "down" && pressed.has(code);
      if (type === "down") pressed.add(code);
      else pressed.delete(code);
      window.dispatchEvent(new KeyboardEvent(`key${type}`, { code, repeat, cancelable: true }));
    }
  }

  function play(keyEvents: readonly SceneKey[], at: number) {
    contacts.clear();
    press(keyEvents);
    frame.step(STEP, 1, rest);
    return snapshot(at);
  }

  /** The keys of each tick; an error for a scene that the game cannot play. */
  function check(spec: SceneSpec) {
    // The spec arrives from the browser test at run time, so check the declared values.
    if (
      (spec.hz as number) !== 60 ||
      !Number.isInteger(spec.ticks) ||
      spec.ticks < 1 ||
      spec.ticks > 300
    ) {
      throw new RangeError("A scene needs 1–300 ticks at 60 Hz.");
    }
    if (!Number.isSafeInteger(spec.seed)) throw new RangeError("A scene needs an integer seed.");
    const { frameRest = 0 } = spec;
    if (!(frameRest >= 0 && frameRest < 1)) throw new RangeError("frameRest is 0 to below 1.");
    const events: SceneInput[][] = Array.from({ length: spec.ticks }, () => []);
    for (const event of spec.inputs) {
      const bucket = events[event.atTick];
      if (!bucket) throw new RangeError("Scene input is outside the tick range.");
      bucket.push(event);
    }
    return { events, frameRest };
  }

  async function runScene(spec: SceneSpec): Promise<readonly SceneState[]> {
    if (ran) throw new Error("Open a fresh scene page for each spec.");
    await game.load();
    const { events, frameRest } = check(spec);
    ran = true;
    keys.clear();
    game.endPicnic();
    game.leavePogo();
    const player = spec.player ?? game.spawn;
    game.placeWalker(player, player.heading);
    const parked = spec.car ?? game.carSpawn;
    game.resetCar(parked, 0);
    if (spec.vehicle) await game.changeVehicle(spec.vehicle);
    game.resetCar(parked, spec.car?.speedMps ?? 0);
    game.placeCar(0);
    game.turn({ yaw: player.heading, pitch: spec.walkPitch ?? 0.35, distance: 6 });
    game.setMode(
      spec.mode === "fly"
        ? { ground: spec.returnTo, flying: true }
        : { ground: spec.mode, flying: false },
    );
    if (spec.mode === "fly") game.placeCamera(spec.camera);
    rest = frameRest * STEP;
    frame.step(0, 0, rest);
    contacts.clear();
    const states = [snapshot(0)];
    for (const [atTick, keyEvents] of events.entries()) states.push(play(keyEvents, atTick + 1));
    if (spec.screenshotCamera) game.placeCamera(spec.screenshotCamera);
    await present();
    game.ready();
    tick = spec.ticks;
    return states;
  }

  // Frame capture for the teaser clips (tools/capture_clip.ts): after runScene, it plays
  // the scene on one tick at a time and draws a frame from any camera pose.
  const capture: SceneCapture = {
    tick(keyEvents) {
      if (!ran) throw new Error("Run a scene before stepping it.");
      tick += 1;
      return play(keyEvents, tick);
    },
    async frame(view) {
      if (view.camera) game.placeCamera(view.camera);
      fog.density = view.fogDensity ?? density;
      camera.far = view.far ?? far;
      camera.updateProjectionMatrix();
      await present();
    },
    show: (look) => game.show(look),
    second: (look) => game.second(look),
  };

  updateTrees(0);
  return {
    runScene,
    capture,
    get graphics() {
      return { errors: [...errors], renderer: cardName(gl) };
    },
  };
}

export type SceneHooks = ReturnType<typeof createSceneHooks>;

export interface ProfileOptions extends Stage {
  readonly profile: FrameProfile;
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly shadows: Readonly<Record<"sun" | "far" | "movers", DirectionalLight>>;
  /** The objects of each layer now. */
  readonly groups: () => Readonly<Record<string, Object3D[]>>;
  /** The height of the camera's look-at point above the feet of the player (m). */
  readonly eyeHeight: number;
  /** The loop of the game on the clock of the browser, and on one of the caller. */
  readonly resume: () => void;
  readonly loop: Frame["loop"];
  /** The last steps of the loading. */
  readonly settleStart: () => Promise<void>;
  /** Puts the car on its way without a new car: the drives of tests/perf follow a path. */
  readonly place: ProfileState["place"];
  /** The state behind the game that the test view does not show (tests/perf/recorded.spec.ts). */
  readonly exact: ProfileState["exact"];
}

/** The hooks of the profiling run: `window.__game.profile`. */
export function createProfileHooks(game: ProfileOptions) {
  const { frame, gl, camera, lookAt, keys, profile, renderer, scene, shadows } = game;
  const { sun, far, movers } = shadows;
  let submitted: number | undefined;

  /**
   * The cost of the current view with one layer changed at a time, and the meshes and triangles
   * each layer holds. Blocks the page for a few frames.
   */
  function measureLayers() {
    const hide =
      (parts: readonly Object3D[]): Variant =>
      () => {
        const shown = parts.filter((part) => part.visible);
        for (const part of shown) part.visible = false;
        return () => shown.forEach((part) => (part.visible = true));
      };
    const groups = Object.entries(game.groups());
    const variants: Record<string, Variant> = Object.fromEntries(
      groups.map(([name, parts]) => [`no ${name}`, hide(parts)]),
    );
    variants["static shadow redraw"] = () => {
      const redraw = (on: boolean) => {
        sun.shadow.needsUpdate = far.shadow.needsUpdate = on;
      };
      redraw(true);
      return () => redraw(false);
    };
    variants["no mover shadow"] = () => {
      movers.castShadow = false;
      return () => (movers.castShadow = true);
    };
    const layers = measureVariants(variants, () => {
      // The look counts every pass of a frame, so the counters are reset by hand.
      renderer.info.reset();
      renderer.render(scene, camera);
      const { calls, triangles } = renderer.info.render;
      return { calls, triangles };
    });
    const contents = Object.fromEntries(groups.map(([name, parts]) => [name, inventory(parts)]));
    return { layers, contents };
  }

  /** Renders a reproducible view before the live profiling window starts. */
  const prepare: ProfileState["prepare"] = async (pose) => {
    let warmupTicks = 60;
    if (pose === "drive") {
      game.setMode({ ground: "car", flying: false });
      game.resetCar(game.carSpawn, 50 / 3.6);
      keys.add(WAYS.forward[0]);
    } else if (pose === "junction") {
      game.leavePogo();
      game.placeWalker({ x: 6, z: -360 }, -Math.PI * 0.75);
      game.turn({ yaw: game.walker().heading });
      warmupTicks = 360;
    } else if (pose === "fly") {
      game.setMode({ ground: "walk", flying: true });
      const { x, y, z } = game.walker();
      const target = { x, y: y + game.eyeHeight, z };
      game.placeCamera({ eye: { x: x + 220, y: target.y + 240, z: z + 300 }, target });
    }
    for (let tick = 0; tick < warmupTicks; tick++) frame.step(STEP, 1, 0);
    keys.clear();
    updateTrees(frame.now.ticks * STEP);
    await game.settle();
    frame.draw();
    const costs = measureLayers();
    frame.draw();
    game.ready();
    return {
      ...{ eye: camera.position.toArray(), target: lookAt.toArray(), fov: camera.fov },
      ...{ renderer: cardName(gl), ticks: frame.now.ticks, ...costs },
    };
  };

  return {
    state: (): ProfileState => ({
      sections: profile.summary(),
      counts: profile.counts(),
      reset() {
        profile.reset();
        submitted = undefined;
      },
      prepare,
      resume: game.resume,
      row: () => profile.row(),
      memory: renderer.info.memory,
      settle: game.settleStart,
      frames: game.loop,
      view: {
        ...{ renderer, scene, camera, movers: movers.shadow.camera },
        layerOf: layerNames(game.groups(), STATIC_SHADOW_LAYER),
        target: (width, height) => new WebGLRenderTarget(width, height, { stencilBuffer: true }),
      },
      place: game.place,
      exact: game.exact,
    }),
    /** A picture that began at `time` (ms) is on its way to the graphics card. */
    drawn(time: number) {
      if (submitted !== undefined) profile.add("interval", time - submitted);
      submitted = time;
    },
  };
}
