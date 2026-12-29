// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-045: what the browser tests read of the game (`window.__game`, `window.__speedometer`), and
 * the hook that puts the player somewhere (`window.__teleport`). Nothing here changes the game. Each
 * value is read when a test asks for it, so it is always that of now.
 */
import { Vector2, Vector3, type Object3D, type PerspectiveCamera, type WebGLRenderer } from "three";
import type { GameAudio } from "../audio/facade";
import { conditionOf } from "../car/damage";
import { gearLabel } from "../car/physics";
import type { CarPose } from "../car/session";
import type { TakenCar, TakenType } from "../car/taken";
import { paintOf, POLICE_VARIANT } from "../cars/carShapes";
import { wreckHeight } from "../cars/pileup";
import type { createCats } from "../cats";
import type { Character } from "../character";
import type { OpenedCrows } from "../crows/open";
import type { CarEffects } from "../fx";
import type { createPanelDebris } from "../fx/panelDebris";
import type { createScrapeEffects } from "../fx/sparks";
import type { House } from "../inside/house";
import type { Porch } from "../inside/porch";
import type { SceneHooks } from "../perf/hooks";
import type { createPicnicModel } from "../picnic/model";
import { IDLE_PICNIC } from "../picnic/state";
import { springCompression } from "../pogo/physics";
import type { Arrest, Player3D } from "../police/arrest";
import type { Custody } from "../police/custody";
import type { PolicePose } from "../police/drive";
import type { Patrol } from "../police/patrol";
import type { RoadSurface } from "../roads/height";
import type { StreetLife } from "../street";
import type { Breakables } from "../street/breakables";
import type { Post, PostField } from "../street/posts";
import type { Jump } from "../ui/jumpNotice";
import type { SpeedometerState } from "../ui/speedometer";
import type { Frame } from "./frame";
import type { TouchInput } from "./input";
import { currentMode } from "./mode";
import type { OptionStore } from "./options";
import type { Play } from "./play";

export type GameView = NonNullable<Window["__game"]>;

/** What a feature may add: its own values, or a part of those of an object that is there already. */
type Parts = {
  readonly [K in keyof GameView]?: NonNullable<GameView[K]> extends object
    ? Partial<NonNullable<GameView[K]>>
    : GameView[K];
};

export interface TestView {
  /**
   * Adds the values of a feature, also late; getters stay live. A key that is there already keeps
   * its values and gets the new ones too, as long as it is not undefined: `add({ police: { … } })`.
   * Declare the new values in `src/env.d.ts`, as optional ones.
   */
  add(values: Parts): void;
}

/** What the game may put another object in place of while it runs, and the counters. */
export interface LiveSources {
  readonly audio: Pick<GameAudio, "muted" | "started" | "stats" | "probe">;
  readonly yard:
    | {
        readonly crows: Pick<OpenedCrows, "flock" | "group"> | undefined;
        readonly feeds: boolean;
        readonly throws: number;
      }
    | undefined;
  readonly npc: { readonly stats: NonNullable<GameView["npc"]> } | undefined;
  readonly missions: { readonly state: NonNullable<GameView["missions"]> } | undefined;
  readonly patrol: Pick<Patrol, "phase" | "hits" | "gap"> | undefined;
  readonly policeDrawn: readonly PolicePose[];
  /** The figure of the player in the arrest scene as drawn. */
  readonly arrested: Player3D | undefined;
  /** How soft the ground is, once its map is read. */
  readonly softAt: ((x: number, z: number) => number | undefined) | undefined;
  readonly fps: GameView["fps"];
  readonly shadow: GameView["shadow"];
  readonly staticShadowUpdates: number;
  readonly startRender: GameView["startRender"];
  /** How far the smoothed ground of the gait lies above the drawn one (m). */
  readonly figureRaise: number;
  readonly explosions: number;
  readonly respawns: number;
  readonly speedometer: SpeedometerState | undefined;
  /** Only in the build of the scene tests. */
  readonly sceneHook: Pick<SceneHooks, "runScene" | "graphics" | "capture"> | undefined;
}

export interface ViewSources {
  /** The scenes of the tests run by hand. */
  readonly manual: boolean;
  readonly play: Play;
  readonly now: () => LiveSources;
  readonly frame: Pick<Frame, "now" | "drawn">;
  readonly world: {
    readonly heightAt: (x: number, z: number) => number;
    readonly roads?:
      { readonly surfaceAt: (x: number, z: number) => RoadSurface | undefined } | undefined;
  };
  readonly camera: PerspectiveCamera;
  readonly renderer: Pick<WebGLRenderer, "info" | "getDrawingBufferSize">;
  readonly effects: Pick<CarEffects, "particleCount" | "glowCount" | "pointScale">;
  readonly gameOptions: Pick<OptionStore, "current">;
  readonly touch: { readonly stick: TouchInput["stick"]; readonly held: ReadonlySet<string> };
  readonly porch: Pick<Porch<House>, "phase" | "side" | "stats" | "house"> | undefined;
  readonly cats: Pick<ReturnType<typeof createCats>, "state" | "picnicState">;
  readonly picnicModel: Pick<
    ReturnType<typeof createPicnicModel>,
    "group" | "blanket" | "basket" | "teapot" | "cups"
  >;
  readonly planeModel: { readonly group: Pick<Object3D, "visible"> };
  readonly character: Pick<Character, "rig">;
  readonly panelDebris: Pick<ReturnType<typeof createPanelDebris>, "count" | "shards" | "pieces">;
  readonly scrape: Pick<ReturnType<typeof createScrapeEffects>, "sparks" | "marks">;
  readonly ramps: GameView["jumps"]["ramps"];
  readonly jumpNotice: { readonly longest: Jump | undefined };
  readonly stunts: { readonly marks: number; readonly tracks: number } | undefined;
  readonly arrest: Pick<Arrest, "act" | "seconds" | "officers">;
  readonly profiling: { state(): NonNullable<GameView["profile"]> } | undefined;
  readonly streetLife: Pick<StreetLife, "aspect"> | undefined;
  readonly posts: Pick<PostField, "counts" | "knocked" | "posts" | "state">;
  readonly pieces: { readonly count: number };
  readonly breakables: Pick<
    Breakables,
    "hasPost" | "hurtTrees" | "breaks" | "parkedCars" | "shoved"
  >;
}

/** The view of today; the features add theirs. */
function viewOf(sources: ViewSources): GameView {
  const { manual, play, now, frame, world, camera, renderer, effects, gameOptions } = sources;
  const { touch, porch, cats, picnicModel, planeModel, character, panelDebris, scrape } = sources;
  const { ramps, jumpNotice, stunts, arrest, profiling, streetLife, posts, pieces } = sources;
  const { breakables } = sources;
  const drawingBuffer = new Vector2();
  /** Where a thing of the picnic is, while it is in the picture. */
  function propPosition(prop: Object3D) {
    if (!picnicModel.group.visible || !prop.visible) return undefined;
    const { x, y, z } = prop.getWorldPosition(new Vector3());
    return { x, y, z };
  }
  return {
    get mode() {
      return currentMode(play.mode);
    },
    get player() {
      return { x: play.walker.x, z: play.walker.z };
    },
    get inside(): GameView["inside"] {
      if (!porch) return undefined;
      const { phase, side, stats, house } = porch;
      return { phase, side, stats, ...(house && { house: house.state() }) };
    },
    get cats() {
      return cats.state();
    },
    get crows() {
      const { yard, audio } = now();
      if (!yard?.crows) return undefined;
      const { flock, group } = yard.crows;
      return {
        ...{ shown: group.visible, feeds: yard.feeds, throws: yard.throws, ...flock.stats },
        ...{ trust: flock.trust, followers: flock.followers, peanuts: flock.peanuts.length },
        birds: flock.crows.map(({ x, y, z, mode, act }) => ({ x, y, z, mode, act })),
        calls: audio.stats.crowCalls,
        level: audio.stats.crowLevel,
      };
    },
    get picnic() {
      return {
        state: play.picnic.phase,
        walkerSeated: play.picnic.phase === "sitting",
        blanket: propPosition(picnicModel.blanket),
        basket: propPosition(picnicModel.basket),
        teapot: propPosition(picnicModel.teapot),
        cups: picnicModel.cups.flatMap((cup) => {
          const position = propPosition(cup);
          return position ? [position] : [];
        }),
        cats: cats.picnicState(),
      };
    },
    get pogo() {
      return (
        play.pogo && {
          airborne: play.pogo.airborne,
          height: play.pogo.y - world.heightAt(play.pogo.x, play.pogo.z),
          charge: play.pogo.charge,
          bounces: play.pogo.bounces,
          lastJump: play.pogo.lastJump,
          spring: springCompression(play.pogo),
        }
      );
    },
    get chute() {
      if (!play.chute) return undefined;
      const { x, y, z } = play.chute;
      return { x, y, z, groundY: world.heightAt(x, z) };
    },
    get plane() {
      if (!play.flight) return undefined;
      const { x, y, z, heading, pitch, bank, vx, vy, vz } = play.flight.plane;
      return {
        ...{ x, y, z, heading, pitch, bank },
        speed: Math.hypot(vx, vy, vz),
        groundY: world.heightAt(x, z),
        visible: planeModel.group.visible,
        level: now().audio.stats.propellerLevel,
      };
    },
    get fps() {
      return now().fps;
    },
    get figure() {
      return {
        // Above the smoothed ground of the gait (REQ-043), so a kerb does not count.
        pelvis: character.rig.pelvis.position.y - now().figureRaise,
        elbow: -character.rig.arms[0].fore.rotation.x,
        planted: [play.walker.stride.feet[0].planted, play.walker.stride.feet[1].planted] as const,
      };
    },
    get render() {
      const { calls, triangles } = renderer.info.render;
      return { calls, triangles };
    },
    get memory() {
      const { geometries, textures } = renderer.info.memory;
      return { geometries, textures, programs: renderer.info.programs?.length ?? 0 };
    },
    get shaderPrograms() {
      return renderer.info.programs?.length ?? 0;
    },
    get startRender() {
      return now().startRender;
    },
    get shadow() {
      return now().shadow;
    },
    get staticShadowUpdates() {
      return now().staticShadowUpdates;
    },
    get car() {
      const { explosions, respawns } = now();
      return {
        x: play.car.x,
        z: play.car.z,
        heading: play.car.heading,
        speed: play.car.speed,
        ...(manual && {
          slipAngle: play.car.tyres?.slipAngle ?? 0,
          bodyPitch: play.vehicle.motion.body.pitch,
        }),
        vehicle: play.vehicle.spec.id,
        taken: play.vehicle.spec.taken,
        siren: play.vehicle.siren?.on,
        driver: play.vehicle.root.getObjectByName("driver")?.visible,
        gear: gearLabel(play.car),
        rpm: play.car.drive?.rpm ?? 0,
        health: play.session.damage.health,
        ...conditionOf(play.session.damage),
        panelDebris: panelDebris.count,
        glassShards: panelDebris.shards,
        dentedParts: play.vehicle.wear.originals.size,
        debris: panelDebris.pieces,
        sparks: scrape.sparks,
        scrapeMarks: scrape.marks,
        wreck: play.session.wreck !== undefined,
        explosions,
        respawns,
        surface: world.roads?.surfaceAt(play.car.x, play.car.z),
        colour: play.vehicle.wear.looks[0]?.material.color.getHex(),
        decal: play.vehicle.wear.decals.shown,
      };
    },
    get jumps() {
      return {
        ramps,
        longest: jumpNotice.longest,
        flight: play.car.flight,
        tyreMarks: stunts?.marks ?? 0,
        tracks: stunts?.tracks ?? 0,
        softGround: play.car.flight ? undefined : now().softAt?.(play.car.x, play.car.z),
        squeal: now().audio.stats.squealLevel,
      };
    },
    get missions() {
      return now().missions?.state;
    },
    get options() {
      return gameOptions.current;
    },
    get police() {
      const { patrol, policeDrawn, arrested, audio } = now();
      if (!patrol) return undefined;
      const cars = policeDrawn.map(({ x, z, heading }) => ({ x, z, heading }));
      const { act, seconds } = arrest;
      return {
        phase: patrol.phase,
        hits: patrol.hits,
        car: cars[0],
        cars,
        arrest: act &&
          arrested && {
            act,
            seconds,
            figure: { x: arrested.x, y: arrested.y, z: arrested.z, shown: arrested.shown },
            officers: arrest.officers.map(({ x, z, shown }) => ({ x, z, shown })),
          },
        siren: audio.stats.sirenLevel,
        gap: patrol.gap,
      };
    },
    get ticks() {
      return frame.now.ticks;
    },
    get drawn() {
      return { ...frame.drawn };
    },
    get orbit() {
      return { ...play.orbit };
    },
    get touch() {
      return {
        shown: document.body.classList.contains("touch-active"),
        stick: { ...touch.stick },
        held: [...touch.held].sort(),
      };
    },
    get npc() {
      return now().npc?.stats;
    },
    get profile() {
      return profiling?.state();
    },
    get audio() {
      const { audio } = now();
      return { muted: audio.muted, started: audio.started, ...audio.stats, probe: audio.probe() };
    },
    get streetLife() {
      return streetLife && { aspect: streetLife.aspect };
    },
    get posts() {
      return {
        ...posts.counts(),
        knocked: posts.knocked().map((index) => {
          const { kind, ref, x, z } = posts.posts[index] as Post;
          const { stage, tilt, landed } = posts.state(index);
          const obstacle = breakables.hasPost(x, z);
          return { kind, ref, x, z, stage, tilt, landed, obstacle };
        }),
      };
    },
    get broken() {
      return {
        pieces: pieces.count,
        trees: breakables.hurtTrees,
        things: breakables.breaks.map(
          ({ kind, point: [x, z], speed, barrier, fallen, parked }) => ({
            kind,
            x,
            z,
            kmh: speed * 3.6,
            ...(barrier && { from: barrier.from, to: barrier.to }),
            ...(fallen && { tilt: fallen.state.tilt, landed: fallen.state.landed }),
            ...(fallen?.shift && {
              foot: [fallen.x + fallen.shift[0], fallen.z + fallen.shift[1]] as const,
              toward: fallen.state.toward,
            }),
            ...(parked !== undefined && { car: breakables.parkedCars()[parked] }),
          }),
        ),
        parked: breakables.shoved().map((one) => {
          const { x, z } = one.body;
          return { id: one.id, x, z, height: wreckHeight(one) };
        }),
      };
    },
    get hull() {
      const { root } = play.vehicle;
      const body = root.getObjectByName("body");
      return { y: root.position.y + (body?.position.y ?? 0), pitch: 0 - (body?.rotation.x ?? 0) };
    },
    get effects() {
      return { particles: effects.particleCount, glow: effects.glowCount };
    },
    get camera() {
      // The field of view of the projection drawn, not only the camera's setting.
      const focal = camera.projectionMatrix.elements[5];
      return {
        fov: (360 / Math.PI) * Math.atan(1 / focal),
        projection: camera.projectionMatrix.toArray(),
        height: renderer.getDrawingBufferSize(drawingBuffer).y,
        pointScale: effects.pointScale,
        eye: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
      };
    },
    get runScene() {
      return now().sceneHook?.runScene;
    },
    get graphics() {
      return now().sceneHook?.graphics;
    },
    get capture() {
      return now().sceneHook?.capture;
    },
  };
}

/** Puts the view on the page. */
export function createTestView(page: object, sources: ViewSources): TestView {
  const view = viewOf(sources) as object;
  Object.defineProperty(page, "__game", { value: view });
  Object.defineProperty(page, "__speedometer", { get: () => sources.now().speedometer });
  return {
    add(values) {
      for (const key of Object.keys(values)) {
        const before = Object.getOwnPropertyDescriptor(view, key);
        const get = () => {
          const more = Reflect.get(values, key) as unknown;
          if (!before) return more;
          const base = before.get?.call(view) as object | undefined;
          return base && { ...base, ...(more as object | undefined) };
        };
        Object.defineProperty(view, key, { get, enumerable: true, configurable: true });
      }
    },
  };
}

/**
 * Test hook (REQ-098), only with ?teleport in the URL: the player sits in a car of the street, with
 * the paint and the plate of a car of this type in the traffic.
 */
export function installTakeCar(view: TestView, search: string, take: (car: TakenCar) => void) {
  if (!new URLSearchParams(search).has("teleport")) return;
  view.add({
    takeCar(type: TakenType, car: Partial<TakenCar> = {}) {
      const colour = paintOf(type === "police" ? POLICE_VARIANT : type, 0);
      take({ colour, plate: 0, health: 100, ...car, type });
    },
  });
}

/** REQ-103: puts a car of a type into the traffic near a place, only with ?teleport in the URL. */
export function installSendCar(
  view: TestView,
  search: string,
  send: (type: number, x: number, z: number) => number | undefined,
) {
  if (new URLSearchParams(search).has("teleport")) view.add({ sendCar: send });
}

export interface TeleportSources {
  readonly play: Pick<Play, "orbit" | "picnic">;
  readonly porch: Pick<Porch<House>, "house"> | undefined;
  /** The guard may put another one in its place. */
  readonly custody: () => Pick<Custody, "busy" | "breakOff"> | undefined;
  readonly resetCar: (pose: CarPose, speed: number) => void;
  readonly placeWalker: (spot: { x: number; z: number }, heading: number) => void;
  readonly leavePogo: () => void;
}

/** In a house, `speed` is the storey: 0 or 1. */
export type Teleport = (
  who: "walker" | "car",
  x: number,
  z: number,
  heading: number,
  speed?: number,
) => void;

/**
 * Test hook (REQ-016 e2e), only with ?teleport in the URL: puts the walker (facing heading, the
 * camera behind it) or the car at x, z, as if it had walked or driven there. The car may start
 * rolling at `speed` m/s (REQ-028 e2e).
 */
export function installTeleport(
  page: object,
  search: string,
  { play, porch, custody, resetCar, placeWalker, leavePogo }: TeleportSources,
) {
  if (!new URLSearchParams(search).has("teleport")) return;
  const teleport: Teleport = (who, x, z, heading, speed = 0) => {
    const holds = custody();
    if (holds?.busy) holds.breakOff();
    if (who === "car") resetCar({ x, z, heading }, speed);
    else if (porch?.house) {
      // In a house: its own frame (src/inside/facts.ts), and the storey in place of the speed.
      porch.house.place(x, z, heading, speed === 1 ? 1 : 0);
      play.orbit = { ...play.orbit, yaw: heading + porch.house.facts.heading };
    } else {
      play.picnic = IDLE_PICNIC;
      leavePogo();
      placeWalker({ x, z }, heading);
      play.orbit = { ...play.orbit, yaw: heading };
    }
  };
  Object.defineProperty(page, "__teleport", { value: teleport });
}
