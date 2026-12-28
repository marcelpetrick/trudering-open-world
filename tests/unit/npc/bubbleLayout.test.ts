// SPDX-License-Identifier: GPL-3.0-or-later
// CR-08, REQ-088: speech bubbles stay inside the picture and do not cover each other, and nothing
// jumps from picture to picture. The tests see the bubbles as the shader of bubbles.ts draws them.
import { PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createBubbleLayout, type Shape, type Spot } from "../../../src/npc/bubbleLayout";
import { worldText } from "../../../src/ui/worldText";

afterEach(() => void (worldText.value = 1));

/** A short shout and a long line with two rows. */
const SHOUT: Shape = { half: 0.3, wide: 0.8, high: 0.6 };
const LONG: Shape = { half: 0.45, wide: 1.1, high: 0.7 };
const DT = 1 / 60;
/** The room between two bubbles, and the lens of the camera below: shares of half the picture. */
const GAP = 0.015;
const LENS = { across: 9 / 16 / Math.tan(Math.PI / 6), down: 1 / Math.tan(Math.PI / 6) };

/** A picture of 1280 x 720, or of a phone; the camera stands somewhere and looks along a street. */
function eye(aspect = 16 / 9) {
  const camera = new PerspectiveCamera(60, aspect, 0.1, 500);
  camera.position.set(100, 5, -40);
  camera.lookAt(130, 3, -80);
  camera.updateMatrixWorld();
  return camera;
}

/** So far (m) right of the middle of the picture, above it and into it. */
const placeOf = (camera: PerspectiveCamera, right: number, up: number, away: number): Spot => {
  const { x, y, z } = new Vector3(right, up, -away).applyMatrix4(camera.matrixWorld);
  return { x, y, z, size: 1 };
};

/** What is drawn, in shares of half the picture: from -1 to 1 it can be seen. */
function drawn(camera: PerspectiveCamera, { x, y, z, size }: Spot, { half, wide, high }: Shape) {
  const [across, , , , , down] = camera.projectionMatrix.elements;
  const middle = new Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse);
  const grown = worldText.value * size;
  const foot = middle.y - half * size;
  return {
    left: ((middle.x - wide * grown) * across) / -middle.z,
    right: ((middle.x + wide * grown) * across) / -middle.z,
    bottom: (foot * down) / -middle.z,
    top: ((foot + high * grown) * down) / -middle.z,
  };
}
type Drawn = ReturnType<typeof drawn>;
const apart = (a: Drawn, b: Drawn) =>
  a.right <= b.left || b.right <= a.left || a.top <= b.bottom || b.top <= a.bottom;

/** One picture with these bubbles; the key is the index. */
function setup(camera = eye()) {
  const layout = createBubbleLayout();
  const picture = (all: readonly (readonly [Spot, Shape])[], seconds = DT) => {
    layout.begin(camera, seconds);
    return all.map(([at, shape], key) => {
      const spot = layout.fitFor(key)(at, shape);
      return { spot, seen: drawn(camera, spot, shape) };
    });
  };
  const one = (at: Spot, shape = SHOUT) => {
    const [first] = picture([[at, shape]]);
    if (!first) throw new Error("no bubble");
    return first;
  };
  return { camera, layout, picture, one, at: placeOf.bind(undefined, camera) };
}

describe("a speech bubble at the edge of the picture", () => {
  it("stays exactly where it is while it has room", () => {
    const { one, at } = setup();
    const place = at(0, 0, 10);
    expect(one(place).spot).toBe(place);
  });

  it.each([
    [1, 16 / 9, 1],
    [-1, 16 / 9, 1],
    [1, 390 / 844, 1],
    [-1, 16 / 9, 2],
  ])(
    "is whole while whoever speaks is in the picture (side %i, aspect %f, text x %i)",
    (side, aspect, text) => {
      worldText.value = text;
      const { one, at } = setup(eye(aspect));
      const edge = Math.tan(Math.PI / 6) * aspect * 12;
      for (const share of [0.5, 0.8, 0.95, 1]) {
        const { seen } = one(at(side * share * edge, 1, 12), LONG);
        expect(seen.left, String(share)).toBeGreaterThanOrEqual(-0.981);
        expect(seen.right, String(share)).toBeLessThanOrEqual(0.981);
        // It still stands as high as before, at the same distance.
        expect(seen.bottom).toBeCloseTo(
          drawn(setup(eye(aspect)).camera, at(0, 1, 12), LONG).bottom,
          6,
        );
      }
    },
  );

  it.each([1, -1])("shrinks away with who leaves the picture, never cut (side %i)", (side) => {
    const { one, at } = setup();
    const edge = Math.tan(Math.PI / 6) * (16 / 9) * 12;
    let last: number | undefined;
    for (let x = 0; x < edge + 1.2; x += 0.02) {
      const { left, right } = one(at(side * x, 1, 12)).seen;
      expect(Math.max(-left, right)).toBeLessThanOrEqual(0.98 + 1e-9);
      // The side towards the middle moves outwards all the time, at most twice as fast as the person.
      const inner = side > 0 ? left : -right;
      if (last !== undefined) {
        expect(inner).toBeGreaterThanOrEqual(last - 1e-9);
        expect(inner - last).toBeLessThan((2.1 * 0.02) / edge);
      }
      last = inner;
    }
    expect(one(at(side * edge, 1, 12)).spot.size).toBeCloseTo(1, 6);
    expect(one(at(side * (edge + 0.475), 1, 12)).spot.size).toBeCloseTo(0.5, 6);
    // It is gone before the layer leaves the speaker out, 1 m beyond the edge.
    expect(one(at(side * (edge + 0.96), 1, 12)).spot.size).toBe(0);
  });

  it("stays above the lower edge, and shrinks away with who is below it", () => {
    const { one, at } = setup();
    // 6 m away the lower edge is so far below the middle; the tail hangs 0.3 m below the plane's middle.
    const edge = 0.3 - Math.tan(Math.PI / 6) * 6;
    expect(one(at(0, edge, 6)).seen.bottom).toBeCloseTo(-0.98, 6);
    expect(one(at(0, edge, 6)).spot.size).toBeCloseTo(1, 6);
    const half = one(at(0, edge - 0.475, 6));
    expect([half.seen.bottom, half.spot.size]).toEqual([
      expect.closeTo(-0.98, 6),
      expect.closeTo(0.5, 6),
    ]);
    expect(one(at(0, edge - 0.96, 6)).spot.size).toBe(0);
  });

  it("comes down below the upper edge", () => {
    const { one, at } = setup();
    const { seen } = one(at(0, 3.4, 6));
    expect(seen.top).toBeCloseTo(0.98, 6);
    expect(seen.bottom).toBeLessThan(0.98);
  });

  it("gets smaller where it is wider than the picture", () => {
    const { one, at } = setup(eye(390 / 844));
    const { spot, seen } = one(at(0.3, 0, 2.5), LONG);
    expect(spot.size).toBeLessThan(1);
    expect([seen.left, seen.right]).toEqual([expect.closeTo(-0.98, 6), expect.closeTo(0.98, 6)]);
  });

  it("does not come into the picture from behind the camera", () => {
    const { one, at } = setup();
    const behind = at(1, 1, -5);
    expect(one(behind).spot).toBe(behind);
  });
});

describe("speech bubbles near each other", () => {
  it("move up over the first one, however many they are", () => {
    const { picture, at } = setup();
    const all = [0, 0.7, 1.4].map((x) => [at(x, 0, 10), SHOUT] as const);
    const seen = picture(all).map((one) => one.seen);
    const [first, second, third] = seen as [Drawn, Drawn, Drawn];
    expect(first).toEqual(drawn(eye(), all[0]?.[0] as Spot, SHOUT));
    expect([apart(first, second), apart(second, third), apart(first, third)]).toEqual([
      ...[true, true, true],
    ]);
    // The second is right above the first, and stays above its own speaker.
    expect(second.bottom - first.top).toBeLessThan(0.03);
    expect((second.left + second.right) / 2).toBeCloseTo((0.7 * 0.974) / 10, 3);
  });

  it("stay where they are beside each other, and above each other", () => {
    const { picture, at } = setup();
    for (const other of [at(1.9, 0, 10), at(0, 0.8, 10)]) {
      const both = picture([
        [at(0, 0, 10), SHOUT],
        [other, SHOUT],
      ]);
      expect(both[1]?.spot).toBe(other);
    }
  });

  it("end at the upper edge when there is no more room, also in a crowd of hundreds", () => {
    const { picture, at } = setup();
    const crowd = Array.from({ length: 700 }, () => [at(0, 1, 10), SHOUT] as const);
    const tops = picture(crowd).map(({ seen }) => seen.top);
    expect(Math.max(...tops)).toBeCloseTo(0.98, 6);
  });

  it("move up and down slowly, and a new one is at its place at once", () => {
    const { picture, at } = setup();
    const near = [
      [at(0, 0, 10), SHOUT],
      [at(1, 0, 10), SHOUT],
    ] as const;
    const wide = [near[0], [at(2.5, 0, 10), SHOUT]] as const;
    const bottomOf = (all: typeof near, seconds = DT) =>
      picture(all, seconds)[1]?.seen.bottom as number;
    const low = bottomOf(wide);
    const steps = Array.from({ length: 60 }, () => bottomOf(near));
    const high = steps.at(-1) as number;
    expect(high - low).toBeGreaterThan(0.1);
    let last = low;
    for (const step of steps) {
      expect(step).toBeGreaterThanOrEqual(last);
      expect(step - last).toBeLessThan(0.2 * (high - low));
      last = step;
    }
    // Down again, in the end exactly to its place.
    expect(bottomOf(wide)).toBeGreaterThan(low + 0.8 * (high - low));
    for (let i = 0; i < 120; i++) bottomOf(wide);
    expect(bottomOf(wide)).toBe(low);
    // Who comes new does not slide in.
    expect(setup().picture(near)[1]?.seen.bottom).toBeCloseTo(high, 3);
  });

  it.each([
    // The limits of two shouts 10 m away: their size, and the room between them.
    ["beside each other", (GAP * 10) / LENS.across + 1.6, 0],
    ["below the first one", 0.4, -(GAP * 10) / LENS.down - 0.6],
  ])("do not go up and down when they nearly touch, %s", (_name, x, y) => {
    const { picture, at } = setup();
    // Two people who walk: their distance changes by a pixel or two and back.
    const pictures = Array.from({ length: 200 }, (_, i) => {
      const sway = 0.02 * Math.sin(i / 3);
      const both = [at(0, 0, 10), y === 0 ? at(x + sway, 0, 10) : at(x, y + sway, 10)] as const;
      return picture(both.map((spot) => [spot, SHOUT]))[1]?.seen.bottom as number;
    });
    const steps = pictures.slice(61).map((one, i) => one - (pictures[60 + i] as number));
    // It has gone to one side of the limit by then. What is left is the way of the person.
    expect(Math.max(...steps.map(Math.abs))).toBeLessThan(0.004);
  });

  it("stay below or above another one when the room between two is just enough for them", () => {
    const { picture, at } = setup();
    const pictures = Array.from({ length: 200 }, (_, i) => {
      // The second one is so high above the first that a third has just enough room between them.
      const high = 1.2 + (2 * GAP + 0.05) * (10 / LENS.down) + 0.02 * Math.sin(i / 8);
      const all = [at(0, 0, 10), at(0, high, 10), at(0.3, 0.05, 10)] as const;
      return picture(all.map((spot) => [spot, SHOUT]))[2]?.seen.bottom as number;
    });
    const steps = pictures.slice(1).map((one, i) => one - (pictures[i] as number));
    expect(Math.max(...steps.map(Math.abs))).toBeLessThan(0.004);
  });

  it("do not make way for one that has shrunk away beside the picture", () => {
    const { picture, at } = setup();
    const shout = at(11.6, -0.1, 12);
    const [gone, seen] = picture([
      [at(20, 0, 12), LONG],
      [shout, SHOUT],
    ]);
    expect(gone?.spot.size).toBe(0);
    expect(seen?.seen.bottom).toBeCloseTo(drawn(eye(), shout, SHOUT).bottom, 6);
  });

  it("forget who has stopped to speak", () => {
    const { picture, at } = setup();
    const both = [
      [at(0, 0, 10), SHOUT],
      [at(0.5, 0, 10), SHOUT],
    ] as const;
    const high = picture(both)[1]?.seen.bottom;
    picture(both.slice(0, 1));
    // With the next words the bubble is at its place at once again.
    expect(picture(both)[1]?.seen.bottom).toBe(high);
  });
});
