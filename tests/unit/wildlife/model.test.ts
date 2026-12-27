// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-092: the shape, the poses and the shader of the fawn and the wolf.
import {
  Frustum,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  PerspectiveCamera,
  ShaderLib,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { createAnimalMesh, type AnimalView } from "../../../src/wildlife/model";
import {
  LEAP,
  gaitOf,
  limbsOf,
  type AnimalKind,
  type Gait,
  type Pose,
} from "../../../src/wildlife/poses";
import { patchAnimalShader } from "../../../src/wildlife/shader";
import { JOINT, PIVOTS, createAnimalGeometry, KIND } from "../../../src/wildlife/shape";

const geometry = createAnimalGeometry();
const KINDS = ["fawn", "wolf"] as const;
const POSES = ["stand", "graze", "walk", "run", "look"] as const;

interface Corner {
  readonly at: Vector3;
  readonly normal: Vector3;
  readonly pivot: Vector3;
  readonly joint: number;
  readonly colour: string;
}
const corners = (kind: AnimalKind): Corner[] => {
  const read = (name: string, i: number) =>
    new Vector3().fromBufferAttribute(geometry.getAttribute(name), i);
  const [beast, joint] = [geometry.getAttribute("beast"), geometry.getAttribute("joint")];
  return Array.from({ length: beast.count }, (_, i) => i)
    .filter((i) => beast.getX(i) === KIND[kind])
    .map((i) => ({
      ...{ at: read("position", i), normal: read("normal", i), pivot: read("pivot", i) },
      joint: joint.getX(i),
      colour: read("color", i)
        .toArray()
        .map((value) => value.toFixed(3))
        .join(" "),
    }));
};
const LEGS: number[] = [JOINT.frontLeft, JOINT.frontRight, JOINT.hindLeft, JOINT.hindRight];
const HEAD: number[] = [JOINT.head, JOINT.ear];
const range = (all: readonly Vector3[], axis: "x" | "y" | "z") => {
  const values = all.map((one) => one[axis]);
  return [Math.min(...values), Math.max(...values)] as const;
};
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);

/** Where the corners of an animal are in a pose: the steps of the shader, one after the other. */
function posed(kind: AnimalKind, gait: Gait, joints?: number[]) {
  const limbs = limbsOf(kind, gait);
  const about = (p: Vector3, axis: Vector3, angle: number, pivot: Vector3) =>
    p.sub(pivot).applyAxisAngle(axis, angle).add(pivot);
  return corners(kind)
    .filter(({ joint }) => !joints || joints.includes(joint))
    .map(({ at, joint, pivot }) => {
      const p = at.clone();
      if (LEGS.includes(joint)) about(p, X, limbs.legs[joint - 1] ?? NaN, pivot);
      if (joint === JOINT.tail) about(p, X, limbs.tail, pivot);
      if (joint === JOINT.ear) about(p, Z, limbs.ear * Math.sign(pivot.x), pivot);
      const [neck, head] = [PIVOTS[kind].neck, PIVOTS[kind].head];
      if (HEAD.includes(joint)) about(p, X, limbs.head, new Vector3(0, ...head));
      if (joint >= JOINT.neck) about(p, X, limbs.neck, new Vector3(0, ...neck));
      p.applyAxisAngle(X, limbs.lean);
      p.y += limbs.height;
      return p;
    });
}

describe("the shape of the animals (REQ-092)", () => {
  it.each([
    ["fawn", 21],
    ["wolf", 15],
  ] as const)("a %s has %i boxes of 12 triangles", (kind, boxes) => {
    // A box has 24 corners.
    expect(corners(kind)).toHaveLength(boxes * 24);
  });

  it("draws 432 triangles for both", () => {
    expect(geometry.getIndex()?.count).toBe(432 * 3);
  });

  it.each([
    ["fawn", 0.68, 1.04],
    ["wolf", 0.75, 0.97],
  ] as const)("a %s stands on y = 0, %d m high at the back", (kind, back, top) => {
    const all = corners(kind);
    const of = (...joints: number[]) =>
      all.filter(({ joint }) => joints.includes(joint)).map(({ at }) => at);
    const everything = all.map(({ at }) => at);
    expect(range(everything, "y")[0]).toBeCloseTo(0, 6);
    // Behind the mane of the wolf and beside the spots of the fawn.
    const middle = of(JOINT.body).filter(({ z }) => z < -0.2);
    expect(range(middle, "y")[1]).toBeCloseTo(back, 2);
    expect(range(everything, "y")[1]).toBeCloseTo(top, 2);
    for (const leg of LEGS) expect(range(of(leg), "y")[0]).toBeCloseTo(0, 6);
    // Both sides are alike, and it looks along +z.
    const [left, right] = range(everything, "x");
    expect(left).toBeCloseTo(-right, 6);
    expect(range(of(...HEAD), "z")[1]).toBeGreaterThan(range(of(JOINT.body), "z")[1]);
    expect(range(of(JOINT.tail), "z")[0]).toBeLessThan(range(of(JOINT.body), "z")[0]);
  });

  it("has the left legs at +x and the front legs at +z", () => {
    for (const kind of KINDS) {
      const place = (leg: number) => {
        const { x, z } = corners(kind).find(({ joint }) => joint === leg)?.pivot ?? new Vector3();
        return [Math.sign(x), Math.sign(z)];
      };
      expect(LEGS.map(place)).toEqual([
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ]);
    }
  });

  it("gives the fawn 8 white spots, 4 on each side, that show on its coat", () => {
    const all = corners("fawn").filter(({ joint }) => joint === JOINT.body);
    const white = corners("fawn").find(({ joint }) => joint === JOINT.tail)?.colour;
    const spots = all.filter(({ colour }) => colour === white);
    expect(spots).toHaveLength(8 * 24);
    expect(spots.filter(({ at }) => at.x > 0)).toHaveLength(4 * 24);
    // Each one stands out of the coat.
    for (let i = 0; i < spots.length; i += 24) {
      const own = spots.slice(i, i + 24).map(({ at }) => at);
      const outside = Math.max(...own.map(({ x }) => Math.abs(x)));
      expect(outside).toBeGreaterThan(0.09);
      expect(outside).toBeLessThan(0.13);
    }
  });

  it("has a red-brown fawn and a grey wolf", () => {
    const coat = (kind: AnimalKind) =>
      corners(kind)
        .find(({ joint }) => joint === JOINT.body)
        ?.colour.split(" ")
        .map(Number) as [number, number, number];
    const [red, green, blue] = coat("fawn");
    expect(red).toBeGreaterThan(2 * green);
    expect(green).toBeGreaterThan(2 * blue);
    const grey = coat("wolf");
    expect(Math.max(...grey) - Math.min(...grey)).toBeLessThan(0.03);
  });

  it("turns the outside of every face to the light", () => {
    const index = geometry.getIndex();
    const at = (name: string, i: number) =>
      new Vector3().fromBufferAttribute(geometry.getAttribute(name), index?.getX(i) ?? 0);
    for (let i = 0; i < (index?.count ?? 0); i += 3) {
      const [a, b, c] = [at("position", i), at("position", i + 1), at("position", i + 2)];
      const face = b.sub(a).cross(c.sub(a)).normalize();
      expect(face.dot(at("normal", i))).toBeCloseTo(1, 4);
    }
  });
});

describe("the poses", () => {
  const gait = (kind: AnimalKind, pose: Pose, travelled = 0, leap?: number) =>
    gaitOf(kind, pose, travelled, leap);

  it("stands still with every part as it was built", () => {
    for (const kind of KINDS) {
      const limbs = limbsOf(kind, gait(kind, "stand", 0.3));
      expect(limbs.legs.map(Math.abs)).toEqual([0, 0, 0, 0]);
      const { neck, head, ear, tail, lean, height } = limbs;
      expect([neck, head, ear, tail, lean, height].map(Math.abs)).toEqual([0, 0, 0, 0, 0, 0]);
    }
  });

  it("brings the mouth of the fawn to the grass and the nose of the wolf near the ground", () => {
    const low = (kind: AnimalKind) => range(posed(kind, gait(kind, "graze"), HEAD), "y")[0];
    expect(low("fawn")).toBeGreaterThan(0.02);
    expect(low("fawn")).toBeLessThan(0.12);
    expect(low("wolf")).toBeGreaterThan(0.1);
    expect(low("wolf")).toBeLessThan(0.25);
  });

  it("looks up with the head and the ears higher than while it stands", () => {
    for (const kind of KINDS) {
      const top = (pose: Pose, joint: number) =>
        range(posed(kind, gait(kind, pose), [joint]), "y")[1];
      expect(top("look", JOINT.head)).toBeGreaterThan(top("stand", JOINT.head) + 0.02);
      expect(top("look", JOINT.ear)).toBeGreaterThan(top("stand", JOINT.ear) + 0.02);
      // The tips of the ears come together.
      const tip = (pose: Pose) => {
        const ear = posed(kind, gait(kind, pose), [JOINT.ear]);
        const highest = range(ear, "y")[1];
        return Math.abs(ear.find(({ y }) => y === highest)?.x ?? NaN);
      };
      expect(tip("look")).toBeLessThan(tip("stand") - 0.005);
    }
  });

  it("walks with the legs in crosswise pairs, and the feet stay on the ground", () => {
    for (const kind of KINDS) {
      const stride = 4 * PIVOTS[kind].hip * Math.sin(gait(kind, "walk").swing);
      expect(gait(kind, "walk", stride / 4).phase).toBeCloseTo(Math.PI / 2, 9);
      expect(gait(kind, "walk", stride * 7.25).phase).toBeCloseTo(Math.PI / 2, 9);
      const { legs } = limbsOf(kind, gait(kind, "walk", stride / 4));
      const { swing } = gait(kind, "walk");
      [swing, -swing, -swing, swing].forEach((angle, i) => expect(legs[i]).toBeCloseTo(angle, 9));
      for (let way = 0; way < stride; way += stride / 16) {
        const feet = range(posed(kind, gait(kind, "walk", way), LEGS), "y")[0];
        expect(feet).toBeGreaterThan(-0.03);
        expect(feet).toBeLessThan(0.01);
      }
    }
  });

  it("the fawn flees in bounds of 2.2 m, 0.35 m high, front and hind legs in pairs", () => {
    const at = (way: number) => limbsOf("fawn", gait("fawn", "run", way));
    const { swing } = gait("fawn", "run");
    expect(LEAP).toBe(0.35);
    expect(at(1.1).height).toBeCloseTo(0.35, 9);
    // In the air it is stretched: the front legs ahead (a negative angle), the hind legs back.
    [-swing, -swing, swing, swing].forEach((angle, i) =>
      expect(at(1.1).legs[i]).toBeCloseTo(angle, 9),
    );
    [swing, swing, -swing, -swing].forEach((angle, i) =>
      expect(at(2.2).legs[i]).toBeCloseTo(angle, 9),
    );
    // The feet touch the ground between two bounds.
    expect(range(posed("fawn", gait("fawn", "run", 2.2), LEGS), "y")[0]).toBeCloseTo(0, 1);
    // The nose goes up first and down before the landing.
    expect(at(0.55).lean).toBeCloseTo(-0.12, 9);
    expect(at(1.65).lean).toBeCloseTo(0.12, 9);
    expect(at(1.1).tail).toBeGreaterThan(1);
  });

  it("bounds only 0.1 m high with reduced motion, still in pairs", () => {
    const { height, legs } = limbsOf("fawn", gait("fawn", "run", 1.1, 0.1));
    expect(height).toBeCloseTo(0.1, 9);
    expect(legs[0]).toBeCloseTo(legs[1], 9);
  });

  it("goes over from steps to bounds without a jump", () => {
    const half = limbsOf("fawn", { phase: 1, swing: 0.5, head: 0, lift: 0.05 }).legs;
    const [steps, bounds] = [0, 0.1].map(
      (lift) => limbsOf("fawn", { phase: 1, swing: 0.5, head: 0, lift }).legs,
    );
    half.forEach((angle, i) =>
      expect(angle).toBeCloseTo(((steps?.[i] ?? NaN) + (bounds?.[i] ?? NaN)) / 2, 9),
    );
  });

  it("the wolf trots off without a bound, whatever the height of a leap", () => {
    const { swing, lift, phase } = gait("wolf", "run", 1.9 / 4, 0.35);
    expect([lift, swing]).toEqual([0, 0.6]);
    expect(phase).toBeCloseTo(Math.PI / 2, 9);
    const { legs, height, lean, tail } = limbsOf("wolf", gait("wolf", "run", 1.9 / 4));
    [0.6, -0.6, -0.6, 0.6].forEach((angle, i) => expect(legs[i]).toBeCloseTo(angle, 9));
    expect(height).toBeLessThan(0);
    expect(Math.abs(lean)).toBe(0);
    expect(tail).toBeCloseTo(0.6, 9);
  });
});

describe("the shader", () => {
  const shader = { vertexShader: ShaderLib.standard.vertexShader };
  patchAnimalShader(shader);

  it("poses the corners and their normals in the standard shader", () => {
    const { vertexShader } = shader;
    expect(vertexShader.split("void animalPose(")).toHaveLength(2);
    const order = ["vec3 objectNormal = normal;", "animalPose(animalPlace, objectNormal);"].map(
      (line) => vertexShader.indexOf(line),
    );
    expect(order[0]).toBeGreaterThan(0);
    expect(order[1]).toBeGreaterThan(order[0] ?? NaN);
    expect(vertexShader).toContain("vec3 transformed = animalPlace;");
    expect(vertexShader).not.toContain("#include <begin_vertex>");
    expect(vertexShader).not.toContain("#include <beginnormal_vertex>");
  });

  it("folds the other animal to a point before all else", () => {
    const body = shader.vertexShader.split("void animalPose(")[1] ?? "";
    const first = body.split("\n")[1];
    expect(first).toBe("  if (abs(beast - beastKind) > 0.5) { p = vec3(0.0); return; }");
  });

  it("turns the neck and the head of each animal where they belong, by their own angles", () => {
    for (const part of ["neck", "head"] as const) {
      const [fawn, wolf] = KINDS.map(
        (kind) => `vec2(${PIVOTS[kind][part].map((value) => value.toFixed(4)).join(", ")})`,
      );
      expect(shader.vertexShader).toContain(`vec2 ${part} = beast < 0.5 ? ${fawn} : ${wolf};`);
      const angle = { neck: "beastHead.x", head: "beastHead.y" }[part];
      expect(shader.vertexShader).toContain(
        `p.yz = animalTurn(p.yz - ${part}, ${angle}) + ${part};`,
      );
      expect(shader.vertexShader).toContain(`n.yz = animalTurn(n.yz, ${angle});`);
    }
  });

  it("gives each part its number: legs 1 to 4, tail 5, neck 6, head 7, ears 8", () => {
    const { vertexShader } = shader;
    expect(Object.values(JOINT)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(vertexShader).toContain("if (joint < 0.5) return;");
    expect(vertexShader).toContain("if (joint < 5.5) {");
    expect(vertexShader).toContain("joint < 4.5 ? beastLegs[int(joint) - 1] : beastHead.w;");
    // The ears first, then the head with them, then the neck with both.
    const steps = ["if (joint > 7.5) {", "if (joint > 6.5) {", "vec2 neck ="].map((line) =>
      vertexShader.indexOf(line),
    );
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(vertexShader).toContain("float angle = beastHead.z * sign(pivot.x);");
  });
});

describe("the mesh of all animals", () => {
  const animal = (part: Partial<AnimalView>): AnimalView => ({
    ...{ kind: "fawn", x: 0, y: 500, z: 0, heading: 0, gait: gaitOf("fawn", "stand", 0) },
    ...part,
  });
  const EYE = { x: 0, z: 0 };
  const values = (mesh: InstancedMesh, name: string, slot: number) => {
    const attribute = mesh.geometry.getAttribute(name);
    return Array.from({ length: attribute.itemSize }, (_, i) => attribute.getComponent(slot, i));
  };
  const matrixOf = (mesh: InstancedMesh, slot: number) => {
    const matrix = new Matrix4();
    mesh.getMatrixAt(slot, matrix);
    return matrix;
  };

  it("is one draw call with room for all, no shadow map, and none while no animal is there", () => {
    const { mesh, update } = createAnimalMesh(26);
    expect(mesh).toBeInstanceOf(InstancedMesh);
    expect(mesh.material).toBeInstanceOf(MeshStandardMaterial);
    expect([mesh.name, mesh.instanceMatrix.count]).toEqual(["Wild animals", 26]);
    expect([mesh.count, mesh.visible]).toEqual([0, false]);
    expect([mesh.castShadow, mesh.receiveShadow, mesh.frustumCulled]).toEqual([false, true, false]);
    expect(mesh.material.customProgramCacheKey()).toBe("wild animals");
    expect(mesh.material.vertexColors).toBe(true);
    update([animal({}), animal({ kind: "wolf" })], EYE);
    expect([mesh.count, mesh.visible]).toEqual([2, true]);
    update([], EYE);
    expect([mesh.count, mesh.visible]).toEqual([0, false]);
  });

  it("puts each animal in its place, turned to its heading, with its own numbers", () => {
    const { mesh, update } = createAnimalMesh(3);
    const run = gaitOf("fawn", "run", 1.1);
    const look = gaitOf("wolf", "look", 0);
    update(
      [
        animal({ x: 3, z: 4, heading: Math.PI / 2, gait: run }),
        animal({ kind: "wolf", x: -5, gait: look }),
      ],
      EYE,
    );
    expect(values(mesh, "beastKind", 0)).toEqual([KIND.fawn]);
    expect(values(mesh, "beastKind", 1)).toEqual([KIND.wolf]);
    const place = new Vector3().setFromMatrixPosition(matrixOf(mesh, 0));
    expect(place.x).toBeCloseTo(3, 5);
    expect(place.y).toBeCloseTo(500.35, 4);
    expect(place.z).toBeCloseTo(4, 5);
    // Heading 90° looks along +x.
    const ahead = new Vector3(0, 0, 1).transformDirection(matrixOf(mesh, 0));
    expect(ahead.x).toBeCloseTo(1, 5);
    const [flying, looking] = [limbsOf("fawn", run), limbsOf("wolf", look)];
    values(mesh, "beastLegs", 0).forEach((one, i) =>
      expect(one).toBeCloseTo(flying.legs[i] ?? NaN, 6),
    );
    [looking.neck, looking.head, looking.ear, looking.tail].forEach((angle, i) =>
      expect(values(mesh, "beastHead", 1)[i]).toBeCloseTo(angle, 6),
    );
  });

  it("tips the whole fawn up at the start of a bound", () => {
    const { mesh, update } = createAnimalMesh(1);
    update([animal({ heading: 1, gait: gaitOf("fawn", "run", 0.55) })], EYE);
    const nose = new Vector3(0, 0, 1).transformDirection(matrixOf(mesh, 0));
    expect(nose.y).toBeCloseTo(Math.sin(0.12), 5);
    expect(Math.atan2(nose.x, nose.z)).toBeCloseTo(1, 5);
  });

  it("uploads only what is drawn", () => {
    const { mesh, update } = createAnimalMesh(26);
    const before = mesh.instanceMatrix.version;
    update([animal({}), animal({})], EYE);
    expect(mesh.instanceMatrix.version).toBeGreaterThan(before);
    expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 32 }]);
  });

  it("leaves out what is out of view, more than 250 m away or without a slot", () => {
    const { mesh, update } = createAnimalMesh(2);
    const camera = new PerspectiveCamera(60, 1, 0.2, 1000);
    camera.position.set(0, 501, 0);
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    // The camera looks along -z.
    update([animal({ z: 20 }), animal({ z: -20 }), animal({ z: -251 })], EYE, frustum);
    expect(mesh.count).toBe(1);
    expect(new Vector3().setFromMatrixPosition(matrixOf(mesh, 0)).z).toBe(-20);
    update([animal({ x: 1 }), animal({ x: 2 }), animal({ x: 3 })], EYE);
    expect(mesh.count).toBe(2);
    expect(new Vector3().setFromMatrixPosition(matrixOf(mesh, 1)).x).toBe(2);
  });

  it("has every pose for both animals", () => {
    for (const kind of KINDS)
      for (const pose of POSES)
        for (const p of posed(kind, gaitOf(kind, pose, 0.4))) expect(p.y).toBeGreaterThan(-0.05);
  });
});
