// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the part of the canvas that a view is drawn in, in whole pixels of the canvas.
import { PerspectiveCamera, type Vector2, type WebGLRenderer } from "three";
import { describe, expect, it, vi } from "vitest";
import { createPort } from "../../../src/views/port";
import { stacked, WHOLE, type Rectangle } from "../../../src/views/view";

function setUp(width: number, height: number, ratio: number) {
  const calls: [name: string, ...values: unknown[]][] = [];
  const note =
    (name: string) =>
    (...values: unknown[]) =>
      void calls.push([name, ...values]);
  const renderer = {
    getPixelRatio: () => ratio,
    getSize: (into: Vector2) => into.set(width, height),
    getDrawingBufferSize: (into: Vector2) => into.set(width * ratio, height * ratio).floor(),
    ...{ setViewport: note("viewport"), setScissor: note("scissor") },
    setScissorTest: note("test"),
  } as unknown as WebGLRenderer;
  return { calls, port: createPort(renderer, note("fit")) };
}
const camera = new PerspectiveCamera(50, 2);
const seen = (rectangle: Rectangle) => ({ camera, rectangle });
const TOP = seen({ left: 0, top: 0, width: 1, height: 0.5 });

describe("REQ-104 the part of the canvas for a view", () => {
  it("is nothing special for one view: three.js keeps its whole canvas", () => {
    const { calls, port } = setUp(1280, 720, 1.5);
    const work = vi.fn();
    port(seen(WHOLE), work);
    expect(work.mock.calls).toEqual([[camera]]);
    expect(calls).toEqual([["fit", 1080, 50]]);
  });

  it("is a rectangle that nothing is drawn or cleared outside of, and then the whole canvas", () => {
    const { calls, port } = setUp(1280, 720, 1);
    port(TOP, (eye) => calls.push(["draw", eye]));
    // three.js counts from the lower edge.
    expect(calls).toEqual([
      ["viewport", 0, 360, 1280, 360],
      ["scissor", 0, 360, 1280, 360],
      ["test", true],
      ["fit", 360, 50],
      ["draw", camera],
      ["test", false],
      ["viewport", 0, 0, 1280, 720],
    ]);
  });

  it("gives the canvas back after an error too", () => {
    const { calls, port } = setUp(100, 100, 1);
    const broken = () => {
      throw new Error("broken");
    };
    expect(() => {
      port(TOP, broken);
    }).toThrow("broken");
    expect(calls.slice(-2)).toEqual([
      ["test", false],
      ["viewport", 0, 0, 100, 100],
    ]);
  });

  it.each([
    [1281, 721, 1],
    [1281, 721, 1.25],
    [1366, 657, 1.1],
    [963, 541, 0.85],
  ])("leaves no row of pixels out and draws none twice: %i x %i at %f", (width, height, ratio) => {
    const { calls, port } = setUp(width, height, ratio);
    for (const half of stacked(2)) port(seen(half), () => undefined);
    const heights = calls.flatMap(([name, pixels]) => (name === "fit" ? [pixels as number] : []));
    const all = Math.floor(height * ratio);
    expect(heights.reduce((sum, one) => sum + one)).toBe(all);
    expect(Math.abs((heights[0] ?? 0) - (heights[1] ?? 0))).toBeLessThanOrEqual(1);
    // As three.js works out the pixels again.
    const boxes = calls.filter(([name]) => name === "scissor");
    const rows = boxes.map(([, , y, , high]) =>
      [y, high].map((value) => Math.round((value as number) * ratio)),
    );
    expect(rows).toEqual([
      [heights[1], heights[0]],
      [0, heights[1]],
    ]);
    for (const [, x, , wide] of boxes)
      expect([x, Math.round((wide as number) * ratio)]).toEqual([0, Math.floor(width * ratio)]);
  });
});
