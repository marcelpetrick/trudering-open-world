// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from "vitest";
import { Mesh, Vector3 } from "three";
import {
  CLEAN_WEAR,
  FULL_HEALTH,
  GLASS_NAMES,
  PANEL_NAMES,
  stepDamage,
} from "../../../src/car/damage";
import {
  createCarModel,
  dentCarModel,
  restoreCarModel,
  syncCarDamage,
  updateCarModel,
} from "../../../src/car/model";

const car = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };

test("separate panels and transparent panes surround a furnished cabin", () => {
  const model = createCarModel();
  expect(PANEL_NAMES.map((name) => model.damageRig.panels[name].hinge.name)).toEqual(PANEL_NAMES);
  expect(GLASS_NAMES.map((name) => model.damageRig.glass[name].pane.material.transparent)).toEqual(
    Array(6).fill(true),
  );
  expect(model.root.getObjectByName("interior")?.visible).toBe(true);
  expect(model.root.getObjectByName("driver")?.visible).toBe(true);
  updateCarModel(model, { ...car, steerAngle: 0.2 }, 0.1);
  expect(model.damageRig.steering.rotation.z).toBeCloseTo(-0.74, 12);
});

test("glass and hinges show their actual working states, then reset", () => {
  const model = createCarModel();
  const front = {
    kind: "building",
    point: [0, 2.05],
    normal: [0, -1],
    impactSpeed: 40 / 3.6,
  } as const;
  const first = stepDamage(FULL_HEALTH, front, 0, front.kind, car).state;
  const torn: string[] = [];
  const shards: string[] = [];
  const transitions = {
    detach: (name: string) => torn.push(name),
    shatter: (name: string) => shards.push(name),
  };
  syncCarDamage(model, first, 0.2, transitions);
  expect(model.damageRig.panels.bonnet.hinge.rotation.x).toBeLessThan(-0.4);
  expect(model.damageRig.glass.windshield.pane.visible).toBe(false);
  expect(shards).toEqual(["windshield"]);
  const clear = stepDamage(first, undefined, 1).state;
  const side = { ...front, point: [0.9, 0.3], normal: [-1, 0], impactSpeed: 80 / 3.6 } as const;
  const damaged = stepDamage(clear, side, 0, side.kind, car).state;
  syncCarDamage(model, damaged, 0.2, transitions);
  expect(torn).toEqual(["frontLeft"]);
  expect(model.damageRig.panels.frontLeft.hinge.visible).toBe(false);
  expect(model.damageRig.glass.frontLeft.pane.visible).toBe(false);
  syncCarDamage(model, FULL_HEALTH, 0, transitions);
  expect(model.damageRig.panels.frontLeft.hinge.visible).toBe(true);
  expect(model.damageRig.panels.bonnet.hinge.rotation.x).toBe(0);
  expect(model.damageRig.glass.frontLeft.pane.visible).toBe(true);
});

test("REQ-073 the material of the scratches is in the car from the start, so it compiles while loading", () => {
  const model = createCarModel();
  const { panels, scratchMaterial } = model.damageRig;
  const scratched: Mesh[] = [];
  const list = () => {
    scratched.length = 0;
    model.root.traverse((part) => {
      if (part instanceof Mesh && part.material === scratchMaterial) scratched.push(part as Mesh);
    });
    return scratched.map(({ visible }) => visible);
  };
  expect(list()).toEqual([false]);
  // Three.js makes one program per set of attributes: the stand-in needs those of a real scratch.
  const attributes = () => scratched.map(({ geometry }) => Object.keys(geometry.attributes).sort());
  const [standIn] = attributes();
  const scratches = [{ panel: "frontLeft", at: 0.3, length: 0.4 }] as const;
  syncCarDamage(model, { ...FULL_HEALTH, wear: { ...CLEAN_WEAR, scratches } }, 0);
  expect(panels.frontLeft.scratch.children).toHaveLength(1);
  expect(list().sort()).toEqual([false, true]);
  expect(attributes()).toEqual([standIn, standIn]);
});

test("a later dent reprojects the scratch decal onto the deformed door", () => {
  const model = createCarModel();
  const hit = {
    kind: "building",
    point: [0.9, 0.3],
    normal: [-1, 0],
    impactSpeed: 5 / 3.6,
  } as const;
  const bump = stepDamage(FULL_HEALTH, hit, 0, hit.kind, car).state;
  const { scratch } = model.damageRig.panels.frontLeft;
  syncCarDamage(model, bump, 0);
  const shown = () => scratch.children[0] as Mesh;
  const decal = shown().geometry;
  expect(shown().name).toBe("scratch decal");
  syncCarDamage(model, bump, 0.1);
  expect(shown().geometry).toBe(decal);

  const impact = { ...hit, impactSpeed: 25 / 3.6 };
  const result = stepDamage(stepDamage(bump, undefined, 1).state, impact, 0, hit.kind, car);
  dentCarModel(model, car, impact);
  syncCarDamage(model, result.state, 0);
  expect(shown().name).toBe("scratch decal");
  expect(shown().geometry).not.toBe(decal);
  syncCarDamage(model, FULL_HEALTH, 0);
  expect(scratch.children).toHaveLength(0);
});

test("bumper and right-door scratches project onto their own panels", () => {
  const model = createCarModel();
  const scratches = [
    { panel: "frontBumper", at: 0, length: 0.4 },
    { panel: "rearBumper", at: 0, length: 0.4 },
    { panel: "frontRight", at: 0.3, length: 0.4 },
    { panel: "frontLeft", at: 0.3, length: 0.011 },
  ] as const;
  const { panels } = model.damageRig;
  syncCarDamage(model, { ...FULL_HEALTH, wear: { ...CLEAN_WEAR, scratches } }, 0);

  for (const { panel } of scratches.slice(0, 3)) {
    const { scratch } = panels[panel];
    expect(
      scratch.children.map(({ name }) => name),
      panel,
    ).toEqual(["scratch decal"]);
    const decal = scratch.children[0] as Mesh;
    expect(decal.geometry.getAttribute("position").count, panel).toBeGreaterThan(0);
    // The panel itself is on no layer, as it is drawn with the joined paint.
    expect(decal.layers.mask).toBe(model.root.layers.mask);
    expect(decal.renderOrder).toBe(3);
  }
  expect(panels.frontLeft.scratch.children).toEqual([]);
});

test.each([
  ["front", 1, ["headlight", "fog lenses", "trim", "chrome"]],
  ["rear", -1, ["taillight", "number plate", "trim"]],
] as const)(
  "the lamps and the trim at the %s follow a dent, and return after repair",
  (_, end, names) => {
    const model = createCarModel();
    const { frontBumper, rearBumper } = model.damageRig.panels;
    const bumper = end > 0 ? frontBumper : rearBumper;
    const fixed = model.root.getObjectByName("paint") as Mesh;
    /** The places of all corners of a mesh. */
    const cornersOf = ({ geometry }: Mesh) => {
      const position = geometry.getAttribute("position");
      return Array.from({ length: position.count }, (_, i) =>
        new Vector3().fromBufferAttribute(position, i),
      );
    };
    const parts = names.map((name) => {
      const lamp = model.root.getObjectByName(name);
      const on =
        name === "headlight" || name === "taillight" ? lamp : bumper.skin.getObjectByName(name);
      return on as Mesh;
    });
    const body = [fixed, bumper.surface as Mesh];
    const before = { parts: parts.map(cornersOf), body: body.flatMap(cornersOf) };
    // Into a wall with one side of the front or of the rear.
    dentCarModel(model, car, {
      point: [0.6, 2.05 * end],
      normal: [0, -end],
      impactSpeed: 60 / 3.6,
    });
    const dented = body.flatMap(cornersOf);
    parts.forEach((part, which) => {
      const was = before.parts[which] as Vector3[];
      let most = 0;
      cornersOf(part).forEach((now, i) => {
        const from = was[i] as Vector3;
        // The nearest corner of the painted body, and how far the wall has pushed both.
        const distances = before.body.map((point) => point.distanceTo(from));
        const near = distances.indexOf(Math.min(...distances));
        const pushed = ((before.body[near] as Vector3).z - (dented[near] as Vector3).z) * end;
        const moved = (from.z - now.z) * end;
        expect(Math.abs(moved - pushed), part.name).toBeLessThan(0.06);
        most = Math.max(most, moved);
      });
      expect(most, part.name).toBeGreaterThan(0.12);
    });
    restoreCarModel(model, 1);
    expect(parts.map(cornersOf)).toEqual(before.parts);
  },
);

test("the inner trim follows a dent and returns with the door skin after repair", () => {
  const model = createCarModel();
  const { skin } = model.damageRig.panels.frontLeft;
  const liner = skin.getObjectByName("door lining") as Mesh;
  const position = liner.geometry.getAttribute("position");
  const original = position.getX(0);
  const impact = { point: [0.9, 0.3], normal: [-1, 0], impactSpeed: 35 / 3.6 } as const;
  dentCarModel(model, car, impact);
  expect(position.getX(0)).toBeLessThan(original);
  restoreCarModel(model, 1);
  expect(position.getX(0)).toBe(original);
});

test("the boot, rear bumper and both door hinges move toward their open positions", () => {
  const model = createCarModel();
  const impact = { kind: "building", impactSpeed: 40 / 3.6 } as const;
  const hit = (point: [number, number], normal: [number, number]) =>
    stepDamage(FULL_HEALTH, { ...impact, point, normal }, 0, impact.kind, car).state;
  const { panels } = model.damageRig;

  syncCarDamage(model, hit([0, -2.05], [0, 1]), 0);
  expect(panels.boot.hinge.rotation.x).toBe(-0.46);
  // REQ-038: the sagging rear bumper rests its low corner on the ground.
  expect(panels.rearBumper.hinge.rotation.z).toBe(0.152);
  syncCarDamage(model, hit([0.9, 0.3], [-1, 0]), 0);
  expect(panels.frontLeft.hinge.rotation.y).toBe(-0.32);
  expect(panels.boot.hinge.rotation.x).toBe(0);
  syncCarDamage(model, hit([-0.9, 0.3], [1, 0]), 0);
  expect(panels.frontRight.hinge.rotation.y).toBe(0.32);
  expect(panels.frontLeft.hinge.rotation.y).toBe(0);
});
