// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059, REQ-082: a hit car slides on its wheels and comes to rest, also where the ground is not
// level: every type, whole and pressed, on hills, over an edge, half on a kerb and on a bridge.
import { describe, expect, it } from "vitest";
import { createCarCollisionGrid } from "../../../src/car/collision";
import { BOX_VAN, CAR_MIX, CAR_SHAPES, type CarShape } from "../../../src/cars/carShapes";
import { FLIGHT_STEP, bottomHeight, toBodyFrame, type Body } from "../../../src/cars/flight";
import { createPileup } from "../../../src/cars/pileup";
import type { OrientedSite } from "../../../src/street/furniture";
import { createParkedField } from "../../../src/street/shoved";
import { wreckGrid } from "../../../src/npc/wreckGrid";
import { flatPress, hitAt } from "./fixtures";

type Ground = (x: number, z: number) => number;
const TYPES = [...CAR_SHAPES.keys()];
const OPEN = createCarCollisionGrid([]);
/** The hit pushes along +x: into the rear of the car, or into its side. */
const REAR = Math.PI / 2;
const SIDE = 0;

interface Slide {
  readonly body: Body;
  /** Until it rests (s); how far it went, and came back (m); its lean (degrees) and lift (m). */
  readonly seconds: number;
  readonly far: number;
  readonly back: number;
  readonly lean: number;
  readonly lift: number;
  /** How far (m) the last step moved the middle of the car up or down. */
  readonly jump: number;
}

/** A point of the body, seen from its middle, in the axes of the world. */
function fromBodyFrame(body: Body, [x, y, z]: readonly [number, number, number]) {
  const at = (dx: number, dy: number, dz: number) =>
    toBodyFrame(body, body.x + dx, body.y + dy, body.z + dz);
  const [across, up, along] = [at(1, 0, 0), at(0, 1, 0), at(0, 0, 1)];
  const turn = (axis: readonly number[]) =>
    x * (axis[0] as number) + y * (axis[1] as number) + z * (axis[2] as number);
  return [turn(across), turn(up), turn(along)] as const;
}

/** Steps until the car rests, and measures its way. */
function watch(body: Body, groundAt: Ground, step: () => void): Slide {
  let [seconds, far, lean, lift] = [0, 0, 0, 0];
  const start = { x: body.x, z: body.z };
  let before = body.y;
  while (!body.resting && seconds < 20) {
    before = body.y;
    step();
    seconds += FLIGHT_STEP;
    far = Math.max(far, Math.hypot(body.x - start.x, body.z - start.z));
    const up = toBodyFrame(body, body.x, body.y + 1, body.z)[1];
    lean = Math.max(lean, (Math.acos(Math.min(1, up)) * 180) / Math.PI);
    lift = Math.max(lift, bottomHeight(body, groundAt));
  }
  const back = far - Math.hypot(body.x - start.x, body.z - start.z);
  return { body, seconds, far, back, lean, lift, jump: Math.abs(body.y - before) };
}

/** Where the hit touches the car at the origin, a little off its middle. */
const pointOf = ({ length, width }: CarShape, heading: number) =>
  [-(heading === REAR ? length : width) / 2, 0.2] as const;

/** A parked car is shoved, as src/street/shoved.ts does it. */
function parked(variant: number, heading: number, kmh: number, groundAt: Ground, grid = OPEN) {
  const row = CAR_MIX.indexOf(variant);
  const sites = Array.from({ length: row + 1 }, (_, i): OrientedSite => [
    i === row ? 0 : 200,
    9 * (row - i),
    heading,
  ]);
  const solids = {
    ...{ grid, items: [] },
    ...{ add: () => undefined, remove: () => undefined },
  };
  const field = createParkedField(sites, solids, groundAt);
  const contact = { point: pointOf(CAR_SHAPES[variant] as CarShape, heading), normal: [-1, 0] };
  const speed = kmh / 3.6;
  const vehicle = { heading: Math.PI / 2, speed, mass: 1250 };
  field.shove({} as never, row, { ...contact, impactSpeed: speed } as never, vehicle);
  const [car] = field.shoved;
  if (!car) throw new Error("no shoved car");
  return watch(car.body, groundAt, () => field.step());
}

/** A traffic car that a tank has pressed flat is hit. */
function pressed(variant: number, heading: number, kmh: number, groundAt: Ground, grid = OPEN) {
  const pileup = createPileup({ groundAt, wall: wreckGrid(() => grid, undefined, groundAt) });
  pileup.take({ id: 1, variant, paint: 0, speed: 0 }, { x: 0, z: 0, heading });
  const [wreck] = pileup.wrecks;
  if (!wreck) throw new Error("no wreck");
  wreck.press = flatPress(variant);
  const shape = CAR_SHAPES[variant] as CarShape;
  pileup.push(wreck, hitAt(pointOf(shape, heading), [-1, 0], kmh));
  return watch(wreck.body, groundAt, () => pileup.step([]));
}

/** The box van, twice as heavy as most cars, rocks longer on an edge under its middle. */
const slackOf = (variant: number) => (variant === BOX_VAN ? 1.25 : 1);

const SPEEDS = [20, 50, 90];
const KINDS = [
  { kind: "parked", hit: parked, types: [...new Set(CAR_MIX)], lift: 0.1, leans: 6.5 },
  { kind: "pressed", hit: pressed, types: TYPES, lift: 0.1, leans: 5 },
];

/** Every type, hit from behind and from the side; the first one that does something wrong is named. */
function hits({ hit, types }: (typeof KINDS)[number], ground: Ground, grid = OPEN) {
  return SPEEDS.flatMap((kmh) =>
    types.flatMap((variant) =>
      [REAR, SIDE].map((heading) => ({
        ...hit(variant, heading, kmh, ground, grid),
        slack: slackOf(variant),
        name: `${CAR_SHAPES[variant]?.name}, ${heading === REAR ? "rear" : "side"}, ${kmh} km/h`,
      })),
    ),
  );
}

describe.each(KINDS)("REQ-059, REQ-082 a $kind car that is hit", (kind) => {
  it.each([0, 0.5, 2, 4])("stays where it stops on a slope of %s percent", (percent) => {
    const g = percent / 100;
    const slopes: Ground[] = [(x) => g * x, (x) => -g * x, (_x, z) => g * z];
    for (const ground of slopes)
      for (const { name, body, seconds, back, lean, lift } of hits(kind, ground)) {
        expect(body, name).toMatchObject({ resting: true, face: "wheels" });
        expect(seconds, name).toBeLessThan(4);
        expect(back, name).toBeLessThan(0.25);
        expect(lift, name).toBeLessThan(kind.lift);
        expect(lean, name).toBeLessThan(kind.leans + 1 + percent);
      }
  });

  it.each([0, 2, 4, 8])("lies on the ground without a jump on a slope of %s percent", (percent) => {
    const g = percent / 100;
    const slopes: Ground[] = [(x) => g * x, (x) => -g * x, (_x, z) => g * z];
    for (const ground of slopes)
      for (const { name, body, jump } of hits(kind, ground)) {
        expect(jump, name).toBeLessThan(0.02);
        for (const [ahead, left] of [
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ] as const) {
          const [dx, dy, dz] = fromBodyFrame(body, [
            left * body.halfWidth,
            -body.halfHeight,
            ahead * body.halfLength,
          ]);
          const gap = body.y + dy - ground(body.x + dx, body.z + dz);
          expect(Math.abs(gap), name).toBeLessThan(0.001);
        }
      }
  });

  it.each([0, 4])("stops at a house on a slope of %s percent", (percent) => {
    const g = percent / 100;
    const house = [6, 14].flatMap((x) => [-30, 30].map((z) => [x, x === 6 ? z : -z] as const));
    const grid = createCarCollisionGrid([house]);
    const slopes: Ground[] = [(x) => g * x, (x) => -g * x, (_x, z) => g * z];
    for (const ground of slopes)
      for (const { name, body, seconds } of hits(kind, ground, grid)) {
        expect(body, name).toMatchObject({ resting: true, face: "wheels" });
        expect(seconds, name).toBeLessThan(4);
        const [across, , along] = toBodyFrame(body, body.x + 1, body.y, body.z);
        const reach = Math.abs(across) * body.halfWidth + Math.abs(along) * body.halfLength;
        expect(body.x + reach, name).toBeLessThan(6.01);
      }
  });

  it.each<[string, Ground, number]>([
    ["onto a kerb", (x) => (x > 3 ? 0.12 : 0), 0.25],
    ["half on a kerb", (_x, z) => (z > 0 ? 0.12 : 0), 0.25],
    ["over a bridge", (x) => 0.06 * Math.max(0, Math.min(x - 2, 20, 50 - x)), 0.3],
    ["over the top of a hill", (x) => 0.08 * Math.min(x, 12 - x), 0.3],
    ["over a jump ramp", (x) => (x > 3 && x < 10 ? 0.13 * (x - 3) : 0), 0.6],
    ["against the high end of a jump ramp", (x) => (x > 3 && x < 10 ? 0.13 * (10 - x) : 0), 1.2],
    ["with one side on a jump ramp", (x, z) => (z > 0 && x > 0 && x < 7 ? 0.13 * x : 0), 1.2],
    ["over an edge of 1 m", (x) => (x > 3 ? -1 : 0), 1],
  ])("comes to rest on its wheels %s", (_name, ground, most) => {
    for (const { name, body, seconds, back, slack } of hits(kind, ground)) {
      expect(body, name).toMatchObject({ resting: true, face: "wheels" });
      expect(seconds, name).toBeLessThan(6 * slack);
      expect(back, name).toBeLessThan(most * slack);
    }
  });
});
