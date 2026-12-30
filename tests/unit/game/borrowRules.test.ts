// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-101: a bicycle takes the player only after they have been 3 m away from it, and never while
// they are not free to ride.
import { describe, expect, it } from "vitest";
import { boards, goBack } from "../../../src/game/borrowRules";

/** Walks past one bicycle at these distances (m) and says where the player got on. */
function walkPast(steps: readonly (readonly [gap: number, free: boolean])[], ready = false) {
  const bike = { ready };
  return steps.flatMap(([gap, free]) => (boards([bike], [gap], free) ? [gap] : []));
}

describe("REQ-101 getting on by itself", () => {
  it("is within 1.2 m of the bicycle, not before", () => {
    expect(
      walkPast([
        [3, true],
        [1.21, true],
        [1.2, true],
      ]),
    ).toEqual([1.2]);
  });

  it("is not where the player stands at the start, but after 3 m away from it", () => {
    expect(
      walkPast([
        [0.5, true],
        [2.99, true],
        [0.5, true],
      ]),
    ).toEqual([]);
    expect(
      walkPast([
        [0.5, true],
        [3, true],
        [0.5, true],
      ]),
    ).toEqual([0.5]);
  });

  it("is not where a ride, a house, a catch or a flight has ended", () => {
    // Ready from before, then not free beside it, then free again.
    expect(
      walkPast(
        [
          [1, false],
          [1, true],
          [2.9, true],
          [1, true],
        ],
        true,
      ),
    ).toEqual([]);
    expect(
      walkPast(
        [
          [1, false],
          [3.1, true],
          [1, true],
        ],
        true,
      ),
    ).toEqual([1]);
  });

  it("stays possible at a bicycle that was far away while the player was not free", () => {
    expect(
      walkPast(
        [
          [3, false],
          [1, true],
        ],
        true,
      ),
    ).toEqual([1]);
  });

  it("takes the nearest of a group", () => {
    const bikes = [{ ready: true }, { ready: true }, { ready: true }];
    expect(boards(bikes, [1.1, 0.7, 0.9], true)).toBe(bikes[1]);
    expect(boards<{ ready: boolean }>([], [], true)).toBeUndefined();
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
