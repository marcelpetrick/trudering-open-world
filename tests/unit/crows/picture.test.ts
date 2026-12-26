// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-070: the shape of the crows and the peanuts, and what goes to the graphics card.
import {
  type BufferGeometry,
  DoubleSide,
  Euler,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  ShaderLib,
  Vector2,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { newCrow, type Crow } from "../../../src/crows/crow";
import { createCrowMeshes, CROW_SCALE } from "../../../src/crows/mesh";
import { createCrowGeometry, createPeanutGeometry, PART } from "../../../src/crows/model";
import { MOST_PEANUTS, type Peanut } from "../../../src/crows/peanuts";
import { createCrowMaterial, patchCrowShader } from "../../../src/crows/shader";
import { createRng } from "../../../src/npc/rng";

const point = (geometry: BufferGeometry, name: string, index: number) =>
  new Vector3().fromBufferAttribute(geometry.getAttribute(name), index);
/** The indices of the vertices of some parts. */
function verticesOf(geometry: BufferGeometry, ...parts: number[]) {
  const part = geometry.getAttribute("part");
  return Array.from({ length: part.count }, (_, i) => i).filter((i) =>
    parts.includes(part.getX(i)),
  );
}
function size(geometry: BufferGeometry, name: string, indices: number[]) {
  const all = indices.map((index) => point(geometry, name, index));
  const range = (axis: "x" | "y" | "z") => {
    const values = all.map((one) => one[axis]);
    return [Math.min(...values), Math.max(...values)] as const;
  };
  return { x: range("x"), y: range("y"), z: range("z") };
}

describe("the shape of a crow (REQ-070)", () => {
  const geometry = createCrowGeometry();
  const { body, head, leftWing, rightWing, leftLeg, rightLeg, shade } = PART;

  it("has the size of a big crow: about 0.6 m long, with open wings of about 1.2 m", () => {
    const { z } = size(geometry, "position", verticesOf(geometry, body, head));
    expect((z[1] - z[0]) * CROW_SCALE).toBeGreaterThan(0.5);
    expect((z[1] - z[0]) * CROW_SCALE).toBeLessThan(0.7);
    const { x } = size(geometry, "position", verticesOf(geometry, leftWing, rightWing));
    expect((x[1] - x[0]) * CROW_SCALE).toBeGreaterThan(1);
    expect((x[1] - x[0]) * CROW_SCALE).toBeLessThan(1.35);
    expect(x[0]).toBeCloseTo(-x[1], 6);
  });

  it("folds its wings along the body, above the legs", () => {
    const { x, y } = size(geometry, "folded", verticesOf(geometry, leftWing, rightWing));
    expect(x[1] - x[0]).toBeLessThan(0.25);
    expect(y[0]).toBeGreaterThan(0.12);
  });

  it("stands on the ground on two legs", () => {
    const { x, y } = size(geometry, "position", verticesOf(geometry, leftLeg, rightLeg));
    expect(y[0]).toBeGreaterThanOrEqual(0);
    expect(y[0]).toBeLessThan(0.01);
    expect(x[0]).toBeCloseTo(-x[1], 6);
  });

  it("is black, with normals of length 1 and few triangles", () => {
    const colour = geometry.getAttribute("color");
    for (let i = 0; i < colour.count; i++) {
      expect(Math.max(colour.getX(i), colour.getY(i), colour.getZ(i))).toBeLessThan(0.1);
      expect(point(geometry, "normal", i).length()).toBeCloseTo(1, 5);
      expect(point(geometry, "foldedNormal", i).length()).toBeCloseTo(1, 1);
    }
    const triangles = (geometry.getIndex()?.count ?? 0) / 3;
    // 26 crows stay below 25,000 triangles.
    expect(triangles).toBeLessThan(950);
    expect(verticesOf(geometry, shade).length).toBe(15);
  });

  it("turns the outside of every face to the light, with open and with folded wings", () => {
    const index = geometry.getIndex();
    const part = geometry.getAttribute("part");
    const wrong = (places: string, normals: string, wings: boolean) => {
      let faces = 0;
      for (let i = 0; i < (index?.count ?? 0); i += 3) {
        const corners = [0, 1, 2].map((k) => index?.getX(i + k) ?? 0) as [number, number, number];
        const id = part.getX(corners[0]);
        if (wings !== (id === leftWing || id === rightWing)) continue;
        const [a, b, c] = corners.map((corner) => point(geometry, places, corner)) as [
          Vector3,
          Vector3,
          Vector3,
        ];
        const face = b.sub(a).cross(c.sub(a));
        const normal = corners
          .map((corner) => point(geometry, normals, corner))
          .reduce((sum, one) => sum.add(one), new Vector3());
        if (face.dot(normal) < -1e-9) faces++;
      }
      return faces;
    };
    expect(wrong("position", "normal", false)).toBe(0);
    expect(wrong("position", "normal", true)).toBe(0);
    expect(wrong("folded", "foldedNormal", true)).toBe(0);
  });

  it("shows the outside of its body", () => {
    const index = geometry.getIndex();
    const [a, b, c] = [0, 1, 2].map((i) => point(geometry, "position", index?.getX(300 + i) ?? 0));
    const face = (b as Vector3).sub(a as Vector3).cross((c as Vector3).sub(a as Vector3));
    expect(face.dot(point(geometry, "normal", index?.getX(300) ?? 0))).toBeGreaterThan(0);
  });
});

it("a peanut is about 6 cm long with a waist", () => {
  const geometry = createPeanutGeometry();
  const all = verticesOf(geometry, 0);
  const { z, x } = size(geometry, "position", all);
  expect(z[1] - z[0]).toBeCloseTo(0.064, 3);
  const wide = (at: number) =>
    Math.max(
      ...all
        .map((i) => point(geometry, "position", i))
        .filter((one) => Math.abs(one.z - at * 0.032) < 0.0001)
        .map((one) => one.x),
    );
  expect(wide(0)).toBeLessThan(wide(-0.45));
  expect(wide(0)).toBeLessThan(wide(0.4));
  expect(x[1]).toBeLessThan(0.02);
});

describe("the shader of the crows", () => {
  it("puts the pose and the sheen at the right places of the standard shader", () => {
    const { vertexShader, fragmentShader } = ShaderLib.standard;
    const shader = { vertexShader, fragmentShader };
    patchCrowShader(shader);
    expect(shader.vertexShader).toContain("crowPose(crowPlace, objectNormal);");
    expect(shader.vertexShader).toContain("vec3 transformed = crowPlace;");
    expect(shader.vertexShader).not.toContain("#include <beginnormal_vertex>");
    expect(shader.vertexShader).not.toContain("#include <begin_vertex>");
    expect(shader.fragmentShader).toContain("#include <opaque_fragment>");
    expect(shader.vertexShader.split("varying float vShade;")).toHaveLength(2);
  });

  it("belongs to one material with a program of its own", () => {
    const material = createCrowMaterial();
    expect(material.customProgramCacheKey()).toBe("crows");
    expect(material.vertexColors).toBe(true);
  });

  it("draws a soft shade without dots, in one pass and over the ground", () => {
    const material = createCrowMaterial();
    const { vertexShader, fragmentShader } = ShaderLib.standard;
    const shader = { vertexShader, fragmentShader };
    patchCrowShader(shader);
    // See-through by the shade, and nothing that depends on the place of the pixel.
    expect(shader.fragmentShader).toContain("diffuseColor.a = vShade * 0.62;");
    expect(shader.fragmentShader).not.toContain("gl_FragCoord.xy");
    expect(material.transparent).toBe(true);
    // Two sides in two passes would be a second draw call.
    expect([material.side, material.forceSinglePass]).toEqual([DoubleSide, true]);
    expect(material.depthWrite).toBe(true);
  });

  it("lays the shade level under a bird that leans, in the direction of the bird", () => {
    const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: "" };
    patchCrowShader(shader);
    const line = /p = vec3\((.*), 0\.02 - aStep\.x, (.*)\);\n\s*p = (.*);/.exec(
      shader.vertexShader,
    );
    // The bird turns this once more, so only its size is left of the turn.
    expect(line?.[3]).toBe("transpose(mat3(instanceMatrix)) * p / size");
    const column = /size = length\(instanceMatrix\[(\d)\]\.xyz\)/.exec(shader.vertexShader)?.[1];
    const heads = /ahead = normalize\(instanceMatrix\[(\d)\]\.([xyz])([xyz])\)/.exec(
      shader.vertexShader,
    );
    /** A column of the matrix, as the shader reads it. */
    const read = (matrix: Matrix4, index = "9") =>
      new Vector3().setFromMatrixColumn(matrix, Number(index));
    /** Works out a sum such as "ahead.y * p.x + ahead.x * p.z" of the shader. */
    const sum = (text = "", ahead: Vector2, p: Vector3) =>
      [...text.matchAll(/([+-]?) ?ahead\.([xy]) \* p\.([xz])/g)].reduce(
        (all, [, sign, a, b]) =>
          all + (sign === "-" ? -1 : 1) * ahead[a as "x" | "y"] * p[b as "x" | "z"],
        0,
      );
    const p = new Vector3(0.3, 0, 0.7);
    for (const heading of [0, 1, 2.5, -2]) {
      const lean = new Matrix4()
        .makeRotationFromEuler(new Euler(-0.6, heading, 0.4, "YXZ"))
        .scale(new Vector3(1.7, 1.7, 1.7));
      expect(read(lean, column).length()).toBeCloseTo(1.7, 12);
      const along = read(lean, heads?.[1]);
      const ahead = new Vector2(
        along[heads?.[2] as "x" | "y" | "z"],
        along[heads?.[3] as "x" | "y" | "z"],
      ).normalize();
      const level = p.clone().applyAxisAngle(new Vector3(0, 1, 0), heading);
      expect(sum(line?.[1], ahead, p)).toBeCloseTo(level.x, 12);
      expect(sum(line?.[2], ahead, p)).toBeCloseTo(level.z, 12);
    }
  });
});

describe("the picture of the flock", () => {
  const crow = (part: Partial<Crow>): Crow => ({
    ...newCrow(0, { x: 1, y: 100, z: 2 }, createRng(1)),
    ...{ heading: 0, flap: 0 },
    ...part,
  });
  const nut = (id: number): Peanut => ({
    ...{ id, x: id, y: 100, z: 0, vx: 0, vy: 0, vz: 0 },
    ...{ yaw: 0, tumble: 0, lies: true, age: 0 },
  });
  const show = (crows: Crow[], nuts: Peanut[] = [], lead = 0) => {
    const meshes = createCrowMeshes(crows.length);
    meshes.update(crows, nuts, () => 100, lead);
    const [birds, shells] = meshes.group.children.filter(
      (one): one is InstancedMesh => one instanceof InstancedMesh,
    );
    if (!birds || !shells) throw new Error("a mesh is missing");
    const at = (mesh: InstancedMesh, index: number) => {
      const matrix = new Matrix4();
      mesh.getMatrixAt(index, matrix);
      return new Vector3().setFromMatrixPosition(matrix);
    };
    const values = (name: string, index: number) => {
      const attribute = birds.geometry.getAttribute(name);
      return Array.from({ length: attribute.itemSize }, (_, i) => attribute.getComponent(index, i));
    };
    return { meshes, birds, shells, at, values };
  };

  it("is two draw calls at most, without a shadow map, and one while no peanut is there", () => {
    const { birds, shells, meshes } = show([crow({}), crow({})]);
    expect(meshes.group.children).toHaveLength(2);
    expect([birds.count, shells.visible]).toEqual([2, false]);
    for (const mesh of [birds, shells]) {
      expect(mesh).toBeInstanceOf(InstancedMesh);
      expect(mesh.material).toBeInstanceOf(MeshStandardMaterial);
      expect([mesh.castShadow, mesh.frustumCulled]).toEqual([false, false]);
    }
    // Before all other see-through things, so that glass and smoke lie over the birds.
    expect(birds.renderOrder).toBe(-1);
  });

  it("puts each crow where it is, between two steps too, and lifts it in a hop", () => {
    const { at, birds } = show([crow({}), crow({ vx: 6, vy: 1, hopHeight: 0.05 })], [], 0.01);
    expect(at(birds, 0).toArray()).toEqual([1, 100, 2]);
    expect(at(birds, 1).x).toBeCloseTo(1.06, 5);
    expect(at(birds, 1).y).toBeCloseTo(100.06, 4);
  });

  it("beats the open wings, turns the head and swings the legs of a walking crow", () => {
    const flying = crow({ mode: "air", spread: 1, beat: 1, flap: Math.PI / 2, tuck: 1, y: 105 });
    const walking = crow({ act: "walk", stride: Math.PI / 2, headYaw: 0.5, headPitch: 0.2 });
    const { values } = show([flying, walking, crow({ act: "stand", hopHeight: 0.085 })]);
    const [spread, wing, tip, tuck] = values("aWing", 0) as [number, number, number, number];
    expect([spread, tuck]).toEqual([1, 1]);
    expect(wing).toBeCloseTo(0.88, 5);
    // The tip lags behind.
    expect(tip).toBeLessThan(0.75 * 0.7);
    expect(tip).toBeGreaterThan(0);
    // The shade lies on the ground 5 m below it.
    expect(values("aStep", 0)[0]).toBeCloseTo(5 / CROW_SCALE, 5);
    expect(values("aStep", 0)[1]).toBe(0);
    expect(values("aBody", 1).slice(1, 3)).toEqual([0.5, expect.closeTo(0.2, 5)]);
    expect(values("aStep", 1)).toEqual([0, 0.5]);
    expect(values("aStep", 2)).toEqual([expect.closeTo(0.1, 5), 0]);
  });

  it("shows every peanut that lies or flies", () => {
    const { shells, at } = show([crow({})], [nut(3), nut(4)]);
    expect([shells.visible, shells.count]).toEqual([true, 2]);
    expect(at(shells, 1).toArray()).toEqual([4, 100, 0]);
    expect(shells.instanceMatrix.count).toBe(MOST_PEANUTS);
  });
});
