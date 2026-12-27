// SPDX-License-Identifier: GPL-3.0-or-later
import { Color, ConeGeometry, Group, SkinnedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  createGreyCat,
  createRiderCat,
  restingRiderCat,
  stepRiderCat,
  type RiderCat,
} from "../../../src/cats/rider";

const DEG = Math.PI / 180;
const calm = { lift: 0, ring: false, bump: false };

/** The cat after this many seconds in even steps; ring counts in the first step only. */
function after(cat: RiderCat, seconds: number, at: Partial<typeof calm> = {}, rate = 60): RiderCat {
  const steps = Math.round(seconds * rate);
  for (let i = 0; i < steps; i++) {
    cat = stepRiderCat(cat, { ...calm, ...at, ring: at.ring === true && i === 0 }, seconds / steps);
  }
  return cat;
}

describe("the ears at a ring of the bell (REQ-093)", () => {
  const { ears: rest } = restingRiderCat;

  it("lie at -0.25 rad and stay there without a ring", () => {
    expect(rest).toBe(-0.25);
    expect(after(restingRiderCat, 3)).toEqual(restingRiderCat);
  });

  it.each([30, 60, 144])("rise in 0.08 s, stay 0.9 s and sink in 0.35 s at %i Hz", (rate) => {
    const rung = (seconds: number) => after(restingRiderCat, seconds, { ring: true }, rate).ears;
    expect(rung(0.1)).toBeCloseTo(0.15, 12);
    expect(rung(0.9)).toBeCloseTo(0.15, 12);
    // 0.98 s after the ring they start to sink, by 0.4 rad in 0.35 s.
    expect(rung(1.1)).toBeCloseTo(0.15 - (0.4 * 0.12) / 0.35, 9);
    expect(rung(1.4)).toBe(rest);
  });

  it("are half up after half of the 0.08 s", () => {
    expect(stepRiderCat(restingRiderCat, { ...calm, ring: true }, 0.04).ears).toBeCloseTo(
      -0.05,
      12,
    );
  });

  it("start the 0.9 s again at a second ring", () => {
    const again = after(after(restingRiderCat, 0.9, { ring: true }), 0.8, { ring: true });
    expect(again.ears).toBeCloseTo(0.15, 12);
    expect(after(again, 0.5).ears).toBe(rest);
  });

  it("go up again from half way down", () => {
    const sinking = after(restingRiderCat, 1.1, { ring: true });
    expect(after(sinking, 0.1, { ring: true }).ears).toBeCloseTo(0.15, 12);
  });
});

describe("the tail over bumps (REQ-093)", () => {
  it("swings with 3 Hz and a damping of 0.25 until it rests", () => {
    const period = 1 / (3 * Math.sqrt(1 - 0.25 ** 2));
    const swung = stepRiderCat({ ...restingRiderCat, tail: 0.3 }, calm, period);
    expect(swung.tail).toBeCloseTo(0.3 * Math.exp(-2 * Math.PI * 3 * 0.25 * period), 12);
    const half = stepRiderCat({ ...restingRiderCat, tail: 0.3 }, calm, period / 2);
    expect(half.tail).toBeLessThan(-0.1);
    expect(Math.abs(after(half, 2).tail)).toBeLessThan(0.001);
  });

  it("hangs back when the rack goes up, and rises when it drops", () => {
    expect(after(restingRiderCat, 2, { lift: 10 }).tail).toBeCloseTo(
      -10 / 0.15 / (6 * Math.PI) ** 2,
      4,
    );
    expect(after(restingRiderCat, 0.1, { lift: -10 }).tail).toBeGreaterThan(0.05);
  });

  it("bobs to both sides over a bump of 0.1 m and settles", () => {
    let cat = restingRiderCat;
    const tails: number[] = [];
    for (let i = 0; i < 120; i++) {
      // Up and down again in 0.4 s: the height is 0.05 (1 - cos).
      const t = i / 60;
      const omega = (2 * Math.PI) / 0.4;
      const lift = t < 0.4 ? 0.05 * omega ** 2 * Math.cos(omega * t) : 0;
      cat = stepRiderCat(cat, { ...calm, lift }, 1 / 60);
      tails.push(cat.tail);
    }
    expect(Math.min(...tails)).toBeLessThan(-0.1);
    expect(Math.max(...tails)).toBeGreaterThan(0.1);
    expect(Math.abs(tails.at(-1) ?? NaN)).toBeLessThan(0.02);
  });

  it("stops at 0.5 rad either way", () => {
    for (const side of [1, -1]) {
      const cat = stepRiderCat(restingRiderCat, { ...calm, lift: -side * 500 }, 0.05);
      expect(cat.tail).toBe(side * 0.5);
      expect(cat.tailSpeed).toBe(0);
    }
  });

  it("moves the same in one picture of 0.25 s as in 15 steps", () => {
    const start = { ...restingRiderCat, tail: 0.2, tailSpeed: -1 };
    const whole = stepRiderCat(start, { ...calm, lift: 3 }, 0.25);
    const split = after(start, 0.25, { lift: 3 });
    expect(whole.tail).toBeCloseTo(split.tail, 12);
    expect(whole.tailSpeed).toBeCloseTo(split.tailSpeed, 12);
  });
});

it("ducks while the bicycle bumps and sits up afterwards (REQ-093)", () => {
  expect(stepRiderCat(restingRiderCat, { ...calm, bump: true }, 0.05).duck).toBeCloseTo(0.5, 12);
  const ducked = after(restingRiderCat, 1, { bump: true });
  expect(ducked.duck).toBe(1);
  expect(after(ducked, 0.2).duck).toBeCloseTo(0.5, 9);
  expect(after(ducked, 0.5).duck).toBe(0);
});

describe("the cat on the rack (REQ-093)", () => {
  const rack = new Group();
  const cat = createRiderCat();
  // As on the bicycle: 0.6 of its size, looking back.
  cat.mesh.scale.setScalar(0.6);
  cat.mesh.rotation.y = Math.PI;
  rack.add(cat.mesh);
  const [body] = cat.mesh.skeleton.bones;
  const bones = cat.mesh.geometry.getAttribute("skinIndex");

  /** The vertices of some bones at the size on the bicycle, in the frame of the cat. */
  function points(of: (bone: number) => boolean, mesh = cat.mesh): Vector3[] {
    mesh.updateMatrixWorld(true);
    return Array.from({ length: bones.count }, (_, i) => i)
      .filter((i) => of(bones.getX(i)))
      .map((i) => mesh.getVertexPosition(i, new Vector3()).multiplyScalar(0.6));
  }
  /** The middle of each paw: its 54 vertices come after the 54 of the shin. */
  const paws = () =>
    [2, 3, 4, 5].map((leg) => {
      const all = points((bone) => bone === leg).slice(54);
      return all.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(all.length);
    });

  it("is one grey cat in one draw", () => {
    const meshes: unknown[] = [];
    rack.traverse((child) => {
      if (child instanceof SkinnedMesh) meshes.push(child);
    });
    expect(meshes).toEqual([cat.mesh]);
    expect(cat.mesh.geometry.getAttribute("color").array).toEqual(
      createGreyCat().mesh.geometry.getAttribute("color").array,
    );
  });

  it("sits as the other cats do while nothing happens, with its ears laid back", () => {
    const sitting = createGreyCat();
    sitting.pose(0, true);
    sitting.perk(-0.25, 0, 0);
    cat.show({ ...restingRiderCat, ears: 0.15, duck: 1, tail: 0.4 }, 0.3);
    cat.show(restingRiderCat, 0);
    const expected = points(() => true, sitting.mesh);
    points(() => true).forEach((point, i) =>
      expect(point.distanceTo(expected[i] ?? new Vector3(NaN))).toBeLessThan(1e-9),
    );
  });

  it("leans half as much as the bicycle", () => {
    for (const lean of [25 * DEG, -25 * DEG]) {
      cat.show(restingRiderCat, lean);
      // Positive lean is to the left (+x), so the frame turns by -lean around z.
      rack.rotation.z = -lean;
      rack.updateMatrixWorld(true);
      const turn = body?.matrixWorld ?? rack.matrix;
      const up = new Vector3(0, 1, 0).applyMatrix4(turn).sub(new Vector3().applyMatrix4(turn));
      // The sitting back also tips along the bicycle; that does not change this angle.
      expect(Math.atan2(up.x, up.y)).toBeCloseTo(lean / 2, 12);
    }
    rack.rotation.z = 0;
  });

  it("keeps each paw within 0.01 m of its place over all leans and in a duck", () => {
    cat.show(restingRiderCat, 0);
    const places = paws();
    for (const duck of [0, 0.5, 1]) {
      for (let lean = -25; lean <= 25; lean += 5) {
        cat.show({ ...restingRiderCat, duck }, lean * DEG);
        paws().forEach((paw, i) =>
          expect(paw.distanceTo(places[i] ?? new Vector3(NaN))).toBeLessThan(0.001),
        );
        const lowest = Math.min(...points((bone) => bone !== 1).map((p) => p.y));
        expect(lowest).toBeGreaterThan(-0.01);
      }
    }
  });

  it("lifts its nose by 6° with the ears, and lowers head and back in a duck", () => {
    const nose = () => cat.mesh.skeleton.bones[6]?.rotation.x;
    const top = () => Math.max(...points((bone) => bone !== 1).map((p) => p.y));
    cat.show(restingRiderCat, 0);
    expect(nose()).toBeCloseTo(0, 12);
    const high = top();
    cat.show({ ...restingRiderCat, ears: -0.05 }, 0);
    expect(nose()).toBeCloseTo(-3 * DEG, 12);
    cat.show({ ...restingRiderCat, ears: 0.15 }, 0);
    expect(nose()).toBeCloseTo(-6 * DEG, 12);
    expect(cat.mesh.skeleton.bones[7]?.rotation.x).toBe(0.15);
    cat.show({ ...restingRiderCat, duck: 1 }, 0);
    expect(nose()).toBeCloseTo(0.35, 12);
    expect(top()).toBeLessThan(high - 0.03);
  });
});

/** Every vertex of the posed cat, as x, y, z. */
function posed({ mesh }: ReturnType<typeof createGreyCat>): number[] {
  const vertex = new Vector3();
  mesh.updateMatrixWorld(true);
  return Array.from({ length: mesh.geometry.getAttribute("position").count }, (_, i) =>
    mesh.getVertexPosition(i, vertex).toArray(),
  ).flat();
}

it("gives the third cat a grey coat, a size of its own and every vertex a bone (REQ-093)", () => {
  const { mesh } = createGreyCat();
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
  const cat = createGreyCat();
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

it("gives the ears and the head only the corners that are theirs (REQ-093)", () => {
  const { mesh } = createGreyCat();
  const [place, bone] = ["position", "skinIndex"].map((name) => mesh.geometry.getAttribute(name));
  const range = (of: number, axis: "getX" | "getY" | "getZ") => {
    const all = Array.from({ length: bone?.count ?? 0 }, (_, i) => i)
      .filter((i) => bone?.getX(i) === of)
      .map((i) => place?.[axis](i) ?? NaN);
    return [Math.min(...all), Math.max(...all)] as [number, number];
  };
  // An ear stands on the head, on its own side; the root is 0.21 m above the hips.
  for (const [ear, side] of [
    [7, -1],
    [8, 1],
  ] as const) {
    expect(range(ear, "getY")[0]).toBeGreaterThan(0.27 + 0.18);
    for (const x of range(ear, "getX")) expect(x * side).toBeGreaterThan(0);
  }
  expect(range(6, "getY")[1]).toBeLessThan(0.27 + 0.28);
  expect(range(6, "getZ")[0]).toBeGreaterThan(0.13);
});
