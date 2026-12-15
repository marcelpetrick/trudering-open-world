// SPDX-License-Identifier: GPL-3.0-or-later
import { Box3, Mesh, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createCarModel, updateCarModel } from "../../../src/car/model";

describe("red hatchback model", () => {
  it("builds a 4.1 m hatchback with four separate wheels within the triangle budget", () => {
    const { root, wheels } = createCarModel();
    const bounds = new Box3().setFromObject(root, true);
    const size = bounds.getSize(new Vector3());
    expect(size.z).toBeCloseTo(4.1, 5);
    expect(size.x).toBeCloseTo(1.8, 5);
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
    root.traverse((object) => {
      if (object instanceof Mesh) {
        const { geometry } = object;
        triangles += (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
      }
    });
    expect(triangles).toBeGreaterThanOrEqual(1_000);
    expect(triangles).toBeLessThanOrEqual(2_000);
  });

  it("draws in 17 meshes: one per body material and three per wheel", () => {
    const { root, wheels } = createCarModel();
    const meshes: Mesh[] = [];
    root.traverse((object) => {
      if (object instanceof Mesh) meshes.push(object);
    });
    expect(meshes).toHaveLength(17);
    const body = root.children.filter((child) => child instanceof Mesh).map(({ name }) => name);
    expect(body).toEqual(["paint", "glass", "trim", "headlight", "taillight"]);
    for (const { rolling } of wheels) {
      expect(rolling.children.map(({ name }) => name)).toEqual(["tire", "rim", "hub-slots"]);
    }
    // Six draw calls per frame in the mover shadow map: body, windows and tyres.
    expect(meshes.filter((mesh) => mesh.castShadow).map(({ name }) => name)).toEqual([
      "paint",
      "glass",
      "tire",
      "tire",
      "tire",
      "tire",
    ]);
    expect(meshes.every((mesh) => mesh.receiveShadow)).toBe(true);
  });

  it("shows the lights, grille, and painted roof above the surrounding panels", () => {
    const { root } = createCarModel();
    root.updateMatrixWorld(true);
    const views = [
      { origin: [0, 0.56, 3], direction: [0, 0, -1], part: "trim" },
      { origin: [0.57, 0.662, 3], direction: [0, 0, -1], part: "headlight" },
      { origin: [-0.57, 0.71, -3], direction: [0, 0, 1], part: "taillight" },
      { origin: [0, 3, -0.6], direction: [0, -1, 0], part: "paint" },
    ] as const;
    for (const { origin, direction, part } of views) {
      const ray = new Raycaster(new Vector3(...origin), new Vector3(...direction));
      expect(ray.intersectObject(root)[0]?.object.name).toBe(part);
    }
    // The grille sits in front of the body, and the painted roof panel above the cabin glass.
    const ahead = new Raycaster(new Vector3(0, 0.56, 3), new Vector3(0, 0, -1)).intersectObject(
      root,
    );
    expect(ahead[0]?.point.z).toBeCloseTo(2.05, 5);
    const above = new Raycaster(new Vector3(0, 3, -0.6), new Vector3(0, -1, 0)).intersectObject(
      root,
    );
    const glassTop = above.find(({ object }) => object.name === "glass")?.point.y ?? Infinity;
    expect(above[0]?.point.y).toBeGreaterThan(glassTop);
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
