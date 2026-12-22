// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the paint shop changes the colour of the whole painted body, and it stays.
import { Color, Mesh, MeshPhysicalMaterial } from "three";
import { describe, expect, it } from "vitest";
import { PANEL_NAMES } from "../../../src/car/damage";
import {
  createCarModel,
  repairCarModel,
  setCarBurn,
  setCarPaint,
  type CarModel,
} from "../../../src/car/model";
import { CAR_COLOURS, FIRST_COLOUR } from "../../../src/missions/paint";

const GREEN = 0x2f7d46;

function named(model: CarModel, name: string): Mesh {
  const mesh = model.root.getObjectByName(name);
  if (!(mesh instanceof Mesh)) throw new Error(`no ${name}`);
  return mesh as Mesh;
}
const bodyColour = (model: CarModel) =>
  (named(model, "paint").material as MeshPhysicalMaterial).color;

/** How many vertices of the window pillars have each colour. */
function pillarColours(model: CarModel): Map<number, number> {
  const colours = named(model, "pillars").geometry.getAttribute("color");
  const counts = new Map<number, number>();
  for (let index = 0; index < colours.count; index++) {
    const hex = new Color().fromBufferAttribute(colours, index).getHex();
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  return counts;
}

describe("the paint of the player's car (REQ-050)", () => {
  it("starts with the first colour of the paint shop", () => {
    const model = createCarModel();
    expect(bodyColour(model).getHex()).toBe(FIRST_COLOUR.hex);
    expect(pillarColours(model).has(FIRST_COLOUR.hex)).toBe(true);
  });

  it("colours the body, the doors and the window pillars, and nothing else", () => {
    const model = createCarModel();
    const pillars = pillarColours(model);
    const others = model.wear.looks.slice(1).map(({ material }) => material.color.getHex());
    const before = named(model, "pillars").geometry.getAttribute("color");
    const { version } = before as unknown as { version: number };
    setCarPaint(model, GREEN);
    expect(bodyColour(model).getHex()).toBe(GREEN);
    for (const name of PANEL_NAMES) {
      const material = model.damageRig.panels[name].surface?.material as MeshPhysicalMaterial;
      expect(material.color.getHex(), name).toBe(GREEN);
    }
    const painted = pillarColours(model);
    expect(painted.has(FIRST_COLOUR.hex)).toBe(false);
    expect(painted.get(GREEN)).toBe(pillars.get(FIRST_COLOUR.hex));
    expect([...painted.values()].toSorted()).toEqual([...pillars.values()].toSorted());
    expect((before as unknown as { version: number }).version).toBeGreaterThan(version);
    expect(model.wear.looks.slice(1).map(({ material }) => material.color.getHex())).toEqual(
      others,
    );
  });

  it("takes every colour of the paint shop, one after the other", () => {
    const model = createCarModel();
    for (const { hex } of CAR_COLOURS) {
      setCarPaint(model, hex);
      expect(bodyColour(model).getHex()).toBe(hex);
      expect(pillarColours(model).has(hex)).toBe(true);
    }
  });

  it("stays through burning, repair and a new car", () => {
    const model = createCarModel();
    setCarPaint(model, GREEN);
    setCarBurn(model, 1);
    const burnt = bodyColour(model).getHex();
    expect(burnt).not.toBe(GREEN);
    repairCarModel(model);
    expect(bodyColour(model).getHex()).toBe(GREEN);
    // Paint on a burnt car shows only on the new one.
    setCarBurn(model, 1);
    setCarPaint(model, FIRST_COLOUR.hex);
    expect(bodyColour(model).getHex()).toBe(burnt);
    repairCarModel(model);
    expect(bodyColour(model).getHex()).toBe(FIRST_COLOUR.hex);
  });
});
