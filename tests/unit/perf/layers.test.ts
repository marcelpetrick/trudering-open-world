// SPDX-License-Identifier: GPL-3.0-or-later
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { describe, expect, it } from "vitest";
import { inventory, layerNames, measureVariants } from "../../../src/perf/layers";

describe("measureVariants", () => {
  it("includes a pass that draws only once when requested", () => {
    let redraw = false;
    const frame = () => {
      const cost = redraw ? { calls: 5, triangles: 50 } : { calls: 3, triangles: 30 };
      redraw = false;
      return cost;
    };
    const shadows = () => {
      redraw = true;
      return () => (redraw = false);
    };
    expect(measureVariants({ shadows }, frame)).toEqual([
      { name: "all", calls: 3, triangles: 30 },
      { name: "shadows", calls: 5, triangles: 50 },
    ]);
    expect(redraw).toBe(false);
  });

  it("restores a variant even when its frame throws", () => {
    let applied = false;
    const frame = () => {
      if (applied) throw new Error("lost context");
      return { calls: 3, triangles: 30 };
    };
    const hide = () => {
      applied = true;
      return () => (applied = false);
    };
    expect(() => measureVariants({ hide }, frame)).toThrow("lost context");
    expect(applied).toBe(false);
  });
});

describe("inventory", () => {
  it("counts visible meshes and triangles, instances times their count", () => {
    const material = new MeshBasicMaterial();
    const root = new Group();
    const box = new Mesh(new BoxGeometry(), material); // 12 indexed triangles
    const plane = new Mesh(new PlaneGeometry().toNonIndexed(), material); // 2 triangles
    const trees = new InstancedMesh(new BoxGeometry(), material, 5);
    trees.count = 3;
    const hidden = new Mesh(new BoxGeometry(), material);
    hidden.visible = false;
    root.add(box, plane, trees, hidden);
    expect(inventory([root])).toEqual({ meshes: 3, triangles: 12 + 2 + 36 });
  });

  it("counts nothing for an empty list", () => {
    expect(inventory([])).toEqual({ meshes: 0, triangles: 0 });
  });
});

describe("layerNames", () => {
  it("names a part by the group it hangs in, at any depth", () => {
    const [trees, street, lamps, lamp] = [new Mesh(), new Group(), new Group(), new Mesh()];
    street.add(lamps);
    lamps.add(lamp);
    const nameOf = layerNames({ trees: [trees], street: [street] }, 2);
    expect(nameOf(trees)).toBe("trees");
    expect(nameOf(lamp)).toBe("street");
    expect(nameOf(new Mesh())).toBe("other");
  });

  it("counts the shadow meshes of the houses with them, but not those of the trees", () => {
    const [house, tree] = [new Mesh(), new Mesh()];
    house.layers.set(2);
    tree.layers.set(2);
    const nameOf = layerNames({ trees: [tree] }, 2);
    expect([nameOf(house), nameOf(tree)]).toEqual(["buildings", "trees"]);
  });
});
