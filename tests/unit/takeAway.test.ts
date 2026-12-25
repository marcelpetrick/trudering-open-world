// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: a part that starts again frees what its old group had on the graphics card.
import {
  BoxGeometry,
  type BufferGeometry,
  Group,
  InstancedMesh,
  type Material,
  Mesh,
  MeshBasicMaterial,
  Points,
  ShaderMaterial,
  Texture,
} from "three";
import { describe, expect, it } from "vitest";
import { CROWS } from "../../src/crows/open";
import { createCrowMeshes } from "../../src/crows/mesh";
import { createNpcLayer } from "../../src/npc";
import { takeAway } from "../../src/takeAway";
import { town } from "./npc/fixtures";
import { fakeCanvas } from "./street/fakeCanvas";

interface Freed {
  addEventListener(type: "dispose", listener: () => void): void;
}
/** Adds the name to the list when the thing is freed. */
const watch = (list: string[], name: string, thing: Freed) =>
  thing.addEventListener("dispose", () => list.push(name));

describe("REQ-080 takeAway", () => {
  it("frees the shapes, the materials and the pictures of a group, and nothing outside it", () => {
    const freed: string[] = [];
    const parent = new Group();
    const group = new Group();
    const map = new Texture();
    const atlas = new Texture();
    const mesh = new Mesh(new BoxGeometry(), [
      new MeshBasicMaterial({ map }),
      new MeshBasicMaterial(),
    ]);
    const depth = new MeshBasicMaterial();
    mesh.customDepthMaterial = depth;
    const points = new Points(
      new BoxGeometry(),
      new ShaderMaterial({ uniforms: { map: { value: atlas }, rows: { value: 3 } } }),
    );
    const many = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2);
    group.add(mesh, new Group().add(points), many);
    const other = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    parent.add(group, other);
    const things: [string, Freed][] = [
      ["mesh", mesh.geometry],
      ["first", mesh.material[0] as Material],
      ["second", mesh.material[1] as Material],
      ["depth", depth],
      ["map", map],
      ["points", points.geometry],
      ["shader", points.material],
      ["atlas", atlas],
      ["many", many.geometry],
      ["many material", many.material],
      ["instances", many],
    ];
    for (const [name, thing] of things) watch(freed, name, thing);
    watch(freed, "other", other.geometry);
    watch(freed, "other", other.material);
    takeAway(group);
    expect(parent.children).toEqual([other]);
    expect(freed.sort()).toEqual(things.map(([name]) => name).sort());
  });

  it.each([
    [
      "the people and the traffic",
      () =>
        createNpcLayer(town(), {
          seed: 1,
          heightAt: () => 0,
          insideFootprint: () => false,
          canvas: fakeCanvas(),
        }).object3d,
      1,
    ],
    ["the crows", () => createCrowMeshes(CROWS).group, 0],
  ] as const)("frees all of %s, and the next ones share nothing with them", (_, make, count) => {
    const [old, next] = [make(), make()];
    const freed: string[] = [];
    let shapes = 0;
    let pictures = 0;
    old.traverse((one) => {
      if (!("geometry" in one)) return;
      shapes++;
      watch(freed, "old", one.geometry as BufferGeometry);
    });
    next.traverse((one) => {
      if (!("geometry" in one)) return;
      const { geometry, material } = one as Mesh<BufferGeometry, Material>;
      watch(freed, "next", geometry);
      watch(freed, "next", material);
      const uniforms = material instanceof ShaderMaterial ? material.uniforms : {};
      const values = Object.values(uniforms).map(({ value }): unknown => value);
      for (const value of [...(Object.values(material) as unknown[]), ...values])
        if (value instanceof Texture) {
          pictures++;
          watch(freed, "next", value);
        }
    });
    takeAway(old);
    expect(shapes).toBeGreaterThan(1);
    expect(pictures).toBe(count);
    expect(freed).toEqual(Array.from({ length: shapes }, () => "old"));
  });
});
