// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  EquirectangularReflectionMapping,
  ExtrudeGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Raycaster,
  Vector3,
} from "three";
import { assert, describe, expect, it, vi } from "vitest";
import { DENT_CAP, DENT_DEPTH } from "../../../src/car/dents";
import {
  createCarModel,
  dentCarModel,
  repairCarModel,
  restoreCarModel,
  setCarBurn,
  syncCarDamage,
  updateCarModel,
} from "../../../src/car/model";
import type { CarState } from "../../../src/car/physics";
import { drawnMeshes } from "./drawn";

const parked: CarState = { x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 };

function meshesOf(model: ReturnType<typeof createCarModel>): Mesh[] {
  const meshes: Mesh[] = [];
  model.root.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object as Mesh);
  });
  return meshes;
}

function firstHit(
  root: ReturnType<typeof createCarModel>["root"],
  origin: number[],
  direction: number[],
) {
  const ray = new Raycaster(new Vector3(...origin), new Vector3(...direction));
  return ray.intersectObjects(drawnMeshes(root), false)[0];
}

/** Run the model at 60 Hz through a motion and return the body angles at the end. */
function drive(frames: number, next: (frame: number, previous: CarState) => CarState) {
  const model = createCarModel();
  let state = { ...parked, speed: 10 };
  updateCarModel(model, state, 0);
  for (let frame = 0; frame < frames; frame++) {
    state = next(frame, state);
    updateCarModel(model, state, 1 / 60);
  }
  return model;
}

describe("red hatchback model", () => {
  it("builds a 4.1 m hatchback with four separate wheels with the detailed hatchback mesh", () => {
    const { root, wheels } = createCarModel();
    root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(root, true);
    const size = bounds.getSize(new Vector3());
    // Within the 4.1 m by 1.8 m collision box, and filling most of it.
    expect(size.z).toBeLessThanOrEqual(4.1);
    expect(size.z).toBeGreaterThan(4.07);
    expect(size.x).toBeLessThanOrEqual(1.8);
    expect(size.x).toBeGreaterThan(1.76);
    expect(size.y).toBeGreaterThan(1.4);
    expect(size.y).toBeLessThan(1.6);
    expect(bounds.min.y).toBeCloseTo(0, 5);
    expect(wheels.map(({ steering }) => steering.position.x)).toEqual([-0.78, 0.78, -0.78, 0.78]);
    expect(wheels.map(({ steering }) => steering.position.z)).toEqual([-1.3, -1.3, 1.3, 1.3]);
    expect(wheels.map(({ front }) => front)).toEqual([false, false, true, true]);
    expect(new Set(wheels.map(({ rolling }) => rolling)).size).toBe(4);
    for (const { steering, rolling } of wheels) {
      expect(steering.parent).toBe(root);
      expect(rolling.parent).toBe(steering);
    }

    let triangles = 0;
    for (const { geometry } of drawnMeshes(root))
      triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
    expect(triangles).toBeGreaterThanOrEqual(5_000);
    expect(triangles).toBeLessThan(40_000);
  });

  it("keeps the wheels separate and leaves the cabin lights and panes out of the shadow pass", () => {
    const model = createCarModel();
    const meshes = meshesOf(model);
    // One is never drawn: it holds the shader of the scratches. Eight join the others (REQ-073).
    expect(meshes).toHaveLength(70);
    for (const { rolling } of model.wheels) {
      expect(rolling.children.map(({ name }) => name)).toEqual(["tire", "rim"]);
    }
    expect(meshes.filter((mesh) => mesh.castShadow).map(({ name }) => name)).toEqual([
      "paint",
      "steering wheel",
      "joined paint",
      ...Array<string>(4).fill("tire"),
      "joined tires",
    ]);
    expect(meshes.find(({ name }) => name === "glass")?.receiveShadow).toBe(true);
  });

  it("paints the body with red clearcoat and gives the shiny parts a sky to reflect", () => {
    const meshes = meshesOf(createCarModel());
    const material = (name: string) => meshes.find((mesh) => mesh.name === name)?.material;
    const paint = material("paint");
    expect(paint).toBeInstanceOf(MeshPhysicalMaterial);
    if (!(paint instanceof MeshPhysicalMaterial)) throw new Error("paint is not physical");
    expect(paint.clearcoat).toBeGreaterThan(0.5);
    expect(paint.clearcoatRoughness).toBeLessThan(0.15);
    const hsl = paint.color.getHSL({ h: 0, s: 0, l: 0 });
    expect(Math.min(hsl.h, 1 - hsl.h)).toBeLessThan(0.03);
    expect(hsl.s).toBeGreaterThan(0.7);
    expect(new Color(0xffffff).equals(paint.color)).toBe(false);
    for (const name of ["paint", "glass", "chrome", "rim"]) {
      const shiny = material(name);
      if (!(shiny instanceof MeshStandardMaterial)) throw new Error(`${name} is not standard`);
      expect(shiny.envMap?.mapping, name).toBe(EquirectangularReflectionMapping);
    }
    const glass = material("glass");
    expect(glass).toBeInstanceOf(MeshPhysicalMaterial);
    expect((material("chrome") as MeshStandardMaterial).metalness).toBe(1);
    expect((material("trim") as MeshStandardMaterial).envMap).toBeNull();
    // One shared sky texture, not one per material.
    expect(
      new Set(
        ["paint", "glass", "chrome", "rim"].map(
          (name) => (material(name) as MeshStandardMaterial).envMap,
        ),
      ).size,
    ).toBe(1);
  });

  it("shows the lights, grille, chrome bars, and painted roof above the surrounding panels", () => {
    const { root } = createCarModel();
    root.updateMatrixWorld(true);
    const views = [
      { origin: [0, 0.5475, 3], direction: [0, 0, -1], part: "trim" },
      { origin: [0, 0.57, 3], direction: [0, 0, -1], part: "chrome" },
      { origin: [0.6, 0.66, 3], direction: [0, 0, -1], part: "headlight" },
      { origin: [-0.6, 0.7, -3], direction: [0, 0, 1], part: "taillight" },
      { origin: [0, 3, -0.6], direction: [0, -1, 0], part: "paint" },
      { origin: [3, 0.86, 0], direction: [-1, 0, 0], part: "chrome" },
      { origin: [3, 0.55, 0.2], direction: [-1, 0, 0], part: "frontLeft" },
    ] as const;
    for (const { origin, direction, part } of views) {
      expect(firstHit(root, [...origin], [...direction])?.object.name, part).toBe(part);
    }
    // The grille sits in front of the body, and the painted roof panel above the cabin glass.
    const ahead = firstHit(root, [0, 0.5475, 3], [0, 0, -1]);
    expect(ahead?.point.z).toBeGreaterThan(2.0);
    expect(ahead?.point.z).toBeLessThanOrEqual(2.05);
    const roof = firstHit(root, [0, 3, -0.6], [0, -1, 0]);
    const windshield = root.getObjectByName("glass");
    assert(windshield);
    expect(roof?.point.y).toBeGreaterThan(new Box3().setFromObject(windshield).max.y);
  });

  it("sets each wheel in a round arch with a black lip, and the rim shows at axle height", () => {
    const { root } = createCarModel();
    root.updateMatrixWorld(true);
    for (const z of [-1.3, 1.3]) {
      // The arch has a 0.42 m radius about the axle, the tyre 0.32 m: the rim shows at axle height.
      const rim = firstHit(root, [3, 0.32, z], [-1, 0, 0]);
      expect(rim?.object.name).toBe("rim");
      expect(rim?.point.x).toBeGreaterThan(0.85);
      // 0.38 m above the axle the ray meets the body inside the arch, still inside the car's width.
      const inside = firstHit(root, [3, 0.32 + 0.38, z], [-1, 0, 0]);
      expect(inside?.object.name, `z ${z}`).toBe(z < 0 ? "rearLeft" : "wingLeft");
      expect(inside?.point.x).toBeGreaterThan(0.8);
      expect(inside?.point.x).toBeLessThan(0.9);
      // 0.43 m above the axle it meets the black lip along the arch edge.
      expect(firstHit(root, [3, 0.32 + 0.43, z], [-1, 0, 0])?.object.name).toBe("trim");
      // Both sides are alike.
      expect(firstHit(root, [-3, 0.32 + 0.38, z], [1, 0, 0])?.point.x).toBeCloseTo(
        -(inside?.point.x ?? 0),
        3,
      );
    }
  });

  it("counts corners closer than 1 cm as one when it rounds the shoulder of the body", () => {
    const paint = meshesOf(createCarModel()).find(({ name }) => name === "paint") as Mesh;
    const [at, normals] = [
      paint.geometry.getAttribute("position"),
      paint.geometry.getAttribute("normal"),
    ];
    const [corner, normal] = [new Vector3(), new Vector3()];
    const shoulder = new Vector3(0.8281, 0.8643, -1.519);
    let nearest = Infinity;
    for (let i = 0; i < at.count; i++) {
      if (corner.fromBufferAttribute(at, i).distanceTo(shoulder) > 0.0005) continue;
      normal.fromBufferAttribute(normals, i);
      nearest = Math.min(nearest, normal.angleTo(new Vector3(0.8946, 0.4406, -0.0749)));
    }
    // Without the 1 cm, the nearest normal there is 0.37 away.
    expect(nearest).toBeLessThan(0.01);
  });

  it("poses the chassis and independently steers and rolls the wheels", () => {
    const model = createCarModel();
    const state = { x: 8, z: -6, heading: 1.5, speed: 3.2, steerAngle: -0.25 };
    model.root.position.y = 12;
    updateCarModel(model, state, 0.25);

    expect(model.root.position.toArray()).toEqual([8, 12, -6]);
    expect(model.root.rotation.y).toBe(1.5);
    expect(model.wheels.map(({ steering }) => steering.rotation.y)).toEqual([0, 0, -0.25, -0.25]);
    expect(model.wheels.map(({ rolling }) => rolling.rotation.x)).toEqual([2.5, 2.5, 2.5, 2.5]);

    updateCarModel(model, { ...state, speed: -3.2, steerAngle: 0.15 }, 0.25);
    expect(model.wheels.map(({ steering }) => steering.rotation.y)).toEqual([0, 0, 0.15, 0.15]);
    expect(model.wheels.map(({ rolling }) => rolling.rotation.x)).toEqual([0, 0, 0, 0]);
  });
});

describe("body motion in the model", () => {
  it("holds the rear wheels still while the handbrake locks them", () => {
    const model = createCarModel();
    const moving = { ...parked, speed: 6.4 };
    const tyres = {
      yawRate: 0,
      lateralAccel: 0,
      slipAngle: 0,
      frontSlip: 0,
      rearSlip: 0,
      roadSteer: 0.125,
      rearLocked: true,
    };
    const angles = () => model.wheels.map(({ rolling }) => rolling.rotation.x);

    updateCarModel(model, moving, 0.0625);
    expect(angles()).toEqual([1.25, 1.25, 1.25, 1.25]);
    updateCarModel(model, { ...moving, tyres }, 0.0625);
    expect(angles()).toEqual([1.25, 1.25, 2.5, 2.5]);
    expect(model.wheels.map(({ steering }) => steering.rotation.y)).toEqual([0, 0, 0.125, 0.125]);
    updateCarModel(model, { ...moving, tyres: { ...tyres, rearLocked: false } }, 0.0625);
    expect(angles()).toEqual([2.5, 2.5, 3.75, 3.75]);
  });

  it("stays level on the first frame and while no time passes", () => {
    const model = createCarModel();
    updateCarModel(model, { ...parked, speed: 10 }, 0.5);
    expect(model.body.rotation.x).toBe(0);
    updateCarModel(model, { ...parked, speed: 30 }, 0);
    expect(model.body.rotation.x).toBe(0);
    expect(model.body.rotation.z).toBe(0);
  });

  it("lifts the nose when accelerating and dips it when braking", () => {
    const up = drive(90, (_, car) => ({ ...car, speed: car.speed + 0.05 }));
    expect(up.body.rotation.x).toBeCloseTo(-3 * 0.006, 3);
    const down = drive(90, (_, car) => ({ ...car, speed: car.speed - 0.1 }));
    expect(down.body.rotation.x).toBeCloseTo(6 * 0.006, 3);
    expect(down.body.rotation.z).toBe(0);
  });

  it("lifts the left side in a left turn and the right side in a right turn", () => {
    const left = drive(90, (_, car) => ({ ...car, heading: car.heading + 0.01 }));
    // 10 m/s at 0.6 rad/s is 6 m/s².
    expect(left.body.rotation.z).toBeCloseTo(6 * 0.008, 3);
    const right = drive(90, (_, car) => ({ ...car, heading: car.heading - 0.01 }));
    expect(right.body.rotation.z).toBeCloseTo(-6 * 0.008, 3);
    expect(left.body.rotation.x).toBe(0);
  });

  it("does not jerk the nose when a spinning car starts to slide backwards", () => {
    const tyres = {
      yawRate: 2,
      lateralAccel: 0,
      frontSlip: 0,
      rearSlip: 0,
      roadSteer: 0,
      rearLocked: false,
    };
    const model = createCarModel();
    // The speed changes its sign at a slip angle of 90°, but the car keeps moving the same way.
    const slide = { ...parked, speed: 10, tyres: { ...tyres, slipAngle: Math.PI / 2 } };
    updateCarModel(model, slide, 0);
    updateCarModel(
      model,
      { ...slide, speed: -10, tyres: { ...tyres, slipAngle: -Math.PI / 2 } },
      1 / 60,
    );
    expect(model.body.rotation.x).toBeCloseTo(0, 12);
  });

  it("feels the same turn across the wrap from +π to -π", () => {
    /** Roll after one 60 Hz frame that turns the car from one heading to the next. */
    const rollAfter = (from: number, to: number) => {
      const model = createCarModel();
      updateCarModel(model, { ...parked, speed: 10, heading: from }, 0);
      updateCarModel(model, { ...parked, speed: 10, heading: to }, 1 / 60);
      return model.body.rotation.z;
    };
    const left = rollAfter(0, 0.01);
    expect(left).toBeGreaterThan(0);
    expect(rollAfter(Math.PI - 0.005, -Math.PI + 0.005)).toBeCloseTo(left, 12);
    expect(rollAfter(-Math.PI + 0.005, Math.PI - 0.005)).toBeCloseTo(-left, 12);
  });

  it("keeps the wheels on the road while the body moves", () => {
    const model = drive(90, (_, car) => ({ ...car, speed: car.speed + 0.05 }));
    expect(model.body.rotation.x).not.toBe(0);
    expect(model.root.rotation.x).toBe(0);
    for (const { steering } of model.wheels) expect(steering.parent).toBe(model.root);
  });

  it("springs back to level when the car stands still, as it does after it is left rolling", () => {
    const model = drive(90, (_, car) => ({ ...car, speed: car.speed - 0.125 }));
    expect(model.body.rotation.x).toBeGreaterThan(0.04);
    const standing = { ...parked, speed: 0 };
    updateCarModel(model, standing, 1 / 60);
    for (let frame = 0; frame < 120; frame++) updateCarModel(model, standing, 1 / 60);
    expect(Math.abs(model.body.rotation.x)).toBeLessThan(0.001);
    expect(Math.abs(model.body.rotation.z)).toBeLessThan(0.001);
  });

  it("glows the brake lights only while the brake pedal is pressed", () => {
    const model = createCarModel();
    const rest = model.taillight.emissiveIntensity;
    updateCarModel(model, parked, 0);
    expect(model.taillight.emissiveIntensity).toBe(rest);
    const drive = { gear: 1, gearTime: 0, shiftTime: 0, rpm: 900 };
    updateCarModel(model, { ...parked, drive: { ...drive, braking: true } }, 1 / 60);
    expect(model.taillight.emissiveIntensity).toBe(4);
    expect(model.taillight.emissiveIntensity).toBeGreaterThan(3 * rest);
    updateCarModel(model, { ...parked, drive: { ...drive, braking: false } }, 1 / 60);
    expect(model.taillight.emissiveIntensity).toBe(rest);
  });
});

describe("crash wear", () => {
  const paintOf = (model: ReturnType<typeof createCarModel>) => {
    const paint = meshesOf(model).find(({ name }) => name === "paint");
    if (!paint) throw new Error("no paint mesh");
    return paint;
  };
  const positionsOf = (model: ReturnType<typeof createCarModel>, name = "paint") =>
    (meshesOf(model).find((mesh) => mesh.name === name) ?? paintOf(model)).geometry.getAttribute(
      "position",
    ).array as Float32Array;

  it("dents the body at the impact point, in car space, and leaves the rest", () => {
    const model = createCarModel();
    const fresh = positionsOf(createCarModel()).slice();
    const moved = dentCarModel(model, parked, { point: [0, 2.05], normal: [0, -1] });
    expect(moved).toBeGreaterThan(20);
    const positions = positionsOf(model);
    let deepest = 0;
    for (let index = 0; index < positions.length; index += 3) {
      const shift = (fresh[index + 2] ?? 0) - (positions[index + 2] ?? 0);
      deepest = Math.max(deepest, shift);
      // The rear half of the car keeps its shape.
      if ((fresh[index + 2] ?? 0) < 0) expect(positions[index + 2]).toBe(fresh[index + 2]);
    }
    expect(deepest).toBeGreaterThan(0.5 * DENT_DEPTH);
    expect(deepest).toBeLessThanOrEqual(DENT_DEPTH + 1e-6);
    expect(
      (paintOf(model).geometry.getAttribute("position") as BufferAttribute).version,
    ).toBeGreaterThan(0);

    // The same crash on a car turned to face +x dents the same panel.
    const turned = createCarModel();
    dentCarModel(
      turned,
      { ...parked, heading: Math.PI / 2 },
      { point: [2.05, 0], normal: [-1, 0] },
    );
    const turnedPositions = positionsOf(turned);
    for (let index = 0; index < positions.length; index++) {
      expect(turnedPositions[index]).toBeCloseTo(positions[index] ?? NaN, 5);
    }
  });

  it("copies and uploads only the panels near the impact (REQ-073)", () => {
    const model = createCarModel();
    const copies = vi.spyOn(Float32Array.prototype, "slice");
    dentCarModel(model, parked, { point: [0, 2.05], normal: [0, -1] });
    const dented = model.wear.shell.filter(
      ({ geometry }) => (geometry.getAttribute("position") as BufferAttribute).version > 0,
    );
    // The rear bumper, the boot and the rear doors are out of reach.
    expect(dented.length).toBeLessThan(model.wear.shell.length / 2);
    expect([...model.wear.originals.keys()]).toEqual(dented);
    // One copy of the places and one of the normals for each dented panel.
    expect(copies.mock.calls.length).toBe(2 * dented.length);
    copies.mockClear();
    dentCarModel(model, parked, { point: [0, 2.05], normal: [0, -1] });
    expect(copies).not.toHaveBeenCalled();
    copies.mockRestore();
  });

  it("dents the painted door at a side impact, within the cap", () => {
    // The middle of the door is 0.9 m from the centre line; a dent there must move the paint.
    const model = createCarModel();
    const fresh = positionsOf(createCarModel(), "frontLeft").slice();
    const crash = { point: [0.9, 0] as const, normal: [-1, 0] as const };
    dentCarModel(model, parked, crash);
    const positions = positionsOf(model, "frontLeft");
    let moved = 0;
    let deepest = 0;
    let nearest = Infinity;
    for (let index = 0; index < positions.length; index += 3) {
      const shift = (fresh[index] ?? 0) - (positions[index] ?? 0);
      if (shift > 0) moved++;
      deepest = Math.max(deepest, shift);
      const y = fresh[index + 1] ?? 0;
      const z = fresh[index + 2] ?? 0;
      if ((fresh[index] ?? 0) > 0.8) nearest = Math.min(nearest, Math.hypot(y - 0.6, z));
    }
    expect(nearest).toBeLessThan(0.15);
    expect(moved).toBeGreaterThan(20);
    expect(deepest).toBeGreaterThan(0.6 * DENT_DEPTH);
    expect(deepest).toBeLessThanOrEqual(DENT_DEPTH + 1e-6);
    for (let crashes = 0; crashes < 20; crashes++) dentCarModel(model, parked, crash);
    let largest = 0;
    for (let index = 0; index < positions.length; index += 3) {
      largest = Math.max(
        largest,
        Math.hypot(
          (positions[index] ?? 0) - (fresh[index] ?? 0),
          (positions[index + 1] ?? 0) - (fresh[index + 1] ?? 0),
          (positions[index + 2] ?? 0) - (fresh[index + 2] ?? 0),
        ),
      );
    }
    expect(largest).toBeCloseTo(DENT_CAP, 5);
  });

  it("folds the bonnet and bumper vertically during a high-speed impact", () => {
    const model = createCarModel();
    const fresh = createCarModel();
    dentCarModel(model, parked, { point: [0.12, 2.05], normal: [0, -1], impactSpeed: 50 / 3.6 });
    for (const name of ["bonnet", "frontBumper"]) {
      const rest = positionsOf(fresh, name);
      const dented = positionsOf(model, name);
      const vertical = dented
        .filter((_, i) => i % 3 === 1)
        .map((y, i) => y - (rest[i * 3 + 1] ?? NaN));
      expect(Math.min(...vertical)).toBeLessThan(-0.02);
      expect(Math.max(...vertical)).toBeGreaterThan(0.02);
    }
  });

  it("adds dents up to the cap", () => {
    const model = createCarModel();
    const fresh = positionsOf(createCarModel()).slice();
    for (let crash = 0; crash < 20; crash++) {
      dentCarModel(model, parked, { point: [0.5, 2.05], normal: [0, -1] });
    }
    const positions = positionsOf(model);
    let largest = 0;
    for (let index = 0; index < positions.length; index += 3) {
      largest = Math.max(
        largest,
        Math.hypot(
          (positions[index] ?? 0) - (fresh[index] ?? 0),
          (positions[index + 1] ?? 0) - (fresh[index + 1] ?? 0),
          (positions[index + 2] ?? 0) - (fresh[index + 2] ?? 0),
        ),
      );
    }
    expect(largest).toBeCloseTo(DENT_CAP, 5);
  });

  it("moves dents back by a share of the way and undoes them at share 1 (REQ-030)", () => {
    const model = createCarModel();
    const fresh = positionsOf(createCarModel()).slice();
    dentCarModel(model, parked, { point: [0, -2.05], normal: [0, 1] });
    const dented = positionsOf(model).slice();
    const gap = (a: Float32Array, b: Float32Array) =>
      a.reduce((sum, v, i) => sum + Math.abs(v - (b[i] ?? 0)), 0);
    const before = gap(dented, fresh);
    expect(before).toBeGreaterThan(0);
    restoreCarModel(model, 0.25);
    expect(gap(positionsOf(model), fresh)).toBeCloseTo(before * 0.75, 3);
    restoreCarModel(model, 0);
    expect(gap(positionsOf(model), fresh)).toBeCloseTo(before * 0.75, 3);
    restoreCarModel(model, 1);
    expect(positionsOf(model)).toEqual(fresh);
    // Without dents nothing moves.
    restoreCarModel(model, 0.5);
    expect(positionsOf(model)).toEqual(fresh);
  });

  it("burns the paint and lights dark, and the repair restores shape and colours", () => {
    const model = createCarModel();
    const fresh = createCarModel();
    dentCarModel(model, parked, { point: [0, -2.05], normal: [0, 1] });
    setCarBurn(model, 1);
    const paint = paintOf(model).material as MeshPhysicalMaterial;
    expect(paint.color.getHSL({ h: 0, s: 0, l: 0 }).l).toBeLessThan(0.06);
    expect(paint.clearcoat).toBe(0);
    expect(model.taillight.emissive.getHex()).toBe(0);
    const headlight = meshesOf(model).find(({ name }) => name === "headlight");
    expect((headlight?.material as MeshStandardMaterial).emissive.getHex()).toBe(0);

    setCarBurn(model, 0.5);
    expect(paint.color.r).toBeGreaterThan(0.05);
    expect(paint.color.r).toBeLessThan((paintOf(fresh).material as MeshPhysicalMaterial).color.r);

    repairCarModel(model);
    expect(positionsOf(model)).toEqual(positionsOf(fresh));
    expect(paintOf(model).geometry.getAttribute("normal").array).toEqual(
      paintOf(fresh).geometry.getAttribute("normal").array,
    );
    meshesOf(model).forEach((mesh, index) => {
      const material = mesh.material as MeshStandardMaterial;
      const original = meshesOf(fresh)[index]?.material as MeshStandardMaterial;
      expect(material.color.getHex()).toBe(original.color.getHex());
      // Basic materials have no emissive colour.
      expect((material.emissive as Color | undefined)?.getHex()).toBe(
        (original.emissive as Color | undefined)?.getHex(),
      );
      expect(material.roughness).toBe(original.roughness);
      expect(material.metalness).toBe(original.metalness);
    });
    expect(paint.clearcoat).toBe(0.8);
    // A repair without wear is harmless.
    repairCarModel(fresh);
    expect(positionsOf(fresh)).toEqual(positionsOf(createCarModel()));
  });
});

it("eases dented vertices towards zero where a saved shape has missing components", () => {
  const model = createCarModel();
  const geometry = new BufferGeometry();
  const positions = new Float32Array([0, 2, 4]);
  const normals = new Float32Array([1]);
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(normals, 1));
  model.wear.originals.set(new Mesh(geometry), {
    position: new Float32Array([2]),
    normal: new Float32Array(),
  });
  restoreCarModel(model, 0.5);
  expect([...positions]).toEqual([1, 1, 2]);
  expect([...normals]).toEqual([0.5]);
  expect(geometry.boundingSphere?.center.toArray()).toEqual([1, 1, 2]);
});

it("sets the body pose at zero wheel phase when the wheel meshes are absent", () => {
  const model = { ...createCarModel(), wheels: [] };
  syncCarDamage(
    model,
    {
      health: 70,
      contacts: new Map(),
      wear: { panels: {}, glass: {}, wheels: { frontLeft: 2 }, scratches: [] },
    },
    0.25,
  );
  expect(model.motion.seconds).toBe(0.25);
  expect(model.motion.sway).toBeCloseTo(-Math.PI / 120, 12);
  expect(model.body.rotation.y).toBeCloseTo(Math.PI / 180, 12);
});

it("builds the same visible roof when the extrusion supplies explicit vertex indices", () => {
  const meshFrom = (model: ReturnType<typeof createCarModel>) => {
    const mesh = meshesOf(model).find(({ name }) => name === "paint");
    if (!mesh) throw new Error("Missing body paint mesh");
    return mesh.geometry;
  };
  const expected = meshFrom(createCarModel());
  const extrude = vi.spyOn(ExtrudeGeometry.prototype, "translate").mockImplementation(function (
    this: ExtrudeGeometry,
    x,
    y,
    z,
  ) {
    BufferGeometry.prototype.translate.call(this, x, y, z);
    if (this.parameters.options.depth === 1.3) {
      this.setIndex(
        Array.from({ length: this.getAttribute("position").count }, (_, index) => index),
      );
    }
    return this;
  });
  try {
    const actual = meshFrom(createCarModel());
    expect(actual.index).toBeNull();
    expect(actual.getAttribute("position").array).toEqual(expected.getAttribute("position").array);
    expect(actual.getAttribute("normal").array).toEqual(expected.getAttribute("normal").array);
  } finally {
    extrude.mockRestore();
  }
});
