// SPDX-License-Identifier: GPL-3.0-or-later
/// <reference types="node" />
// REQ-080: a robot plays the real modules on the shipped map with random inputs from fixed seeds: on
// foot, in the car, the buggy and the tank, on the pogo stick, in the airplane, under the parachute,
// in houses, with the police and on errands. No error, no broken number, nobody outside the world.
// ROBOT_MINUTES=30 plays longer (minutes of game time).
import { beforeAll, describe, expect, it } from "vitest";
import { STEP } from "../../../src/game/walker";
import type { VehicleId } from "../../../src/car/spec";
import { lanePose, type Lane } from "../../../src/npc/graph";
import { laneSlots } from "../../../src/npc/spawn";
import { createRng, type Rng } from "../../../src/npc/rng";
import {
  createGame,
  FLY_MARGIN,
  loadMap,
  NOTHING,
  type Game,
  type GameMap,
  type Held,
} from "./game";
import { brokenNumber } from "./numbers";

const MINUTES = Number(process.env.ROBOT_MINUTES ?? 4);
const SEEDS = [1, 2, 3];
/** One scene of the robot, in seconds of game time; the police need longer to come. */
const SCENE = 20;
const POLICE = 50;
/** The world ends here: a float may lie this far beyond (m). */
const EDGE = 0.01;

let map: GameMap;
beforeAll(async () => {
  map = await loadMap();
}, 300_000);

interface Player {
  readonly game: Game;
  readonly rng: Rng;
}
type Slot = ReturnType<typeof laneSlots>[number];

/** A place on a street; `edge` takes one near the end of the world. */
function streetPlace({ rng }: Player, edge = false): Slot {
  const contains = (x: number, z: number) => map.area.contains(x, z);
  const slots = laneSlots(map.graph).filter(({ x, z }) => contains(x, z));
  const ends = slots.filter(({ x, z }) =>
    [-25, 25].some((d) => !contains(x + d, z) || !contains(x, z + d)),
  );
  const list = edge ? ends : slots;
  return list[rng.int(list.length)] as Slot;
}

/** In a vehicle that rolls along the street, or across it into what stands there. */
function drive(player: Player, id: VehicleId, { edge = false, across = 0, speed = 0 } = {}) {
  const { game } = player;
  const { x, z, ref, at } = streetPlace(player, edge);
  const { heading } = lanePose(map.graph.lanes[ref] as Lane, at);
  game.putCar({ x, z, heading: heading + across });
  game.walkFrom(x + 3, z, 0);
  game.change(id);
  game.keys.use();
  game.push(speed);
}

/** 12 m before a random tree in the area, turned to it. */
function freeWayToTree(game: Game, rng: Rng) {
  for (;;) {
    const tree = map.trees[rng.int(map.trees.length)] as GameMap["trees"][number];
    const heading = rng.next() * 2 * Math.PI;
    const at = (far: number) => ({
      x: tree.x - far * Math.sin(heading),
      z: tree.z - far * Math.cos(heading),
    });
    const { x, z } = at(12);
    const way = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map(at);
    if (map.area.contains(tree.x, tree.z) && way.every((spot) => game.canStand(spot.x, spot.z)))
      return { x, z, heading };
  }
}

/** How each scene begins; the random keys come after it. Each seed plays at least four of them. */
const SCENES: readonly (readonly [name: string, begin: (player: Player) => void])[] = [
  [
    "walk",
    (player) => {
      const { x, z } = streetPlace(player);
      player.game.walkFrom(x, z, 0);
      player.game.keys.call();
    },
  ],
  ["car", (player) => drive(player, "hatchback")],
  [
    "pogo",
    (player) => {
      const { x, z } = streetPlace(player);
      player.game.walkFrom(x, z, 0);
      player.game.keys.pogo();
    },
  ],
  [
    "police",
    (player) => {
      drive(player, "hatchback");
      player.game.alarm();
    },
  ],
  ["buggy", (player) => drive(player, "buggy", { speed: 15 })],
  [
    "flight",
    (player) => {
      const { x, z } = streetPlace(player, player.rng.next() < 0.5);
      player.game.walkFrom(x, z, player.rng.next() * 6);
      player.game.keys.fly();
    },
  ],
  [
    "house",
    ({ game, rng }) => {
      const free = map.doors.filter(({ x, z, heading }) =>
        game.canStand(x - Math.sin(heading), z - Math.cos(heading)),
      );
      const { x, z, heading } = free[rng.int(free.length)] as (typeof free)[number];
      game.walkFrom(x - Math.sin(heading), z - Math.cos(heading), heading);
      game.keys.door();
    },
  ],
  ["tank", (player) => drive(player, "tank", { across: 1.2 })],
  [
    "errand",
    ({ game }) => {
      const [x, , z] = map.manifest.spawn.player;
      game.walkFrom(x, z, 0);
      for (let i = 0; i < 20; i++) game.step(NOTHING);
      game.keys.errand();
    },
  ],
  ["edge", (player) => drive(player, "hatchback", { edge: true, speed: 20 })],
  [
    "tree",
    ({ game, rng }) => {
      // At 72 km/h into a tree with a free way to it.
      const { x, z, heading } = freeWayToTree(game, rng);
      game.putCar({ x, z, heading });
      game.walkFrom(x + 3, z, 0);
      game.change("hatchback");
      game.keys.use();
      game.push(20);
      for (let i = 0; i < 60; i++) game.step({ ...NOTHING, forward: 1 });
    },
  ],
  [
    "wreck",
    (player) => {
      drive(player, "hatchback", { across: 1.5, speed: 25 });
      player.game.hurt();
    },
  ],
];
/** So many scenes further begins the next seed. */
const APART = SCENES.length / SEEDS.length;

/** A new random set of held keys; the player mostly goes ahead. */
function randomKeys(rng: Rng): Held {
  const three = () => rng.int(3) - 1;
  return {
    forward: rng.next() < 0.7 ? 1 : three(),
    strafe: three(),
    run: rng.next() < 0.5,
    jump: rng.next() < 0.3,
    rise: three(),
    brake: rng.next() < 0.1,
  };
}

/** What is wrong with the game now, or undefined. */
function wrong(game: Game, all: boolean): string | undefined {
  const number = brokenNumber(game.numbers()) ?? (all ? brokenNumber(game.others()) : undefined);
  if (number) return number;
  const { state, x, z } = game.player;
  const inside = map.area.clampFlyTarget(x, z, state === "plane" ? FLY_MARGIN : 0);
  if (Math.hypot(inside.x - x, inside.z - z) > EDGE) return `${state} outside the world`;
  const { house } = game;
  if (!house) return undefined;
  const walker = house.walker();
  const home = house.plan.rooms.some(
    ({ x0, x1, z0, z1 }) =>
      walker.x > x0 - 0.5 && walker.x < x1 + 0.5 && walker.z > z0 - 0.5 && walker.z < z1 + 0.5,
  );
  return home ? undefined : "outside the house";
}

function play(seed: number, seconds: number) {
  const rng = createRng(seed);
  const game = createGame(map, seed);
  for (let time = 0, turn = seed * APART; time < seconds; turn++) {
    const [name, begin] = SCENES[turn % SCENES.length] as (typeof SCENES)[number];
    const length = name === "police" ? POLICE : SCENE;
    time += length;
    begin({ game, rng });
    let held = NOTHING;
    let left = 0;
    for (let step = 0; step < length / STEP; step++) {
      // Out of the airplane in the middle of the flight.
      if (name === "flight" && step === length / STEP / 2) game.keys.fly();
      if (left-- <= 0) {
        held = randomKeys(rng);
        left = 5 + rng.int(90);
        game.turn((rng.next() - 0.5) * 3, (rng.next() - 0.5) * 0.6);
        const keys = Object.values(game.keys);
        if (rng.next() < 0.2) keys[rng.int(keys.length)]?.();
        if (rng.next() < 0.02)
          game.change((["hatchback", "buggy", "tank"] as const)[rng.int(3)] ?? "tank");
      }
      const at = `seed ${seed}, scene ${turn} (${name}), step ${step}`;
      // After a while the player gives up, and the police catch them.
      if (name === "police" && step > (length / STEP) * 0.4) held = NOTHING;
      try {
        game.step(held);
      } catch (error) {
        throw new Error(`${at}: ${String(error)}`, { cause: error });
      }
      const problem = wrong(game, step % 60 === 0);
      if (problem) throw new Error(`${at}: ${problem}`);
    }
  }
  return game.seen;
}

describe("REQ-080 a robot with random keys", () => {
  const total: Record<string, number> = {};
  it.each(SEEDS)(
    "plays seed %i without an error, a broken number or a way out of the world",
    (seed) => {
      const seen = play(seed, (MINUTES * 60) / SEEDS.length);
      expect(seen.steps).toBeGreaterThanOrEqual((MINUTES * 60) / SEEDS.length / STEP - 1);
      for (const [name, count] of Object.entries(seen)) total[name] = (total[name] ?? 0) + count;
    },
    // On a slow machine a second of game time takes about a second.
    MINUTES * 60_000 + 240_000,
  );

  it("has done everything that a player can do", () => {
    const never = Object.entries(total).filter(([, count]) => count === 0);
    expect(never).toEqual([]);
  });
});
