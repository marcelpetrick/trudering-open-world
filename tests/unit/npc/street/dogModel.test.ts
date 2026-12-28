// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-087: the shape, the poses, the leash and the shader of the dogs.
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
import {
  COATS,
  DOG_DISTANCE,
  FRAMES,
  JOINT,
  createDogGeometry,
  createDogMesh,
  leadOf,
  limbsOf,
  patchDogShader,
  posed,
  type Lead,
} from "../../../../src/npc/street/dogModel";
import {
  COLLARS,
  LEASH,
  handOf,
  leashBends,
  type Breed,
  type DogView,
} from "../../../../src/npc/street/dogs";

const BREEDS = [1, 2, 3] as const;
const LEGS: number[] = [JOINT.frontLeft, JOINT.frontRight, JOINT.hindLeft, JOINT.hindRight];
const geometry = createDogGeometry();
type Place = readonly [number, number, number];

interface Corner {
  readonly at: Place;
  readonly joint: number;
  readonly painted: number;
}
const corners = (breed: number): Corner[] => {
  const [place, part] = [geometry.getAttribute("position"), geometry.getAttribute("dogPart")];
  return Array.from({ length: part.count }, (_, i) => i)
    .filter((i) => part.getX(i) === breed)
    .map((i) => ({
      at: [place.getX(i), place.getY(i), place.getZ(i)],
      ...{ joint: part.getY(i), painted: part.getZ(i) },
    }));
};
const highest = (all: readonly Place[], axis: 0 | 1 | 2) => Math.max(...all.map((at) => at[axis]));
const lowest = (all: readonly Place[], axis: 0 | 1 | 2) => Math.min(...all.map((at) => at[axis]));

const dogAt = (change: Partial<DogView> = {}): DogView => ({
  ...{ id: 1, breed: 1, look: 7, x: 0.45, z: -0.35, heading: 0, state: "follow" },
  ...{ phase: 0, swing: 0, sit: 0, sniff: 0, shown: true },
  ...{ holder: { x: 0, z: 0, heading: 0, arm: 0 }, ...change },
});
const flat = () => 0;
/** Where the corners of a dog are in its pose. */
const inPose = (dog: DogView, joints?: number[]) =>
  corners(dog.breed)
    .filter(({ joint }) => !joints || joints.includes(joint))
    .map(({ at, joint }) => posed(dog.breed, joint, at, limbsOf(dog)));

describe("the shape of the dogs (REQ-087)", () => {
  it.each([
    [1, "shepherd", 14 * 12],
    [2, "poodle", 9 * 12 + 9 * 20],
    [3, "chihuahua", 11 * 12 + 20],
    [0, "leash", 24],
  ] as const)("breed %i, the %s, has its triangles", (breed, _, triangles) => {
    expect(corners(breed)).toHaveLength(triangles * 3);
  });

  it.each([
    [1, 0.9, 1.02],
    [2, 0.6, 0.75],
    [3, 0.34, 0.42],
  ] as const)("breed %i stands on y = 0 and is so high", (breed, least, most) => {
    const all = corners(breed);
    const places = all.map(({ at }) => at);
    expect(highest(places, 1)).toBeGreaterThan(least);
    expect(highest(places, 1)).toBeLessThan(most);
    for (const leg of LEGS) {
      const own = all.filter(({ joint }) => joint === leg).map(({ at }) => at);
      expect(Math.abs(lowest(own, 1))).toBeLessThan(0.035);
      // Left is +x, and the front legs are ahead.
      expect(own.every(([x]) => x > 0 === (leg % 2 === 1))).toBe(true);
      expect(own.every(([, , z]) => z > 0 === leg < 3)).toBe(true);
    }
    expect(highest(places, 0)).toBeCloseTo(-lowest(places, 0), 6);
    const head = all.filter(({ joint }) => joint === JOINT.head).map(({ at }) => at);
    expect(highest(head, 2)).toBe(highest(places, 2));
  });

  it("paints the coat, but not the collar, the nose and the saddle", () => {
    for (const breed of BREEDS) {
      const painted = corners(breed).filter((corner) => corner.painted === 1).length;
      expect(painted).toBeGreaterThan(corners(breed).length / 2);
      expect(painted).toBeLessThan(corners(breed).length);
    }
    expect(corners(0).every(({ painted }) => painted === 0)).toBe(true);
  });
});

describe("the poses of the dogs (REQ-087)", () => {
  it("moves the diagonal legs together, and none while it stands", () => {
    expect(limbsOf(dogAt()).legs.map(Math.abs)).toEqual([0, 0, 0, 0]);
    const { legs } = limbsOf(dogAt({ phase: Math.PI / 2, swing: 0.5 }));
    expect(legs).toEqual([0.5, -0.5, -0.5, 0.5]);
  });

  it.each(BREEDS)("breed %i sits on its hind legs with its head level", (breed) => {
    const [standing, sitting] = [dogAt({ breed }), dogAt({ breed, sit: 1 })];
    const back = (dog: DogView) => inPose(dog, [JOINT.body]).filter(([, , z]) => z < -0.02);
    expect(highest(back(sitting), 1)).toBeLessThan(highest(back(standing), 1) + 0.02);
    expect(limbsOf(sitting).lean).toBeLessThan(-0.4);
    // Neither the trunk nor a foot goes into the ground, and no foot is in the air.
    expect(lowest(inPose(sitting, [JOINT.body]), 1)).toBeGreaterThan(-0.02);
    for (const leg of LEGS) expect(Math.abs(lowest(inPose(sitting, [leg]), 1))).toBeLessThan(0.05);
    // The hind feet are under the belly, well behind the front feet.
    const feet = (leg: number) => inPose(sitting, [leg]).filter(([, y]) => y < 0.03);
    const [front, hind] = [feet(JOINT.frontLeft), feet(JOINT.hindLeft)];
    expect(lowest(front, 2) - highest(hind, 2)).toBeGreaterThan(0.1 * FRAMES[breed].hip);
    const { head, lean } = limbsOf(sitting);
    expect(head + lean).toBeCloseTo(0, 6);
  });

  it.each(BREEDS)("breed %i sniffs with its nose at the ground, not in it", (breed) => {
    const nose = lowest(inPose(dogAt({ breed, sniff: 1 }), [JOINT.head]), 1);
    expect(nose).toBeGreaterThan(-0.005);
    expect(nose).toBeLessThan(0.09);
    expect(highest(inPose(dogAt({ breed, sniff: 1 }), [JOINT.head]), 1)).toBeLessThan(
      highest(inPose(dogAt({ breed }), [JOINT.head]), 1) - 0.1,
    );
  });

  it("raises the end of its tail as it goes faster", () => {
    const [slow = NaN, walk = NaN, jog = NaN] = [0, 0.5, 0.8].map((swing) =>
      inPose(dogAt({ swing }), [JOINT.tail]).reduce(
        (sum, [, y], _, all) => sum + y / all.length,
        0,
      ),
    );
    expect(walk).toBeGreaterThan(slow + 0.02);
    expect(jog).toBeGreaterThan(walk + 0.01);
  });
});

/** The steps of the shader: a place on the leash at a share of its way. */
function onLeash({ hand, bends, collar, sag }: Lead, share: number): Vector3 {
  const way = [[hand.x, hand.z], ...bends, [collar.x, collar.z]].map(
    ([x = NaN, z = NaN]) => new Vector3(x, 0, z),
  );
  const lengths = way.slice(1).map((at, i) => at.distanceTo(way[i] as Vector3));
  let left = share * lengths.reduce((sum, length) => sum + length, 0);
  const at = (way[0] as Vector3).clone();
  lengths.forEach((length, i) => {
    at.lerp(way[i + 1] as Vector3, Math.min(1, left / Math.max(length, 1e-6)));
    left = Math.max(0, left - length);
  });
  const y = hand.y + (collar.y - hand.y) * share - 4 * sag * share * (1 - share);
  return at.setY(Math.max(0.03, y));
}
const along = (lead: Lead) => Array.from({ length: 41 }, (_, i) => onLeash(lead, i / 40));
/** From the view of a dog to the world. */
const inWorld = ({ x, z, heading }: DogView, place: Vector3) =>
  place
    .clone()
    .applyAxisAngle(new Vector3(0, 1, 0), heading)
    .add(new Vector3(x, 0, z));

describe("the leash (REQ-087)", () => {
  it.each(BREEDS)("goes from the hand to the collar of breed %i in each step", (breed) => {
    for (let i = 0; i < 8; i++) {
      const phase = (i / 4) * Math.PI;
      const holder = { x: 12, z: -5, heading: 2.1, arm: 0.4 * Math.sin(phase) };
      const dog = dogAt({
        ...{ breed, holder, x: 11.4, z: -4.9, heading: 1.8, phase, swing: 0.5, sniff: i / 7 },
      });
      const limbs = limbsOf(dog);
      const lead = leadOf(dog, limbs, 0);
      const hand = handOf(holder);
      expect(
        inWorld(dog, onLeash(lead, 0)).distanceTo(new Vector3(hand.x, hand.y, hand.z)),
      ).toBeLessThan(1e-6);
      const [, y, z] = posed(breed, JOINT.head, [0, ...COLLARS[breed]], limbs);
      expect(onLeash(lead, 1).distanceTo(new Vector3(0, y, z))).toBeLessThan(1e-6);
    }
  });

  it("hangs through as far as its length allows, and is straight when it is tight", () => {
    const measure = (z: number) => {
      const dog = dogAt({ z });
      const lead = leadOf(dog, limbsOf(dog), 0);
      const places = along(lead);
      const steps = places.slice(1).map((at, i) => at.distanceTo(places[i] ?? at));
      return { sag: lead.sag, length: steps.reduce((sum, step) => sum + step, 0) };
    };
    // Near, the walker holds the rest of it in their hand.
    expect(measure(-0.35).sag).toBeCloseTo(0.12, 9);
    for (const z of [-0.35, -0.8, -1.1, -1.4]) expect(measure(z).length).toBeLessThan(LEASH + 0.01);
    // Nearly tight, all of it is in use.
    expect(measure(-1.65).length).toBeGreaterThan(LEASH - 0.05);
    expect(measure(-1.65).sag).toBeGreaterThan(0);
    expect(measure(-1.65).sag).toBeLessThan(0.12);
    expect(measure(-2).sag).toBe(0);
  });

  it("goes round its walker, on both sides of each corner", () => {
    // The dog is on the right of its walker, and the hand is on the left.
    const holder = { x: 0, z: 0, heading: 0, arm: 0 };
    const dog = dogAt({ holder, x: -0.45, z: -0.6, heading: 0.3 });
    expect(leashBends(holder, { x: -0.45, z: -0.4 }).length).toBeGreaterThan(0);
    for (const at of along(leadOf(dog, limbsOf(dog), 0)).map((place) => inWorld(dog, place))) {
      expect(Math.abs(at.x) < 0.19 && Math.abs(at.z) < 0.23).toBe(false);
    }
  });

  it("starts at a higher hand when the walker stands higher, and stays above the ground", () => {
    const dog = dogAt({ breed: 3 });
    const [level, above] = [0, 0.3].map((rise) => leadOf(dog, limbsOf(dog), rise));
    expect((above?.hand.y ?? 0) - (level?.hand.y ?? 0)).toBeCloseTo(0.3, 9);
    expect(Math.min(...along(level as Lead).map(({ y }) => y))).toBeGreaterThanOrEqual(0.03);
  });
});

describe("the mesh of the dogs (REQ-087)", () => {
  const eye = { x: 0, z: 0 };
  const value = ({ geometry: shape }: InstancedMesh, name: string, slot = 0): number[] => {
    const values = shape.getAttribute(name);
    return Array.from({ length: values.itemSize }, (_, i): number => values.getComponent(slot, i));
  };

  it("is one mesh with one material that WebGL can draw, and is in no scene", () => {
    const { mesh } = createDogMesh(4);
    expect(mesh).toBeInstanceOf(InstancedMesh);
    expect(mesh.material).toBeInstanceOf(MeshStandardMaterial);
    expect(mesh.parent).toBeNull();
    expect([mesh.visible, mesh.count, mesh.frustumCulled, mesh.castShadow]).toEqual([
      ...[false, 0, false, false],
    ]);
    // A matrix takes 4 places of the 16 that WebGL promises.
    expect(Object.keys(mesh.geometry.attributes).length + 4).toBeLessThanOrEqual(16);
    expect(mesh.material.customProgramCacheKey()).toBe("dogs");
  });

  it("writes the place, the pose, the coat and the leash of each dog", () => {
    const dogs = createDogMesh(4);
    const walking = dogAt({ breed: 2, x: 3, z: 4, heading: 1, phase: 1, swing: 0.5, sniff: 0.5 });
    dogs.update([walking, dogAt({ state: "loose" })], (x) => x / 10, eye);
    const { mesh } = dogs;
    expect([mesh.count, mesh.visible]).toEqual([2, true]);
    const matrix = new Matrix4();
    mesh.getMatrixAt(0, matrix);
    const at = new Vector3().setFromMatrixPosition(matrix);
    expect(at.toArray()).toEqual([3, expect.closeTo(0.3, 6), 4]);
    // It looks along its heading.
    const ahead = new Vector3(0, 0, 1).transformDirection(matrix);
    expect([ahead.x, ahead.z]).toEqual([
      expect.closeTo(Math.sin(1), 6),
      expect.closeTo(Math.cos(1), 6),
    ]);
    const limbs = limbsOf(walking);
    const near = (values: readonly number[]) =>
      values.map((one): unknown => expect.closeTo(one, 5));
    expect(value(mesh, "dogLegs")).toEqual(near(limbs.legs));
    expect(value(mesh, "dogBody")).toEqual(near([limbs.head, limbs.tail, limbs.lean, 2]));
    // The walker stands at x = 0, so 0.3 m lower.
    const { hand, bends, collar, sag } = leadOf(walking, limbs, -0.3);
    expect(value(mesh, "dogHand")).toEqual(near([hand.x, hand.y, hand.z, sag]));
    expect(value(mesh, "dogBends")).toEqual(near(bends.flat()));
    expect(value(mesh, "dogCollar")).toEqual(near([collar.x, collar.y, collar.z]));
    // Without a leash.
    expect(value(mesh, "dogHand", 1)[3]).toBe(-1);
  });

  it("gives poodles each of their coats, and a dog always the same", () => {
    const coat = (look: number, breed: Breed = 2) => {
      const dogs = createDogMesh(1);
      dogs.update([dogAt({ breed, look })], flat, eye);
      return value(dogs.mesh, "dogCoat").join(" ");
    };
    const looks = Array.from({ length: 40 }, (_, look) => look);
    expect(new Set(looks.map((look) => coat(look))).size).toBe(COATS[2].length);
    expect(coat(5)).toBe(coat(5));
    expect(new Set(looks.map((look) => coat(look, 1))).size).toBe(1);
  });

  it("draws only the dogs that are there, near and in view, and not more than it has room for", () => {
    const dogs = createDogMesh(2);
    const count = (...all: DogView[]) => {
      dogs.update(all, flat, eye);
      return dogs.mesh.count;
    };
    expect(count(dogAt({ shown: false }), dogAt())).toBe(1);
    expect(count(dogAt({ x: DOG_DISTANCE + 5 }))).toBe(0);
    expect(dogs.mesh.visible).toBe(false);
    expect(count(dogAt(), dogAt(), dogAt())).toBe(2);
    dogs.update([dogAt({ x: 90 })], flat, eye, undefined, 80);
    expect(dogs.mesh.count).toBe(0);
    const camera = new PerspectiveCamera(50, 1, 0.1, 500);
    camera.lookAt(0, 0, -10);
    camera.updateMatrixWorld();
    const view = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    dogs.update([dogAt({ z: 30 }), dogAt({ z: -30 })], flat, eye, view);
    expect(dogs.mesh.count).toBe(1);
  });

  it("does not draw the dog of somebody who is hidden before the camera of a scene (REQ-061)", () => {
    const dogs = createDogMesh(2);
    const near = dogAt({ x: 1.6 });
    const { holder } = near;
    const before = { x: holder.x + 1.4, z: holder.z };
    dogs.update([near], flat, before, undefined, 80, 1.5);
    expect(dogs.mesh.count).toBe(0);
    dogs.update([near], flat, before, undefined, 80, 1.3);
    expect(dogs.mesh.count).toBe(1);
    dogs.update([near], flat, before, undefined, 80);
    expect(dogs.mesh.count).toBe(1);
  });

  it("asks for the ground only under dogs that are near enough (REQ-073)", () => {
    const dogs = createDogMesh(3);
    const asked: number[] = [];
    const ground = (x: number) => {
      asked.push(x);
      return 0;
    };
    const far = dogAt({ x: DOG_DISTANCE + 5 });
    dogs.update([far, dogAt({ x: 9, shown: false }), dogAt({ x: 1 })], ground, eye);
    // The dog, and its walker at x = 0.
    expect(asked).toEqual([1, 0]);
    // A far dog still takes one of the places, as it may come near.
    dogs.update([far, far, far, dogAt()], ground, eye);
    expect(dogs.mesh.count).toBe(0);
  });

  it("puts its steps into the standard shader of three.js", () => {
    const shader = { vertexShader: ShaderLib.standard.vertexShader };
    patchDogShader(shader);
    const { mesh } = createDogMesh(1);
    for (const name of Object.keys(mesh.geometry.attributes).filter((one) => one.startsWith("dog")))
      expect(shader.vertexShader).toMatch(new RegExp(`attribute vec[34] ${name};`));
    for (const chunk of ["beginnormal_vertex", "begin_vertex"])
      expect(shader.vertexShader).not.toContain(`#include <${chunk}>`);
    expect(shader.vertexShader).toContain("dogPose(dogPlace, objectNormal);");
    expect(shader.vertexShader).toContain("vec3 transformed = dogPlace;");
    expect(shader.vertexShader).toContain("mix(vec3(1.0), dogCoat, dogPart.z)");
    // The hips and the necks of all breeds are in it.
    for (const breed of BREEDS) {
      const [y, z] = FRAMES[breed].neck;
      expect(shader.vertexShader).toContain(`vec2(${y.toFixed(4)}, ${z.toFixed(4)})`);
    }
  });

  it("frees its shape and its material, and leaves the scene", () => {
    const dogs = createDogMesh(1);
    const freed: string[] = [];
    dogs.mesh.geometry.addEventListener("dispose", () => freed.push("shape"));
    dogs.mesh.material.addEventListener("dispose", () => freed.push("material"));
    dogs.mesh.addEventListener("dispose", () => freed.push("mesh"));
    dogs.dispose();
    expect(freed.sort()).toEqual(["material", "mesh", "shape"]);
  });
});
