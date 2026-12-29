// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the shadows of cars, people, fences and hedges in the light of the sun, on high.
import {
  BoxGeometry,
  Matrix4,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Layers,
  MeshDepthMaterial,
  type Mesh,
} from "three";
import { describe, expect, it } from "vitest";
import { CAR_SHAPES } from "../../../src/cars/carShapes";
import { EXTRAS } from "../../../src/look/extras";
import { createSunCasters } from "../../../src/look/sunCasters";
import { MOVER_SHADOW_LAYER, NEAR_SHADOW_LAYER } from "../../../src/shadows";
import type { BarrierPiece } from "../../../src/street/barriers";

const onLayer = (layer: number) => {
  const layers = new Layers();
  layers.set(layer);
  return layers;
};
/** A mesh of cars as src/cars/carFleet.ts has it. */
function carsOf(count: number, most = 4) {
  const geometry = new BoxGeometry();
  geometry.setAttribute("instanceVariant", new InstancedBufferAttribute(new Float32Array(most), 1));
  const mesh = new InstancedMesh(geometry, undefined, most);
  mesh.count = count;
  return mesh;
}
function peopleOf(count: number) {
  const geometry = new BoxGeometry();
  geometry.setAttribute("instanceWalk", new InstancedBufferAttribute(new Float32Array(16), 4));
  const mesh = new InstancedMesh(geometry, undefined, 4);
  mesh.name = "NPC people";
  mesh.count = count;
  mesh.customDepthMaterial = new MeshDepthMaterial();
  return mesh;
}
const FENCE: BarrierPiece = {
  ...{ kind: "fence", a: [0, 0], b: [10, 0], length: 10, height: 1.2, seed: 0.5, line: 0 },
  ...{ halfWidth: 0.025, look: "pickets" },
};
const piece = (change: Partial<BarrierPiece>): BarrierPiece => ({ ...FENCE, ...change });
const make = (barriers: readonly BarrierPiece[] = [], on: Partial<typeof EXTRAS> = {}) =>
  createSunCasters(barriers, (x) => x / 10, { ...EXTRAS, ...on });
const shown = (group: Group) =>
  group.children.filter((child): child is InstancedMesh => child.visible);

describe("REQ-079 what moves casts a shadow", () => {
  it("draws the cars of a mesh with its own places, only into the map of what moves", () => {
    const { group, begin, cast } = make();
    const cars = carsOf(3);
    begin(0, 0);
    cast(cars);
    const [shadow] = shown(group) as [InstancedMesh];
    expect(shadow.count).toBe(3);
    // The same buffers: nothing is copied or uploaded twice.
    expect(shadow.instanceMatrix).toBe(cars.instanceMatrix);
    expect(shadow.geometry.getAttribute("instanceVariant")).toBe(
      cars.geometry.getAttribute("instanceVariant"),
    );
    expect(shadow.layers.mask).toBe(onLayer(MOVER_SHADOW_LAYER).mask);
    expect([shadow.castShadow, shadow.frustumCulled]).toEqual([true, false]);
  });

  it("follows the number of cars, makes one shadow for each mesh and hides one that is gone", () => {
    const { group, begin, cast } = make();
    const [near, far] = [carsOf(1), carsOf(2)];
    begin(0, 0);
    cast(near);
    cast(far);
    near.count = 4;
    begin(0, 0);
    cast(near);
    expect(shown(group).map(({ count }) => count)).toEqual([4]);
    // Nobody in the mesh: no draw call.
    near.count = 0;
    begin(0, 0);
    cast(near);
    expect(shown(group)).toEqual([]);
  });

  it("draws the people with their own form and depth shader, so their legs move in it", () => {
    const { group, begin, cast } = make();
    const people = peopleOf(2);
    begin(0, 0);
    cast(people);
    const [shadow] = shown(group) as [InstancedMesh];
    expect(shadow.geometry.getAttribute("position")).toBe(people.geometry.getAttribute("position"));
    expect(shadow.geometry.getIndex()).toBe(people.geometry.getIndex());
    expect(shadow.customDepthMaterial).toBe(people.customDepthMaterial);
    expect(shadow.layers.mask).toBe(onLayer(MOVER_SHADOW_LAYER).mask);
  });

  it("draws only the people within 60 m, each with their own step, and uploads no more", () => {
    const { group, begin, cast } = make();
    const people = peopleOf(3);
    const steps = people.geometry.getAttribute("instanceWalk");
    [100, 59, 61].forEach((x, i) => {
      people.setMatrixAt(i, new Matrix4().makeTranslation(x, 1, 0));
      steps.setX(i, 10 + i);
    });
    begin(0, 0);
    cast(people);
    const [shadow] = shown(group) as [InstancedMesh];
    const [places, walks] = [shadow.instanceMatrix, shadow.geometry.getAttribute("instanceWalk")];
    expect(shadow.count).toBe(1);
    expect([...places.array.slice(12, 15)]).toEqual([59, 1, 0]);
    expect(walks.getX(0)).toBe(11);
    expect(places.updateRanges).toEqual([{ start: 0, count: 16 }]);
    // The people themselves stay as they are.
    expect(people.instanceMatrix.array[12]).toBe(100);
    begin(-100, 0);
    cast(people);
    expect(shown(group)).toEqual([]);
    begin(200, 0);
    cast(people);
    expect(shown(group)).toEqual([]);
    begin(160, 0);
    cast(people);
    expect(shadow.count).toBe(1);
    expect(walks.getX(0)).toBe(10);
  });

  it("is once in the shadow map with nobody in it, so its shader is there before it is needed", () => {
    const { group, begin, cast } = make();
    for (const empty of [peopleOf(0), carsOf(0)]) {
      begin(0, 0);
      cast(empty);
      expect(shown(group).map(({ count }) => count)).toEqual([0]);
      begin(0, 0);
      cast(empty);
      expect(shown(group)).toEqual([]);
    }
  });

  it("casts nothing for other things, or when it is switched off", () => {
    const other = make();
    other.begin(0, 0);
    other.cast(new InstancedMesh(new BoxGeometry(), undefined, 1));
    const noSteps = peopleOf(1);
    noSteps.geometry.deleteAttribute("instanceWalk");
    other.cast(noSteps);
    const off = make([], { crowdShadows: false });
    off.begin(0, 0);
    off.cast(carsOf(1));
    const hidden = make();
    const cars = carsOf(1);
    cars.visible = false;
    hidden.begin(0, 0);
    hidden.cast(cars);
    for (const { group } of [other, off, hidden]) expect(shown(group)).toEqual([]);
  });

  it("has a closed form that knows the size of each type of car", () => {
    const { group, begin, cast } = make();
    begin(0, 0);
    cast(carsOf(1));
    const [{ geometry, material }] = shown(group) as [InstancedMesh];
    const index = geometry.getIndex();
    if (!index) throw new Error("no index");
    expect(index.count / 3).toBeLessThanOrEqual(44);
    // Each edge is run once in both directions: the form has no hole and one outside.
    const edges = new Map<string, number>();
    for (let at = 0; at < index.count; at += 3) {
      const corners = [0, 1, 2].map((k) => index.getX(at + k));
      corners.forEach((from, k) => {
        const to = corners[(k + 1) % 3] as number;
        edges.set(`${from}>${to}`, (edges.get(`${from}>${to}`) ?? 0) + 1);
      });
    }
    for (const [edge, times] of edges) {
      expect(times).toBe(1);
      expect(edges.has(edge.split(">").reverse().join(">")), edge).toBe(true);
    }
    // The bonnet falls to the nose as the real one does, or it would put its own nose in the shade.
    // The cabin begins below it, so no light comes through between the two.
    const { vertexShader } = material as unknown as { vertexShader: string };
    expect(vertexShader).toContain("place.y = hull.z * ( 0.89 - 0.11 * position.z )");
    expect(vertexShader).toContain("place.y = hull.z * 0.75");
    const { uniforms } = material as unknown as {
      uniforms: Record<string, { value: { toArray(): number[] }[] }>;
    };
    expect(uniforms.carHull?.value).toHaveLength(CAR_SHAPES.length);
    const [van] = [CAR_SHAPES[3]];
    expect(uniforms.carHull?.value[3]?.toArray()).toEqual([
      ...[1.9 / 2 - 0.03, 4.9 / 2 - 0.03, van?.belt, (van?.height ?? 0) - 0.03],
    ]);
    expect(uniforms.carCabin?.value[3]?.toArray()).toEqual([-2.4, 1.3, -2.4, 0.85]);
  });
});

describe("REQ-079 fences and hedges cast a shadow", () => {
  /** The stretches in the slots: ends, ground at both, height, kind and start along the piece. */
  const slots = ({ group }: ReturnType<typeof make>) => {
    const mesh = group.children.find(({ name }) => name === "barrier shadows") as Mesh;
    const { geometry } = mesh;
    const count = (geometry as unknown as { instanceCount: number }).instanceCount;
    const read = (name: string, slot: number) => {
      const made = geometry.getAttribute(name);
      return Array.from(
        { length: made.itemSize },
        (_, at) => Math.round(made.getComponent(slot, at) * 1000) / 1000,
      );
    };
    return Array.from({ length: count }, (_, slot) => ({
      ends: read("ends", slot),
      form: read("form", slot),
      from: read("from", slot)[0],
    }));
  };

  it("stand on the ground, each with the number of its kind, only in the near map", () => {
    const casters = make([
      piece({ kind: "hedge", look: undefined, height: 1.8 }),
      piece({ look: "boards" }),
      FENCE,
      piece({ look: "bars" }),
      piece({ look: "mesh" }),
    ]);
    casters.begin(0, 0);
    expect(slots(casters).map(({ form }) => form)).toEqual([
      [0, 1, 1.8, 0],
      [0, 1, 1.2, 1],
      [0, 1, 1.2, 2],
      [0, 1, 1.2, 2],
      [0, 1, 1.2, 3],
    ]);
    expect(slots(casters)[0]).toMatchObject({ ends: [0, 0, 10, 0], from: 0 });
    const [mesh] = shown(casters.group) as [InstancedMesh];
    expect(mesh.layers.mask).toBe(onLayer(NEAR_SHADOW_LAYER).mask);
    expect(mesh.castShadow).toBe(true);
  });

  it("are those near the camera, by their nearest point, and chosen again after 8 m", () => {
    const long = piece({ a: [0, 0], b: [240, 0], length: 240 });
    const casters = make([long, piece({ a: [0, 100], b: [10, 100] })]);
    casters.begin(200, 0);
    expect(slots(casters)).toHaveLength(1);
    casters.begin(200, 7);
    casters.begin(200, 90);
    // 90 m from the long one, 190 m from the short one.
    expect(slots(casters)).toHaveLength(0);
    casters.begin(5, 84);
    expect(slots(casters)).toHaveLength(2);
    // Within 8 m of the last choice nothing changes.
    casters.begin(5, 91);
    expect(slots(casters)).toHaveLength(2);
  });

  it("open where a car broke through", () => {
    const casters = make([FENCE, piece({ a: [0, 3], b: [10, 3] })]);
    casters.begin(0, 0);
    casters.open(0, [
      [0, 2],
      [5, 10],
    ]);
    casters.begin(0, 0);
    expect(slots(casters).slice(0, 2)).toEqual([
      { ends: [0, 0, 2, 0], form: [0, 0.2, 1.2, 2], from: 0 },
      { ends: [5, 0, 10, 0], form: [0.5, 1, 1.2, 2], from: 5 },
    ]);
    casters.open(1, []);
    casters.begin(0, 0);
    expect(slots(casters)).toHaveLength(2);
  });

  it("cast nothing when it is switched off, or without a piece", () => {
    for (const casters of [make([FENCE], { barrierShadows: false }), make()]) {
      casters.begin(0, 0);
      casters.open(0, []);
      expect(shown(casters.group)).toEqual([]);
    }
  });

  it("leave out a piece without a length, as two equal points in the data make it", () => {
    const casters = make([piece({ b: [0, 0], length: 0 }), FENCE]);
    casters.begin(0, 0);
    expect(slots(casters)).toEqual([{ ends: [0, 0, 10, 0], form: [0, 1, 1.2, 2], from: 0 }]);
  });

  it("drop what does not fit into the slots", () => {
    const many = Array.from({ length: 700 }, () => FENCE);
    const casters = make(many);
    casters.begin(0, 0);
    expect(slots(casters)).toHaveLength(600);
  });
});
