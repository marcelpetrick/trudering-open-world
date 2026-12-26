// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BoxGeometry,
  type BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  Uint8BufferAttribute,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { flatNormals, lookBuildingSteps, prepareLookBuildings } from "../../../src/look/buildings";
import { ROOF_MATERIALS } from "../../../src/look/houseStyle";
import { box, walls } from "./houseBoxes";

function part(name: string, attributes: Record<string, number> = {}) {
  const geometry = new BoxGeometry(2, 6, 2);
  const count = geometry.getAttribute("position").count;
  for (const [attribute, size] of Object.entries(attributes)) {
    geometry.setAttribute(
      attribute,
      new Float32BufferAttribute(new Float32Array(count * size), size),
    );
  }
  return new Mesh(geometry, new MeshStandardMaterial({ name }));
}

describe("prepareLookBuildings", () => {
  const walls = part("Walls", { color: 4, _building: 1, _storeys: 1 });
  const roofs = part("Roofs", { color: 4 });
  const plinths = part("Plinths", { color: 4 });
  const other = part("Other");
  const keep = other.material;
  const scene = new Group();
  const shell = new Group();
  shell.position.set(10, 0, 0);
  shell.add(walls, roofs);
  scene.add(shell, plinths, other);
  const materials = {
    walls: new MeshBasicMaterial({ name: "look walls" }),
    roofs: new MeshBasicMaterial({ name: "look roofs" }),
    plinths: new MeshBasicMaterial({ name: "look plinths" }),
  };
  const meshes = prepareLookBuildings(scene, materials);

  it("returns every mesh, flattened to triangles with normals, receiving shadows", () => {
    expect(meshes).toEqual([walls, roofs, plinths, other]);
    for (const mesh of meshes) {
      expect(mesh.geometry.index).toBeNull();
      expect(mesh.geometry.getAttribute("position").count).toBe(36);
      expect(mesh.geometry.hasAttribute("normal")).toBe(true);
      expect([mesh.castShadow, mesh.receiveShadow]).toEqual([false, true]);
    }
  });

  it("picks the material by the glTF material name and keeps unknown ones", () => {
    expect(meshes.map((mesh) => mesh.material)).toEqual([
      materials.walls,
      materials.roofs,
      materials.plinths,
      keep,
    ]);
  });

  it("merges the parts of each material into one mesh, so each draws in one call", () => {
    const scene = new Group();
    const first = part("Walls", { color: 4, _building: 1, _storeys: 1 });
    const second = part("Walls", { color: 4, _building: 1, _storeys: 1 });
    const roof = part("Roofs", { color: 4 });
    const shell = new Group();
    shell.position.set(5, 0, 0);
    shell.add(second);
    scene.add(first, shell, roof);
    const merged = prepareLookBuildings(scene, materials);
    expect(merged).toEqual([first, roof]);
    expect(first.geometry.getAttribute("position").count).toBe(72);
    expect(first.geometry.getAttribute("lookFacadeLayout").count).toBe(72);
    expect(second.parent).toBeNull();
    // The second wall keeps its place: it is merged in world space.
    const position = first.geometry.getAttribute("position");
    expect(Math.max(...Array.from({ length: 72 }, (_, vertex) => position.getX(vertex)))).toBe(6);
  });

  it("cuts one part in each step, so that the page can answer in between (REQ-073)", () => {
    const scene = new Group();
    const parts = ["Walls", "Walls", "Roofs", "Plinths"].map((name) =>
      part(name, { color: 4, _building: 1, _storeys: 1 }),
    );
    scene.add(...parts);
    const uncut = () => parts.filter(({ geometry }) => geometry.index).length;
    const left: number[] = [];
    const steps = lookBuildingSteps(scene, materials);
    while (!steps.next().done) left.push(uncut());
    // The first step finds the hidden houses. The last ones merge the walls, the roofs and the rest,
    // and measure them.
    expect(left).toEqual([4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0]);
    expect(parts[0]?.geometry.boundingSphere?.radius).toBeCloseTo(Math.hypot(1, 3, 1), 12);
  });

  it("keeps parts apart when their attributes differ", () => {
    const scene = new Group();
    const coloured = part("Roofs", { color: 4 });
    const plain = part("Roofs");
    scene.add(coloured, plain);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(prepareLookBuildings(scene, materials)).toEqual([coloured, plain]);
    expect(plain.parent).toBe(scene);
    error.mockRestore();
  });

  it("adds the facade layout to walls only, in world space", () => {
    expect(walls.geometry.getAttribute("lookFacadeLayout").count).toBe(36);
    expect(walls.geometry.getAttribute("lookFacadeColor").itemSize).toBe(3);
    expect(roofs.geometry.hasAttribute("lookFacadeLayout")).toBe(false);
    expect(other.geometry.hasAttribute("lookFacadeLayout")).toBe(false);
  });
});

it("computes the same face normals as Three.js, also for a triangle without an area", () => {
  const geometry = new SphereGeometry(7, 9, 6).toNonIndexed().translate(-2000.5, 8, 563.25);
  const position = geometry.getAttribute("position");
  for (const corner of [0, 1, 2]) position.setXYZ(corner, 3, 4, 5);
  const own = flatNormals(geometry).array;
  geometry.deleteAttribute("normal");
  geometry.computeVertexNormals();
  const theirs = geometry.getAttribute("normal").array;
  expect(own).toHaveLength(theirs.length);
  own.forEach((value, i) => expect(value).toBeCloseTo(theirs[i] ?? NaN, 6));
});

it("packs the roof finish and merges the raised step into the plinth mesh", () => {
  const scene = new Group();
  const wall = new Mesh(
    new PlaneGeometry(6, 6).translate(3, 3, 0),
    new MeshBasicMaterial({ name: "Walls" }),
  );
  const roofs = part("Roofs", { _building: 1 });
  const plinth = part("Plinths");
  plinth.geometry.deleteAttribute("uv");
  wall.geometry.deleteAttribute("uv");
  plinth.geometry.setAttribute(
    "color",
    new Uint8BufferAttribute(new Uint8Array(24 * 4).fill(255), 4, true),
  );
  for (const [mesh, name, values] of [
    [wall, "_building", [7, 7, 7, 7]],
    [wall, "_wall", [2, 2, 2, 2]],
    [roofs, "_building", Array.from({ length: 24 }, (_, i) => (i < 12 ? 7 : 8))],
  ] as const) {
    mesh.geometry.setAttribute(name, new Float32BufferAttribute([...values], 1));
  }
  scene.add(wall, roofs, plinth);
  const materials = {
    walls: new MeshBasicMaterial(),
    roofs: new MeshBasicMaterial(),
    plinths: new MeshBasicMaterial(),
  };
  expect(
    prepareLookBuildings(scene, materials, {
      "7": ["plaster", "#eee", "slate", 2, 2, false, [2, 1, 1, 2.1]],
    }),
  ).toEqual([wall, roofs, plinth]);
  const finish = roofs.geometry.getAttribute("lookRoofStyle");
  expect([...finish.array]).toEqual([...Array<number>(18).fill(1), ...Array<number>(18).fill(0)]);
  expect(plinth.geometry.getAttribute("position").count).toBe(60);
  expect(plinth.geometry.getAttribute("color").getW(59)).toBe(1);
});

it("adds a raised step even when the building has no plinth mesh", () => {
  const scene = new Group();
  const geometry = new PlaneGeometry(6, 6).translate(3, 3, 0);
  geometry.setAttribute("_building", new Float32BufferAttribute([7, 7, 7, 7], 1));
  geometry.setAttribute("_wall", new Float32BufferAttribute([2, 2, 2, 2], 1));
  const wall = new Mesh(geometry, new MeshBasicMaterial({ name: "Walls" }));
  scene.add(wall);
  const plinths = new MeshBasicMaterial();
  const meshes = prepareLookBuildings(
    scene,
    { walls: new MeshBasicMaterial(), roofs: new MeshBasicMaterial(), plinths },
    { "7": ["plaster", "#eee", "slate", 2, 2, false, [2, 1, 1, 2.1]] },
  );
  const [first, step] = meshes;
  expect(meshes).toHaveLength(2);
  expect(first).toBe(wall);
  expect(step?.material).toBe(plinths);
  expect(step?.geometry.getAttribute("position").count).toBe(24);
  expect(step?.geometry.getAttribute("color").getW(23)).toBe(1);
});

it("fits the houses to the ground and to each other (REQ-033, A-60)", () => {
  function town() {
    // A house, a building inside it, and a shaft at its wall.
    const wall = walls(box(1, 0, 0, 20, 20, 12), box(2, 0, 5, 6, 6, 9), box(3, 20, 4, 1, 1, 9));
    const roof = new Mesh(new PlaneGeometry(1, 1, 1, 5));
    const ids = Array.from({ length: 12 }, (_, i) => 1 + Math.floor(i / 4));
    roof.geometry.setAttribute("_building", new Float32BufferAttribute(ids, 1));
    roof.geometry.setIndex([0, 1, 2, 4, 5, 6, 8, 9, 10]);
    const colours = ids.flatMap((id) => [10 * id, 0, 0, 255]);
    roof.geometry.setAttribute("color", new Uint8BufferAttribute(colours, 4, true));
    const plinth = new Mesh(new PlaneGeometry(6, 0.7).translate(3, 5.05, 0));
    [wall, roof, plinth].forEach((mesh, i) => {
      mesh.material = new MeshBasicMaterial({ name: ["Walls", "Roofs", "Plinths"][i] as string });
    });
    return new Group().add(wall, roof, plinth);
  }
  const prepare = (ground?: () => number) =>
    prepareLookBuildings(
      town(),
      {
        walls: new MeshBasicMaterial(),
        roofs: new MeshBasicMaterial(),
        plinths: new MeshBasicMaterial(),
      },
      {
        "1": ["plaster", "#eee", "slate", 2, 2, false, null],
        "2": ["brick", "#a53", "metal", 2, 2, false, null],
        "3": ["brick", "#a53", "metal", 2, 2, false, null],
      },
      ground,
    ).map(({ geometry }) => geometry);
  const [wall, roof, plinth] = prepare(() => 4) as [BufferGeometry, BufferGeometry, BufferGeometry];
  expect(new Set(wall.getAttribute("_building").array)).toEqual(new Set([1, 3]));
  expect([...roof.getAttribute("_building").array]).toEqual([1, 1, 1, 3, 3, 3]);
  // The shaft takes the roof of the house, not its own.
  const slate = ROOF_MATERIALS.slate;
  expect([...roof.getAttribute("lookRoofStyle").array]).toEqual(Array(6).fill(slate));
  expect([...roof.getAttribute("color").array]).toEqual(Array(6).fill([10, 0, 0, 255]).flat());
  const lowest = ({ boundingBox }: BufferGeometry) => boundingBox?.min.y;
  plinth.computeBoundingBox();
  expect(lowest(plinth)).toBeCloseTo(3.95, 5);
  // Without the ground the plinth keeps its height.
  const level = prepare()[2] as BufferGeometry;
  level.computeBoundingBox();
  expect(lowest(level)).toBeCloseTo(4.7, 5);
});
