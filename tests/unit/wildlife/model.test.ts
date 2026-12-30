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
  mixGaits,
  nextPhase,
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
type Colour = readonly number[];
const numbers = (colour: string): Colour => colour.split(" ").map(Number);
/** The colours of the boxes of a part, in their order (linear). */
const coloursOf = (kind: AnimalKind, joint: number) => [
  ...corners(kind)
    .filter((corner) => corner.joint === joint)
    .filter((_, i) => i % 24 === 0)
    .map(({ colour }) => numbers(colour)),
];
const luminance = ([red = NaN, green = NaN, blue = NaN]: Colour = []) =>
  0.2126 * red + 0.7152 * green + 0.0722 * blue;
/** The contrast of WCAG 2: 1 is none. */
const contrast = (one: Colour | undefined, other: Colour) => {
  const [low, high] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return ((high ?? NaN) + 0.05) / ((low ?? NaN) + 0.05);
};
/** The mean colour of forest-floor.webp as groundMaterial.ts shows it near the camera (linear). */
const LEAVES: Colour = [0.408, 0.214, 0.083];
/** The bark of a common trunk (src/trees/variants.ts) times its texture (linear). */
const TRUNK: Colour = [0.22, 0.18, 0.15];
const LEGS: number[] = [JOINT.frontLeft, JOINT.frontRight, JOINT.hindLeft, JOINT.hindRight];
const HEAD: number[] = [JOINT.head, JOINT.ear];
const range = (all: readonly Vector3[], axis: "x" | "y" | "z") => {
  const values = all.map((one) => one[axis]);
  return [Math.min(...values), Math.max(...values)] as const;
};
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);

/** A pose, and where the animal is in its step after so many metres. */
interface Moving {
  readonly phase: number;
  readonly gait: Gait;
}
function after(kind: AnimalKind, pose: Pose, metres = 0, leap?: number): Moving {
  const gait = gaitOf(kind, pose, leap);
  return { gait, phase: nextPhase(0, gait, metres) };
}
const limbs = (kind: AnimalKind, { phase, gait }: Moving) => limbsOf(kind, phase, gait);

/** Where the corners of an animal are in a pose: the steps of the shader, one after the other. */
function posed(kind: AnimalKind, moving: Moving, joints?: number[]) {
  const turned = limbs(kind, moving);
  const about = (p: Vector3, axis: Vector3, angle: number, pivot: Vector3) =>
    p.sub(pivot).applyAxisAngle(axis, angle).add(pivot);
  return corners(kind)
    .filter(({ joint }) => !joints || joints.includes(joint))
    .map(({ at, joint, pivot }) => {
      const p = at.clone();
      if (LEGS.includes(joint)) about(p, X, turned.legs[joint - 1] ?? NaN, pivot);
      if (joint === JOINT.tail) about(p, X, turned.tail, pivot);
      if (joint === JOINT.ear) about(p, Z, turned.ear * Math.sign(pivot.x), pivot);
      const [neck, head] = [PIVOTS[kind].neck, PIVOTS[kind].head];
      if (HEAD.includes(joint)) about(p, X, turned.head, new Vector3(0, ...head));
      if (joint >= JOINT.neck) about(p, X, turned.neck, new Vector3(0, ...neck));
      p.applyAxisAngle(X, turned.lean);
      p.y += turned.height;
      return p;
    });
}

describe("the shape of the animals (REQ-092)", () => {
  it.each([
    ["fawn", 23],
    ["wolf", 17],
  ] as const)("a %s has %i boxes of 12 triangles", (kind, boxes) => {
    // A box has 24 corners.
    expect(corners(kind)).toHaveLength(boxes * 24);
  });

  it("draws 480 triangles for both", () => {
    expect(geometry.getIndex()?.count).toBe(480 * 3);
  });

  it.each([
    ["fawn", 0.782, 1.2],
    ["wolf", 0.775, 1.07],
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

  it("gives the fawn 8 white spots, 4 on each side, wide enough for two pixels at 15 m", () => {
    const all = corners("fawn").filter(({ joint }) => joint === JOINT.body);
    const white = corners("fawn").find(({ joint }) => joint === JOINT.tail)?.colour;
    const spots = all.filter(({ colour }) => colour === white);
    expect(spots).toHaveLength(8 * 24);
    expect(spots.filter(({ at }) => at.x > 0)).toHaveLength(4 * 24);
    for (let i = 0; i < spots.length; i += 24) {
      const own = spots.slice(i, i + 24).map(({ at }) => at);
      // Each one stands out of the coat.
      const outside = Math.max(...own.map(({ x }) => Math.abs(x)));
      expect(outside).toBeGreaterThan(0.1);
      expect(outside).toBeLessThan(0.135);
      // In a window 540 pixels high, 6 cm at 15 m are 2 pixels.
      for (const axis of ["y", "z"] as const) {
        const [from, to] = range(own, axis);
        expect(to - from).toBeGreaterThan(0.06);
      }
    }
  });

  it("has a red-brown fawn that is much darker than the leaves on the ground", () => {
    const [red = NaN, green = NaN, blue = NaN] = coloursOf("fawn", JOINT.body)[0] ?? [];
    // Less red would look black in the shade of the trees.
    expect(red).toBeGreaterThan(4 * green);
    expect(green).toBeGreaterThan(2 * blue);
    const dark = [JOINT.body, JOINT.neck, JOINT.head, JOINT.ear, ...LEGS];
    for (const joint of dark) {
      expect(contrast(coloursOf("fawn", joint)[0], LEAVES)).toBeGreaterThan(2.3);
    }
    // Legs, ears and muzzle are darker still than the coat.
    const coat = luminance([red, green, blue]);
    for (const joint of [JOINT.ear, ...LEGS]) {
      expect(luminance(coloursOf("fawn", joint)[0])).toBeLessThan(0.6 * coat);
    }
    expect(luminance(coloursOf("fawn", JOINT.head)[1])).toBeLessThan(0.6 * coat);
  });

  it("has a pale belly under the fawn and a pale rump behind it", () => {
    const pale = corners("fawn").filter(
      ({ joint, colour }) => joint === JOINT.body && luminance(numbers(colour)) > 0.5,
    );
    const places = pale.map(({ at }) => at);
    const all = corners("fawn")
      .filter(({ joint }) => joint === JOINT.body)
      .map(({ at }) => at);
    expect(range(places, "y")[0]).toBe(range(all, "y")[0]);
    expect(range(places, "z")[0]).toBe(range(all, "z")[0]);
  });

  it("has a grey wolf: pale before the trunks, with a dark back before the leaves", () => {
    const [flank] = coloursOf("wolf", JOINT.body);
    expect(Math.max(...(flank ?? [NaN])) - Math.min(...(flank ?? [NaN]))).toBeLessThan(0.05);
    for (const pale of [flank, ...LEGS.map((leg) => coloursOf("wolf", leg)[0])]) {
      expect(contrast(pale, TRUNK)).toBeGreaterThan(1.5);
      expect(luminance(pale)).toBeGreaterThan(luminance(TRUNK));
    }
    const back = corners("wolf")
      .filter(({ joint }) => joint === JOINT.body)
      .sort((a, b) => b.at.y - a.at.y)[0];
    expect(contrast(numbers(back?.colour ?? ""), LEAVES)).toBeGreaterThan(3);
  });

  it("lets the head of the wolf stand clear above its back", () => {
    const of = (joint: number) =>
      corners("wolf")
        .filter((corner) => corner.joint === joint)
        .map(({ at }) => at);
    expect(range(of(JOINT.head), "y")[1]).toBeGreaterThan(range(of(JOINT.body), "y")[1] + 0.1);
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
  it("stands still with every part as it was built", () => {
    for (const kind of KINDS) {
      const { legs, neck, head, ear, tail, lean, height } = limbs(kind, after(kind, "stand", 0.3));
      expect(legs.map(Math.abs)).toEqual([0, 0, 0, 0]);
      expect([neck, head, ear, tail, lean, height].map(Math.abs)).toEqual([0, 0, 0, 0, 0, 0]);
    }
  });

  it("brings the mouth of the fawn to the grass and the nose of the wolf near the ground", () => {
    const low = (kind: AnimalKind) => range(posed(kind, after(kind, "graze"), HEAD), "y")[0];
    expect(low("fawn")).toBeGreaterThan(0.02);
    expect(low("fawn")).toBeLessThan(0.12);
    expect(low("wolf")).toBeGreaterThan(0.1);
    expect(low("wolf")).toBeLessThan(0.25);
  });

  it("looks up with the head and the ears higher than while it stands", () => {
    for (const kind of KINDS) {
      const top = (pose: Pose, joint: number) =>
        range(posed(kind, after(kind, pose), [joint]), "y")[1];
      expect(top("look", JOINT.head)).toBeGreaterThan(top("stand", JOINT.head) + 0.02);
      expect(top("look", JOINT.ear)).toBeGreaterThan(top("stand", JOINT.ear) + 0.02);
      // The tips of the ears come together.
      const tip = (pose: Pose) => {
        const ear = posed(kind, after(kind, pose), [JOINT.ear]);
        const highest = range(ear, "y")[1];
        return Math.abs(ear.find(({ y }) => y === highest)?.x ?? NaN);
      };
      expect(tip("look")).toBeLessThan(tip("stand") - 0.005);
    }
  });

  it("walks with the legs in crosswise pairs, and the feet stay on the ground", () => {
    for (const kind of KINDS) {
      const stride = 4 * PIVOTS[kind].hip * Math.sin(gaitOf(kind, "walk").swing);
      expect(after(kind, "walk", stride / 4).phase).toBeCloseTo(Math.PI / 2, 9);
      expect(after(kind, "walk", stride * 7.25).phase).toBeCloseTo(Math.PI / 2, 9);
      const { legs } = limbs(kind, after(kind, "walk", stride / 4));
      const { swing } = gaitOf(kind, "walk");
      [swing, -swing, -swing, swing].forEach((angle, i) => expect(legs[i]).toBeCloseTo(angle, 9));
      for (let way = 0; way < stride; way += stride / 16) {
        const feet = range(posed(kind, after(kind, "walk", way), LEGS), "y")[0];
        expect(feet).toBeGreaterThan(-0.03);
        expect(feet).toBeLessThan(0.01);
      }
    }
  });

  it("the fawn flees in bounds of 2.2 m, 0.35 m high, front and hind legs in pairs", () => {
    const at = (way: number) => limbs("fawn", after("fawn", "run", way));
    const { swing } = gaitOf("fawn", "run");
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
    expect(range(posed("fawn", after("fawn", "run", 2.2), LEGS), "y")[0]).toBeCloseTo(0, 1);
    // The nose goes up first and down before the landing.
    expect(at(0.55).lean).toBeCloseTo(-0.12, 9);
    expect(at(1.65).lean).toBeCloseTo(0.12, 9);
    expect(at(1.1).tail).toBeGreaterThan(1);
  });

  it("bounds only 0.1 m high with reduced motion, still in pairs", () => {
    const { height, legs } = limbs("fawn", after("fawn", "run", 1.1, 0.1));
    expect(height).toBeCloseTo(0.1, 9);
    expect(legs[0]).toBeCloseTo(legs[1], 9);
  });

  it("goes over from steps to bounds without a jump", () => {
    const at = (lift: number) => limbsOf("fawn", 1, { swing: 0.5, head: 0, lift, stride: 1 }).legs;
    const half = at(0.05);
    const [steps, bounds] = [0, 0.1].map(at);
    half.forEach((angle, i) =>
      expect(angle).toBeCloseTo(((steps?.[i] ?? NaN) + (bounds?.[i] ?? NaN)) / 2, 9),
    );
  });

  it("goes over from any pose to any other without a jump of a leg, however far it has come", () => {
    for (const kind of KINDS)
      for (const from of POSES)
        for (const to of POSES) {
          let phase = 0;
          let last: readonly number[] | undefined;
          let most = 0;
          // 12 m in steps of 1 cm: each gait begins anew several times. A walk turns 0.038 rad in one.
          for (let step = 0; step <= 1200; step++) {
            const gait = mixGaits(gaitOf(kind, from), gaitOf(kind, to), step / 1200);
            phase = nextPhase(phase, gait, 0.01);
            const { legs } = limbsOf(kind, phase, gait);
            const before = last ?? legs;
            most = Math.max(most, ...legs.map((leg, i) => Math.abs(leg - (before[i] ?? NaN))));
            last = legs;
          }
          expect(most, `${kind} ${from} ${to}`).toBeLessThan(0.05);
        }
  });

  it("mixes every number of two gaits by the share", () => {
    const [walk, run] = [gaitOf("fawn", "walk"), gaitOf("fawn", "run")];
    expect(mixGaits(walk, run, 0)).toEqual(walk);
    const { swing, head, lift, stride } = mixGaits(gaitOf("fawn", "graze"), run, 0.25);
    expect(swing).toBeCloseTo(0.25 * 0.75, 9);
    expect(head).toBeCloseTo(-0.75, 9);
    expect(lift).toBeCloseTo(0.25 * 0.35, 9);
    expect(stride).toBeCloseTo(0.75 * walk.stride + 0.25 * 2.2, 9);
  });

  it("the wolf trots off without a bound, whatever the height of a leap", () => {
    const { gait, phase } = after("wolf", "run", 1.9 / 4, 0.35);
    expect([gait.lift, gait.swing]).toEqual([0, 0.6]);
    expect(phase).toBeCloseTo(Math.PI / 2, 9);
    const { legs, height, lean, tail } = limbs("wolf", after("wolf", "run", 1.9 / 4));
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
    ...{ kind: "fawn", x: 0, y: 500, z: 0, heading: 0, ...after("fawn", "stand") },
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
    update([animal({}), animal({ kind: "wolf" })], [EYE]);
    expect([mesh.count, mesh.visible]).toEqual([2, true]);
    update([], [EYE]);
    expect([mesh.count, mesh.visible]).toEqual([0, false]);
  });

  it("puts each animal in its place, turned to its heading, with its own numbers", () => {
    const { mesh, update } = createAnimalMesh(3);
    const run = after("fawn", "run", 1.1);
    const look = after("wolf", "look");
    update(
      [
        animal({ x: 3, z: 4, heading: Math.PI / 2, ...run }),
        animal({ kind: "wolf", x: -5, ...look }),
      ],
      [EYE],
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
    const [flying, looking] = [limbs("fawn", run), limbs("wolf", look)];
    values(mesh, "beastLegs", 0).forEach((one, i) =>
      expect(one).toBeCloseTo(flying.legs[i] ?? NaN, 6),
    );
    [looking.neck, looking.head, looking.ear, looking.tail].forEach((angle, i) =>
      expect(values(mesh, "beastHead", 1)[i]).toBeCloseTo(angle, 6),
    );
  });

  it("tips the whole fawn up at the start of a bound", () => {
    const { mesh, update } = createAnimalMesh(1);
    update([animal({ heading: 1, ...after("fawn", "run", 0.55) })], [EYE]);
    const nose = new Vector3(0, 0, 1).transformDirection(matrixOf(mesh, 0));
    expect(nose.y).toBeCloseTo(Math.sin(0.12), 5);
    expect(Math.atan2(nose.x, nose.z)).toBeCloseTo(1, 5);
  });

  it("uploads only what is drawn", () => {
    const { mesh, update } = createAnimalMesh(26);
    const before = mesh.instanceMatrix.version;
    update([animal({}), animal({})], [EYE]);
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
    update([animal({ z: 20 }), animal({ z: -20 }), animal({ z: -251 })], [EYE], frustum);
    expect(mesh.count).toBe(1);
    expect(new Vector3().setFromMatrixPosition(matrixOf(mesh, 0)).z).toBe(-20);
    update([animal({ x: 1 }), animal({ x: 2 }), animal({ x: 3 })], [EYE]);
    expect(mesh.count).toBe(2);
    expect(new Vector3().setFromMatrixPosition(matrixOf(mesh, 1)).x).toBe(2);
  });

  it("draws what is near one of two players (REQ-104)", () => {
    const { mesh, update } = createAnimalMesh(3);
    update([animal({ x: 0 }), animal({ x: 600 }), animal({ x: 1000 })], [EYE, { x: 1000, z: 0 }]);
    expect([0, 1].map((slot) => matrixOf(mesh, slot).elements[12])).toEqual([0, 1000]);
    expect(mesh.count).toBe(2);
  });

  it("has every pose for both animals", () => {
    for (const kind of KINDS)
      for (const pose of POSES)
        for (const p of posed(kind, after(kind, pose, 0.4))) expect(p.y).toBeGreaterThan(-0.05);
  });
});
