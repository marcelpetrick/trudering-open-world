// SPDX-License-Identifier: GPL-3.0-or-later
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createCarModel, groundCarModel, updateCarModel } from "../../../src/car/model";
import { terrainTriangleHeight } from "../../../src/roads/drape";
import { parseRoads } from "../../../src/roads/format";
import { createRoadQueries, surfaceHeight } from "../../../src/roads/height";
import { drawnSurface } from "../roads/drawn";
import { bumpyField, fixtureBuffer } from "../roads/fixture";

/** Assumption A-9: contact may differ from the drawn road by at most 0.0201 m. */
const A9 = 0.0201;
const TIRE_RADIUS = 0.32;

describe("tyre contact on the road (REQ-017)", () => {
  const { meshes } = parseRoads(fixtureBuffer());
  const field = bumpyField();
  const roads = createRoadQueries(meshes, field);
  const groundAt = surfaceHeight(roads.heightAt, field);
  const drawnAt = drawnSurface(meshes, field);

  it.each([0, 0.4])(
    "keeps all four tyres on the drawn surface while the car climbs the kerb at heading %s",
    (heading) => {
      const model = createCarModel();
      const wheel = new Vector3();
      const errors: number[] = [];
      let straddling = 0;
      // From the middle of the 6 m main road onto its north sidewalk (kerb at z = 3).
      for (let k = 0; k < 70; k++) {
        const along = 0.013 + 0.07 * k;
        const state = {
          x: -30.013 + along * Math.sin(heading),
          z: along * Math.cos(heading),
          heading,
          speed: 0,
          steerAngle: 0,
        };
        updateCarModel(model, state, 0);
        groundCarModel(model, groundAt);
        model.root.updateMatrixWorld(true);
        const surfaces = new Set<string>();
        for (const { steering } of model.wheels) {
          steering.getWorldPosition(wheel);
          surfaces.add(roads.surfaceAt(wheel.x, wheel.z));
          // Off the road the drawn ground is the terrain triangle.
          const drawn = drawnAt(wheel.x, wheel.z) ?? terrainTriangleHeight(field, wheel.x, wheel.z);
          errors.push(Math.abs(wheel.y - TIRE_RADIUS - drawn));
        }
        if (surfaces.has("carriageway") && surfaces.has("sidewalk")) straddling++;
      }
      expect(straddling, "poses with tyres on the road and on the sidewalk").toBeGreaterThan(20);
      expect(errors).toHaveLength(280);
      expect(Math.max(...errors), "largest tyre gap or overlap in metres").toBeLessThanOrEqual(A9);
    },
  );
});

describe("body on sloped ground", () => {
  const parked = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };

  it("stays level on flat ground with the wheels at their rest height", () => {
    const model = createCarModel();
    updateCarModel(model, parked, 0);
    groundCarModel(model, () => 5);
    expect(model.root.position.y).toBe(5);
    expect(model.wheels.map(({ steering }) => steering.position.y)).toEqual([
      TIRE_RADIUS,
      TIRE_RADIUS,
      TIRE_RADIUS,
      TIRE_RADIUS,
    ]);
    expect([model.body.position.y, model.body.rotation.x, model.body.rotation.z]).toEqual([
      0.45, 0, 0,
    ]);
  });

  it("lifts the nose on a rise ahead and the left side where the left wheels stand higher", () => {
    const model = createCarModel();
    updateCarModel(model, parked, 0);
    // The car faces +z; its left side is +x. The front wheels stand 0.13 m higher.
    groundCarModel(model, (_, z) => (z > 0 ? 0.13 : 0));
    expect(model.body.rotation.x).toBeCloseTo(-Math.atan2(0.13, 2.6), 12);
    expect(model.body.rotation.z).toBe(0);
    groundCarModel(model, (x) => (x > 0 ? 0.12 : 0));
    expect(model.body.rotation.z).toBeCloseTo(Math.atan2(0.12, 1.56), 12);
    expect(model.body.rotation.x).toBe(0);
    expect(model.body.position.y).toBeCloseTo(0.45 + 0.06, 12);
  });
});
