// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-056, REQ-058: the models of the five vehicles made in code.
import {
  BackSide,
  Box3,
  DoubleSide,
  FrontSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Material,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { rehearseTank } from "../../../src/car/tank";
import { TRACK_BELT, createTankModel } from "../../../src/car/tankModel";
import { createBuggyModel } from "../../../src/car/buggy";
import { FULL_HEALTH } from "../../../src/car/damage";
import type { CarState } from "../../../src/car/physics";
import { VEHICLES, buggy, tank, type VehicleId } from "../../../src/car/spec";
import { GUN_REACH } from "../../../src/car/turret";
import type { VehicleModel } from "../../../src/car/vehicleModel";
import { createAnyVehicle } from "./anyVehicle";
import { drawnMeshes } from "./drawn";

// The models have up to 40,000 triangles; a loaded machine needs more than the usual 5 s.
vi.setConfig({ testTimeout: 30_000 });

const DT = 1 / 60;
const flat = () => 0;
const state = (over: Partial<CarState> = {}): CarState => ({
  ...{ x: 0, z: 0, heading: 0, speed: 0, steerAngle: 0 },
  ...over,
});

const meshesOf = (model: VehicleModel) => {
  const meshes: Mesh[] = [];
  model.root.traverse((part) => {
    if (part instanceof Mesh) meshes.push(part as Mesh);
  });
  return meshes;
};
const mesh = (model: VehicleModel, name: string) => {
  const found = meshesOf(model).find((part) => part.name === name);
  if (!found) throw new Error(`no mesh ${name}`);
  return found;
};
const trianglesOf = (part: Mesh) =>
  ((part.geometry.index ?? part.geometry.getAttribute("position")).count / 3) *
  (part instanceof InstancedMesh ? part.count : 1);
const paintOf = (model: VehicleModel) =>
  (mesh(model, "paint").material as MeshStandardMaterial).color.getHex();
/** What decides about the shader of a material, besides its type. */
const shaderOf = (material: Material) => [
  material.side,
  material.vertexColors,
  material.customProgramCacheKey(),
];
/** The paint that the start draws below the ground. */
function paintOfSample(): Material {
  const scene = new Group();
  rehearseTank(scene);
  return (scene.children[0]?.children[0] as Mesh).material as Material;
}
const worldOf = (part: { getWorldPosition(target: Vector3): Vector3 }) =>
  part.getWorldPosition(new Vector3());

describe.each(VEHICLES.map((spec) => [spec.id, spec] as const))("the %s", (id, spec) => {
  it("fills the footprint of its spec and stands on the ground", () => {
    const model = createAnyVehicle(id);
    model.place(state(), flat, 0);
    model.root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(model.root, true);
    const width = box.max.x - box.min.x;
    // Mirrors and bent links reach out a little; the gun of the tank reaches far ahead.
    expect(width).toBeGreaterThan(spec.width - 0.12);
    expect(width).toBeLessThan(spec.width + 0.3);
    expect(box.min.y).toBeGreaterThan(-0.03);
    expect(box.min.y).toBeLessThan(0.03);
    expect(box.min.z).toBeCloseTo(-spec.length / 2, 0);
  });

  it("costs no more than the red car: draw calls, triangles and shadows", () => {
    const model = createAnyVehicle(id);
    model.showDamage(FULL_HEALTH, 0);
    const meshes = drawnMeshes(model.root);
    // The red car has 11, and 55 parts (REQ-073).
    expect(meshes.length).toBeLessThanOrEqual(id === "hatchback" ? 11 : 55);
    expect(meshes.reduce((sum, part) => sum + trianglesOf(part), 0)).toBeLessThan(40_000);
    expect(meshes.filter(({ castShadow }) => castShadow).length).toBeLessThanOrEqual(14);
  });

  it("throws its shadow with the shaders that the start of the game has compiled (REQ-073)", () => {
    // Three.js draws all shadows with one material. It looks for a shader only when a single mesh
    // follows an instanced one or the other way round, and then the drawn side counts.
    const shaders = meshesOf(createAnyVehicle(id))
      .filter(({ castShadow }) => castShadow)
      .map((part) => {
        const { side, shadowSide } = part.material as Material;
        const drawn = shadowSide ?? (side === FrontSide ? BackSide : side);
        return { many: part instanceof InstancedMesh, drawn };
      })
      .filter(({ many }, index, all) => all[index - 1]?.many !== many);
    // The red car draws both sides, the instanced traffic the back.
    const ready = [
      { many: false, drawn: DoubleSide },
      { many: true, drawn: BackSide },
    ];
    expect(shaders).toEqual(id === "tank" ? ready : ready.slice(0, 1));
  });

  it("draws what stands in rows with the shaders that the start has compiled (REQ-073)", () => {
    const rows = meshesOf(createAnyVehicle(id))
      .filter((part) => part instanceof InstancedMesh)
      .map(({ name, material }) => [name, ...shaderOf(material as Material)]);
    // The wheels have the paint with the decals; the start draws a sample of it (rehearseTank).
    const paint = shaderOf(paintOfSample());
    const links = [FrontSide, true, shaderOf(new MeshStandardMaterial())[2]];
    expect(rows).toEqual(
      id === "tank"
        ? [
            ["links", ...links],
            ["roadWheels", ...paint],
            ["sprockets", ...paint],
          ]
        : [],
    );
  });

  it("takes the paint, burns black and is as new after the repair", () => {
    const model = createAnyVehicle(id);
    model.place(state(), flat, 0);
    model.paint(0x1f4fa3);
    expect(paintOf(model)).toBe(0x1f4fa3);
    model.burn();
    expect(paintOf(model)).not.toBe(0x1f4fa3);
    model.repair();
    expect(paintOf(model)).toBe(0x1f4fa3);
    expect(model.wear.burn).toBe(0);
  });

  it("survives a crash, a repair in steps and a driver who leaves", () => {
    const model = createAnyVehicle(id);
    model.place(state(), flat, 0);
    const crash = {
      point: [0, spec.length / 2] as const,
      normal: [0, -1] as const,
      impactSpeed: 20,
    };
    model.dent(state(), crash);
    // Armour does not bend, and nothing hurts the bicycle.
    expect(model.wear.originals.size > 0).toBe(id !== "tank" && id !== "bicycle");
    model.showDamage({ ...FULL_HEALTH, health: 60 }, DT);
    model.restore(1);
    expect(model.wear.originals.size).toBe(0);
    model.seat(false);
    model.seat(true);
    expect(model.panelsComeOff).toBe(id === "hatchback");
    expect(model.spec).toBe(spec);
  });
});

it("shows a driver only on the seat of the red car, the buggy and the bus", () => {
  const seen = VEHICLES.map(({ id }) => {
    const model = createAnyVehicle(id);
    return [true, false, true].map((seated) => {
      model.seat(seated);
      return model.root.getObjectByName("driver")?.visible;
    });
  });
  expect(seen).toEqual([
    [true, false, true],
    [true, false, true],
    [undefined, undefined, undefined],
    [true, false, true],
    // The figure of the player rides the bicycle.
    [undefined, undefined, undefined],
  ]);
});

it("draws each vehicle with its own model", () => {
  const names = (["hatchback", "buggy", "tank"] as const satisfies VehicleId[]).map(
    (id) => createAnyVehicle(id).root.name,
  );
  expect(new Set(names).size).toBe(3);
});

describe("soot on the buggy and the tank", () => {
  it.each(["buggy", "tank"] as const)("grows with the damage of the %s, black at 0 %%", (id) => {
    const model = createAnyVehicle(id);
    const burnAt = (health: number) => {
      model.showDamage({ ...FULL_HEALTH, health }, DT);
      return model.wear.burn;
    };
    expect(burnAt(100)).toBe(0);
    expect(burnAt(50)).toBe(0.25);
    expect(burnAt(1)).toBeCloseTo(0.495, 9);
    expect(burnAt(0)).toBe(1);
  });
});

describe("the buggy (REQ-056)", () => {
  const settled = (groundAt: (x: number, z: number) => number, pose = state()) => {
    const model = createBuggyModel();
    model.place(pose, groundAt, 0);
    for (let i = 0; i < 120; i++) model.place(pose, groundAt, DT);
    return model;
  };
  const springsOf = (model: ReturnType<typeof createBuggyModel>) =>
    model.springs.map(({ scale }) => scale.y);

  it("shows its driver only while someone drives", () => {
    const model = createBuggyModel();
    model.seat(false);
    expect(mesh(model, "driver").visible).toBe(false);
    model.seat(true);
    expect(mesh(model, "driver").visible).toBe(true);
  });

  it("turns its front wheels with their mudguards, and rolls all four", () => {
    const model = settled(flat, state({ steerAngle: 0.4 }));
    expect(model.wheels.map(({ steering }) => steering.rotation.y)).toEqual([0, 0, 0.4, 0.4]);
    const guards = meshesOf(model).filter(({ name }) => name === "mudguard");
    expect(guards.map(({ parent }) => parent?.parent?.name)).toEqual([
      "wheel-front-right",
      "wheel-front-left",
    ]);
    model.place(state({ speed: 3.7 }), flat, DT);
    for (const { rolling } of model.wheels)
      expect(rolling.rotation.x).toBeCloseTo((3.7 * DT) / buggy.wheelRadius, 9);
  });

  it("presses the coil spring of a wheel on a kerb together and lets the others out", () => {
    const rest = springsOf(settled(flat));
    // A block of 12 cm under the front left wheel only (local +x, +z).
    const kerb = (x: number, z: number) => (x > 0.5 && z > 0.8 ? 0.12 : 0);
    const raised = springsOf(settled(kerb));
    // Order: rear right, rear left, front right, front left.
    expect((raised[3] ?? 0) - (rest[3] ?? 0)).toBeLessThan(-0.01);
    expect((raised[2] ?? 0) - (rest[2] ?? 0)).toBeGreaterThan(0.005);
    expect(rest[0]).toBeCloseTo(rest[1] ?? 0, 9);
  });

  it("keeps each arm on the hub of its wheel", () => {
    const kerb = (x: number, z: number) => (x > 0.5 && z > 0.8 ? 0.12 : 0);
    const model = settled(kerb);
    model.root.updateMatrixWorld(true);
    for (const { steering } of model.wheels) {
      const hub = worldOf(steering);
      const ends = meshesOf(model)
        .filter(({ name }) => name === "arm")
        .map((arm) => {
          const box = new Box3().setFromObject(arm, true);
          return box.distanceToPoint(hub);
        });
      expect(Math.min(...ends)).toBeLessThan(0.12);
    }
  });
});

it.each(VEHICLES.map(({ id }) => id))("only the tank has a gun to fire: the %s (REQ-097)", (id) => {
  const model = createAnyVehicle(id);
  const fires = id === "tank" ? "function" : "undefined";
  expect([typeof model.muzzle, typeof model.kick]).toEqual([fires, fires]);
});

describe("the tank (REQ-058)", () => {
  const linkAt = (model: ReturnType<typeof createTankModel>, index: number) => {
    const matrix = new Matrix4();
    model.links.getMatrixAt(index, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
  };
  const placed = () => {
    const model = createTankModel();
    model.place(state(), flat, 0);
    return model;
  };

  it("has seven road wheels and an idler per side, and a closed belt of links", () => {
    const model = placed();
    expect(model.roadWheels.count).toBe(16);
    const count = model.links.count / 2;
    const pitch = TRACK_BELT.length / count;
    for (let i = 0; i < count; i++) {
      const gone = linkAt(model, i).distanceTo(linkAt(model, (i + 1) % count));
      expect(gone).toBeGreaterThan(pitch * 0.9);
      expect(gone).toBeLessThan(pitch * 1.001);
    }
    // The lower run lies on the ground, half a link plate and its pads above it.
    const lowest = Math.min(...Array.from({ length: count }, (_, i) => linkAt(model, i).y));
    expect(lowest).toBeCloseTo(0.06, 6);
  });

  it("stands still on its lower links while it drives", () => {
    const model = placed();
    const lower = Array.from({ length: 82 }, (_, i) => i).find((i) => {
      const { y, z } = linkAt(model, i);
      return y < 0.061 && Math.abs(z) < 1;
    }) as number;
    const before = linkAt(model, lower).z;
    const speed = 6;
    model.place(state({ speed, z: speed * DT }), flat, DT);
    expect(model.root.position.z + linkAt(model, lower).z).toBeCloseTo(before, 6);
    expect(model.travel).toEqual([speed * DT, speed * DT]);
  });

  it("runs its tracks against each other when it turns on the spot, also past half a turn", () => {
    const model = createTankModel();
    model.place(state({ heading: Math.PI - 0.01 }), flat, 0);
    model.place(state({ heading: -Math.PI + 0.01 }), flat, DT);
    // To the left (+x): the left track runs backwards.
    expect(model.travel[0]).toBeCloseTo(-0.02 * 1.4, 9);
    expect(model.travel[1]).toBeCloseTo(0.02 * 1.4, 9);
  });

  it("rolls its wheels with the links, the dish outwards on both sides", () => {
    const model = placed();
    const turnOf = (index: number) => {
      const matrix = new Matrix4();
      model.roadWheels.getMatrixAt(index, matrix);
      const dish = new Vector3(1, 0, 0).transformDirection(matrix).x;
      const rim = new Vector3(0, 1, 0).transformDirection(matrix);
      return [dish, Math.atan2(rim.z, rim.y)];
    };
    model.place(state({ speed: 3.5, z: 3.5 * DT }), flat, DT);
    const angle = (3.5 * DT) / 0.35;
    expect(turnOf(0)).toEqual([expect.closeTo(1, 9), expect.closeTo(angle, 9)]);
    expect(turnOf(8)).toEqual([expect.closeTo(-1, 9), expect.closeTo(angle, 9)]);
  });

  it("lies on a slope with hull and tracks", () => {
    const model = createTankModel();
    const slope = (x: number, z: number) => 0.3 * z + 0.1 * x;
    model.place(state(), slope, 0);
    const gear = model.root.getObjectByName("gear");
    const body = model.root.getObjectByName("body");
    expect(gear?.rotation.x).toBeCloseTo(-Math.atan(0.3), 6);
    expect(gear?.rotation.z).toBeCloseTo(Math.atan(0.1), 6);
    expect(body?.rotation.x).toBeCloseTo(-Math.atan(0.3), 6);
    expect(gear?.position.y).toBeCloseTo(0, 9);
  });

  it("carries a long gun over its bow, and no marking: every part has a plain colour", () => {
    const model = placed();
    const box = new Box3().setFromObject(mesh(model, "gun"), true);
    expect(box.max.z).toBeCloseTo(GUN_REACH, 2);
    expect(new Box3().setFromObject(mesh(model, "turret"), true).max.y).toBeGreaterThan(2.4);
    for (const part of meshesOf(model))
      expect((part.material as MeshStandardMaterial).map).toBeNull();
    expect(tank.length).toBe(7.7);
  });
});

it("the start draws the paint of the tank alone and in a row, unseen, and takes it away (REQ-073)", () => {
  const scene = new Group();
  const undo = rehearseTank(scene);
  const [sample] = scene.children;
  const parts = (sample?.children ?? []) as Mesh[];
  expect(parts.map((part) => part instanceof InstancedMesh)).toEqual([false, true]);
  for (const part of parts) {
    expect(new Box3().setFromObject(part).max.y).toBeLessThan(-400);
    // Else the camera leaves it out, and nothing is compiled.
    expect(part.frustumCulled).toBe(false);
    expect(part.receiveShadow).toBe(true);
  }
  undo();
  expect(scene.children).toEqual([]);
  // A lost graphics card gets the same sample again.
  rehearseTank(scene);
  expect(scene.children).toEqual([sample]);
});
