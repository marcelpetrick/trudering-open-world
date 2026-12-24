// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063: the streets and houses of the big map are drawn in slices into a picture that is larger
// than the window, and then only copied.
import { describe, expect, it } from "vitest";
import { createBackdrop, houseBlocks } from "../../../src/map/backdrop";

const BOUNDS = { xMin: 0, xMax: 2000, zMin: 0, zMax: 1000 };
const SIZE = { width: 400, height: 200 };

type Call = [name: string, ...args: unknown[]];
function canvas() {
  const calls: Call[] = [];
  const context = new Proxy(
    { calls },
    {
      get: (target, name) =>
        name === "calls"
          ? target.calls
          : (...args: unknown[]) => void calls.push([String(name), ...args]),
      set: () => true,
    },
  );
  return { width: 0, height: 0, calls, getContext: () => context };
}
type Canvas = ReturnType<typeof canvas>;

/** Twenty blocks in a row, 100 m each, with one house and one street triangle each. */
function world(perLook = 100) {
  let time = 0;
  const made: Canvas[] = [];
  const houses = Array.from({ length: 20 }, (_, k) => [
    { x: 100 * k + 10, z: 500 },
    { x: 100 * k + 20, z: 500 },
    { x: 100 * k + 20, z: 510 },
  ]);
  const backdrop = createBackdrop({
    bounds: BOUNDS,
    houses,
    streets: Array.from({ length: 10 }, (_, k) => ({
      x: 200 * k,
      z: 400,
      triangles: [0, 0, 10, 0, 10, 10],
    })),
    tileSize: 200,
    canvas: () => {
      const one = canvas();
      made.push(one);
      return one as unknown as HTMLCanvasElement;
    },
    now: () => (time += perLook),
  });
  const screen = canvas();
  const draw = (view = { x: 1000, z: 500, scale: 1 }, ratio = 1) => {
    screen.calls.length = 0;
    const sharp = backdrop.draw(
      screen.getContext() as unknown as CanvasRenderingContext2D,
      view,
      SIZE,
      ratio,
    );
    return { sharp, copies: screen.calls.filter(([name]) => name === "drawImage").length };
  };
  /** Draws until the picture is sharp and returns the number of frames. */
  const settle = (...args: Parameters<typeof draw>) => {
    for (let frames = 1; frames < 500; frames++) if (draw(...args).sharp) return frames;
    throw new Error("never sharp");
  };
  return { draw, settle, made, screen };
}

const fills = ({ calls }: Canvas) => calls.filter(([name]) => name === "fill").length;

describe("houseBlocks", () => {
  it("groups the outlines by place, so a picture draws only those near it", () => {
    const at = (x: number) => [
      { x, z: 0 },
      { x: x + 5, z: 0 },
      { x, z: 5 },
    ];
    const blocks = houseBlocks([at(0), at(10), at(5000)]);
    expect(blocks.map(({ rings }) => rings.length)).toEqual([2, 1]);
    expect(blocks[0]).toMatchObject({ xMin: 0, xMax: 15, zMin: 0, zMax: 5 });
  });
});

describe("the backdrop", () => {
  it("draws a little per frame and says when the picture is sharp", () => {
    const { draw, settle, made } = world();
    expect(draw().sharp).toBe(false);
    expect(settle()).toBeGreaterThan(3);
    // One picture of the whole world, and one of the window and its surroundings.
    expect(made).toHaveLength(2);
    const count = made.map(fills);
    expect(draw()).toEqual({ sharp: true, copies: 2 });
    expect(made.map(fills)).toEqual(count);
  });

  it("draws all of it at once on a fast machine", () => {
    expect(world(0).draw().sharp).toBe(true);
  });

  it("draws only blocks near the window in the sharp picture", () => {
    const { settle, made } = world();
    settle();
    const [whole, near] = made as [Canvas, Canvas];
    expect(fills(whole)).toBeGreaterThan(fills(near));
    expect(fills(near)).toBeGreaterThan(0);
  });

  it("only copies while the window stays near, and draws anew when it leaves or zooms", () => {
    const { draw, settle, made } = world();
    settle();
    expect(draw({ x: 1040, z: 500, scale: 1 }).sharp).toBe(true);
    expect(made).toHaveLength(2);
    // Far away the picture of the whole world stands in until the sharp one is ready.
    expect(draw({ x: 300, z: 500, scale: 1 })).toEqual({ sharp: false, copies: 2 });
    settle({ x: 300, z: 500, scale: 1 });
    expect(draw({ x: 300, z: 500, scale: 1.5 }).sharp).toBe(false);
    settle({ x: 300, z: 500, scale: 1.5 });
    // Two pictures take turns, so no memory is asked for again.
    expect(made).toHaveLength(3);
  });

  it("starts again when the window moves on before the picture is ready", () => {
    const { draw, settle } = world();
    settle();
    draw({ x: 300, z: 500, scale: 1 });
    draw({ x: 300, z: 500, scale: 1 });
    draw({ x: 1700, z: 500, scale: 1 });
    expect(settle({ x: 1700, z: 500, scale: 1 })).toBeGreaterThan(1);
  });

  it("copies the picture to whole pixels, so the streets stay sharp", () => {
    const { settle, screen, draw } = world();
    const view = { x: 1000.3, z: 500.7, scale: 1 };
    settle(view, 2);
    draw(view, 2);
    const [, e, f] = [0, 4, 5].map(
      (at) => screen.calls.filter(([name]) => name === "setTransform")[1]?.[at + 1],
    );
    expect(Number.isInteger(e)).toBe(true);
    expect(Number.isInteger(f)).toBe(true);
  });
});
