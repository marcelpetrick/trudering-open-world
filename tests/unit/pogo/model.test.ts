// SPDX-License-Identifier: GPL-3.0-or-later
import { Box3, type Mesh } from "three";
import { describe, expect, it } from "vitest";
import {
  PEG_Y,
  SPRING_LENGTH,
  SPRING_TRAVEL,
  TIP_TOP,
  createPogoModel,
  soleHeight,
} from "../../../src/pogo/model";
import { GRIP } from "../../../src/pogo/pose";

const bounds = (mesh: Mesh) => new Box3().setFromObject(mesh);

describe("createPogoModel", () => {
  it("is a rubber tip, a spring and the upper part with pole, pegs and handle", () => {
    const model = createPogoModel();
    expect(model.group.children).toEqual([model.tip, model.spring, model.upper]);
    for (const mesh of [model.tip, model.spring, model.upper]) {
      expect(mesh.castShadow).toBe(true);
      expect(mesh.geometry.getAttribute("position").count).toBeGreaterThan(0);
    }
    const tip = bounds(model.tip);
    expect(tip.min.y).toBeCloseTo(0, 6);
    expect(tip.max.y).toBeCloseTo(TIP_TOP, 6);
    const spring = bounds(model.spring);
    expect(spring.min.y).toBeGreaterThanOrEqual(TIP_TOP - 0.01);
    expect(spring.max.y).toBeLessThanOrEqual(TIP_TOP + SPRING_LENGTH + 0.01);
    const upper = bounds(model.upper);
    // The pegs hang 2 cm thick below their top, where the soles stand.
    expect(upper.min.y).toBeCloseTo(PEG_Y - 0.02, 6);
    // The handle reaches past both grips, at the height of the hands.
    expect(upper.max.x).toBeGreaterThan(GRIP.x);
    expect(upper.min.x).toBeLessThan(-GRIP.x);
    expect(upper.max.y).toBeGreaterThan(PEG_Y + GRIP.y);
    expect(upper.max.y).toBeLessThan(PEG_Y + GRIP.y + 0.15);
  });

  it("stays small: fewer than 4,000 triangles in three draw calls", () => {
    const model = createPogoModel();
    const triangles = [model.tip, model.spring, model.upper].reduce(
      (sum, mesh) => sum + (mesh.geometry.index?.count ?? 0) / 3,
      0,
    );
    expect(triangles).toBeLessThan(4000);
    expect(triangles).toBeGreaterThan(500);
  });

  it("squashes the spring and lowers the upper part on landing", () => {
    const model = createPogoModel();
    model.update(0);
    expect(model.upper.position.y).toBeCloseTo(0, 12);
    expect(model.spring.scale.y).toBe(1);
    model.update(1);
    expect(model.upper.position.y).toBeCloseTo(-SPRING_TRAVEL, 12);
    expect(model.spring.scale.y).toBeCloseTo((SPRING_LENGTH - SPRING_TRAVEL) / SPRING_LENGTH, 12);
    // The squashed spring still reaches from the tip to the upper part.
    const spring = bounds(model.spring);
    expect(spring.max.y).toBeLessThanOrEqual(TIP_TOP + SPRING_LENGTH - SPRING_TRAVEL + 0.01);
    expect(spring.min.y).toBeGreaterThanOrEqual(TIP_TOP - 0.01);
  });
});

describe("soleHeight", () => {
  it("is the peg top above the tip, lower by the spring travel when squashed", () => {
    expect(soleHeight(0)).toBe(PEG_Y);
    expect(soleHeight(1)).toBeCloseTo(PEG_Y - SPRING_TRAVEL, 12);
    expect(PEG_Y).toBeCloseTo(TIP_TOP + SPRING_LENGTH, 12);
  });
});
