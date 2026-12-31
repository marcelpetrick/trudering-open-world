// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059 on the shipped map: what is in the car grid, and what is free after a break for the
// player's car, a thrown traffic car, the police car and the walker. No house breaks at 200 km/h.
import { beforeAll, describe, expect, it } from "vitest";
import { collideCar } from "../../../src/car/collision";
import type { Breaks } from "../../../src/car/breakThrough";
import type { CarInput } from "../../../src/car/physics";
import { newCarSession, stepCarSession, type CarSession } from "../../../src/car/session";
import { redHatchback, tank } from "../../../src/car/spec";
import { gridWall } from "../../../src/car/wreckWall";
import { barrierPieces, pointOn } from "../../../src/street/barriers";
import { treeKind } from "../../../src/street/breakRules";
import { collectThings } from "../../../src/street/things";
import { loadRealWorld } from "../police/realWorld";

type World = ReturnType<typeof loadRealWorld>;
let world: World;
beforeAll(() => {
  world = loadRealWorld();
}, 60_000);

/** Drives from `before` metres in front of (x, z) to `after` metres behind it at `kmh`. */
function run(x: number, z: number, heading: number, kmh: number, before = 3, after = 3) {
  const at = (along: number) => ({
    x: x + Math.sin(heading) * along,
    z: z + Math.cos(heading) * along,
    heading,
    speed: kmh / 3.6,
    steerAngle: 0,
  });
  const from = at(-before);
  const result = collideCar(world.grid, from, at(after));
  const done =
    result.contact &&
    world.breakables.strike(result.obstacle, result.contact, {
      ...result.car,
      speed: from.speed,
      mass: redHatchback.mass,
      width: redHatchback.width,
    });
  return { result, done };
}

describe("a tank that turns between two houses (REQ-058)", () => {
  /** Here it just fits between two houses. Rounded to the centimetre it would stand in a wall. */
  const wedge = { x: -1583.1942061, z: 763.7407012647, heading: 6.4886576173 };
  /** Drives for some seconds from a session and returns the new one. */
  const drive = (session: CarSession, change: Partial<CarInput>, seconds: number) => {
    const input = { throttle: 0, steer: 0, brake: false, handbrake: false, ...change };
    let now = session;
    for (let tick = 0; tick < seconds * 60; tick++)
      now = stepCarSession(now, input, world.grid, { spawn: wedge, spec: tank }).session;
    return now;
  };

  it.each([1, -1])("drives out again after it turned with the throttle at %d", (throttle) => {
    // It turns left into the wall until it cannot move.
    const stuck = drive(newCarSession(wedge), { throttle, steer: 1 }, 4);
    expect(Math.hypot(stuck.car.x - wedge.x, stuck.car.z - wedge.z)).toBeLessThan(0.05);
    expect(stuck.car).toMatchObject({ speed: 0, steerAngle: 0 });
    // Straight ahead the way is free, and it can turn back to the other side.
    const out = drive(stuck, { throttle: 1 }, 10).car;
    expect(Math.hypot(out.x - wedge.x, out.z - wedge.z)).toBeGreaterThan(20);
    expect(drive(stuck, { steer: -1 }, 4).car.heading).toBeLessThan(wedge.heading - 0.5);
  });
});

describe("REQ-059 the shipped map", () => {
  it("has the counts of the list in tech.md", () => {
    const count = (names: readonly string[]) =>
      Object.fromEntries(
        [...new Set(names)]
          .sort()
          .map((name) => [name, names.filter((other) => other === name).length]),
      );
    // The 105 mapped fences have 347 straight pieces. One end of fence 18 is so short that it goes
    // with its gate. Each of the seven nets is one piece. Of the 30 openings 27 have leaves: 24 have
    // two, the two narrow ones and the one at the end of fence 18 have one.
    expect(count(barrierPieces(world.street).map(({ kind }) => kind))).toEqual({
      fence: 347 - 1 + 7 + (24 * 2 + 3),
      hedge: 1410,
    });
    expect(count(collectThings(world.street).map(({ kind }) => kind))).toEqual({
      bench: 290,
      bikeStand: 74,
      bin: 177,
      busShelter: 42,
      camera: 2,
      floodlight: 8,
      // The sports ground has 18 goals and 5 hoops, the three school yards have the others.
      goal: 18 + 6,
      hoop: 5 + 6,
      mat: 2,
      play: 11,
      postBox: 19,
      table: 3,
    });
    expect(count(world.trees.map(({ height }) => treeKind(height)))).toEqual({
      bigTree: 23017,
      smallTree: 8085,
    });
    expect(world.rings).toHaveLength(17_493);
  });

  it("opens a real hedge and a real fence for the car, thrown cars and the police", () => {
    const pieces = barrierPieces(world.street);
    for (const kind of ["hedge", "fence"] as const) {
      // The first long piece with room on both sides.
      const opened = pieces.some((piece) => {
        if (piece.kind !== kind || piece.length < 8 || !piece.halfWidth) return false;
        const [x, z] = pointOn(piece, piece.length / 2);
        const heading = Math.atan2(piece.b[1] - piece.a[1], -(piece.b[0] - piece.a[0]));
        const back = { x: x - Math.sin(heading) * 3, z: z - Math.cos(heading) * 3, heading };
        const ahead = { x: x + Math.sin(heading) * 3, z: z + Math.cos(heading) * 3, heading };
        const wall = gridWall(() => world.grid);
        if (!wall(back, ahead)) throw new Error("The map must stop a car at its barrier");
        const { done } = run(x, z, heading, 40);
        if (done?.barrier === undefined || wall(back, ahead)) return false;
        // The police car sweeps the same grid (src/police/drive.ts).
        expect(run(x, z, heading, 40).result.contact).toBeUndefined();
        return true;
      });
      expect(opened).toBe(true);
    }
  });

  it.each([
    ["the hedge", -52.6, -102.285, 1.74879],
    ["the fence", 217.93, -914.18, 2.45991],
  ] as const)("lets a car through a hedge with a fence, %s first, at 10 km/h (CR-14)", (...at) => {
    // At the Turnerschule the fence is inside the hedge; at the other place it stands 1 m before it.
    const [first, x, z, heading] = at;
    const { breakables } = world;
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const spawn = { x: x - 4 * sin, z: z - 4 * cos, heading };
    const start = newCarSession(spawn);
    let now: CarSession = { ...start, car: { ...start.car, speed: 10 / 3.6 } };
    const input = { throttle: 0, steer: 0, brake: false, handbrake: false };
    const kinds: string[] = [];
    const breaks: Breaks = (obstacle, contact, car, earlier, { mass, width }) => {
      const done = breakables.strike(obstacle, contact, { ...car, mass, width }, earlier);
      if (done) kinds.push(done.kind);
      return done;
    };
    for (let tick = 0; tick < 240; tick++)
      now = stepCarSession(now, input, breakables.grid, { spawn, breaks }).session;
    expect(`the ${kinds[0]}`).toBe(first);
    // At a corner the hedge has more than one piece.
    expect(new Set(kinds)).toEqual(new Set(["fence", "hedge"]));
    const past = (now.car.x - x) * sin + (now.car.z - z) * cos;
    expect(past).toBeGreaterThan(redHatchback.length / 2);
  });

  /**
   * The gates of the Turnerschule and the Markgrafenschule for a car: the fence, the place, the width
   * and how far (m) east of the middle the car drives. Beside three gates a surveyed tree stands, so
   * the car keeps to the west there. The gate of 2 m at (-66.74, -89.35) is for people: a mapped
   * fence stands 4 m in front of it.
   */
  const SCHOOL_GATES = [
    [31, 78.58, 192.74, 4, -0.5],
    [33, -54.97, -99.03, 3.6, 0],
    [37, -32.51, -123.55, 3, -0.45],
    [39, 22.69, -66.11, 3, -0.45],
    [6, -1535.98, 253.51, 3, 0],
    [7, -1439.54, 379.17, 3, 0],
  ] as const;

  it.each(SCHOOL_GATES)("fence %d has an open gate at (%d, %d)", (line, x, z, width, east) => {
    // The ends of the fence beside the gate, from west to east.
    const posts = barrierPieces(world.street)
      .filter((piece) => piece.line === world.street.hedges.length + line)
      .flatMap(({ a, b }) => [a, b])
      .filter((p) => Math.abs(Math.hypot(p[0] - x, p[1] - z) - width / 2) < 0.06)
      .sort((p, q) => p[0] - q[0]);
    const [a, b] = [posts[0], posts.at(-1)];
    if (!a || !b) throw new Error("The gate needs two posts");
    const gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
    expect(gap).toBeCloseTo(width, 1);
    const heading = Math.atan2(b[1] - a[1], a[0] - b[0]);
    /** A slow car, so many metres east of the middle of the gate. */
    const drive = (along: number, way = heading, kmh = 10) => {
      const share = 0.5 + along / gap;
      return run(a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, way, kmh);
    };
    expect(drive(east).result.contact).toBeUndefined();
    expect(drive(east, heading + Math.PI).result.contact).toBeUndefined();
    // The tests before have torn some of these fences, which then give way for 3 s.
    world.breakables.step(3);
    // At the post it does not get through, slower than the bump that breaks the fence.
    const { result, done } = drive(-width / 2, heading, 1.9);
    expect(result.contact?.kind).toBe("fence");
    expect(done).toBeUndefined();
  });

  it("fells a real tree: the car, the police and the walker pass where it stood", () => {
    const open = world.trees.find(({ x, z, height }) => {
      if (height < 9 || world.collider.insideFootprint(x, z)) return false;
      const { result, done } = run(x, z, 0, 80);
      return done?.fallen?.tree !== undefined && !run(x, z, 0, 80).result.contact && result.contact;
    });
    if (!open) throw new Error("The map needs a tree that stands alone");
    const { x, z } = open;
    expect(world.collider.resolve(x, z - 1, x, z, 0.35)).not.toEqual({ x, z });
    world.collider.removeTrunk(x, z);
    expect(world.collider.resolve(x, z - 1, x, z, 0.35)).toEqual({ x, z });
    expect(world.collider.clearance(x, z, 0.35)).toBe(0.35);
  });

  it("no house breaks at 200 km/h", () => {
    let houses = 0;
    // Every 60th of the 17,493 outlines, all over the map.
    for (const ring of world.rings.filter((_, i) => i % 60 === 0)) {
      const [a, b] = ring;
      if (!a || !b || Math.hypot(b.x - a.x, b.z - a.z) < 4) continue;
      const heading = Math.atan2(-(b.z - a.z), b.x - a.x);
      const { result, done } = run((a.x + b.x) / 2, (a.z + b.z) / 2, heading, 200, 2.6, 0);
      if (result.contact?.kind !== "building") continue;
      expect(done).toBeUndefined();
      houses += 1;
    }
    expect(houses).toBeGreaterThan(100);
  }, 60_000);
});
