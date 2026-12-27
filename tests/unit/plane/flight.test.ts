// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-057: the toy airplane flies, banks and climbs, and never gets into anything solid.
import { BoxGeometry } from "three";
import { describe, expect, it } from "vitest";
import { STEP } from "../../../src/game/walker";
import {
  CEILING,
  FAST_SPEED,
  IDLE,
  PLANE_RADIUS,
  SPEED,
  blendPlane,
  bumpStrength,
  launchPlane,
  newPlane,
  stepPlane,
  type PlaneInput,
} from "../../../src/plane/flight";
import { TRUNK_RADIUS } from "../../../src/game/collision";
import type { SolidSource } from "../../../src/plane/solids";
import { treeVariants } from "../../../src/trees/variants";
import { createStandstill, DIVE, FULL, fly, house, inBox, solidsOf } from "./fixtures";

const open = { solids: solidsOf({}) };
function run(input: PlaneInput, steps: number, y = 50) {
  const plane = newPlane(0, y, 0, 0);
  for (let step = 0; step < steps; step++) stepPlane(plane, input, open);
  return plane;
}
const speedOf = ({ vx, vy, vz }: { vx: number; vy: number; vz: number }) => Math.hypot(vx, vy, vz);

describe("REQ-057 flying", () => {
  it("hovers in place without input", () => {
    const plane = run(IDLE, 600);
    expect([plane.x, plane.y, plane.z, plane.heading]).toEqual([0, 50, 0, 0]);
    expect(plane.power).toBeGreaterThan(0);
  });

  it("flies ahead, faster with Shift, and slowly backwards", () => {
    expect(run({ ...FULL, fast: false }, 600).vz).toBeCloseTo(SPEED, 2);
    expect(run(FULL, 600).vz).toBeCloseTo(FAST_SPEED, 2);
    const back = run({ ...FULL, forward: -1 }, 600);
    expect(back.vz).toBeLessThan(-5);
    expect(back.vz).toBeGreaterThan(-SPEED / 2);
    // Half a touch stick flies at half the speed; two keys and the stick do not add up.
    expect(run({ ...IDLE, forward: 0.5 }, 600).vz).toBeCloseTo(SPEED / 2, 2);
    expect(run({ ...IDLE, forward: 2 }, 600).vz).toBeCloseTo(SPEED, 2);
  });

  it("REQ-057 CR-19 reaches 200 km/h with Shift and covers 500 m in 9 s", () => {
    const plane = newPlane(0, 50, 0, 0);
    const kmh = () => speedOf(plane) * 3.6;
    const go = (steps: number) => {
      for (let step = 0; step < steps; step++) stepPlane(plane, FULL, open);
    };
    // 199 km/h after 3.32 s and 150 m.
    go(198);
    expect(kmh()).toBeLessThan(199);
    go(3);
    expect(kmh()).toBeGreaterThan(199);
    expect(plane.z).toBeGreaterThan(145);
    expect(plane.z).toBeLessThan(155);
    go(39);
    const { z } = plane;
    go(540);
    expect(Math.abs(plane.z - z - 500)).toBeLessThan(1);
    expect(kmh()).toBeCloseTo(200, 1);
    // Level flight, and never faster.
    expect(plane.y).toBe(50);
    expect(kmh()).toBeLessThanOrEqual(200);
  });

  it("turns right with D and left with A, and banks into the turn", () => {
    const right = run({ ...FULL, turn: 1 }, 30);
    // Seen from above with north up, heading 0 is south, so right is west (-x).
    expect(right.heading).toBeLessThan(-0.3);
    expect(right.x).toBeLessThan(0);
    expect(right.bank).toBeGreaterThan(0.3);
    const left = run({ ...FULL, turn: -1 }, 30);
    expect(left.heading).toBeCloseTo(-right.heading, 12);
    expect(left.bank).toBeCloseTo(-right.bank, 12);
  });

  it("lifts the nose to climb and lowers it to sink", () => {
    const up = run({ ...FULL, rise: 1 }, 60);
    expect(up.y).toBeGreaterThan(55);
    expect(up.pitch).toBeGreaterThan(0.1);
    const down = run({ ...FULL, rise: -1 }, 60);
    expect(down.y).toBeLessThan(45);
    expect(down.pitch).toBeLessThan(-0.1);
  });

  it("stops climbing at the ceiling", () => {
    const plane = run({ ...IDLE, rise: 1 }, 1800, CEILING - 20);
    expect(plane.y).toBeGreaterThan(CEILING - 1);
    expect(plane.y).toBeLessThan(CEILING + 6);
  });

  it("gives the same flight for the same input, and draws between two steps", () => {
    const input = { forward: 1, turn: 0.4, rise: 0.3, fast: true };
    const plane = run(input, 90);
    expect(plane).toEqual(run(input, 90));
    const pose = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, bank: 0 };
    expect(blendPlane(plane, 1, pose)).toMatchObject({ x: plane.x, y: plane.y, z: plane.z });
    const before = run(input, 89);
    expect(blendPlane(plane, 0, pose)).toEqual({
      x: before.x,
      y: before.y,
      z: before.z,
      heading: before.heading,
      pitch: before.pitch,
      bank: before.bank,
    });
    expect(blendPlane(plane, 0.5, pose).z).toBeCloseTo((before.z + plane.z) / 2, 10);
  });

  it("keeps inside the limit of the world", () => {
    const plane = newPlane(0, 20, 0, 0);
    const world = {
      solids: solidsOf({}),
      limit: (spot: { x: number; z: number }) => {
        spot.z = Math.min(spot.z, 10);
      },
    };
    for (let step = 0; step < 120; step++) {
      stepPlane(plane, FULL, world);
      expect(plane.z).toBeLessThanOrEqual(10);
    }
    // It meets the edge like a wall: it flies on along it, and touches nothing to shake the view.
    expect(plane.z).toBeGreaterThan(5);
    expect(Math.abs(plane.x)).toBeGreaterThan(20);
    expect(plane.bump).toBe(0);
  });

  it("shakes a little on a hit, and not while it slides", () => {
    expect(bumpStrength(2)).toBe(0);
    expect(bumpStrength(12)).toBeGreaterThan(0.2);
    expect(bumpStrength(100)).toBe(1);
  });
});

describe("REQ-057 the plane never gets into anything", () => {
  it("dives into the ground at top speed and flies on above it", () => {
    const { plane, hardest } = fly({ x: 0, y: 40, z: 0 }, DIVE, {}, 600, (_x, y) => {
      expect(y).toBeGreaterThanOrEqual(PLANE_RADIUS - 1e-3);
    });
    expect(plane.y).toBeLessThan(PLANE_RADIUS + 0.1);
    expect(hardest).toBeGreaterThan(8);
    expect(plane.vz).toBeGreaterThan(SPEED);
  });

  it("slides up a slope", () => {
    const groundAt = (_x: number, z: number) => Math.max(0, z - 20);
    const { plane } = fly({ x: 0, y: 3, z: 0 }, FULL, { groundAt }, 240, (x, y, z) => {
      // On a slope of 45° the ball clears the ground along its slanted normal too.
      const above = y - groundAt(x, z);
      expect(above / (z > 22 ? Math.SQRT2 : 1)).toBeGreaterThan(0.95 * PLANE_RADIUS);
    });
    expect(plane.z).toBeGreaterThan(40);
  });

  it("stops at a cliff that is too steep to slide up", () => {
    const groundAt = (_x: number, z: number) => (z > 20 ? 30 : 0);
    const { plane } = fly({ x: 0, y: 3, z: 0 }, FULL, { groundAt }, 240, (x, y, z) => {
      expect(y).toBeGreaterThan(groundAt(x, z));
    });
    expect(plane.z).toBeLessThan(20);
    expect(speedOf(plane)).toBeLessThan(FAST_SPEED);
  });

  it("does not hop onto a ledge higher than its own radius", () => {
    const groundAt = (_x: number, z: number) => (z > 20 ? 3 : 0);
    let last = 1.2;
    fly({ x: 0, y: last, z: 0 }, FULL, { groundAt }, 240, (_x, y) => {
      expect(Math.abs(y - last)).toBeLessThan(PLANE_RADIUS);
      last = y;
    });
  });

  it("tests a place at least every 0.35 m of its way", () => {
    const solids = solidsOf({});
    const tested: number[] = [];
    const plane = newPlane(0, 50, 0, 0);
    const watched = {
      ...solids,
      touch: (x: number, y: number, z: number, radius: number) => {
        tested.push(z);
        return solids.touch(x, y, z, radius);
      },
    };
    for (let step = 0; step < 300; step++) stepPlane(plane, FULL, { solids: watched });
    const gaps = tested.slice(1).map((z, i) => z - (tested[i] as number));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(0.35);
    expect(Math.max(...gaps)).toBeGreaterThan(0.2);
  });

  const block = { x0: -8, x1: 8, z0: 30, z1: 44, top: 9 };
  it("bounces off a house wall and slides along it", () => {
    const outside = (x: number, y: number, z: number) => {
      expect(inBox(block, x, y, z)).toBe(false);
      if (Math.abs(x) < 8) expect(z).toBeLessThan(30 - PLANE_RADIUS + 1e-3);
    };
    const source = { houses: [house(block)] };
    const { hardest } = fly({ x: 0, y: 5, z: 0 }, FULL, source, 300, outside);
    expect(hardest).toBeGreaterThan(20);
    // At an angle it slips along the wall and past the corner of the house.
    const past = fly({ x: 0, y: 5, z: 20, heading: 0.9 }, FULL, source, 120, (x, y, z) => {
      expect(inBox(block, x, y, z)).toBe(false);
    });
    expect(past.plane.x).toBeGreaterThan(10);
  });

  it("lands on a flat roof from above and slides off its edge", () => {
    const source = { houses: [house(block)] };
    let lowest = Infinity;
    fly({ x: 0, y: 40, z: 32 }, { ...DIVE, forward: 0 }, source, 300, (x, y, z) => {
      expect(inBox(block, x, y, z)).toBe(false);
      lowest = Math.min(lowest, y);
    });
    expect(lowest).toBeCloseTo(9 + PLANE_RADIUS, 2);
    const off = fly({ x: 0, y: 40, z: 32 }, DIVE, source, 300, (x, y, z) => {
      expect(inBox(block, x, y, z)).toBe(false);
    });
    expect(off.plane.y).toBeLessThan(2);
  });

  it("does not fly through a thin board at top speed", () => {
    const board = { x0: -20, x1: 20, z0: 30, z1: 30.02, top: 30 };
    fly({ x: 0, y: 5, z: 0 }, FULL, { houses: [house(board)] }, 300, (_x, _y, z) => {
      expect(z).toBeLessThan(30);
    });
  });

  it("stays out of both houses in the corner between them", () => {
    const west = { x0: -20, x1: 0, z0: 0, z1: 40, top: 12 };
    const south = { x0: 0, x1: 40, z0: 30, z1: 50, top: 12 };
    const source = { houses: [house(west), house(south)] };
    const heading = -Math.PI / 4;
    const { plane } = fly({ x: 20, y: 5, z: 10, heading }, FULL, source, 600, (x, y, z) => {
      expect(inBox(west, x, y, z) || inBox(south, x, y, z)).toBe(false);
      // Beside a wall the ball keeps its radius away; past its end the plane may fly round it.
      if (z > 0) expect(x).toBeGreaterThan(PLANE_RADIUS - 1e-3);
      if (x > 0) expect(z).toBeLessThan(30 - PLANE_RADIUS + 1e-3);
    });
    // It does not hang there: it turns round by itself and flies out again.
    expect(Math.hypot(plane.x - 1, plane.z - 29)).toBeGreaterThan(20);
  });

  /** The longest standstill in seconds while the keys are held. */
  const hang = (
    from: Parameters<typeof fly>[0],
    input: PlaneInput,
    source: Partial<SolidSource>,
  ) => {
    const standstill = createStandstill();
    let longest = 0;
    const { plane } = fly(from, input, source, 1200, (x, y, z) => {
      longest = standstill({ x, y, z }, true);
    });
    return { plane, longest };
  };

  it("flies out of a dead end again", () => {
    // Two walls run together, 2.2 m apart at the open end; the ball is 2.1 m wide.
    const west = house({ x0: -8, x1: 0, z0: 0, z1: 40, top: 30 }).rotateY(0.06);
    const east = house({ x0: 2.4, x1: 10, z0: 0, z1: 40, top: 30 }).rotateY(-0.02);
    for (const wall of [west, east]) wall.computeBoundingSphere();
    for (const input of [FULL, DIVE, { ...FULL, fast: false }]) {
      const { longest } = hang({ x: 1.2, y: 5, z: -12 }, input, { houses: [west, east] });
      expect(longest).toBeLessThanOrEqual(0.5);
    }
  });

  it("flies out from under a low roof that slants down to the ground", () => {
    const shed = new BoxGeometry(12, 0.2, 14).toNonIndexed();
    // Its underside is 4 m high at the open end and meets the ground at the other.
    shed.rotateX(0.3).translate(0, 2, 20).computeBoundingSphere();
    for (const x of [0, 2, -3]) {
      const { longest } = hang({ x, y: 1.2, z: 0 }, DIVE, { houses: [shed] });
      expect(longest, `from ${x}`).toBeLessThanOrEqual(0.5);
    }
  });

  it("stays in a cage that has no way out, and rattles in it", () => {
    const walls = [
      { x0: -5, x1: -1.2, z0: -5, z1: 5, top: 9 },
      { x0: 1.2, x1: 5, z0: -5, z1: 5, top: 9 },
      { x0: -5, x1: 5, z0: -5, z1: -1.2, top: 9 },
      { x0: -5, x1: 5, z0: 1.2, z1: 5, top: 9 },
    ];
    fly({ x: 0, y: 3, z: 0 }, FULL, { houses: walls.map(house) }, 300, (x, _y, z) => {
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThan(0.16);
    });
  });

  it("goes back from place to place when nothing in between is free", () => {
    const solids = solidsOf({});
    const plane = newPlane(0, 50, 0, 0);
    for (let step = 0; step < 120; step++) stepPlane(plane, FULL, { solids });
    const { z } = plane;
    const shut = { ...solids, touch: () => 1 };
    const path = [z];
    // It hangs for a quarter of a second, then it is back on the way that it came.
    for (let step = 0; step < 24; step++) {
      stepPlane(plane, FULL, { solids: shut });
      path.push(plane.z);
    }
    expect(path[14]).toBe(z);
    expect(plane.z).toBeLessThan(z - 2);
    expect(plane.x).toBe(0);
    const jumps = path.slice(1).map((place, i) => (path[i] as number) - place);
    expect(Math.min(...jumps)).toBe(0);
    expect(Math.max(...jumps)).toBeLessThanOrEqual(PLANE_RADIUS);
  });

  it("slides along a roof that W cannot push it up against C", () => {
    const groundAt = (_x: number, z: number) => Math.max(0, 0.8 * (z - 20));
    for (const input of [DIVE, { ...DIVE, fast: false }]) {
      expect(hang({ x: 0, y: 3, z: 0 }, input, { groundAt }).longest).toBeLessThanOrEqual(0.5);
    }
  });

  it("flies on after every hit: it slides off to the side of what it hit", () => {
    const onward = (source: Parameters<typeof fly>[2], input: PlaneInput, x = 0) => {
      const places: number[][] = [];
      fly({ x, y: 6, z: 0 }, input, source, 420, (...place) => places.push(place));
      const [a, b] = [places[299], places[419]] as [number[], number[]];
      return Math.hypot((b[0] as number) - (a[0] as number), (b[2] as number) - (a[2] as number));
    };
    for (const input of [FULL, DIVE]) {
      expect(onward({ houses: [house(block)] }, input)).toBeGreaterThan(20);
      // Low crowns form a wedge with the ground, bushes a bowl.
      for (let variant = 0; variant < treeVariants.length; variant++) {
        for (const height of [2, 9, 16]) {
          for (const x of [0, 0.7]) {
            const plants = [{ x: 0, z: 30, height, kind: 1, variant } as const];
            const label = `variant ${variant}, ${height} m high, ${x} m beside, ${input.rise}`;
            expect(onward({ plants }, input, x), label).toBeGreaterThan(20);
          }
        }
      }
    }
  });

  it("leaves the turn to the player while something is in the way", () => {
    const { plane } = fly(
      { x: 0, y: 5, z: 0, heading: 0.1 },
      { ...FULL, turn: 0.2 },
      { houses: [house(block)] },
      90,
      () => undefined,
    );
    expect(plane.heading).toBeCloseTo(run({ ...FULL, turn: 0.2 }, 90).heading + 0.1, 10);
  });

  it("slides along a wall to the side that the player steers to", () => {
    const solids = solidsOf({ houses: [house(block)] });
    for (const turn of [1, -1]) {
      // The nose leans to the other side, so without a rudder it slides that way.
      const plane = newPlane(0, 5, 20, 0.3 * turn);
      for (let step = 0; step < 40; step++) stepPlane(plane, FULL, { solids });
      const { x } = plane;
      expect(plane.vx * turn).toBeGreaterThan(1);
      // Right is -x here, because the plane flies south.
      for (let step = 0; step < 40; step++) stepPlane(plane, { ...FULL, turn }, { solids });
      expect((plane.x - x) * turn).toBeLessThan(0);
    }
  });

  const oak = { x: 0, z: 30, height: 20, kind: 1, variant: 1 } as const;
  it("bounces off a trunk", () => {
    fly({ x: 0, y: 2, z: 0 }, FULL, { plants: [oak] }, 300, (x, y, z) => {
      if (y < 3) expect(Math.hypot(x, z - 30)).toBeGreaterThan(PLANE_RADIUS + TRUNK_RADIUS / 2);
    });
  });

  it("bounces off a crown from the side and from above", () => {
    // Well inside the drawn leaves: 30 % of the height around the middle of the crown.
    const inCrown = (x: number, y: number, z: number) =>
      Math.hypot(x, (y - 12.5) * 1.1, z - 30) < 6;
    const { hardest } = fly({ x: 0, y: 12, z: 0 }, FULL, { plants: [oak] }, 300, (x, y, z) => {
      expect(inCrown(x, y, z)).toBe(false);
    });
    expect(hardest).toBeGreaterThan(20);
    const down = { ...DIVE, forward: 0 };
    fly({ x: 0, y: 50, z: 30 }, down, { plants: [oak] }, 300, (x, y, z) => {
      expect(inCrown(x, y, z)).toBe(false);
    });
  });
});

describe("REQ-057 take-off", () => {
  const settle = (source: Parameters<typeof solidsOf>[0], input = IDLE) => {
    const solids = solidsOf(source);
    const plane = launchPlane({ x: 0, z: 0 }, 0.5, { solids });
    const start = { ...plane };
    for (let step = 0; step < 600; step++) stepPlane(plane, input, { solids });
    return { start, plane };
  };

  it("starts where the player stands and climbs by itself", () => {
    const { start, plane } = settle({});
    expect([start.x, start.z, start.heading]).toEqual([0, 0, 0.5]);
    expect(start.y).toBeLessThan(4);
    expect([plane.x, plane.z]).toEqual([0, 0]);
    expect(plane.y).toBeGreaterThan(10);
    expect(plane.y).toBeLessThan(16);
  });

  it("gains at least 3 m in 0.75 s", () => {
    const solids = solidsOf({});
    const plane = launchPlane({ x: 0, z: 0 }, 0, { solids });
    const { y } = plane;
    for (let time = 0; time < 0.75; time += STEP) stepPlane(plane, FULL, { solids });
    expect(plane.y - y).toBeGreaterThan(3);
  });

  it("climbs clear of the roofs around", () => {
    const tall = house({ x0: 6, x1: 16, z0: -5, z1: 5, top: 22 });
    expect(settle({ houses: [tall] }).plane.y).toBeGreaterThan(22 + PLANE_RADIUS);
  });

  it("leaves the climb to the player who sinks or rises", () => {
    const { plane } = settle({}, { ...IDLE, rise: -1 });
    expect(plane.y).toBeCloseTo(PLANE_RADIUS, 2);
  });

  it("starts beside a tree or a roof that covers the player", () => {
    const covers = [
      { plants: [{ x: 0.5, z: 0, height: 9, kind: 1, variant: 1 } as const] },
      { houses: [house({ x0: -3, x1: 3, z0: -3, z1: 3, top: 8 })] },
    ];
    for (const source of covers) {
      const { start, plane } = settle(source);
      const away = Math.hypot(start.x, start.z);
      expect(away).toBeGreaterThan(2);
      expect(away).toBeLessThan(12);
      expect(plane.y).toBeGreaterThan(10);
    }
  });

  it("starts above the tree tops in a dense wood, and above a roof without end", () => {
    const plants = [];
    for (let x = -40; x <= 40; x += 4) {
      for (let z = -40; z <= 40; z += 4) {
        plants.push({ x, z, height: 20, kind: 1, variant: 1 } as const);
      }
    }
    expect(settle({ plants }).start.y).toBeGreaterThan(20);
    const hall = house({ x0: -60, x1: 60, z0: -60, z1: 60, top: 15 });
    expect(settle({ houses: [hall] }).start.y).toBeGreaterThan(15 + PLANE_RADIUS);
  });
});
