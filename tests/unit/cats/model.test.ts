// SPDX-License-Identifier: GPL-3.0-or-later
import { Color, Mesh, SkinnedMesh, Vector3 } from "three";
import { expect, it } from "vitest";
import {
  BOUND_HEIGHT,
  BOUND_LENGTH,
  BOUND_PACE,
  CAT_RADIUS,
  RED,
  WHITE,
  boundLift,
  createCatModel,
} from "../../../src/cats/model";
import { createGreyCat } from "../../../src/cats/rider";

const CATS = {
  red: () => createCatModel(RED),
  white: () => createCatModel(WHITE),
  grey: createGreyCat,
};

it("builds each cat as one vertex-coloured draw and gives the red cat a 50% wider body", () => {
  const red = createCatModel(RED);
  const white = createCatModel(WHITE);

  for (const cat of [red, white]) {
    expect(cat.mesh).toBeInstanceOf(SkinnedMesh);
    expect(cat.mesh.castShadow).toBe(true);
    const renderables: Mesh[] = [];
    cat.mesh.traverseVisible((child) => {
      if (child instanceof Mesh) renderables.push(child as Mesh);
    });
    expect(renderables).toEqual([cat.mesh]);
    expect(Array.isArray(cat.mesh.material)).toBe(false);
    expect(cat.mesh.material.vertexColors).toBe(true);
    expect(cat.mesh.geometry.groups).toHaveLength(0);
  }

  const bodyWidth = (cat: typeof red) => {
    const geometry = cat.mesh.geometry;
    const pos = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    const coat = new Color().fromBufferAttribute(color, 0);
    const body = Array.from({ length: pos.count }, (_, i) => i)
      .filter((i) => Math.abs(pos.getZ(i)) < 0.1 && pos.getY(i) > 0.25)
      .filter((i) => new Color().fromBufferAttribute(color, i).equals(coat))
      .map((i) => pos.getX(i));
    return Math.max(...body) - Math.min(...body);
  };
  expect(bodyWidth(red) / bodyWidth(white)).toBeCloseTo(1.5, 6);
  expect(new Color().fromBufferAttribute(red.mesh.geometry.getAttribute("color"), 0).getHex()).toBe(
    0xd86b32,
  );
  expect(
    new Color().fromBufferAttribute(white.mesh.geometry.getAttribute("color"), 0).getHex(),
  ).toBe(0xffffff);
});

it("swings diagonal leg pairs and the tail, then lowers the hips and folds the rear legs", () => {
  const { mesh, pose } = createCatModel(RED);
  const [body, tail, frontLeft, frontRight, rearLeft, rearRight] = mesh.skeleton.bones;
  pose(Math.PI / 2, false);
  expect(body?.position.y).toBe(0);
  expect(frontLeft?.rotation.x).toBe(0.36);
  expect(frontRight?.rotation.x).toBe(-0.36);
  expect(rearLeft?.rotation.x).toBe(-0.36);
  expect(rearRight?.rotation.x).toBe(0.36);
  expect(tail?.rotation.y).toBe(0.3);

  pose(Math.PI / 2, true);
  expect(body?.position.y).toBe(-0.06);
  expect(frontLeft?.rotation.x).toBe(-0.12);
  expect(frontRight?.rotation.x).toBe(-0.12);
  expect(rearLeft?.rotation.x).toBe(-1);
  expect(rearRight?.rotation.x).toBe(-1);
  expect(tail?.rotation.y).toBe(0.6);
});

it.each(["red", "white", "grey"] as const)(
  "keeps the %s cat above the ground in the sit pose",
  (coat) => {
    const { mesh, pose } = CATS[coat]();
    const vertex = new Vector3();
    pose(0, true);
    mesh.updateMatrixWorld(true);
    let lowest = Infinity;
    for (let i = 0; i < mesh.geometry.getAttribute("position").count; i++) {
      lowest = Math.min(lowest, mesh.getVertexPosition(i, vertex).y);
    }
    expect(lowest).toBeGreaterThanOrEqual(-1e-6);
    expect(lowest).toBeLessThan(0.03);
  },
);

it.each(["red", "white", "grey"] as const)(
  "bounds the %s cat throughout its gait and sitting",
  (coat) => {
    const { mesh, pose } = CATS[coat]();
    const vertex = new Vector3();
    const vertexCount = mesh.geometry.getAttribute("position").count;

    function horizontalReach(phase: number, sitting: boolean) {
      pose(phase, sitting);
      mesh.updateMatrixWorld(true);
      let reach = 0;
      for (let i = 0; i < vertexCount; i++) {
        mesh.getVertexPosition(i, vertex);
        reach = Math.max(reach, Math.hypot(vertex.x, vertex.z));
      }
      return reach;
    }

    expect(horizontalReach(0, true)).toBeLessThan(CAT_RADIUS);
    for (let phase = 0; phase < 32; phase++) {
      expect(horizontalReach((phase * Math.PI) / 16, false)).toBeLessThan(CAT_RADIUS);
    }
  },
);

it("stretches the legs forward and back in a bounding leap (REQ-047)", () => {
  const { mesh, pose } = createCatModel(WHITE);
  const [body, tail, frontLeft, frontRight, rearLeft, rearRight] = mesh.skeleton.bones;
  pose(Math.PI / 2, false, 1);
  expect([frontLeft, frontRight, rearLeft, rearRight].map((leg) => leg?.rotation.x)).toEqual([
    -0.8, -0.8, 0.8, 0.8,
  ]);
  expect(body?.position.y).toBe(0);
  expect(tail?.rotation.y).toBe(0.3);
  pose(Math.PI / 2, false, 0.5);
  expect(frontLeft?.rotation.x).toBeCloseTo(0.5 * 0.36 - 0.5 * 0.8, 12);
  expect(rearLeft?.rotation.x).toBeCloseTo(-0.5 * 0.36 + 0.5 * 0.8, 12);
  // A sitting cat does not leap.
  pose(Math.PI / 2, true, 1);
  expect(rearLeft?.rotation.x).toBe(-1);
});

it.each(["red", "white", "grey"] as const)("bounds the %s cat in the stretched leap", (coat) => {
  const { mesh, pose } = CATS[coat]();
  const vertex = new Vector3();
  pose(0, false, 1);
  mesh.updateMatrixWorld(true);
  let reach = 0;
  for (let i = 0; i < mesh.geometry.getAttribute("position").count; i++) {
    mesh.getVertexPosition(i, vertex);
    reach = Math.max(reach, Math.hypot(vertex.x, vertex.z));
  }
  expect(reach).toBeLessThan(CAT_RADIUS);
});

it("lifts a bounding cat in arcs of 0.25 m over each 1.1 m, and not otherwise", () => {
  expect([BOUND_HEIGHT, BOUND_LENGTH, BOUND_PACE]).toEqual([0.25, 1.1, 2]);
  expect(boundLift(0, 4, true)).toBe(0);
  expect(boundLift(BOUND_LENGTH / 2, 4, true)).toBeCloseTo(0.25, 12);
  expect(boundLift(BOUND_LENGTH * 2.25, 2, true)).toBeCloseTo(0.25 * Math.SQRT1_2, 12);
  expect(boundLift(BOUND_LENGTH / 2, 4, false)).toBe(0);
});

it("flattens the leaps of a cat slower than 2 m/s", () => {
  expect(boundLift(BOUND_LENGTH / 2, 1, true)).toBeCloseTo(0.125, 12);
  expect(boundLift(BOUND_LENGTH / 2, 0, true)).toBe(0);
});

type Cat = ReturnType<typeof createCatModel>;

/** Every vertex of the posed cat, as x, y, z. */
function posed({ mesh }: Cat): number[] {
  const vertex = new Vector3();
  mesh.updateMatrixWorld(true);
  return Array.from({ length: mesh.geometry.getAttribute("position").count }, (_, i) =>
    mesh.getVertexPosition(i, vertex).toArray(),
  ).flat();
}

/** One number for a list: it changes when a value or the order changes. */
const print = (values: ArrayLike<number>) =>
  Array.from(values).reduce((sum, value, i) => sum + value * ((i % 97) + 1), 0);

// Read from the model before it had ears and a head that move (v0.31.0).
it.each([
  ["red", 14718.48036, 34069.79529, 14683.12952, 10914.52828, 15534.0967],
  ["white", 16200.99256, 102239.5803, 16204.24124, 12428.6649, 17252.96643],
] as const)(
  "keeps the shape, colours and poses of the %s cat (REQ-093)",
  (coat, shape, colour, trot, sit, leap) => {
    const cat = CATS[coat]();
    const { geometry } = cat.mesh;
    // The head and the ears of these two never move, so they have no joints for them.
    expect(cat.mesh.skeleton.bones).toHaveLength(6);
    expect(geometry.getAttribute("position").count).toBe(924);
    expect(print(geometry.getAttribute("position").array)).toBeCloseTo(shape, 3);
    expect(print(geometry.getAttribute("color").array)).toBeCloseTo(colour, 3);
    cat.pose(1, false);
    expect(print(posed(cat))).toBeCloseTo(trot, 3);
    cat.pose(0, true);
    expect(print(posed(cat))).toBeCloseTo(sit, 3);
    cat.pose(1, false, 1);
    expect(print(posed(cat))).toBeCloseTo(leap, 3);
  },
);
