// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: the shape of a wooden ramp, how a car gets on it, and the rule that places ramps.
import { describe, expect, test } from "vitest";
import { collideCar, createCarCollisionGrid, hasRoom, isBlocked } from "../../../src/car/collision";
import type { CarState } from "../../../src/car/physics";
import { newCarSession, stepCarSession } from "../../../src/car/session";
import { redHatchback } from "../../../src/car/spec";
import {
  APRON,
  apronOf,
  leftRamp,
  nearWalk,
  placeRamps,
  rampAt,
  rampGround,
  rampObstacle,
  RAMP_COUNT,
  RAMP_SIZES,
  RAMP_SPACING,
  RAMP_WIDTH,
  withRamps,
  type Ramp,
  type RampSites,
} from "../../../src/street/ramps";
import { groundBefore, SIZES_BEFORE } from "./runUps";

/** Its low end is at (10, 20), and it rises towards +x. */
const ramp: Ramp = { x: 10, z: 20, heading: Math.PI / 2, length: 6, height: 1.5 };

describe("the shape", () => {
  test("it starts flat, gets steeper and ends in an edge", () => {
    const height = withRamps(() => 2, [ramp]);
    expect(height(9.9, 20)).toBe(2);
    expect(height(10, 20)).toBe(2);
    expect(height(13, 20)).toBeCloseTo(2.388641, 6);
    // The middle bends up only a little: 32 and 37 % steep here.
    expect((height(14, 20) - height(13.6, 20)) / 0.4).toBeCloseTo(0.32, 2);
    expect((height(15.3, 20) - height(14.9, 20)) / 0.4).toBeCloseTo(0.369, 2);
    expect(height(16, 20)).toBeCloseTo(3.5, 9);
    expect(height(16.1, 20)).toBe(2);
    expect(height(13, 20 + RAMP_WIDTH / 2 - 0.01)).toBeCloseTo(2.388641, 6);
    expect(height(13, 20 - RAMP_WIDTH / 2 - 0.01)).toBe(2);
    expect(rampAt([ramp], 13, 20)).toBe(ramp);
    expect(rampAt([ramp], 13, 30)).toBeUndefined();
  });

  test.each(RAMP_SIZES.map((size) => [size.length, size] as const))(
    "a ramp of %i m begins as flat as a kerb and ends 55 to 65 percent steep, and it never gets flatter",
    (length, size) => {
      const own: Ramp = { x: 0, z: 0, heading: 0, ...size };
      const height = withRamps(() => 0, [own]);
      const slope = (along: number) => (height(0, along + 0.005) - height(0, along - 0.005)) / 0.01;
      expect(height(0, 1)).toBeLessThan(0.06);
      expect(height(0, length)).toBeCloseTo(size.height, 9);
      expect(slope(length - 0.01)).toBeGreaterThan(0.55);
      expect(slope(length - 0.01)).toBeLessThan(0.65);
      let last = 0;
      for (let along = 0.05; along < length - 0.01; along += 0.05) {
        expect(slope(along)).toBeGreaterThan(last - 1e-9);
        // No kink: a wheel feels no edge on the way up.
        expect(slope(along) - last).toBeLessThan(0.03);
        last = slope(along);
      }
    },
  );

  test("a ramp that is built later counts from then on", () => {
    const ramps: Ramp[] = [];
    const height = withRamps(() => 1, ramps);
    expect(height(16, 20)).toBe(1);
    ramps.push(ramp);
    expect(height(16, 20)).toBeCloseTo(2.5, 9);
  });
});

describe("the earth over a hole before a ramp", () => {
  /** A hole 8 m wide and 40 cm deep, in the middle 4 m before the low end. */
  const hole = (x: number) => 1 - 0.4 * Math.max(0, 1 - Math.abs(x - 6) / 4);
  const apron = apronOf(ramp, hole);
  const filled: Ramp = { ...ramp, ...(apron && { apron }) };
  const height = withRamps(hole, [filled]);

  test("only a hole deeper than 10 cm gets it", () => {
    expect(apron).toEqual([1, 1]);
    expect(apronOf(ramp, () => 1)).toBeUndefined();
    expect(apronOf(ramp, (x) => 1 + (hole(x) - 1) * 0.24)).toBeUndefined();
    expect(apronOf(ramp, (x) => 1 + (hole(x) - 1) * 0.26)).toBeDefined();
    // A hump is no hole.
    expect(apronOf(ramp, (x) => 2 - hole(x))).toBeUndefined();
  });

  test("it is level up to the ramp and under it, thins out at its sides, and leaves a hump", () => {
    for (let x = 2; x <= 10; x += 0.5) expect(height(x, 20)).toBeCloseTo(1, 9);
    expect(height(13, 20)).toBeCloseTo(1.388641, 6);
    const side = 20 + RAMP_WIDTH / 2;
    expect(height(6, side)).toBeCloseTo(1, 9);
    expect(height(6, side + APRON.fade / 2)).toBeCloseTo(0.8, 9);
    expect(height(6, side + APRON.fade)).toBeCloseTo(0.6, 9);
    expect(rampGround(filled, -6, 0, 1.3)).toBe(1.3);
  });

  test("it begins without a step, also where the ground beside the middle is lower", () => {
    expect(rampGround(filled, -APRON.length - 0.01, 2, 0.5)).toBe(0.5);
    expect(rampGround(filled, -APRON.length, 2, 0.5)).toBe(0.5);
    expect(rampGround(filled, -APRON.length + APRON.fade / 2, 2, 0.5)).toBeCloseTo(0.75, 9);
    expect(rampGround(filled, -APRON.length + APRON.fade, 2, 0.5)).toBeCloseTo(1, 9);
  });
});

describe("a take-off over the edge of a ramp", () => {
  // The ramp rises to the east: its edge is at x = 16, and it is 4.6 m wide around z = 20.
  const step = (x: number, z: number, dx: number, dz = 0) =>
    leftRamp([{ ...ramp, x: 500 }, ramp], { x, z }, { x: x + dx, z: z + dz });

  test("is a step from the deck to the place behind its edge", () => {
    expect(step(15.9, 20, 0.5)).toBe(ramp);
    expect(step(15.9, 22.2, 0.5)).toBe(ramp);
  });

  test("is none on the deck, beside it, at the low end or from behind", () => {
    expect(step(15, 20, 0.5), "on the deck").toBeUndefined();
    expect(step(15.9, 22.2, 0.01, 0.2), "off its side").toBeUndefined();
    expect(step(15.9, 22.2, 0.2, 0.2), "over its corner to the side").toBeUndefined();
    expect(step(10.1, 20, -0.5), "back down").toBeUndefined();
    expect(step(16.2, 20, -0.5), "from behind onto it").toBeUndefined();
    expect(step(15.9, 23, 0.5), "alongside").toBeUndefined();
    expect(step(40, 20, 0.5), "on the ground").toBeUndefined();
  });
});

describe("a car at a ramp", () => {
  const { ring, passing } = rampObstacle(ramp);
  const grid = createCarCollisionGrid([ring], [], 12, "fence", passing);
  const groundAt = withRamps(() => 0, [ramp]);
  /** Drives 30 steps of 0.4 m along +x or another heading; returns the first contact. */
  const meets = (x: number, z: number, heading: number, above?: number) => {
    const at = (step: number): CarState => ({
      x: x + Math.sin(heading) * step * 0.4,
      z: z + Math.cos(heading) * step * 0.4,
      heading,
      speed: 24,
      steerAngle: 0,
      ...(above !== undefined && {
        flight: { y: above, climb: 0, above, top: above, seconds: 0, length: 0 },
      }),
    });
    for (let step = 0; step < 30; step++) {
      const { contact } = collideCar(grid, at(step), at(step + 1));
      if (contact) return contact.kind;
    }
    return undefined;
  };

  test("drives over it from the low end, and against its back and sides", () => {
    expect(meets(6, 20, Math.PI / 2)).toBeUndefined();
    expect(meets(6, 21, Math.PI / 2)).toBeUndefined();
    expect(meets(22, 20, -Math.PI / 2)).toBe("fence");
    expect(meets(15, 14, 0)).toBe("fence");
    expect(meets(15, 26, Math.PI)).toBe("fence");
  });

  test("a vehicle of 12 m gets on it and off it without a hit", () => {
    const long = { ...redHatchback, length: 12, width: 2.5 };
    const at = (step: number): CarState => ({
      ...{ x: step * 0.4, z: 20, heading: Math.PI / 2, speed: 24, steerAngle: 0 },
    });
    for (let step = 0; step < 80; step++) {
      const { contact } = collideCar(grid, at(step), at(step + 1), undefined, undefined, long);
      expect(contact).toBeUndefined();
    }
  });

  test("a vehicle put into its high part has no room, but one that stands there is not moved", () => {
    const at = (x: number, z: number): CarState => ({ x, z, heading: 0, speed: 0, steerAngle: 0 });
    // On the high part, behind its edge, before its low end, and well beside it.
    const room = ([x, z]: readonly [number, number]) => hasRoom(grid, at(x, z), redHatchback);
    const places = [
      [14.5, 20],
      [16.5, 20],
      [10.6, 20],
      [14.5, 25],
    ] as const;
    expect(places.map(room)).toEqual([false, false, true, true]);
    const stands = at(14.5, 20);
    expect(isBlocked(grid, stands, redHatchback)).toBe(false);
    expect(collideCar(grid, stands, stands)).toEqual({ car: stands });
  });

  test("rolls off its side after a crooked run-up without a crash", () => {
    for (const turn of [15, 25, 40, -25]) {
      const heading = Math.PI / 2 + (turn * Math.PI) / 180;
      for (const z of [18.5, 20, 21.5])
        for (const speed of [4, 12, 24]) {
          const start: CarState = { x: 7, z, heading, speed, steerAngle: 0 };
          let session = { ...newCarSession(start), car: start };
          const kinds: string[] = [];
          for (let step = 0; step < 240; step++) {
            const next = stepCarSession(
              session,
              { throttle: 0.5, steer: 0, brake: false, handbrake: false },
              grid,
              { spawn: start, road: { groundAt, surfaceAt: () => "other" } },
            );
            for (const event of next.events)
              // Only the fall to the ground may cost something.
              if (event.type === "crash" && event.crash.kind !== "ground")
                kinds.push(event.crash.kind);
            session = next.session;
          }
          expect([turn, z, speed, kinds]).toEqual([turn, z, speed, []]);
        }
    }
  });

  test("flies over it from every side when it is high enough", () => {
    expect(meets(22, 20, -Math.PI / 2, 1.3)).toBeUndefined();
    expect(meets(22, 20, -Math.PI / 2, 0.3)).toBe("fence");
  });
});

describe("a jump on level ground", () => {
  const open = createCarCollisionGrid([], []);
  /** The jumps of the red car over a ramp, from places within one step of its way. */
  const jumps = (length: number, groundAt: (x: number, z: number) => number, kmh: number) =>
    [0, 0.25, 0.5, 0.75].map((share) => {
      const start: CarState = {
        ...{ x: 0, z: -25 - (share * kmh) / 3.6 / 60, heading: 0, speed: kmh / 3.6, steerAngle: 0 },
      };
      const road = { groundAt, surfaceAt: () => "other" as const };
      const idle = { throttle: 0.4, steer: 0, brake: false, handbrake: false };
      let session = { ...newCarSession(start), car: start };
      while (session.car.z < length || session.car.flight) {
        const next = stepCarSession(session, idle, open, { spawn: start, road, ...road });
        session = next.session;
        const land = next.events.find((event) => event.type === "land");
        if (land?.type === "land") return { ...land, loss: 100 - session.damage.health };
      }
      throw new Error("it did not fly");
    });
  const least = (values: readonly number[]) => Math.min(...values);

  test.each([0, 1, 2])(
    "over size %i the red car flies 1.7 times as high and a quarter farther than over the old one",
    (index) => {
      const [size, was] = [RAMP_SIZES[index], SIZES_BEFORE[index]] as const;
      if (!size || !was) throw new Error("no such size");
      const place = { x: 0, z: 0, heading: 0 };
      const now = withRamps(() => 0, [{ ...place, ...size }]);
      const before = groundBefore({ ...place, ...was }, () => 0);
      const [after, old] = [jumps(size.length, now, 100), jumps(was.length, before, 100)];
      expect(least(after.map(({ top }) => top))).toBeGreaterThan(
        1.7 * least(old.map(({ top }) => top)),
      );
      expect(least(after.map(({ length }) => length))).toBeGreaterThan(
        1.25 * least(old.map(({ length }) => length)),
      );
      // It hardly matters where in a step the car passes the edge.
      const tops = after.map(({ top }) => top);
      expect(Math.max(...tops) / least(tops)).toBeLessThan(1.1);
      // 60 km/h costs nothing, 100 km/h a little.
      expect(jumps(size.length, now, 60).map(({ loss }) => loss)).toEqual([0, 0, 0, 0]);
      expect(Math.max(...after.map(({ loss }) => loss))).toBeLessThanOrEqual(8);
    },
  );
});

test("a path counts within reach of any of its points, also between its ends", () => {
  const near = nearWalk({
    xs: Float64Array.of(0, 100, 7),
    zs: Float64Array.of(0, 0, 50),
    edges: [
      { a: 0, b: 1, crossing: false, length: 100 },
      { a: 2, b: 2, crossing: false, length: 0 },
    ],
  });
  expect(near(50, 8, 9)).toBe(true);
  expect(near(50, 10, 9)).toBe(false);
  expect(near(-8, 0, 9)).toBe(true);
  expect(near(7, 58, 9)).toBe(true);
  expect(near(109.5, 0, 9)).toBe(false);
});

describe("the rule", () => {
  /** An empty meadow of 2 x 2 km. */
  const meadow: RampSites = {
    start: { x: 0, z: 0 },
    bounds: { xMin: -1000, xMax: 1000, zMin: -1000, zMax: 1000 },
    contains: (x, z) => Math.hypot(x, z) < 1000,
    surfaceAt: () => "other",
    groundAt: () => 0,
    isFree: () => true,
    nearPath: () => false,
  };

  test("places all ramps apart from each other, near the start first, always the same", () => {
    const ramps = placeRamps(meadow);
    expect(ramps).toHaveLength(RAMP_COUNT);
    expect(placeRamps(meadow)).toEqual(ramps);
    ramps.forEach((one, index) => {
      expect(RAMP_SIZES).toContainEqual({ length: one.length, height: one.height });
      for (const other of ramps.slice(0, index))
        expect(Math.hypot(one.x - other.x, one.z - other.z)).toBeGreaterThanOrEqual(RAMP_SPACING);
    });
    expect(new Set(ramps.map(({ height }) => height)).size).toBe(RAMP_SIZES.length);
    const [first] = ramps as [Ramp];
    expect(Math.hypot(first.x, first.z)).toBeGreaterThan(50);
    expect(Math.hypot(first.x, first.z)).toBeLessThan(120);
  });

  test("gives earth to a ramp behind a hole, and to no other one", () => {
    const [first] = placeRamps(meadow) as [Ramp];
    expect(first).not.toHaveProperty("apron");
    const groundAt = (x: number, z: number) => {
      const along =
        (x - first.x) * Math.sin(first.heading) + (z - first.z) * Math.cos(first.heading);
      return -0.3 * Math.max(0, 1 - Math.hypot(along + 5, x - first.x, z - first.z) / 9);
    };
    const ramps = placeRamps({ ...meadow, groundAt });
    expect(ramps.filter(({ apron }) => apron).map(({ x, z }) => [x, z])).toEqual([
      [first.x, first.z],
    ]);
  });

  test("keeps the way clear: no street, no slope, nothing solid, no path, inside the world", () => {
    const none = (change: Partial<RampSites>) => placeRamps({ ...meadow, ...change });
    expect(none({ surfaceAt: () => "carriageway" })).toEqual([]);
    expect(none({ groundAt: (x, z) => 2 * Math.sin(x / 5) + Math.cos(z / 7) })).toEqual([]);
    expect(none({ isFree: () => false })).toEqual([]);
    expect(none({ nearPath: () => true })).toEqual([]);
    expect(none({ contains: () => false })).toEqual([]);
  });

  /** A strip of grass 60 m wide: every way runs along it. */
  const strip: Partial<RampSites> = { contains: (x, z) => Math.abs(x) < 30 && Math.abs(z) < 1000 };

  test("no ramp stands on the way to another one or where a car lands behind it", () => {
    const seen = [placeRamps(meadow), placeRamps({ ...meadow, ...strip })];
    expect(seen.map((ramps) => ramps.length > 2)).toEqual([true, true]);
    for (const ramps of seen)
      for (const ramp of ramps)
        for (const other of ramps) {
          if (other === ramp) continue;
          const [dx, dz] = [other.x - ramp.x, other.z - ramp.z];
          const [sin, cos] = [Math.sin(ramp.heading), Math.cos(ramp.heading)];
          const [along, across] = [dx * sin + dz * cos, dx * cos - dz * sin];
          // A car may cross the edge 10 degrees off the way of the ramp.
          const wide = 12 + Math.max(0, along - ramp.length) * Math.tan(Math.PI / 18);
          const inWay = along > -40 && along < ramp.length + 225 && Math.abs(across) < wide;
          expect(inWay, JSON.stringify([ramp, other])).toBe(false);
        }
  });

  test("nothing solid stands beside the landing, where a crooked jump comes down", () => {
    const trees = (from: number) => ({ isFree: (x: number) => Math.abs(x) < from });
    // At the end of its landing such a car is 35 m beside the way.
    expect(placeRamps({ ...meadow, ...strip, ...trees(70) }).length).toBeGreaterThan(2);
    expect(placeRamps({ ...meadow, ...strip, ...trees(30) })).toEqual([]);
  });

  test("no ramp stands on bumps, which would lift a car before the edge", () => {
    const bumps = (deep: number) => (x: number, z: number) =>
      deep * (Math.sin(2.2 * x) + Math.sin(2.2 * z));
    expect(placeRamps({ ...meadow, groundAt: bumps(0.002) })).toHaveLength(RAMP_COUNT);
    expect(placeRamps({ ...meadow, groundAt: bumps(0.03) })).toEqual([]);
  });

  test("a lane of 3 m across the way is seen, wherever it lies", () => {
    let found = 0;
    const crossed: string[] = [];
    for (let at = 0; at < 360; at += 37) {
      const surfaceAt = (_: number, z: number) =>
        Math.abs(((z + 1080) % 360) - at) < 1.5 ? ("carriageway" as const) : ("other" as const);
      for (const { z, heading, length } of placeRamps({ ...meadow, ...strip, surfaceAt })) {
        found += 1;
        for (let along = -40; along <= length + 225; along += 0.5)
          if (surfaceAt(0, z + Math.cos(heading) * along) !== "other") crossed.push(`${at}: ${z}`);
      }
    }
    expect(crossed).toEqual([]);
    expect(found).toBeGreaterThan(10);
  });

  test("a street through the meadow is never on the way up or in the landing", () => {
    const street = (x: number) => Math.abs(x) < 4;
    const ramps = placeRamps({
      ...meadow,
      surfaceAt: (x) => (street(x) ? "carriageway" : "other"),
    });
    expect(ramps.length).toBeGreaterThan(5);
    for (const { x, heading } of ramps)
      for (let along = -30; along <= 230; along += 1)
        expect(street(x + Math.sin(heading) * along)).toBe(false);
  });
});
