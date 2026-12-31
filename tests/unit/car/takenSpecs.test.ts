// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-098: each car of the street drives in its own way, and the police car is the best of all. The
// numbers are measured with the real physics; docs/tech.md has the same table.
import { describe, expect, it } from "vitest";
import { bus } from "../../../src/car/busSpec";
import { buggy, redHatchback, VEHICLES } from "../../../src/car/spec";
import { takenSpec, type TakenType } from "../../../src/car/taken";
import { isMenuSpec, TAKEN_TYPES } from "../../../src/car/takenSpecs";
import { CAR_DESIGNS } from "../../../src/cars/carDesigns";
import {
  BOX_VAN,
  BUGGY,
  BUS,
  CAR_SHAPES,
  HIGH_VAN,
  POLICE_VARIANT,
  RED_CAR,
  TINY_CAR,
} from "../../../src/cars/carShapes";
import { seatOf } from "../../../src/game/play";
import { STANDARD_KEYS } from "../../../src/input/keyTable";
import { braking, cornering, laneChange, leftAlone, sprint, topSpeed } from "./takenDrive";

const [HATCHBACK, SALOON, ESTATE, VAN, SMALL, SUV, DELIVERY, TAXI] = [0, 1, 2, 3, 4, 5, 6, 7];
const VANS = [VAN, DELIVERY, HIGH_VAN, BOX_VAN];
const STREET = TAKEN_TYPES.filter((type) => type !== "police");
const round = (value: number, digits = 1) => Number(value.toFixed(digits));

const measured = new Map(
  TAKEN_TYPES.map((type) => {
    const spec = takenSpec(type);
    return [
      type,
      {
        ...{ sprint: sprint(spec, 100), top: topSpeed(spec), brake: braking(spec) },
        ...{ grip: cornering(spec, 50), grass: sprint(spec, 50, "other"), mass: spec.mass },
      },
    ] as const;
  }),
);
type Figures = NonNullable<ReturnType<(typeof measured)["get"]>>;
const of = (type: TakenType) => measured.get(type) as Figures;
/** The street cars from the lowest to the highest value. */
const order = (what: keyof Figures) => STREET.toSorted((a, b) => of(a)[what] - of(b)[what]);

describe("REQ-098 how the cars of the street drive", () => {
  it.each<[TakenType, number, number, number, number]>([
    [0, 8.2, 185, 39, 1200],
    [1, 7.5, 225, 40.2, 1500],
    [2, 8.3, 205, 40.6, 1550],
    [3, 11.5, 160, 45.9, 1950],
    [4, 8.7, 165, 41, 1050],
    [5, 7.9, 190, 42.9, 1650],
    [6, 13.2, 145, 48.8, 2100],
    [7, 5.1, 195, 40.6, 1700],
    [HIGH_VAN, 14.6, 140, 51.4, 2600],
    [BOX_VAN, 16.8, 125, 55.1, 3200],
    [TINY_CAR, 9.8, 162, 41.9, 900],
    ["police", 4.5, 250, 36.4, 1500],
  ])("type %s: 0-100 in %s s, %s km/h, 100-0 in %s m, %s kg", (type, seconds, top, way, mass) => {
    const { sprint, top: reached, brake, mass: weighs } = of(type);
    expect([round(sprint), round(reached, 0), round(brake), weighs]).toEqual([
      ...[seconds, top, way, mass],
    ]);
  });

  it("differ: each strength belongs to another type", () => {
    expect(order("sprint")[0]).toBe(TAXI);
    expect(order("top").at(-1)).toBe(SALOON);
    expect(order("grip").at(-1)).toBe(HATCHBACK);
    expect(order("grass")[0]).toBe(SUV);
    expect(order("mass").slice(0, 2)).toEqual([TINY_CAR, SMALL]);
    // The vans are the slowest and the heaviest, and a crash hurts them least.
    expect(order("sprint").slice(-4)).toEqual(VANS);
    expect(order("mass").slice(-4)).toEqual(VANS);
    expect(order("top").slice(0, 4)).toEqual(VANS.toReversed());
    expect(order("brake").slice(-4)).toEqual(VANS);
    const hurts = STREET.toSorted((a, b) => takenSpec(b).damageShare - takenSpec(a).damageShare);
    expect(hurts.slice(-4)).toEqual(VANS);
  });

  it("the tiny car turns in the smallest circle, and weighs and pulls the least (REQ-026)", () => {
    const circle = (type: TakenType) => {
      const { wheelBase, maxSteerAngle } = takenSpec(type);
      return wheelBase / Math.tan(maxSteerAngle);
    };
    const tightest = STREET.toSorted((a, b) => circle(a) - circle(b));
    expect(tightest.slice(0, 2)).toEqual([TINY_CAR, SMALL]);
    expect(circle(TINY_CAR)).toBeLessThan(0.8 * circle(SMALL));
    const [tiny, small] = [TINY_CAR, SMALL].map(of) as [Figures, Figures];
    expect(tiny.sprint).toBeGreaterThan(small.sprint);
    expect(tiny.top).toBeLessThan(small.top);
  });

  it("the larger a van is, the more it leans in a bend (REQ-103)", () => {
    const leans = [HATCHBACK, DELIVERY, HIGH_VAN, BOX_VAN].map((type) => {
      const { suspension, gripLimit } = takenSpec(type);
      return suspension.rollPerAccel * gripLimit;
    });
    expect(leans).toEqual(leans.toSorted((a, b) => a - b));
    expect(leans[3]).toBeGreaterThan(1.3 * (leans[1] as number));
  });

  it("the police car beats all of them, and each vehicle of the menu", () => {
    const best = of("police");
    const others = [...STREET.map(takenSpec), ...VEHICLES];
    expect(best.top).toBeGreaterThanOrEqual(240);
    for (const spec of others) {
      expect(best.sprint).toBeLessThan(sprint(spec, 100));
      expect(best.top).toBeGreaterThan(topSpeed(spec));
    }
  });

  it.each(TAKEN_TYPES)("type %s stays on its way when A and D are tapped at full speed", (type) => {
    for (const kmh of [100, takenSpec(type).maxSpeed * 3.6]) {
      const { slip, heading } = laneChange(takenSpec(type), kmh);
      expect(slip).toBeLessThan(6);
      expect(heading).toBeLessThan(8);
    }
  });

  /** From town speed to the top speed of each type. */
  const SPEEDS = [60, 100, 140, Infinity];

  it.each([SALOON, ESTATE, ...VANS])(
    "type %s drives straight on, on every ground, once the player lets go of the wheel",
    (type) => {
      for (const surface of ["carriageway", "other"] as const)
        for (const handbrake of [false, true])
          for (const kmh of SPEEDS) {
            const { rest } = leftAlone(takenSpec(type), kmh, { surface, handbrake });
            expect(rest, `${surface}, ${kmh} km/h, handbrake ${handbrake}`).toBeLessThan(14);
          }
    },
  );

  it("the tiny car rolls straight on too, once the player lets go of the wheel (REQ-026)", () => {
    for (const surface of ["carriageway", "other"] as const)
      for (const kmh of SPEEDS) {
        const { rest } = leftAlone(takenSpec(TINY_CAR), kmh, { surface });
        expect(rest, `${surface}, ${kmh} km/h`).toBeLessThan(1);
      }
  });

  it.each(VANS)("type %s catches itself after the handbrake", (type) => {
    for (const throttle of [0, 1])
      for (const kmh of SPEEDS) {
        const { most } = leftAlone(takenSpec(type), kmh, { handbrake: true, throttle });
        expect(most, `${kmh} km/h, gas ${throttle}`).toBeLessThan(35);
      }
  });
});

describe("REQ-098 the numbers of a taken car", () => {
  it.each(CAR_SHAPES.map((_, variant) => variant))("fit the drawn car %s", (variant) => {
    const spec = takenSpec(variant === POLICE_VARIANT ? "police" : variant);
    const shape = CAR_SHAPES[variant];
    const design = CAR_DESIGNS[variant];
    expect([spec.length, spec.width, spec.height, spec.mass]).toEqual([
      ...[shape?.length, shape?.width, shape?.height, shape?.mass],
    ]);
    expect(spec.wheelRadius).toBe(design?.wheel);
    expect(spec.wheelBase - spec.rearAxleOffset).toBeCloseTo(design?.front ?? NaN, 9);
    expect(spec.rearAxleOffset).toBe(-(design?.rear ?? NaN));
  });

  it("has the keys of the red car, but no place in the menu", () => {
    for (const type of TAKEN_TYPES) {
      const spec = takenSpec(type);
      expect(spec.taken).toBe(type);
      expect(VEHICLES).not.toContain(spec);
      const seat = seatOf("car", spec.id);
      const keys = ["KeyF", "KeyB", "KeyR", "ShiftLeft"].map((key) =>
        STANDARD_KEYS.rowAt(key, seat),
      );
      expect(keys).toEqual(["enter", "honk", "repair", "boost"]);
    }
    expect(redHatchback.taken).toBeUndefined();
  });

  it.each([
    [RED_CAR, redHatchback],
    [BUGGY, buggy],
    [BUS, bus],
  ])(
    "REQ-103 are those of the menu for the type %s, and only `taken` tells the two apart",
    (type, own) => {
      expect(takenSpec(type)).toEqual({ ...own, taken: type });
      expect(takenSpec(type)).toBe(takenSpec(type));
      expect(own.taken).toBeUndefined();
      expect([isMenuSpec(own), isMenuSpec(takenSpec(type))]).toEqual([true, true]);
    },
  );

  it("REQ-103 are none of the menu for the other cars of the street", () => {
    expect(TAKEN_TYPES.map((type) => isMenuSpec(takenSpec(type)))).toEqual(
      TAKEN_TYPES.map(() => false),
    );
  });

  it("is that of the hatchback for a type that nobody knows", () => {
    expect(takenSpec(99)).toBe(takenSpec(0));
    expect(takenSpec(POLICE_VARIANT)).toBe(takenSpec("police"));
  });
});
