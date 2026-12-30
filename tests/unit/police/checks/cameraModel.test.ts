// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-094: how a speed check looks: the camera on its tripod, the officer and the parked police car.
import {
  Mesh,
  MeshBasicMaterial,
  SkinnedMesh,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";
import { describe, expect, it } from "vitest";
import { UNSEEN } from "../../../../src/cars/carFleet";
import { createFigurePose } from "../../../../src/character/pose";
import { createCheckModel } from "../../../../src/police/checks/cameraModel";
import type { CheckFrame } from "../../../../src/police/checks/checks";
import { createPoliceModel } from "../../../../src/police/model";
import { POLICE } from "../../../../src/police/rules";
import { PARKED_SLOT, withParked } from "../../../../src/police/squad";

const pose = createFigurePose();
pose.pelvis.y = 0.92;
const frame = ({
  lamp = false,
  ...camera
}: Partial<CheckFrame["camera"]> & { lamp?: boolean } = {}) =>
  ({
    camera: { x: 10, y: 2, z: 20, facing: 0, fall: 0, fallsTo: 0, ...camera },
    lamp,
    officer: {
      ...{ x: 9.5, y: 2.1, z: 21.4, heading: 0.5, pose },
      ...{ shown: true, dizzy: false, line: undefined },
    },
  }) satisfies CheckFrame;

function setup() {
  const model = createCheckModel();
  const [body, lamp, officer] = model.group.children as [Mesh, Mesh, SkinnedMesh];
  return { model, body, lamp, officer };
}
/** The points of a mesh in the world. */
function points(mesh: Mesh): Vector3[] {
  mesh.updateMatrixWorld(true);
  const at = mesh.geometry.getAttribute("position");
  return Array.from({ length: at.count }, (_, i) =>
    new Vector3().fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld),
  );
}
const span = (values: readonly number[]) => [Math.min(...values), Math.max(...values)] as const;

describe("the speed camera on its tripod (REQ-094)", () => {
  it("is 1.3 m high, stands on the ground and costs one call", () => {
    const { model, body, lamp } = setup();
    expect([model.group.visible, model.group.children.length]).toEqual([false, 3]);
    model.update(frame());
    expect([model.group.visible, body.visible, lamp.visible]).toEqual([true, true, false]);
    const all = points(body);
    const [low, high] = span(all.map(({ y }) => y));
    expect(low).toBeCloseTo(2, 3);
    expect(high).toBeGreaterThan(3.25);
    expect(high).toBeLessThan(3.35);
    for (const { x, z } of all) expect(Math.hypot(x - 10, z - 20)).toBeLessThan(0.42);
    expect((body.geometry.index?.count ?? NaN) / 3).toBeLessThan(600);
    expect(body.castShadow).toBe(true);
  });

  it("looks where the rules say", () => {
    const { model, lamp } = setup();
    for (const facing of [0, Math.PI / 2, 2.5]) {
      model.update(frame({ facing }));
      const [middle] = [points(lamp).reduce((sum, p) => sum.add(p), new Vector3())];
      const ahead = { x: middle.x / 4 - 10, z: middle.z / 4 - 20 };
      // The lamp is on the front, a little beside the middle of it.
      expect(ahead.x * Math.sin(facing) + ahead.z * Math.cos(facing)).toBeGreaterThan(0.15);
      const normal = new Vector3(0, 0, 1).transformDirection(lamp.matrixWorld);
      expect(normal.x).toBeCloseTo(Math.sin(facing), 5);
      expect(normal.z).toBeCloseTo(Math.cos(facing), 5);
    }
  });

  it("has a red lamp that is drawn only while it is lit", () => {
    const { model, lamp } = setup();
    model.update(frame({ lamp: true }));
    expect(lamp.visible).toBe(true);
    const { color, toneMapped } = lamp.material as MeshBasicMaterial;
    expect([color.r, toneMapped]).toEqual([1, false]);
    expect(Math.max(color.g, color.b)).toBeLessThan(0.05);
    model.update(frame());
    expect(lamp.visible).toBe(false);
  });

  it("falls to the ground, the way that the vehicle went, and never into it", () => {
    const { model, body } = setup();
    for (const [facing, fallsTo] of [
      [0, 0],
      [1, 2.5],
      [3, -1],
    ] as const)
      for (const fall of [0.3, 0.7, 1]) {
        model.update(frame({ facing, fall, fallsTo }));
        const all = points(body);
        expect(Math.min(...all.map(({ y }) => y))).toBeCloseTo(2, 5);
        if (fall < 1) continue;
        expect(Math.max(...all.map(({ y }) => y))).toBeLessThan(2.8);
        const far = Math.max(
          ...all.map(({ x, z }) => (x - 10) * Math.sin(fallsTo) + (z - 20) * Math.cos(fallsTo)),
        );
        expect(far).toBeGreaterThan(1.1);
      }
  });
});

describe("the officer of the check, as drawn (REQ-094)", () => {
  it("is one figure in uniform at the place of the rules", () => {
    const { model, officer } = setup();
    model.update(frame());
    expect(officer).toBeInstanceOf(SkinnedMesh);
    expect(model.officer).toBe(officer);
    expect(officer.name).toBe("officer");
    expect(officer.position.toArray()).toEqual([9.5, 2.1, 21.4]);
    expect(officer.rotation.y).toBe(0.5);
    expect(officer.skeleton.bones[0]?.position.y).toBe(0.92);
  });

  it("shares the shape and the material of the officers of the arrest scene", () => {
    const first = setup().officer;
    const model = createCheckModel(first);
    expect(model.officer.geometry).toBe<BufferGeometry>(first.geometry);
    expect(model.officer.material).toBe<Material | Material[]>(first.material);
  });
});

describe("a speed check that comes and goes (REQ-073, REQ-094)", () => {
  it("is hidden while no check is near", () => {
    const { model } = setup();
    model.update(frame());
    model.update(undefined);
    expect(model.group.visible).toBe(false);
  });

  it("draws everything once unseen while the game loads", () => {
    const { model, body, lamp, officer } = setup();
    const undo = model.rehearse();
    expect(model.group.visible).toBe(true);
    for (const mesh of [body, lamp, officer]) {
      expect([mesh.visible, mesh.frustumCulled]).toEqual([true, false]);
      expect(mesh.position.y).toBeLessThan(UNSEEN + 2);
    }
    undo();
    expect([model.group.visible, body.frustumCulled, lamp.frustumCulled]).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("leaves a check that is in view as it is", () => {
    const { model, body } = setup();
    model.update(frame());
    model.rehearse()();
    expect([model.group.visible, body.position.y]).toEqual([true, 2]);
  });
});

describe("the parked police car (REQ-094)", () => {
  const parked = { x: 1, y: 2, z: 3, heading: 0.5, speed: 0 };
  const other = { ...parked, x: 50 };

  it("is one more car of the police model, in the last place", () => {
    expect(PARKED_SLOT).toBe(POLICE.most - 1);
    const places = withParked([], parked);
    expect(places).toHaveLength(POLICE.most);
    expect(places.flatMap((pose, i) => (pose ? [i] : []))).toEqual([PARKED_SLOT]);
    expect(places[PARKED_SLOT]).toBe(parked);
    const police = createPoliceModel();
    police.update(places, [parked], () => false, 0);
    const drawn = police.group.children.filter(({ visible }) => visible);
    // One body and the two lights.
    expect([police.group.visible, drawn.length]).toEqual([true, 3]);
  });

  it("keeps the cars of a chase in their places, and gives way to one that drives in the last", () => {
    expect(withParked([other], parked)[0]).toBe(other);
    const ten = Array.from({ length: POLICE.most }, () => other);
    expect(withParked(ten, parked)[PARKED_SLOT]).toBe(other);
    expect(withParked([other], undefined)).toEqual([other]);
  });
});
