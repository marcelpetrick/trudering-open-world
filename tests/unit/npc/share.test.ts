// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: how the players share the people and the cars of one city.
import { describe, expect, it } from "vitest";
import { APART, awayFrom, nearestOf, partiesOf, roomFor } from "../../../src/npc/share";

const at = (x: number) => ({ x, z: 0 });

describe("REQ-104 who is near", () => {
  it("is measured to the nearest place, and is nobody without one", () => {
    expect(awayFrom([at(10), at(-3)], at(0))).toBe(3);
    expect(awayFrom([], at(0))).toBe(Infinity);
    const [near, far, same] = [at(-3), at(10), at(3)];
    expect(nearestOf([far, near, same], at(0))).toBe(near);
    expect(nearestOf([same, near], at(0))).toBe(same);
    expect(nearestOf<ReturnType<typeof at>>([], at(0))).toBeUndefined();
  });
});

describe("REQ-104 the parties", () => {
  it("are one up to 360 m, and two beyond", () => {
    expect(APART).toBe(360);
    expect(partiesOf([at(0), at(360)])).toEqual([[at(0), at(360)]]);
    expect(partiesOf([at(0), at(360.1)])).toEqual([[at(0)], [at(360.1)]]);
    expect(partiesOf([])).toEqual([]);
  });

  it("are one when somebody between them is near both", () => {
    const parties = partiesOf([at(0), at(700), at(350)]);
    expect(parties).toEqual([[at(0), at(700), at(350)]]);
  });
});

describe("REQ-104 the room of a player in a party", () => {
  it("is the whole for one, also when they have more", () => {
    expect(roomFor(20, [{ own: 30, holds: 50 }], 0)).toBe(20);
  });

  it("leaves the other one an equal share, or what they have, or what their streets hold", () => {
    const room = (own: number, holds: number) =>
      roomFor(
        21,
        [
          { own: 0, holds: 50 },
          { own, holds },
        ],
        0,
      );
    expect(room(0, 50)).toBe(11);
    expect(room(15, 50)).toBe(6);
    expect(room(2, 4)).toBe(17);
  });
});
