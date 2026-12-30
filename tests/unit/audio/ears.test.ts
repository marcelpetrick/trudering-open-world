// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: with two players each source is as loud as for the nearer one of them.
import { describe, expect, it } from "vitest";
import { createCrowHearing } from "../../../src/audio/crowCalls";
import { createEars, earFor, type Listener } from "../../../src/audio/ears";
import type { PlayerPlace, PlayerState } from "../../../src/game/playerPlace";

const EAR = { height: 0, rightX: 1, rightZ: 0 };

/** Somebody at a place. Their camera looks along -z, or the other way with `turned`. */
function listener(
  place: Partial<PlayerPlace> & { x: number; z: number },
  turned = false,
): Listener {
  const right = turned ? -1 : 1;
  return {
    player: {
      place: () => ({ state: "foot", heading: 0, speed: 0, height: 0, ...place }),
      play: { car: { heading: Math.PI / 2, speed: -8 } as Listener["player"]["play"]["car"] },
    },
    camera: { matrixWorld: { elements: [right, 0, 0.5] } },
  };
}

describe("the ear that hears a place", () => {
  it("is the nearer one, the height counted, and of two the first", () => {
    const [near, far] = [
      { ...EAR, x: 0, z: 0 },
      { ...EAR, x: 100, z: 0 },
    ];
    expect(earFor([near, far], { x: 40, z: 0 })).toBe(near);
    expect(earFor([near, far], { x: 60, z: 0 })).toBe(far);
    expect(earFor([near, far], { x: 50, z: 0 })).toBe(near);
    expect(earFor([{ ...near, height: 60 }, far], { x: 45, z: 0 })).toBe(far);
  });

  it("is the one ear when there is only that", () => {
    const only = { ...EAR, x: 0, z: 0 };
    expect(earFor(only, { x: 900, z: 0 })).toBe(only);
  });
});

describe("the ears of the players", () => {
  it("are one for each view, with its right side", () => {
    const ears = createEars([listener({ x: 1, z: 2 }), listener({ x: 5, z: 6 }, true)]);
    expect(ears.all()).toMatchObject([
      { x: 1, z: 2, height: 0, rightX: 1, rightZ: 0.5 },
      { x: 5, z: 6, height: 0, rightX: -1, rightZ: 0.5 },
    ]);
  });

  it("move with the vehicle, and not with one that only stands there", () => {
    const [driving, walking] = (["car", "foot"] as PlayerState[]).map(
      (state) => createEars([listener({ x: 0, z: 0, state })]).all()[0],
    );
    // It rolls backwards: along -x with 8 m/s.
    expect(driving?.vx).toBeCloseTo(-8, 9);
    expect(driving?.vz).toBeCloseTo(0, 9);
    expect(walking?.vx).toBeCloseTo(0, 9);
    expect(walking?.vz).toBeCloseTo(0, 9);
  });

  it("tell how far a place is from the nearer player, who may join later", () => {
    const list = [listener({ x: 0, z: 0, state: "plane", height: 40 })];
    const ears = createEars(list);
    expect(ears.distance(30, 0)).toBe(50);
    list.push(listener({ x: 34, z: 3 }));
    expect(ears.distance(30, 0)).toBe(5);
    expect(ears.distance(-30, 0)).toBe(50);
  });

  it("are a place above the ground of the world (REQ-045)", () => {
    const ears = createEars([
      listener({ x: 8, z: 0, state: "plane", height: 50 }),
      listener({ x: 400, z: 9 }),
    ]);
    const groundAt = (x: number) => 10 + x / 4;
    expect(ears.point({ x: 0, z: 0 }, groundAt)).toEqual({ x: 8, y: 62, z: 0 });
    expect(ears.point({ x: 390, z: 0 }, groundAt)).toEqual({ x: 400, y: 110, z: 9 });
  });
});

describe("the crows for two players (REQ-070)", () => {
  const [first, second] = [
    { ...EAR, x: 0, z: 0 },
    { ...EAR, x: 100, z: 0, rightX: -1 },
  ];
  it("each call is as loud as for the nearer one, and comes from their side", () => {
    const calls = [{ kind: "alarm", x: 90, z: 0 }] as const;
    const heard = (ears: Parameters<ReturnType<typeof createCrowHearing>>[2]) =>
      createCrowHearing()(calls, 0, ears)?.calls;
    expect(heard([first, second])).toEqual(heard(second));
    expect(heard([second, first])).toEqual(heard(second));
    expect(heard([first, second])).not.toEqual(heard(first));
  });

  it("walls make the flock quieter only when nobody is outside", () => {
    const level = (...heights: number[]) =>
      createCrowHearing()(
        [],
        0,
        heights.map((height) => ({ ...first, height })),
      )?.level;
    expect(level(60, 60)).toBe(level(60));
    expect(level(60, 60)).toBeLessThan(1);
    expect(level(60, 0)).toBe(1);
  });
});
