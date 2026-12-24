// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059 on the shipped map: a traffic car that goes round a thing on its lane does not pull out in
// front of the player, who drives on steadily, also where its own way turns off before them.
import { beforeAll, describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/npc/carShapes";
import { boxContact } from "../../../src/npc/collision";
import { lanePose, nearestOnLane, type Lane, type RoadGraph } from "../../../src/npc/graph";
import { createRng } from "../../../src/npc/rng";
import {
  carPose,
  createCar,
  lightsOff,
  oppositeWidth,
  stepTraffic,
  type Obstacle,
} from "../../../src/npc/traffic";
import { loadRealWorld } from "../police/realWorld";

const DT = 1 / 30;
const { length, width } = CAR_SHAPES[0];
const size = { halfLength: length / 2, halfWidth: width / 2 };
/** Every so many of the 510 places on the map with a lane each way. */
const EVERY = 10;

let graph: RoadGraph;
/** The lanes that lead into each lane. */
let into: number[][];
beforeAll(() => {
  ({ graph } = loadRealWorld());
  into = graph.lanes.map(() => []);
  graph.lanes.forEach(({ next }, index) => {
    for (const to of next) into[to]?.push(index);
  });
}, 60_000);

const laneOf = (index: number) => graph.lanes[index] as Lane;

/** The lane beside the place `s` metres along a lane that leads the other way. */
function oppositeLane(index: number, s: number) {
  const pose = lanePose(laneOf(index), s);
  let [found, nearest] = [-1, 8];
  graph.lanes.forEach((other, at) => {
    if (at === index || other.junction) return;
    const hit = nearestOnLane(other, pose.x, pose.z);
    if (hit.offset >= 0 || -hit.offset >= nearest) return;
    if (Math.cos(lanePose(other, hit.s).heading - pose.heading) > -0.9) return;
    [found, nearest] = [at, -hit.offset];
  });
  return found;
}

/** The places: a lane, a thing on it and the lane on the other side. */
function places() {
  const found: { index: number; s: number; opposite: number }[] = [];
  graph.lanes.forEach((lane, index) => {
    if (lane.junction || lane.length < 30) return;
    const s = Math.min(lane.length - 3, 25);
    if ((oppositeWidth(graph, index, s) ?? 0) < 2) return;
    const opposite = oppositeLane(index, s);
    if (opposite >= 0) found.push({ index, s, opposite });
  });
  return found.filter((_, k) => k % EVERY === 0);
}

/** True for a way that turns back within about 40 m, as at a dead end: nobody drives it steadily. */
function turnsRound(way: readonly number[]) {
  const headings = way.map(laneOf).flatMap((lane) => {
    const count = Math.ceil(lane.length / 4);
    return Array.from({ length: count }, (_, k) => lanePose(lane, 4 * k).heading);
  });
  return headings.some((from, k) =>
    headings.slice(k, k + 10).some((to) => Math.cos(to - from) < -0.8),
  );
}

/** Meets the player at each place, who starts `gap` m away; counts who goes first and who is hit. */
function meet(kmh: number, gap: number) {
  const rng = createRng(gap + kmh);
  const pick = (count: number) => rng.int(count);
  const seen = { places: 0, atOnce: 0, passed: 0, hits: [] as number[] };
  for (const { index, s, opposite } of places()) {
    const start = { id: 1, lane: index, s: s - length - 2, speed: 0, variant: 0, paint: 0 };
    // It has the route of the game: about 90 m, over any turn.
    const car = { ...createCar(graph, start, pick), blocked: 3.01 };
    const here = carPose(graph, car);
    const beside = nearestOnLane(laneOf(opposite), here.x, here.z).s;
    // The player comes over any of the ways that lead here, and drives on.
    const way = [opposite];
    let before = beside;
    while (before < gap + length) {
      const from = into[way[0] as number] ?? [];
      if (from.length === 0) break;
      const lane = from[pick(from.length)] as number;
      way.unshift(lane);
      before += laneOf(lane).length;
    }
    if (before < gap + length || turnsRound(way)) continue;
    seen.places++;
    const player = (time: number): Obstacle[] => {
      let along = before - gap - length + (kmh / 3.6) * time;
      for (const lane of way.map(laneOf)) {
        if (along <= lane.length) {
          const { x, z, heading } = lanePose(lane, along);
          const box = { heading, ...size };
          return [{ x, z, radius: size.halfLength, player: true, speed: kmh / 3.6, box }];
        }
        along -= lane.length;
      }
      return [];
    };
    const { x, z, heading } = lanePose(laneOf(index), s);
    const box = { heading, ...size };
    const thing = { x, z, radius: size.halfLength, speed: 0, wreck: true, box };
    let [live, passed, hit] = [[car], false, false];
    for (let step = 0; step < 30 / DT && live.length > 0; step++) {
      const others = player(step * DT);
      const obstacles = [thing, ...others];
      live = stepTraffic(graph, live, DT, { obstacles, trafficLightState: lightsOff, pick });
      if (step === 0 && car.pass) seen.atOnce++;
      passed ||= car.pass !== undefined;
      for (const other of others) {
        const there = { x: other.x, z: other.z, heading: other.box?.heading ?? 0, ...size };
        const contact = boxContact({ ...carPose(graph, car), ...size }, there);
        // On a narrow turn two cars can brush each other also on their own lanes.
        hit ||= Math.abs(car.shift) > 0.3 && (contact?.depth ?? 0) > 0.1;
      }
    }
    if (passed) seen.passed++;
    if (hit) seen.hits.push(index);
  }
  return seen;
}

describe("REQ-059 cars that go round a thing on the shipped map", () => {
  it.each([50, 100])(
    "never pull out in front of the player at %i km/h",
    (kmh) => {
      for (const gap of [60, 80, 100, 120, 140, 160, 180, 200]) {
        const { places, passed, hits } = meet(kmh, gap);
        expect({ gap, hits }).toEqual({ gap, hits: [] });
        expect(places).toBeGreaterThan(35);
        // It waits for the player only, not for good.
        expect(passed).toBeGreaterThan(0.85 * places);
      }
    },
    60_000,
  );

  it("do not wait for a player who is far enough away", () => {
    const { places, atOnce } = meet(50, 200);
    expect(atOnce).toBeGreaterThan(0.7 * places);
  }, 60_000);
});
