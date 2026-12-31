// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: a bicycle takes the player who walks straight up to it, and nobody who walks past. It takes
// them only after they have been 3 m away from it, and never while they are not free to ride.
import { describe, expect, it } from "vitest";
import { BORROW, boards, goBack, wayTo, type OnFoot } from "../../../src/game/borrowRules";

/** A bicycle along x: its body is from -0.75 to 0.75, and 0.56 m wide. */
const bikeAt = (x = 0, z = 0) => ({
  box: { x, z, heading: Math.PI / 2, halfLength: 0.75, halfWidth: 0.28 },
});
type Bike = ReturnType<typeof bikeAt>;
/** Walks along -z at a bicycle, so far (m) before its side. */
const before = (gap: number, more: Partial<OnFoot> = {}): OnFoot => ({
  ...{ x: 0, z: 0.28 + gap, heading: Math.PI, speed: 1.4, ...more },
});

/** Walks up to one bicycle at these distances (m) and says where the player got on. */
function walkUp(steps: readonly (readonly [gap: number, free: boolean])[], waits = false) {
  const bike = bikeAt();
  const kept = new Set(waits ? [bike] : []);
  return steps.flatMap(([gap, free]) => (boards(before(gap), [bike], kept, free) ? [gap] : []));
}

describe("REQ-101 the way to a bicycle", () => {
  it.each([
    ["before its side", 0.2, 1.28, 1, Math.PI],
    ["before its wheel", 2.75, 0, 2, -Math.PI / 2],
    ["off its corner", -0.75 - 3, -0.28 - 4, 5, Math.atan2(3, 4)],
  ])("is that to the nearest point of its body, %s", (_name, x, z, gap, way) => {
    const found = wayTo({ x, z }, bikeAt().box);
    expect(found.gap).toBeCloseTo(gap, 9);
    expect(Math.cos(found.way - way)).toBeCloseTo(1, 9);
  });
});

describe("REQ-101 getting on by itself", () => {
  it("is within 0.9 m of the bicycle, not before", () => {
    expect(
      walkUp([
        [3, true],
        [0.91, true],
        [0.89, true],
      ]),
    ).toEqual([0.89]);
  });

  it("is only for who walks straight up to it", () => {
    const gets = (more: Partial<OnFoot>) =>
      boards(before(0.5, more), [bikeAt()], new Set<Bike>(), true) !== undefined;
    const off = (degrees: number) => ({ heading: Math.PI + (degrees * Math.PI) / 180 });
    expect([off(0), off(34), off(-34)].map(gets)).toEqual([true, true, true]);
    expect([off(36), off(-36), off(90), off(180)].map(gets)).toEqual([false, false, false, false]);
    expect([gets({ speed: 0.3 }), gets({ speed: 0.29 })]).toEqual([true, false]);
  });

  it("is not for who walks past its wheel, however near", () => {
    const bike = bikeAt();
    const past = (aside: number) =>
      Array.from({ length: 101 }, (_, i) => 5 - i / 10).some((z) =>
        boards({ x: 0.75 + aside, z, heading: Math.PI, speed: 1.4 }, [bike], new Set(), true),
      );
    expect([past(1.15), past(0.8), past(0.55)]).toEqual([false, false, false]);
    // Who walks against its wheel means it.
    expect(past(0.2)).toBe(true);
  });

  it("is not while the bicycle waits, but after 3 m away from it", () => {
    expect(
      walkUp(
        [
          [0.5, true],
          [2.99, true],
          [0.5, true],
        ],
        true,
      ),
    ).toEqual([]);
    expect(
      walkUp(
        [
          [0.5, true],
          [3, true],
          [0.5, true],
        ],
        true,
      ),
    ).toEqual([0.5]);
  });

  it("is not where a ride, a house, a catch or a flight has ended", () => {
    expect(
      walkUp([
        [0.8, false],
        [0.8, true],
        [2.9, true],
        [0.8, true],
      ]),
    ).toEqual([]);
    expect(
      walkUp([
        [0.8, false],
        [3.1, true],
        [0.8, true],
      ]),
    ).toEqual([0.8]);
  });

  it("stays possible at a bicycle that was 1.5 m away while the player was not free", () => {
    // So one beside a house door takes who comes out and walks up to it.
    expect(
      walkUp([
        [1.49, false],
        [0.8, true],
      ]),
    ).toEqual([]);
    expect(
      walkUp([
        [1.5, false],
        [0.8, true],
      ]),
    ).toEqual([0.8]);
  });

  it("takes the nearest of a group", () => {
    const row = [bikeAt(0, -0.3), bikeAt(), bikeAt(0, -0.2)];
    expect(boards(before(0.5), row, new Set(), true)).toBe(row[1]);
    expect(boards<Bike>(before(0.5), [], new Set(), true)).toBeUndefined();
  });

  it("happens at 0.9 m, less than people keep from the wheels", () => {
    expect(BORROW.near).toBeLessThan(1.05);
  });
});

describe("REQ-101 the bicycles that the player has left", () => {
  const bike = (x: number, down = false) => ({ at: { x, z: 0 }, home: { x, z: 5 }, down });
  const nobody = () => false;
  const far = Array.from({ length: 7 }, (_, index) => bike(200 + index));

  it("stay while they are six; of seven the oldest goes back", () => {
    expect(goBack(far.slice(1), [{ x: 0, z: 0 }], nobody)).toEqual([]);
    expect(goBack(far, [{ x: 0, z: 0 }], nobody)).toEqual([far[0]]);
  });

  it("go only more than 80 m away, and when nobody sees the old and the new place", () => {
    expect(goBack(far, [{ x: 120, z: 0 }], nobody)).toEqual([]);
    expect(goBack(far, [{ x: 119.9, z: 0 }], nobody)).toEqual([far[0]]);
    expect(goBack(far, [{ x: 0, z: 0 }], (_x, z) => z === 0)).toEqual([]);
    expect(goBack(far, [{ x: 0, z: 0 }], (_x, z) => z === 5)).toEqual([]);
  });

  it("REQ-104 go only when they are far from every player", () => {
    const [here, there, near] = [0, 400, 120].map((x) => ({ x, z: 0 }));
    expect(goBack(far, [here, there] as never, nobody)).toEqual([far[0]]);
    expect(goBack(far, [here, near] as never, nobody)).toEqual([]);
  });

  it("go back also when they are few, once somebody has knocked them over", () => {
    const fallen = bike(200, true);
    expect(goBack([bike(150), fallen], [{ x: 0, z: 0 }], nobody)).toEqual([fallen]);
  });
});
