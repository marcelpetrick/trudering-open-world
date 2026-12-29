// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: the balloons in the game: they fly, burst, leave their marks, and are seen and heard. The
 * rules are in the files beside this one. All of it loads when the player first needs it (scene.ts).
 */
import { Group } from "three";
import type { Muzzle } from "../car/vehicleModel";
import { createRandom } from "../fx/random";
import type { Body } from "../game/bodies";
import type { Game } from "../game/features";
import { STEP } from "../game/walker";
import { REACT_SECONDS } from "../npc/splash";
import type { Plane } from "../plane/flight";
import { takeAway } from "../takeAway";
import { soloView } from "../views/view";
import { createBalloons, type Hanging } from "./balloons";
import { createBreakWatch } from "./broken";
import {
  loudness,
  markOf,
  muzzleSmoke,
  paintOf,
  REACH,
  shakenDrops,
  splashScale,
  spray,
  WATER,
} from "./burst";
import {
  dropFrom,
  shotFrom,
  stepBalls,
  type Ball,
  type Burst,
  type Load,
  type ThrowWorld,
} from "./flight";
import { createMarks } from "./marks";
import { createThrowSolids } from "./solids";

/** A burst this high above the ground or higher reaches nobody (m). */
export const SPLASH_BELOW = 2.5;
/** People who are wet shake drops off this often (steps), as long as they shake themselves. */
const SHAKE = { every: 12, steps: Math.round(REACT_SECONDS.water / STEP) };
/** They step aside before that, and stand at most this far (m) from the burst. */
const SHAKEN = REACH.water + 1;

/** So long the camera of the airplane still looks where a balloon has burst (steps). */
const WATCHED = Math.round(1.5 / STEP);

/** Where people shake off the water of a burst, and for how many more steps. */
interface Wet {
  readonly x: number;
  readonly z: number;
  left: number;
}

export async function openThrows(game: Game) {
  const { solids, street, posts, world } = game;
  const groundAt = (x: number, z: number) => game.groundAt(x, z);
  const things = createThrowSolids({
    ...{ solids, street, posts, grid: () => game.grid() },
    source: { ...world.solids, groundAt },
  });
  const marks = createMarks(things);
  const balloons = createBalloons();
  const group = new Group();
  group.name = "throws";
  group.add(marks.mesh, balloons.mesh);
  await game.compile(group);
  game.scene.add(group);

  const random = createRandom(1);
  const broken = createBreakWatch(game);
  const balls: Ball[] = [];
  /** Balloons with paint so far: each takes the next colour. */
  let painted = 0;
  let bursts = 0;
  let hit = 0;
  let last: Burst | undefined;
  let wet: Wet[] = [];
  /** The latest bursts, each with the steps that the camera still looks there. */
  let fresh: { readonly burst: Burst; left: number }[] = [];

  const everybody = () => game.people()?.everybody() ?? [];
  /** The cars and the people of this picture; read when the first ball asks. */
  let bodies: readonly Body[] | undefined;
  let people: ReturnType<typeof everybody> | undefined;
  const air: ThrowWorld = {
    solids: things,
    bodies: () =>
      (bodies ??= game.bodiesNow({ without: ["vehicle", "people", "walker", "picnic"] })),
    people: () => (people ??= everybody()),
  };

  const colourOf = (load: Load) => (load === "water" ? WATER : paintOf(painted));
  function add(ball: Ball) {
    if (ball.load === "paint") painted += 1;
    balls.push(ball);
  }

  function land(burst: Burst) {
    const { x, y, z, load, colour } = burst;
    last = burst;
    fresh.push({ burst, left: WATCHED });
    bursts += 1;
    const { at, size } = markOf(burst, groundAt);
    marks.add(at, size, bursts);
    const floor = groundAt(x, z);
    const { x: eyeX, y: eyeY, z: eyeZ } = soloView(game).camera.position;
    const scale = splashScale(Math.hypot(x - eyeX, y - eyeY, z - eyeZ));
    for (const drop of spray(burst, floor, random, scale)) game.effects.puff(drop);
    const ear = game.ear(burst);
    const level = loudness(Math.hypot(x - ear.x, y - ear.y, z - ear.z));
    game.audio.burst(load === "water" ? "splash" : "splat", level);
    if (y - floor >= SPLASH_BELOW) return;
    const reached = game.people()?.splash(x, z, REACH[load], load, colour) ?? 0;
    hit += reached;
    if (load === "water" && reached > 0) wet.push({ x, z, left: SHAKE.steps });
  }

  /** One step of the people who shake the water off. */
  function shake() {
    for (const one of wet) {
      if (one.left % SHAKE.every === 0) {
        for (const { x, z } of air.people()) {
          if (Math.hypot(x - one.x, z - one.z) > SHAKEN) continue;
          for (const drop of shakenDrops({ x, z }, groundAt(x, z), random)) game.effects.puff(drop);
        }
      }
      one.left -= 1;
    }
    wet = wet.filter(({ left }) => left > 0);
  }

  return {
    /** What the tests read. */
    get state() {
      return { balls: balls.length, marks: marks.count, bursts, hit, last };
    },
    /** The balls in the air, and where one has just burst: what the camera of the airplane looks at. */
    get watched() {
      return [...balls, ...fresh.map(({ burst }) => burst)];
    },
    /** One balloon falls from the airplane. */
    drop: (plane: Plane, load: Load) => {
      add(dropFrom(plane, load, colourOf(load)));
    },
    /** One ball with paint leaves the gun of the tank, which moves at vx, vz (m/s). */
    fire(muzzle: Muzzle, vx: number, vz: number) {
      add(shotFrom(muzzle, vx, vz, colourOf("paint")));
      for (const puff of muzzleSmoke(muzzle, random)) game.effects.puff(puff);
    },
    /** The fixed steps of one picture. */
    step(steps: number) {
      bodies = people = undefined;
      for (const { x, z, radius } of broken()) marks.recheck(x, z, radius);
      for (let step = 0; step < steps; step++) {
        shake();
        for (const one of fresh) one.left -= 1;
        fresh = fresh.filter(({ left }) => left > 0);
        stepBalls(balls, air, land);
      }
    },
    /** One picture; `hanging` is the balloon that waits below the airplane. */
    draw(
      seconds: number,
      rest: number,
      hanging?: Omit<Hanging, "colour"> & { readonly load: Load },
    ) {
      marks.update(seconds);
      balloons.update(balls, hanging && { ...hanging, colour: colourOf(hanging.load) }, rest);
    },
    /** Out of the scene and off the graphics card. */
    remove() {
      takeAway(group);
    },
  };
}
export type Throws = Awaited<ReturnType<typeof openThrows>>;
