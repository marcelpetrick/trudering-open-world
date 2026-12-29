// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-088: one driver in five smokes a cigarette while they look at the damage. The scene moves their
 * right arm (npc/look.ts) and draws the cigarette, the lighter, its flame and the smoke in one instanced
 * mesh: one draw call, and only while somebody smokes. The flame lights nothing.
 */
import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
} from "three";
import { createRng } from "../../rng";
import { unlit } from "../../look/light";
import type { Aftermath } from "../aftermath";
import { YELL_RANGE, type Driver, type DriverCue } from "../drivers";
import { MOUTH, handAt } from "../look";
import type { XZ } from "./nearMiss";
import { createBag, type Line } from "./voices";

/** The line of the scene, in its dialect in both languages (CR-08). */
export const SMOKE_LINE = {
  id: "driver.smoke",
  de: "erstmal eene rochn",
  pl: "erstmal eene rochn",
} as const satisfies Line & { readonly id: string };

/** One of so many drivers smokes. */
const ONE_IN = 5;

// The scene in seconds after the driver has begun to look at the damage.
const LINE_AT = 1.2;
/** The hand goes to the pocket once the line has begun, or after LONGEST_WAIT s more. */
const POCKET_AT = 2.2;
export const LONGEST_WAIT = 6;
/** The first click gives no flame; the second one does, for FLAME_SECONDS. */
const CLICKS_AT = [4.2, 4.7] as const;
const FLAME_SECONDS = 0.9;
const GLOW_AT = 5;
/** The first smoke, and the second drag; from there on it goes on each AGAIN s. */
const FIRST_SMOKE = 6.2;
const DRAG_AT = 9;
const SMOKE_AFTER = 1.2;
const AGAIN = 8;

/** An arm: how far it is raised, and its elbow folded (rad). */
type Arm = readonly [raise: number, fold: number];
const DOWN: Arm = [0, 0];
const POCKET: Arm = [-0.15, 0.35];
const LIPS: Arm = [0.925, 2.47];
/** The lighter is at the tip of the cigarette. */
const TIP: Arm = [0.616, 2.28];
/** Where the arm is at each time; it moves softly from one place to the next. */
type Moves = readonly (readonly [at: number, arm: Arm])[];
/** The cigarette is between the lips at IN_LIPS; the lighter is in the hand from LIGHTER[0] to [1]. */
const IN_LIPS = 3;
const LIGHTER = [3.5, 6.1] as const;
const LIGHTING: Moves = [
  [POCKET_AT, DOWN],
  [2.5, POCKET],
  [IN_LIPS, LIPS],
  [LIGHTER[0], POCKET],
  [4.1, TIP],
  [5.6, TIP],
  [LIGHTER[1], POCKET],
  [6.5, DOWN],
];
const DRAG: Moves = [
  [0, DOWN],
  [0.4, LIPS],
  [0.8, LIPS],
  [1.2, DOWN],
];

function armAt(moves: Moves, time: number): Arm {
  const next = moves.findIndex(([at]) => at > time);
  const [to, from] = [moves[next], moves[next - 1]];
  // Before the first place and after the last one it hangs.
  if (!to || !from) return DOWN;
  const share = (time - from[0]) / (to[0] - from[0]);
  const soft = share * share * (3 - 2 * share);
  const between = (i: 0 | 1) => from[1][i] + (to[1][i] - from[1][i]) * soft;
  return [between(0), between(1)];
}
const smokerArm = (time: number): Arm =>
  time < DRAG_AT ? armAt(LIGHTING, time) : armAt(DRAG, (time - DRAG_AT) % AGAIN);

/** The boxes of the mesh; from `smoke` on there are PUFFS of them. */
export const PIECES = { paper: 0, filter: 1, ember: 2, lighter: 3, flame: 4 } as const;
const SMOKE = 5;
const PUFFS = 6;
const COUNT = SMOKE + PUFFS;
const COLOURS = [
  0xf4f1ea,
  0xc98a4b,
  0xff5a1f,
  0x2f6fb0,
  0xffc04a,
  ...Array<number>(PUFFS).fill(0xdcdcdc),
];

/** The cigarette (m): its length and thickness, and how much of it is the filter. */
const LONG = 0.14;
const THICK = 0.02;
const FILTER = 0.04;
/** The lighter in the hand: its size, and how far it is from the hand towards the middle. */
const LIGHTER_SIZE = [0.025, 0.06, 0.016] as const;
const LIGHTER_SIDE = 0.07;
const FLAME = [0.022, 0.1, 0.022] as const;
/** A puff: seconds after the one before, how long it lives, its size (m) at the start and the end. */
const PUFF_GAP = 0.12;
const PUFF_LIFE = 1.9;
const PUFF_SIZE = [0.04, 0.25] as const;
const PUFF_FADE = 0.4;

type Vec3 = readonly [number, number, number];
/** A box: its middle, its size, and how solid it is (0 to 1). */
interface Piece {
  readonly at: Vec3;
  readonly size: Vec3;
  readonly fade: number;
}

/** The puff number `i` at this time, or nothing: they rise, drift forward, grow and fade. */
function puffAt(i: number, time: number): Piece | undefined {
  const second = DRAG_AT + SMOKE_AFTER;
  const start = time < second ? FIRST_SMOKE : second + AGAIN * Math.floor((time - second) / AGAIN);
  const share = (time - start - i * PUFF_GAP) / PUFF_LIFE;
  if (share <= 0 || share >= 1) return undefined;
  const size = PUFF_SIZE[0] + (PUFF_SIZE[1] - PUFF_SIZE[0]) * share;
  const [x, y, z] = MOUTH;
  // The boxes go apart to both sides.
  const side = 0.12 * (i % 3) - 0.12;
  return {
    at: [x + side * share, y + (0.3 + 0.03 * i) * share, z + 0.08 + 0.35 * share],
    size: [size, size, size],
    fade: PUFF_FADE * (1 - share),
  };
}

/** What there is to see at this time, by the number of the box. */
function piecesAt(time: number, [raise, fold]: Arm): (Piece | undefined)[] {
  const [x, y, z] = MOUTH;
  const solid = (at: Vec3, size: Vec3): Piece => ({ at, size, fade: 1 });
  const paper = LONG - FILTER;
  const lit = time >= IN_LIPS;
  const [side, high, ahead] = handAt(raise, fold);
  const lighterAt = [side + LIGHTER_SIDE, high, ahead] as const;
  const flameAt = [lighterAt[0], high + (LIGHTER_SIZE[1] + FLAME[1]) / 2, ahead] as const;
  const [, flame] = CLICKS_AT;
  return [
    lit ? solid([x, y, z + FILTER + paper / 2], [THICK, THICK, paper]) : undefined,
    lit ? solid([x, y, z + FILTER / 2], [THICK, THICK, FILTER]) : undefined,
    time >= GLOW_AT ? solid([x, y, z + LONG], [THICK + 0.004, THICK + 0.004, 0.012]) : undefined,
    time >= LIGHTER[0] && time < LIGHTER[1] ? solid(lighterAt, LIGHTER_SIZE) : undefined,
    time >= flame && time < flame + FLAME_SECONDS ? solid(flameAt, FLAME) : undefined,
    ...Array.from({ length: PUFFS }, (_, i) => puffAt(i, time)),
  ];
}

function createMesh() {
  const geometry = new BoxGeometry(1, 1, 1);
  const fades = new InstancedBufferAttribute(new Float32Array(COUNT), 1);
  fades.setUsage(DynamicDrawUsage);
  geometry.setAttribute("instanceFade", fades);
  const material = new MeshBasicMaterial({ transparent: true, depthWrite: false });
  // REQ-075: no light falls on it, so at night all of it is dark but the glow and the flame.
  const { ember, flame } = PIECES;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.unlit = unlit;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float instanceFade;\nuniform float unlit;\nvarying float vFade;\nvarying float vLight;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\nvFade = instanceFade;\nvLight = gl_InstanceID == ${ember} || gl_InstanceID == ${flame} ? 1.0 : unlit;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying float vFade;\nvarying float vLight;",
      )
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.a *= vFade;\ndiffuseColor.rgb *= vLight;",
      );
  };
  material.customProgramCacheKey = () => "NPC cigarette";
  const mesh = new InstancedMesh(geometry, material, COUNT);
  mesh.name = "NPC cigarette";
  mesh.visible = false;
  // The boxes move in each frame, so bounds would be stale.
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  COLOURS.forEach((colour, i) => {
    mesh.setColorAt(i, new Color(colour));
  });
  return { mesh, fades };
}

export interface SmokeOptions {
  readonly seed: number;
  /** After each crash and at any distance, to look at the scene (`?smoke=1`). */
  readonly always?: boolean | undefined;
  /** The drivers of the simulation. */
  readonly drivers: Pick<Aftermath, "smoke" | "driverOf">;
  readonly heightAt: (x: number, z: number) => number;
  /** Asks for the floor for SMOKE_LINE (voices.ts). `about.spoken` gets true when the line begins. */
  readonly say: (driver: Driver, about: { spoken: boolean }) => void;
  /** The lighter clicks there, for its sound. */
  readonly click: (at: XZ, flame: boolean) => void;
}

interface Scene {
  readonly driver: Driver;
  readonly about: { spoken: boolean };
  asked: boolean;
  clicks: number;
  /** For how long (s) the hand has waited for the voice. */
  waited: number;
}

export function createSmokeBreak(options: SmokeOptions) {
  const { seed, always = false, drivers, heightAt, say, click } = options;
  const { mesh, fades } = createMesh();
  const draw = createBag(ONE_IN, createRng(seed));
  const matrix = new Matrix4();
  let scene: Scene | undefined;

  function show(pieces: readonly (Piece | undefined)[]) {
    pieces.forEach((piece, i) => {
      const { at, size, fade } = piece ?? { at: MOUTH, size: [0, 0, 0], fade: 0 };
      mesh.setMatrixAt(i, matrix.makeScale(...size).setPosition(...at));
      fades.setX(i, fade);
    });
    mesh.instanceMatrix.needsUpdate = true;
    fades.needsUpdate = true;
    mesh.visible = pieces.some(Boolean);
  }

  function end() {
    scene = undefined;
    show(Array<undefined>(COUNT).fill(undefined));
  }

  return {
    mesh,
    /**
     * A driver begins to speak (`listen` of the simulation). True when they smoke now: then the scene
     * says its own line in place of the one at the damage. Only one of them smokes at a time.
     */
    look({ kind, driver: { id, x, z } }: DriverCue, player: XZ): boolean {
      if (kind !== "look" || scene) return false;
      const near = Math.hypot(x - player.x, z - player.z) <= YELL_RANGE;
      if (!always && !(near && draw() === 0)) return false;
      const driver = drivers.smoke(id);
      if (!driver) return false;
      scene = { driver, about: { spoken: false }, asked: false, clicks: 0, waited: 0 };
      return true;
    },
    /** One step after that of the simulation, whose clock of the driver it follows. */
    step(seconds: number) {
      if (!scene) return;
      const { driver, about } = scene;
      if (driver.stage !== "smoke" || drivers.driverOf(driver.id) !== driver) {
        end();
        return;
      }
      if (!scene.asked && driver.seconds >= LINE_AT) {
        scene.asked = true;
        say(driver, about);
      }
      if (driver.seconds > POCKET_AT && !about.spoken && scene.waited < LONGEST_WAIT) {
        scene.waited += seconds;
        driver.seconds = POCKET_AT;
      }
      const time = driver.seconds;
      const arm = smokerArm(time);
      [driver.raise, driver.fold] = arm;
      for (; scene.clicks < CLICKS_AT.length; scene.clicks++) {
        if (time < (CLICKS_AT[scene.clicks] as number)) break;
        click({ x: driver.x, z: driver.z }, scene.clicks > 0);
      }
      // They step aside when somebody walks into them.
      mesh.position.set(driver.x, heightAt(driver.x, driver.z), driver.z);
      mesh.rotation.y = driver.heading;
      show(piecesAt(time, arm));
    },
    /** Ends the scene and frees what the graphics card holds. */
    dispose() {
      if (scene) Object.assign(scene.driver, { raise: 0, fold: 0 });
      end();
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    },
  };
}
