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
  CONE,
  OVAL,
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

/** The colours of a part from this corner on, by how often they occur in the coat. */
function coloursOf({ mesh }: Cat, first: number, count = OVAL) {
  const at = mesh.geometry.getAttribute("color");
  return Array.from({ length: count }, (_, i) =>
    new Color().fromBufferAttribute(at, first + i).getHex(),
  );
}

it("REQ-079 is soft: light runs over round parts, and the ears are round at the back", () => {
  const { mesh } = createCatModel(RED);
  expect(mesh.material.flatShading).toBe(false);
  const { position, normal } = mesh.geometry.attributes;
  expect([OVAL, CONE]).toEqual([13 * 9, 35]);
  // Body, head, muzzle, nose; two ears with their inside and an eye; tail, tip; four legs, four paws.
  expect(position?.count).toBe(16 * OVAL + 4 * CONE);
  // The light follows the shape: the back looks up, the flanks to their sides.
  for (let i = 0; i < OVAL; i++) {
    const [x, y] = [position?.getX(i) ?? NaN, (position?.getY(i) ?? NaN) - 0.32];
    if (Math.abs(x) > 0.1) expect(Math.sign(normal?.getX(i) ?? NaN)).toBe(Math.sign(x));
    if (Math.abs(y) > 0.1) expect(Math.sign(normal?.getY(i) ?? NaN)).toBe(Math.sign(y));
  }
});

it("REQ-079 has a coat pattern: stripes over the back and round the tail, a light belly and paws", () => {
  const cat = createCatModel(RED);
  const [fur, accent, , light] = RED;
  const { position } = cat.mesh.geometry.attributes;
  const back = coloursOf(cat, 0);
  /** The colours along the spine, or under the belly, from the head to the tail. */
  const along = (side: number) =>
    Array.from({ length: OVAL }, (_, i) => i)
      .filter((i) => Math.abs(position?.getX(i) ?? NaN) < 1e-6)
      .filter((i) => side * ((position?.getY(i) ?? NaN) - 0.32) > 0.01)
      .sort((a, b) => (position?.getZ(b) ?? NaN) - (position?.getZ(a) ?? NaN))
      .map((i) => back[i]);
  expect(along(1)).toEqual([accent, fur, accent, fur, accent, fur, accent]);
  expect(along(-1)).toEqual([light, light, light, light, light, light, light]);
  const tail = 6 * OVAL + 4 * CONE;
  // Ring by ring, from the root on.
  expect(
    coloursOf(cat, tail)
      .filter((_, i) => i % 13 === 0)
      .map((colour) => colour === accent),
  ).toEqual([true, false, true, false, true, false, true, false, true]);
  expect(new Set(coloursOf(cat, tail + OVAL))).toEqual(new Set([accent]));
  for (const leg of [0, 1, 2, 3]) {
    const shin = tail + (2 + 2 * leg) * OVAL;
    expect(new Set(coloursOf(cat, shin))).toEqual(new Set([fur, accent]));
    expect(new Set(coloursOf(cat, shin + OVAL))).toEqual(new Set([light]));
  }
  // The brow has marks, the chin is light.
  expect(new Set(coloursOf(cat, OVAL))).toEqual(new Set([fur, accent, light]));
});

it("REQ-079 carries its tail in a curve, up at the end, in one piece with its tip", () => {
  const { mesh } = createCatModel(RED);
  const { position } = mesh.geometry.attributes;
  const tail = 6 * OVAL + 4 * CONE;
  const middle = (ring: number) => {
    const at = new Vector3();
    for (let i = 0; i < 12; i++)
      at.add(new Vector3().fromBufferAttribute(position as never, tail + ring * 13 + i));
    return at.divideScalar(12);
  };
  const slope = (from: number, to: number) => {
    const way = middle(to).sub(middle(from));
    return way.y / -way.z;
  };
  expect(slope(0, 3)).toBeLessThan(0.3);
  expect(slope(5, 8)).toBeGreaterThan(0.9);
  // The tip begins inside the stem.
  const start = new Vector3().fromBufferAttribute(position as never, tail + OVAL);
  expect(start.distanceTo(middle(8))).toBeLessThan(0.07);
});

/** One number for a list: it changes when a value or the order changes. */
const print = (values: ArrayLike<number>) =>
  Array.from(values).reduce((sum, value, i) => sum + value * ((i % 97) + 1), 0);

// Read from the model with the soft shape and the coat pattern (REQ-079).
it.each([
  ["red", 32642.15088, 101546.77226, 32636.81037, 24490.46131, 34387.22894],
  ["white", 35943.13776, 228034.09359, 36015.87762, 27885.86184, 38181.7973],
] as const)(
  "keeps the shape, colours and poses of the %s cat (REQ-093)",
  (coat, shape, colour, trot, sit, leap) => {
    const cat = CATS[coat]();
    const { geometry } = cat.mesh;
    // The head and the ears of these two never move, so they have no joints for them.
    expect(cat.mesh.skeleton.bones).toHaveLength(6);
    expect(geometry.getAttribute("position").count).toBe(16 * OVAL + 4 * CONE);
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
