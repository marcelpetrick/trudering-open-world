// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-077: the cars are drawn in two levels of detail, and never flicker between two.
import {
  DynamicDrawUsage,
  InterleavedBufferAttribute,
  Matrix4,
  MeshPhysicalMaterial,
  ShaderLib,
  type DataTexture,
  type InstancedMesh,
} from "three";
import { describe, expect, it, vi } from "vitest";
import {
  FAR_BACK,
  FAR_FROM,
  STILL,
  carGeometry,
  UNSEEN,
  createCarMeshes,
  createFleet,
  drawUnseen,
  levelFor,
  paintColour,
  plateOf,
  type CarMesh,
} from "../../../src/cars/carFleet";
import { carForm } from "../../../src/cars/carForms";
import { PIECE } from "../../../src/cars/carMold";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { instanceValues } from "../npc/fixtures";

describe("REQ-077 level of detail", () => {
  it("changes at 20 m, and back 2 m closer", () => {
    expect([0, 19.9, 20, 500].map((distance) => levelFor(distance))).toEqual([0, 0, 1, 1]);
    expect([FAR_FROM, FAR_BACK]).toEqual([20, 2]);
    // A car that had the far level already keeps it until it is 2 m closer.
    expect([19, 18, 17.9].map((distance) => levelFor(distance, 1))).toEqual([1, 1, 0]);
  });

  it("has every part of a car, and draws a level in one call", () => {
    for (const level of [0, 1]) {
      const form = carForm(3, level);
      const geometry = carGeometry(level, 3);
      expect(geometry.getAttribute("position").array).toEqual(form.positions);
      expect(geometry.getAttribute("piece").array).toEqual(form.pieces);
      expect(new Set(form.pieces)).toEqual(
        new Set([
          ...[PIECE.body, 1, 2, 3, 4, PIECE.bumper, PIECE.bumper + 1, 7, 8, 9, 10],
          ...(level === 0 ? [PIECE.driver] : []),
          ...[PIECE.stoplamp, PIECE.ground, PIECE.sign],
        ]),
      );
      expect(geometry.index?.array).toEqual(form.index);
    }
    for (const { mesh } of createCarMeshes("Cars", 1)) {
      expect(mesh.geometry.groups).toEqual([]);
      expect(mesh.material).toBeInstanceOf(MeshPhysicalMaterial);
    }
  });
});

describe("REQ-077 the cars in traffic", () => {
  const at = (x: number) => ({ x, y: 1, z: 2, heading: 0 });

  it("sends the cars of a level to the graphics card in two pieces", () => {
    const [near] = createCarMeshes("Cars", 3);
    if (!near) throw new Error("no mesh");
    const names = ["Variant", "Paint", "Plate", "Pose", "Lamps"].map((name) => `instance${name}`);
    const buffers = names.map((name) => {
      const attribute = near.mesh.geometry.getAttribute(name);
      if (!(attribute instanceof InterleavedBufferAttribute)) throw new Error(name);
      return attribute.data;
    });
    expect(new Set(buffers).size).toBe(1);
    expect(near.slots).toEqual([near.mesh.instanceMatrix, buffers[0]]);
    expect(buffers[0]).toMatchObject({ count: 3, stride: 13, usage: DynamicDrawUsage });
  });

  it("puts every car into the mesh of its level, with its look and pose", () => {
    const fleet = createFleet("Cars", 4);
    expect(fleet.meshes.map(({ name }) => name)).toEqual(["Cars 0", "Cars 1"]);
    const [near, far] = fleet.meshes as InstancedMesh[] as [InstancedMesh, InstancedMesh];
    const pose = { ...STILL, turn: 1, steer: 0.5, brake: 1, right: 1, driver: 1 };
    fleet.begin();
    fleet.put({ id: 1, variant: 2, paint: 0xff0000 }, at(5), pose, 5);
    fleet.put({ id: 2, variant: 1, paint: 0x0000ff }, at(9), STILL, 9);
    fleet.put({ id: 3, variant: 5, paint: 0xffffff }, at(70), STILL, 70);
    fleet.end();
    expect([near.count, far.count]).toEqual([2, 1]);
    expect(instanceValues(near, "instanceVariant", 0)).toEqual([2]);
    expect(instanceValues(near, "instancePaint", 0)).toEqual([1, 0, 0]);
    expect(instanceValues(near, "instancePose", 0)).toEqual([1, 0.5, 0, 0]);
    expect(instanceValues(near, "instanceLamps", 0)).toEqual([1, 0, 1, 1]);
    expect(instanceValues(near, "instancePlate", 0)[0]).toBeCloseTo(plateOf(1), 6);
    expect(instanceValues(near, "instanceVariant", 1)).toEqual([1]);
    expect(instanceValues(near, "instanceLamps", 1)).toEqual([0, 0, 0, 0]);
    expect([...near.instanceMatrix.array.slice(28, 31)]).toEqual([9, 1, 2]);
    expect(instanceValues(far, "instanceVariant", 0)).toEqual([5]);
  });

  it("leaves the first slots of the meshes of a host to the moving cars", () => {
    const hosts = createCarMeshes("Parked", 5);
    const led: [level: number, count: number][] = [];
    const lead = (level: number, count: number) => led.push([level, count]);
    const fleet = createFleet("Cars", 2, { meshes: hosts, lead });
    // The host has them in the scene already.
    expect(fleet.meshes).toEqual([]);
    fleet.begin();
    fleet.put({ id: 1, variant: 2, paint: 0 }, at(30), STILL, 30);
    fleet.put({ id: 2, variant: 4, paint: 0 }, at(31), STILL, 31);
    fleet.end();
    expect(led).toEqual([
      [0, 0],
      [1, 2],
    ]);
    const far = (hosts[1] as CarMesh).mesh;
    expect([0, 1].map((slot) => instanceValues(far, "instanceVariant", slot))).toEqual([[2], [4]]);
    // How many are drawn is up to the host.
    expect(far.count).toBe(0);
  });

  it("draws an empty level once with a car that nobody sees, and undoes it (REQ-073)", () => {
    const meshes = createCarMeshes("Cars", 2) as [CarMesh, CarMesh];
    const [near, far] = meshes;
    far.look(0, 3, 0, 0);
    far.mesh.setMatrixAt(0, new Matrix4().makeTranslation(1, 2, 3));
    far.mesh.count = 1;
    const undo = drawUnseen(meshes);
    expect(UNSEEN).toBe(-500);
    expect([near.mesh.count, near.mesh.visible, far.mesh.count]).toEqual([1, true, 1]);
    expect([...near.mesh.instanceMatrix.array.slice(12, 15)]).toEqual([0, UNSEEN, 0]);
    for (const buffer of near.slots) expect(buffer.updateRanges).toHaveLength(1);
    // A level with a car to draw stays as it is.
    expect([...far.mesh.instanceMatrix.array.slice(12, 15)]).toEqual([1, 2, 3]);
    undo();
    expect([near.mesh.count, near.mesh.visible, far.mesh.count]).toEqual([0, false, 1]);
  });

  it("then has every type on the graphics card, so none is sent later (REQ-073)", async () => {
    // The points of the types are kept for good, so a fresh copy of the module starts without them.
    vi.useFakeTimers();
    vi.resetModules();
    const fresh = await import("../../../src/cars/carFleet");
    const meshes = fresh.createCarMeshes("Cars", 1);
    fresh.drawUnseen(meshes);
    vi.useRealTimers();
    const { vertexShader, fragmentShader } = ShaderLib.physical;
    for (const car of meshes) {
      const shader = { uniforms: {}, vertexShader, fragmentShader };
      car.mesh.material.onBeforeCompile(shader as never, undefined as never);
      const { carPoints } = shader.uniforms as { carPoints: { value: DataTexture } };
      const { version } = carPoints.value;
      CAR_SHAPES.forEach((_, variant) => {
        car.look(0, variant, 0, 0);
      });
      expect(carPoints.value.version).toBe(version);
    }
  });

  it("remembers the level of each car for one frame", () => {
    const fleet = createFleet("Cars", 1);
    const show = (distance: number) => {
      fleet.begin();
      fleet.put({ id: 7, variant: 0, paint: 0 }, at(0), STILL, distance);
      fleet.end();
      return fleet.meshes.map(({ count }) => count);
    };
    expect(show(19)).toEqual([1, 0]);
    // No draw call for a level without a car.
    expect(fleet.meshes.map(({ visible }) => visible)).toEqual([true, false]);
    expect(show(21)).toEqual([0, 1]);
    expect(show(19)).toEqual([0, 1]);
    // A frame out of view: it comes back as a new one.
    fleet.begin();
    fleet.end();
    expect(fleet.meshes.map(({ count }) => count)).toEqual([0, 0]);
    expect(show(19)).toEqual([1, 0]);
  });

  it("frees its own meshes, and what it hears after that is no error (REQ-080)", () => {
    const fleet = createFleet("Cars", 1);
    const freed = fleet.meshes.flatMap((mesh) =>
      [mesh, mesh.geometry, mesh.material].map((thing) => {
        const listener = vi.fn();
        (thing as MeshPhysicalMaterial).addEventListener("dispose", listener);
        return listener;
      }),
    );
    fleet.dispose();
    for (const listener of freed) expect(listener).toHaveBeenCalledTimes(1);
  });

  it("gives the slots of a host back, also those of a frame that broke (REQ-080)", () => {
    const meshes = createCarMeshes("Parked", 5);
    const led: [level: number, count: number][] = [];
    const fleet = createFleet("Cars", 2, { meshes, lead: (...step) => led.push(step) });
    const dispose = vi.fn();
    for (const { mesh } of meshes) mesh.geometry.addEventListener("dispose", dispose);
    // The frame ends here with an error: one car is written, and the host does not know yet.
    fleet.begin();
    fleet.put({ id: 1, variant: 2, paint: 0 }, at(30), STILL, 30);
    fleet.dispose();
    expect(led).toEqual([
      [0, 0],
      [0, 0],
      [1, 1],
      [1, 0],
    ]);
    expect(dispose).not.toHaveBeenCalled();
  });

  it("gives each car a plate of its own and converts each paint once", () => {
    const plates = Array.from({ length: 500 }, (_, id) => plateOf(id));
    expect(new Set(plates).size).toBe(500);
    for (const plate of plates) expect(plate >= 0 && plate < 1).toBe(true);
    expect(paintColour(0x336699)).toBe(paintColour(0x336699));
  });
});
