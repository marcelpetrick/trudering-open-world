// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058, REQ-071: the nearest free place for a vehicle: what counts, and what never does.
import { describe, expect, it, vi } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { bus } from "../../../src/car/busSpec";
import { redHatchback, tank, type VehicleSpec } from "../../../src/car/spec";
import { GARAGE } from "../../../src/city/garage/site";
import { TRUNK_RADIUS } from "../../../src/game/collision";
import {
  freePlace,
  isClearOf,
  standsFree,
  type FreePlaceWorld,
  type Wish,
} from "../../../src/game/freePlace";
import { PONDS, RAILWAY } from "../../../src/game/keepOff";
import { allAtOnce } from "../../../src/guard/steps";
import type { Pose, RoadGraph } from "../../../src/npc/graph";
import { clearOfWalls, type Solid } from "../../../src/police/space";
import { graphOf, lane } from "../npc/fixtures";
import { flatParking, type FlatField } from "./flatParking";

type Ring = [number, number][];
const box = (x0: number, z0: number, x1: number, z1: number): Ring => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
/** Four walls of 0.4 m round (x, z), so far away. */
const yard = (half: number, x = 0, z = 0): Ring[] => {
  const out = half + 0.4;
  return [
    box(x - out, z - out, x - half, z + out),
    box(x + half, z - out, x + out, z + out),
    box(x - half, z - out, x + half, z - half),
    box(x - half, z + half, x + half, z + out),
  ];
};
/** A street eastwards along z. */
const street = (z: number): RoadGraph =>
  graphOf([
    lane(
      [
        [-200, z],
        [200, z],
      ],
      50,
      [],
      { to: 0 },
    ),
  ]);
const standing = (x: number, z: number, halfWidth: number, halfLength: number): Solid => ({
  ...{ x, z, heading: 0, speed: 0, halfLength, halfWidth },
});
const sizeOf = ({ length, width }: VehicleSpec) => ({ long: length / 2, wide: width / 2 });
const CAR = sizeOf(redHatchback);

interface Asked extends FlatField, Partial<Wish> {
  readonly walls?: readonly Ring[];
  readonly trees?: readonly [x: number, z: number][];
}
const worldOf = ({ walls = [], trees = [], ...field }: Asked = {}): FreePlaceWorld => {
  const grid = createCarCollisionGrid(
    walls,
    trees.map(([x, z]) => ({ x, z, radius: TRUNK_RADIUS })),
  );
  return flatParking({ grid: () => grid, ...field }).world;
};
const steps = (asked: Asked) => {
  const { from = { x: 0, z: 0 }, size = CAR, bodies = () => [] } = asked;
  return freePlace(worldOf(asked), { from, size, bodies });
};
const search = (asked: Asked) => allAtOnce(steps(asked));
/** The place that there is. */
const placeOf = (asked: Asked) => search(asked) as Pose;
const way = ({ x, z }: Pose, from = { x: 0, z: 0 }) => Math.hypot(x - from.x, z - from.z);
/** The angle between a pose and a line along `heading`, in degrees. */
const bend = (pose: Pose, heading: number) =>
  (Math.asin(Math.abs(Math.sin(pose.heading - heading))) * 180) / Math.PI;

describe("the nearest place", () => {
  it("is the one asked for when it is free", () => {
    expect(placeOf({})).toEqual({ x: 0, z: 0, heading: 0 });
  });

  it("is beside a wall that is in the way, and else along the street", () => {
    const wall = box(-0.2, -30, 0.2, 30);
    const place = placeOf({ walls: [wall], graph: street(40) });
    expect(way(place)).toBeLessThanOrEqual(3);
    // Beside the wall, but across the street, there is a place that is 1.5 m nearer.
    expect(Math.abs(place.x)).toBeGreaterThanOrEqual(0.2 + CAR.wide + 0.2);
    expect(bend(place, Math.PI / 2)).toBeCloseTo(0, 6);
    const free = placeOf({ bodies: () => [standing(0, 0, 0.3, 0.3)], graph: street(40) });
    expect(bend(free, Math.PI / 2)).toBeCloseTo(0, 6);
  });

  it("is on the same side of a fence, but not at any price", () => {
    const fence = box(0.6, -40, 0.7, 40);
    const taken = (far: number) => () => [standing(-far / 2 + 0.3, 0, far / 2, 60)];
    // The other side is about 3 m away, this one 11 m; then 21 m.
    expect(placeOf({ walls: [fence], bodies: taken(9) }).x).toBeLessThan(-9);
    expect(placeOf({ walls: [fence], bodies: taken(19) }).x).toBeGreaterThan(0.7);
    // From between two walls nobody can tell the side.
    const tight = [fence, box(-0.7, -40, -0.6, 40)];
    expect(way(placeOf({ walls: tight }))).toBeLessThan(4);
  });

  it("is on a lane, with the heading of the lane", () => {
    const surfaceAt = (_x: number, z: number) => (Math.abs(z) < 3 ? "carriageway" : "other");
    const place = placeOf({ graph: street(1), surfaceAt, bodies: () => [standing(0, 1, 1, 1)] });
    expect(place.z).toBeCloseTo(1, 9);
    expect(place.heading).toBeCloseTo(Math.PI / 2, 9);
    expect(way(place)).toBeLessThan(6);
  });

  it("stays on the street rather than in the front garden, when it begins there", () => {
    const surfaceAt = (_x: number, z: number) => (Math.abs(z) < 3 ? "carriageway" : "other");
    // The garden is 5 m away, the next place on the lane about 9 m.
    const jam = { graph: street(1), surfaceAt, bodies: () => [standing(0, 0, 6, 3)] };
    expect(placeOf(jam).z).toBeCloseTo(1, 9);
    expect(Math.abs(placeOf({ ...jam, surfaceAt: () => "other" }).z)).toBeGreaterThan(3);
  });
});

describe("a place that the vehicle can leave", () => {
  const wayOn = (world: FreePlaceWorld, { x, z, heading }: Pose, side: number) => {
    const middle = { x: x + side * 4 * Math.sin(heading), z: z + side * 4 * Math.cos(heading) };
    return clearOfWalls(world.grid(), { ...middle, heading }, 0, { ...CAR, long: CAR.long + 4 });
  };

  it("wins over a nearer gap, and the nose shows the way out", () => {
    // A bay that is open to the south only, 6 m deep.
    const walls = [box(-3, -4, -1.5, 4), box(1.5, -4, 3, 4), box(-3, -5, 3, -4)];
    const world = worldOf({ walls });
    const place = placeOf({ walls, bodies: () => [standing(0, 0, 0.1, 0.1)] });
    expect(wayOn(world, place, 1)).toBe(true);
    const inBay = placeOf({ walls, from: { x: 0, z: 1 } });
    expect(Math.abs(inBay.x)).toBeLessThan(0.5);
    expect(Math.cos(inBay.heading)).toBeCloseTo(1, 9);
    expect(wayOn(world, inBay, -1)).toBe(false);
  });

  it("has no house behind it, where the camera is", () => {
    const north = (_x: number, z: number) => z < -4;
    const south = (_x: number, z: number) => z > 4;
    expect(Math.cos(placeOf({ inHouse: north }).heading)).toBeCloseTo(-1, 9);
    expect(Math.cos(placeOf({ inHouse: south }).heading)).toBeCloseTo(1, 9);
    // With a house on both sides one of them has to do.
    const both = (x: number, z: number) => north(x, z) || south(x, z);
    expect(way(placeOf({ inHouse: both }))).toBe(0);
  });

  it("has no tree behind it, or else is a little farther away", () => {
    // The camera is three half lengths behind the middle. The trees stand beside the way of the car.
    const eye = 3 * CAR.long;
    const aside = CAR.wide + 0.5;
    const [north, south] = [-eye, eye].map((z): [number, number] => [aside, z]);
    const trees = [north, south] as [number, number][];
    expect(placeOf({ trees: trees.slice(0, 1) })).toEqual({ x: 0, z: 0, heading: Math.PI });
    expect(placeOf({ trees: trees.slice(1) })).toEqual({ x: 0, z: 0, heading: 0 });
    expect(way(placeOf({ trees }))).toBe(1.5);
    // Everything else is in a house: then the place between the trees has to do.
    const inHouse = (x: number, z: number) => Math.hypot(x, z) > eye + 0.1;
    expect(way(placeOf({ trees, inHouse }))).toBeLessThan(5);
  });

  it("stands at an angle to the street where only that has room", () => {
    const [sin, cos] = [Math.SQRT1_2, Math.SQRT1_2];
    const turned = (ring: Ring): Ring =>
      ring.map(([x, z]) => [x * cos + z * sin, z * cos - x * sin]);
    const walls = [box(-2.2, -30, -1.6, 30), box(1.6, -30, 2.2, 30)].map(turned);
    const place = placeOf({ walls });
    expect(way(place)).toBe(0);
    expect(bend(place, Math.PI / 4)).toBeCloseTo(0, 6);
  });

  it("is stuck only when there is nothing else near", () => {
    // A pocket for one car; outside it is free.
    const pocket = [box(-1.4, -3, -1.2, 3), box(1.2, -3, 1.4, 3), box(-1.4, -3.2, 1.4, -3)];
    const shut = [...pocket, box(-1.4, 3, 1.4, 3.2)];
    expect(way(placeOf({ walls: shut }))).toBeGreaterThan(2);
    // Houses all round it: then the pocket has to do.
    const inHouse = (x: number, z: number) => Math.abs(x) > 1.4 || Math.abs(z) > 3.2;
    const place = placeOf({ walls: shut, inHouse });
    expect(way(place)).toBe(0);
    expect(bend(place, 0)).toBeCloseTo(0, 6);
  });

  it("is no closed yard when a street is near", () => {
    const walls = yard(8);
    // Every place outside but the street is in a house.
    const inHouse = (x: number, z: number) =>
      (Math.abs(x) > 8.4 || Math.abs(z) > 8.4) && Math.abs(z - 45) > 3;
    const surfaceAt = (_x: number, z: number) => (z > 20 ? "carriageway" : "other");
    const near = placeOf({ walls, inHouse, surfaceAt, graph: street(45) });
    expect(near.z).toBeCloseTo(45, 9);
    const alone = (x: number, z: number) => Math.abs(x) > 8.4 || Math.abs(z) > 8.4;
    expect(way(placeOf({ walls, inHouse: alone }))).toBe(0);
    // A gap in the wall, and the way through it leads to the street.
    const [west, east, north] = walls as [Ring, Ring, Ring];
    const open = [west, east, north, box(-8, 8, -2, 8.4), box(2, 8, 8, 8.4)];
    expect(way(placeOf({ walls: open, surfaceAt }))).toBe(0);
  });

  it("is open ground when it is large enough, without any street", () => {
    expect(way(placeOf({ walls: yard(40) }))).toBe(0);
    // About 900 cells are a yard, so the street wins.
    const inHouse = (x: number, z: number) =>
      Math.abs(z - 45) > 3 && Math.max(Math.abs(x), Math.abs(z)) > 15.4;
    const surfaceAt = (_x: number, z: number) => (z > 20 ? "carriageway" : "other");
    const asked = { walls: yard(15), inHouse, surfaceAt, graph: street(45) };
    expect(placeOf(asked).z).toBeCloseTo(45, 9);
  });
});

describe("far away", () => {
  /** Nothing within `far` metres is free. */
  const full = (far: number) => (x: number, z: number) => Math.hypot(x, z) < far;

  it("only the lanes count, the nearest place first", () => {
    const place = placeOf({ inHouse: full(110), graph: street(100) });
    expect(place.z).toBeCloseTo(100, 9);
    expect(way(place)).toBeGreaterThan(110);
    expect(way(place)).toBeLessThan(130);
  });

  it("there is none without lanes, or when every lane is taken", () => {
    expect(search({ inHouse: full(110) })).toBeUndefined();
    expect(search({ inHouse: () => true, graph: street(100) })).toBeUndefined();
    const taken = [standing(0, 100, 400, 400)];
    expect(search({ bodies: () => taken, graph: street(100) })).toBeUndefined();
  });

  it("the lanes of the second reach count before that", () => {
    const place = placeOf({ inHouse: full(35), graph: street(30) });
    expect(way(place)).toBeLessThan(45);
  });
});

describe("where no vehicle stands", () => {
  const at = (x: number, z: number, heading = 0): Pose => ({ x, z, heading });
  const stands = (pose: Pose, asked: Asked = {}, size = CAR) =>
    standsFree(worldOf(asked), pose, size);

  it("in a wall, or nearer than 0.2 m to it", () => {
    const walls = [box(1.3, -5, 2, 5)];
    expect(stands(at(1.3 - CAR.wide - 0.21, 0), { walls })).toBe(true);
    expect(stands(at(1.3 - CAR.wide - 0.19, 0), { walls })).toBe(false);
  });

  it("with a corner in a house", () => {
    const inHouse = (x: number, z: number) => x > 0.8 && z > 2;
    expect(stands(at(0, 0), { inHouse })).toBe(false);
    expect(stands(at(0, 0), { inHouse: (x) => x > 1 })).toBe(true);
  });

  it("near the edge of the map, which throws it back (REQ-102)", () => {
    const circles = [
      [0, 0, 100],
      [150, 0, 100],
    ] as const;
    const most = 100 - 8 - CAR.long;
    expect(stands(at(0, most - 0.01), { circles })).toBe(true);
    expect(stands(at(0, most + 0.01), { circles })).toBe(false);
    expect(stands(at(150, most - 0.01), { circles })).toBe(true);
  });

  it("in a pond", () => {
    const [x, z, radius] = PONDS[0] as (typeof PONDS)[number];
    expect(stands(at(x, z))).toBe(false);
    // Its corners reach farther than its ends.
    const reach = radius + Math.hypot(CAR.long, CAR.wide);
    expect(stands(at(x + reach + 0.72, z))).toBe(true);
    expect(stands(at(x + reach + 0.69, z))).toBe(false);
  });

  it("on the tracks, but on a street over them", () => {
    type Knot = (typeof PONDS)[number];
    const [[ax, az], [bx, bz]] = RAILWAY[0]?.slice(1) as unknown as [Knot, Knot];
    const middle = at((ax + bx) / 2, (az + bz) / 2);
    expect(stands(middle)).toBe(false);
    expect(stands(middle, { surfaceAt: () => "carriageway" })).toBe(true);
  });

  it("before the tank garage (REQ-105)", () => {
    expect(stands(at(GARAGE.x, GARAGE.z))).toBe(false);
  });

  it("on a ramp or a bank", () => {
    const slope = (share: number) => ({ heightAt: (_x: number, z: number) => share * z });
    expect(stands(at(0, 0), slope(0.12))).toBe(true);
    expect(stands(at(0, 0), slope(0.2))).toBe(false);
  });

  it("in a car or a person, or where a car is in the next second", () => {
    const beside = CAR.wide + 0.3;
    expect(isClearOf([standing(beside + 0.31, 0, 0.3, 0.3)], at(0, 0), CAR)).toBe(true);
    expect(isClearOf([standing(beside + 0.29, 0, 0.3, 0.3)], at(0, 0), CAR)).toBe(false);
    const car: Solid = { ...standing(0, -12, 0.9, 2), speed: 8 };
    expect(way(placeOf({ bodies: () => [car] }))).toBeGreaterThan(0);
    expect(way(placeOf({ bodies: () => [{ ...car, speed: 2 }] }))).toBe(0);
  });
});

describe("a search over some pictures (REQ-073)", () => {
  it("looks again when somebody has taken the place", () => {
    let looks = 0;
    const bodies = () => (++looks === 1 ? [] : [standing(0, 0, 0.3, 0.3)]);
    const place = placeOf({ bodies });
    expect(looks).toBe(4);
    expect(isClearOf(bodies(), place, CAR)).toBe(true);
  });

  it("stops after each try", () => {
    const walls = yard(8);
    const inHouse = (x: number, z: number) => Math.abs(x) > 8.4 || Math.abs(z) > 8.4;
    const grid = createCarCollisionGrid(walls);
    const looks = vi.fn(() => grid);
    const work = steps({ grid: looks, inHouse, size: sizeOf(tank) });
    let [most, tries] = [0, 0];
    for (let done = false; !done; tries++) {
      looks.mockClear();
      done = work.next().done === true;
      most = Math.max(most, looks.mock.calls.length);
    }
    expect(tries).toBeGreaterThan(100);
    expect(most).toBeLessThan(30);
  });

  it("asks for the size of the vehicle", () => {
    // A lane between two walls, 3.2 m wide: the bus fits, the tank does not.
    const walls = [box(-3, -60, -1.6, 60), box(1.6, -60, 3, 60)];
    expect(way(placeOf({ walls, size: sizeOf(bus) }))).toBe(0);
    expect(way(placeOf({ walls, size: sizeOf(tank) }))).toBeGreaterThan(3);
  });
});
