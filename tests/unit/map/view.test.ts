// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-063: the part of the world that the big map shows, its zoom and its limits.
import { describe, expect, it } from "vitest";
import {
  MAX_SCALE,
  clampView,
  fitView,
  moveView,
  toScreen,
  toWorld,
  zoomView,
} from "../../../src/map/view";

const BOUNDS = { xMin: -2000, xMax: 1000, zMin: -1000, zMax: 1500 };
const SIZE = { width: 800, height: 500 };
const middle = { x: 0, z: 0, scale: 1 };

describe("the view of the big map", () => {
  it("has north up and east to the right, with its place in the middle", () => {
    const view = { x: 100, z: 50, scale: 2 };
    expect(toScreen(view, SIZE, { x: 100, z: 50 })).toEqual([400, 250]);
    expect(toScreen(view, SIZE, { x: 110, z: 45 })).toEqual([420, 240]);
    expect(toWorld(view, SIZE, 420, 240)).toEqual({ x: 110, z: 45 });
  });

  it("zooms about the pointer: the place under it stays there", () => {
    const place = toWorld(middle, SIZE, 600, 100);
    const near = zoomView(middle, SIZE, BOUNDS, 600, 100, 1.5);
    expect(near.scale).toBe(1.5);
    expect(toScreen(near, SIZE, place)[0]).toBeCloseTo(600, 9);
    expect(toScreen(near, SIZE, place)[1]).toBeCloseTo(100, 9);
  });

  it("zooms in no farther than to single houses, and out no farther than to the whole world", () => {
    expect(zoomView(middle, SIZE, BOUNDS, 400, 250, 1000).scale).toBe(MAX_SCALE);
    // The world is 3000 m by 2500 m: the height decides here, the width in a narrow window.
    expect(zoomView(middle, SIZE, BOUNDS, 400, 250, 0.001).scale).toBe(500 / 2500);
    const phone = { width: 300, height: 600 };
    expect(zoomView(middle, phone, BOUNDS, 150, 300, 0.001).scale).toBe(300 / 3000);
  });

  it("moves with the finger and stops at the edge of the world", () => {
    expect(moveView(middle, SIZE, BOUNDS, 30, -20)).toEqual({ x: -30, z: 20, scale: 1 });
    // Half of the window is 400 m by 250 m.
    expect(moveView(middle, SIZE, BOUNDS, -9000, -9000)).toEqual({ x: 600, z: 1250, scale: 1 });
    expect(moveView(middle, SIZE, BOUNDS, 9000, 9000)).toEqual({ x: -1600, z: -750, scale: 1 });
  });

  it("keeps the world in the middle of a window that is wider than the world", () => {
    expect(clampView({ x: 900, z: 0, scale: 0.2 }, SIZE, BOUNDS)).toEqual({
      x: -500,
      z: 250,
      scale: 0.2,
    });
  });

  it("opens with all places in view, clear of the edge, but not closer than needed", () => {
    const spots = [
      { x: 0, z: 0 },
      { x: 700, z: 300 },
    ];
    const view = fitView(spots, SIZE, BOUNDS);
    for (const spot of spots) {
      const [x, y] = toScreen(view, SIZE, spot);
      expect(Math.min(x, SIZE.width - x)).toBeGreaterThan(40);
      expect(Math.min(y, SIZE.height - y)).toBeGreaterThan(40);
    }
    expect([view.x, view.z]).toEqual([350, 150]);
    // One place alone: a window of some streets, not a single house.
    expect(fitView([{ x: 0, z: 0 }], SIZE, BOUNDS)).toEqual({ x: 0, z: 0, scale: 1 });
  });
});
