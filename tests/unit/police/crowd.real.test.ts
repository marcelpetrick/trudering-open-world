// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-061 on the shipped map: the hardest chase, with ten police cars. These tests feed the number of
// rammed ones; incidents.test.ts counts them.
import { describe, expect, it } from "vitest";
import { boxContact } from "../../../src/cars/collision";
import type { PolicePose } from "../../../src/police/drive";
import { POLICE, steps } from "../../../src/police/rules";
import { bodyOf } from "../../../src/police/slots";
import { createSquad } from "../../../src/police/squad";
import { createRng } from "../../../src/rng";
import { drivingPlayer, pursuit } from "./pursuit";
import { loadRealWorld } from "./realWorld";
import { distance } from "./street";

const world = loadRealWorld();
/** With so many rammed police cars ten come, however long the chase lasts. */
const HARDEST = 5;

/** A chase of a player who drives on the lanes, for some seconds, whoever catches them. */
function follow(seed: number, kmh: number, incidents: number, seconds: number) {
  const random = createRng(1000 + seed);
  const squad = createSquad({
    graph: world.graph,
    grid: () => world.grid,
    heightAt: () => 0,
    contains: world.contains,
    pick: (count) => random.int(count),
  });
  const drive = drivingPlayer(world, seed, kmh / 3.6);
  let poses: PolicePose[] = [];
  let before: readonly (PolicePose | undefined)[] = [];
  const counts = { near: [] as number[], cars: [] as number[], cpu: [] as number[] };
  const seen = { overlaps: 0, inView: 0, fastest: 0, ...counts };
  for (let step = 0; step < steps(seconds); step++) {
    const player = drive(poses);
    const canSee = (x: number, z: number) =>
      Math.cos(Math.atan2(x - player.x, z - player.z) - player.heading) > Math.SQRT1_2;
    const boxes = [{ ...player, halfLength: 2.05, halfWidth: 0.9 }];
    const from = process.cpuUsage();
    const all = squad.step("chasing", { player, boxes, people: [], canSee }, incidents);
    const { user, system } = process.cpuUsage(from);
    seen.cpu.push((user + system) / 1000);
    poses = all.filter((pose) => pose !== undefined);
    seen.cars.push(poses.length);
    const bodies = poses.map(bodyOf);
    if (bodies.some((one, k) => bodies.slice(k + 1).some((two) => touch(one, two))))
      seen.overlaps += 1;
    // A car that was not there a step ago, or that was somewhere else.
    all.forEach((pose, slot) => {
      if (!pose) return;
      const last = before[slot];
      if ((!last || distance(last, pose) > 0.6) && canSee(pose.x, pose.z)) seen.inView += 1;
    });
    before = all;
    seen.fastest = Math.max(seen.fastest, ...poses.map(({ speed }) => speed));
    seen.near.push(poses.filter((pose) => distance(pose, player) <= 80).length);
  }
  return seen;
}
const touch = (one: ReturnType<typeof bodyOf>, two: ReturnType<typeof bodyOf>) =>
  distance(one, two) < 6 && (boxContact(one, two)?.depth ?? 0) > 0.01;
const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

interface Cost {
  readonly ms: number;
  readonly cars: number;
}

describe("ten police cars on the real map (REQ-061)", () => {
  // The mean of starts 0 to 11 is 9.3 cars at 30 km/h, 8.3 at 40 km/h and 7.4 at 50 km/h, and the
  // worst start has 5.2. Starts 4 to 7 show best what the rules for many cars are worth: without
  // driving behind the player (follows in drive.ts) it is 5.4 and 5.5 cars there.
  it.each([
    { kmh: 40, least: 7 },
    { kmh: 50, least: 7 },
  ])(
    "are close to a player at $kmh km/h: on average more than $least within 80 m",
    ({ kmh, least }) => {
      const chases = [4, 5, 6, 7].map((seed) => follow(seed, kmh, HARDEST, 90));
      // All have come after 20 s; the last 30 s count.
      expect(mean(chases.flatMap(({ near }) => near.slice(steps(60))))).toBeGreaterThan(least);
      for (const { overlaps, inView, fastest } of chases) {
        expect(overlaps).toBe(0);
        expect(inView).toBe(0);
        expect(fastest).toBeLessThanOrEqual(POLICE.maxSpeed);
      }
    },
    240_000,
  );

  it("stop where the way out of one car leads into the next one", () => {
    // Without that, two of them overlap at step 730 of this chase.
    expect(follow(4, 60, HARDEST, 15).overlaps).toBe(0);
  }, 60_000);

  it.each([60, 140])(
    "leave a player at %i km/h a way out, and never touch each other",
    (kmh) => {
      const chases = [0, 1].map((seed) => pursuit(world, seed, kmh / 3.6, POLICE.cars, HARDEST));
      expect(chases.filter(({ caught }) => caught).length).toBeLessThanOrEqual(1);
      for (const { touched, seconds, came } of chases) {
        expect(touched).toBe(0);
        expect(seconds).toBeGreaterThan(30);
        expect(came).toBe(10);
      }
    },
    180_000,
  );

  it("benchmark: the processor time of a step with four and with ten cars", async ({
    annotate,
  }) => {
    // The fourth car comes after 50 s, so only the steps after 60 s count. No limit in milliseconds:
    // the machine decides that. crowd.test.ts counts the dear part, the searches over all lanes.
    const [four, ten] = [0, HARDEST].map((incidents) => {
      const { cpu, cars } = follow(4, 50, incidents, 90);
      return { ms: mean(cpu.slice(steps(60))), cars: mean(cars.slice(steps(60))) };
    }) as [Cost, Cost];
    await annotate(`${four.ms.toFixed(2)} ms with four, ${ten.ms.toFixed(2)} ms with ten`);
    expect(four.cars).toBe(4);
    expect(ten.cars).toBeGreaterThan(9.5);
  }, 180_000);
});
