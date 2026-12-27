// SPDX-License-Identifier: GPL-3.0-or-later
import { Color, ConeGeometry, Mesh, SkinnedMesh, Vector3 } from "three";
import { expect, it } from "vitest";
import {
  BOUND_HEIGHT,
  BOUND_LENGTH,
  BOUND_PACE,
  CAT_RADIUS,
  boundLift,
  createCatModel,
} from "../../../src/cats/model";

it("builds each cat as one vertex-coloured draw and gives the red cat a 50% wider body", () => {
  const red = createCatModel("red");
  const white = createCatModel("white");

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
  const { mesh, pose } = createCatModel("red");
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
    const { mesh, pose } = createCatModel(coat);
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
    const { mesh, pose } = createCatModel(coat);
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
  const { mesh, pose } = createCatModel("white");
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
  const { mesh, pose } = createCatModel(coat);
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
    const cat = createCatModel(coat);
    const { geometry } = cat.mesh;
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

it("gives the third cat a grey coat, a size of its own and every vertex a bone (REQ-093)", () => {
  const { mesh } = createCatModel("grey");
  const colour = mesh.geometry.getAttribute("color");
  expect(new Color().fromBufferAttribute(colour, 0).getHex()).toBe(0x8d949c);
  // The first oval, of 54 vertices, is the body: 0.28 m wide, with its widest ring 18° off the middle.
  const across = Array.from({ length: 54 }, (_, i) =>
    mesh.geometry.getAttribute("position").getX(i),
  );
  expect(Math.max(...across)).toBeCloseTo(0.14 * Math.cos(Math.PI / 10), 6);
  expect(mesh.skeleton.bones).toHaveLength(9);
  const bone = mesh.geometry.getAttribute("skinIndex");
  const counts = Array.from({ length: 9 }, () => 0);
  for (let i = 0; i < bone.count; i++) counts[bone.getX(i)] = (counts[bone.getX(i)] ?? NaN) + 1;
  // Body, tail, four legs, the head with its five ovals, and each ear with its pink inside.
  const cone = new ConeGeometry(1, 1, 3).getAttribute("position").count;
  expect(counts).toEqual([54, 108, 108, 108, 108, 108, 270, 2 * cone, 2 * cone]);
});

it("turns the ears, lifts the tail and the nose, and nothing else (REQ-093)", () => {
  const cat = createCatModel("grey");
  cat.pose(0, true);
  const rest = posed(cat);
  const bone = cat.mesh.geometry.getAttribute("skinIndex");
  /** Mean way of the vertices of these bones since the rest, along z and y. */
  const way = (bones: number[]) => {
    const now = posed(cat);
    let [y, z, count] = [0, 0, 0];
    for (let i = 0; i < bone.count; i++) {
      if (!bones.includes(bone.getX(i))) continue;
      y += (now[i * 3 + 1] ?? NaN) - (rest[i * 3 + 1] ?? NaN);
      z += (now[i * 3 + 2] ?? NaN) - (rest[i * 3 + 2] ?? NaN);
      count++;
    }
    return { y: y / count, z: z / count };
  };
  const [still, tail, ears, head] = [[0, 2, 3, 4, 5], [1], [7, 8], [6]];

  cat.perk(0.15, 0, 0);
  expect(way(ears).z).toBeGreaterThan(0.003);
  for (const others of [still, tail, head]) expect(way(others)).toEqual({ y: 0, z: 0 });
  cat.perk(-0.25, 0, 0);
  expect(way(ears).z).toBeLessThan(-0.005);

  // The values are places, not steps: a second call leaves the tail where it is.
  cat.perk(0, 0.5, 0);
  cat.perk(0, 0.5, 0);
  expect(cat.mesh.skeleton.bones[1]?.rotation.x).toBe(0.5);
  expect(way(tail).y).toBeGreaterThan(0.02);
  for (const others of [still, ears, head]) expect(way(others)).toEqual({ y: 0, z: 0 });

  cat.perk(0, 0, 0.1);
  expect(way(head).y).toBeGreaterThan(0.005);
  // The ears go with the head.
  expect(Math.hypot(way(ears).y, way(ears).z)).toBeGreaterThan(0.005);
  for (const others of [still, tail]) expect(way(others)).toEqual({ y: 0, z: 0 });

  cat.perk(0, 0, 0);
  expect(posed(cat)).toEqual(rest);
});
