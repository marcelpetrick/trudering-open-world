// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-018, REQ-059: the play equipment of the school yards. Each drawn shape has the size that stops
// a car, stands on the ground and shows its outer sides.
import { InstancedMesh, Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createStreetLife, parseStreetLife } from "../../../src/street";
import { createBreakables } from "../../../src/street/breakables";
import { PLAY, playGeometry, type PlayKind } from "../../../src/street/play";
import { fallMatrix } from "../../../src/street/postPose";
import { collectThings } from "../../../src/street/things";
import { fakeCanvas } from "./fakeCanvas";

const KINDS = Object.keys(PLAY) as PlayKind[];
const boxOf = (kind: PlayKind) => {
  const geometry = playGeometry(kind);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox ?? {};
  if (!min || !max) throw new Error("No shape");
  return { min, max };
};

describe("the shapes of the play equipment", () => {
  it("has the five kinds of the world data with their sizes in metres", () => {
    expect(PLAY).toEqual({
      tower: { length: 3.8, width: 1.4, height: 3.2, breaks: "play" },
      frame: { length: 3, width: 3, height: 2.4, breaks: "play" },
      beam: { length: 4, width: 0.2, height: 0.45, breaks: "play" },
      matBlue: { length: 9, width: 7, height: 0.6, breaks: "mat" },
      matWhite: { length: 7, width: 5, height: 0.6, breaks: "mat" },
    });
  });

  it.each(["tower", "beam", "matBlue", "matWhite"] as const)(
    "draws the %s as large as its footprint, with its middle at the place of the data",
    (kind) => {
      const { min, max } = boxOf(kind);
      const { length, width, height } = PLAY[kind];
      expect(Math.abs(max.x - length / 2)).toBeLessThan(0.02);
      expect(Math.abs(min.x + length / 2)).toBeLessThan(0.02);
      expect(Math.abs(max.z - width / 2)).toBeLessThan(0.02);
      expect(Math.abs(min.z + width / 2)).toBeLessThan(0.02);
      expect(Math.abs(max.y - height)).toBeLessThan(0.02);
      expect(min.y).toBeCloseTo(0, 6);
    },
  );

  it("draws the climbing frame as a hexagon inside its circle of 1.5 m", () => {
    const { min, max } = boxOf("frame");
    expect([max.x, -min.x, max.y].map((value) => +value.toFixed(3))).toEqual([1.45, 1.45, 2.4]);
    expect(max.z).toBeCloseTo(1.4 * Math.sin(Math.PI / 3) + 0.05, 3);
    expect(min.y).toBeCloseTo(0, 6);
    const position = playGeometry("frame").getAttribute("position");
    for (let i = 0; i < position.count; i++)
      expect(Math.hypot(position.getX(i), position.getZ(i))).toBeLessThan(1.5);
  });

  it("lets the slide of the tower go down along the heading, from the floor to the foot", () => {
    const geometry = playGeometry("tower");
    const [position, normal] = [geometry.getAttribute("position"), geometry.getAttribute("normal")];
    // The bed is the one wide face that looks up and forward.
    const bed: Vector3[] = [];
    for (let i = 0; i < position.count; i++) {
      const [x, y] = [normal.getX(i), normal.getY(i)];
      if (x > 0.3 && y > 0.8 && Math.abs(Math.abs(position.getZ(i)) - 0.25) < 0.002)
        bed.push(new Vector3().fromBufferAttribute(position, i));
    }
    const high = bed.reduce((a, b) => (b.y > a.y ? b : a));
    const low = bed.reduce((a, b) => (b.y < a.y ? b : a));
    expect(high.x).toBeCloseTo(-0.5, 1);
    expect(high.y).toBeCloseTo(1.5, 1);
    expect(low.x).toBeCloseTo(1.9, 1);
    expect(low.y).toBeCloseTo(0.3, 1);
  });

  it.each(KINDS)("shows the outer sides of the %s, with few triangles", (kind) => {
    const geometry = playGeometry(kind);
    const [position, normal] = [geometry.getAttribute("position"), geometry.getAttribute("normal")];
    const index = geometry.getIndex()?.array ?? [];
    const at = (i: number) => new Vector3().fromBufferAttribute(position, index[i] as number);
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [at(t), at(t + 1), at(t + 2)] as const;
      const side = b.sub(a).cross(c.sub(a)).normalize();
      const said = new Vector3().fromBufferAttribute(normal, index[t] as number);
      expect(side.dot(said)).toBeCloseTo(1, 4);
    }
    expect(index.length / 3).toBe(
      { tower: 172, frame: 156, beam: 36, matBlue: 10, matWhite: 10 }[kind],
    );
  });

  it("tells the two mats apart by their colour", () => {
    const colour = (kind: PlayKind) =>
      [...playGeometry(kind).getAttribute("color").array.slice(0, 3)].map((v) => +v.toFixed(2));
    expect(colour("matBlue")).toEqual([0.03, 0.12, 0.42]);
    expect(colour("matWhite")).toEqual([0.62, 0.62, 0.6]);
  });
});

describe("play equipment in the world", () => {
  // The kinds are mixed, so a number counted for each kind alone would be wrong.
  const street = parseStreetLife({
    play: [
      [10, 0, 0, "frame"],
      [30, 5, 0.8, "beam"],
      [50, 0, 0, "frame"],
      [70, -5, 2.5, "tower"],
      [90, 0, -0.7, "matBlue"],
    ],
  });
  const things = collectThings(street);
  const flat = () => 0;

  it("draws one mesh for each kind that is there, and none without data", () => {
    const life = createStreetLife(street, { terrain: flat }, fakeCanvas());
    const drawn = life.group.children.map((mesh) => [
      mesh.name,
      mesh instanceof InstancedMesh ? mesh.count : 0,
    ]);
    expect(drawn).toEqual([
      ["Play (tower)", 1],
      ["Play (frame)", 2],
      ["Play (beam)", 1],
      ["Play (matBlue)", 1],
    ]);
    expect(life.triangles).toBe(172 + 2 * 156 + 36 + 10);
    // A world file from before the school yards has no such list.
    const old = createStreetLife({ ...street, play: undefined }, { terrain: flat }, fakeCanvas());
    expect(old.group.children).toEqual([]);
    expect(collectThings({ ...street, play: undefined })).toEqual([]);
  });

  it("stops a car where it is drawn, and moves by its number in the data", () => {
    const life = createStreetLife(street, { terrain: flat }, fakeCanvas());
    expect(things.map(({ name, kind }) => [name, kind])).toEqual([
      ["play:0", "play"],
      ["play:1", "play"],
      ["play:2", "play"],
      ["play:3", "play"],
      ["play:4", "mat"],
    ]);
    const drawn = { "play:1": "beam", "play:3": "tower", "play:4": "matBlue" } as const;
    for (const [name, kind] of Object.entries(drawn)) {
      const mesh = life.group.getObjectByName(`Play (${kind})`) as InstancedMesh;
      const matrix = new Matrix4();
      mesh.getMatrixAt(0, matrix);
      const { length, width, height } = PLAY[kind];
      const corners = [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ].map(([a = 0, b = 0]) =>
        new Vector3((a * length) / 2, 0, (b * width) / 2).applyMatrix4(matrix),
      );
      const thing = things.find((one) => one.name === name);
      if (!thing || typeof thing.footprint === "number") throw new Error("No outline");
      expect(thing.height).toBe(height);
      expect(thing.footprint).toHaveLength(4);
      for (const [x, z] of thing.footprint)
        expect(Math.min(...corners.map((at) => Math.hypot(at.x - x, at.z - z)))).toBeLessThan(1e-6);
    }
    expect(things[2]).toMatchObject({ x: 50, z: 0, footprint: 1.5, height: 2.4 });

    // The second frame has the number 2 in the data.
    const frames = life.group.getObjectByName("Play (frame)") as InstancedMesh;
    life.setThingPose("play:2", new Matrix4().makeTranslation(0, 0, 100));
    const places = [0, 1].map((slot) => {
      const matrix = new Matrix4();
      frames.getMatrixAt(slot, matrix);
      return new Vector3().setFromMatrixPosition(matrix).toArray();
    });
    expect(places).toEqual([
      [10, 0, 0],
      [50, 0, 100],
    ]);
  });

  /** The lowest and highest corner (m) of a thing that a car has knocked over along `travel`. */
  function after(name: string, travel: readonly [number, number]) {
    const field = createBreakables({
      grid: { cellSize: 16, cells: new Map() },
      street,
      trees: [],
      groundAt: flat,
    });
    const thing = things.find((one) => one.name === name);
    if (!thing) throw new Error("No thing");
    const obstacle = [...new Set([...field.grid.cells.values()].flat())].find(
      ({ bounds }) =>
        thing.x > bounds.minX &&
        thing.x < bounds.maxX &&
        thing.z > bounds.minZ &&
        thing.z < bounds.maxZ,
    );
    if (!obstacle) throw new Error("Not in the grid");
    const [dx, dz] = travel;
    const car = {
      ...{ x: thing.x - 5 * dx, z: thing.z - 5 * dz, heading: Math.atan2(dx, dz) },
      ...{ speed: 15, mass: 1200, width: 1.8 },
    };
    const contact = { impactSpeed: 15, point: [thing.x, thing.z], normal: [-dx, -dz] };
    const done = field.strike(
      obstacle,
      contact as unknown as Parameters<typeof field.strike>[1],
      car,
    );
    if (!done?.fallen) throw new Error("It must break");
    for (let i = 0; i < 1200 && !done.fallen.state.resting; i++) field.step(1 / 60);
    expect(done.fallen.state.resting).toBe(true);
    const site = street.play?.[Number(name.split(":")[1])];
    if (!site) throw new Error("No site");
    const [x, z, heading, kind] = site;
    const geometry = playGeometry(kind)
      .applyMatrix4(new Matrix4().makeRotationY(-heading).setPosition(x, 0, z))
      .applyMatrix4(fallMatrix(done.fallen, done.fallen.state, flat));
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox ?? {};
    if (!min || !max) throw new Error("No shape");
    return { low: min.y, high: max.y, slide: done.fallen.state.slide };
  }

  // Along each axis of the world and between them, so also along and across the equipment.
  const WAYS = [0, 0.8, 1.6, 2.4, 3.9, 5.5].map((a) => [Math.cos(a), Math.sin(a)] as const);
  it.each([
    ["play:0", 2.53],
    ["play:1", 0.21],
    ["play:3", 1.42],
  ])("lays %s on its side, on the ground, from wherever it is hit", (name, thickness) => {
    for (const way of WAYS) {
      const { low, high } = after(name, way);
      expect(Math.abs(low)).toBeLessThan(0.03);
      expect(high).toBeLessThan(thickness + 0.03);
    }
  });

  it("presses a mat flat and pushes it away: it never stands on its edge", () => {
    for (const way of WAYS) {
      const { low, high, slide } = after("play:4", way);
      expect(low).toBeCloseTo(0, 6);
      expect(high).toBeCloseTo(0.08, 6);
      expect(slide).toBeGreaterThan(1);
    }
  });
});
