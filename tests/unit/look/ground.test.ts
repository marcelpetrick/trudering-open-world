// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import {
  BufferGeometry,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Texture,
  type Box3,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";
import { allAtOnce } from "../../../src/guard/steps";
import {
  firstCut,
  groundPatches,
  tileRects,
  type GroundTiles,
  type Patch,
  type TileRect,
} from "../../../src/look/format2";
import { createLookGround } from "../../../src/look/ground";
import { patchSteps } from "../../../src/look/groundPatch";
import { PATCH_CELLS } from "../../../src/look/world";

function field(width: number, height: number, heightOf: (col: number, row: number) => number) {
  const grid: TerrainGrid = { width, height, step: 2, xMin: -4, zMin: -4, heightUnit: 0.01 };
  const data = new DataView(new ArrayBuffer(width * height * 2));
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      data.setUint16(2 * (row * width + col), heightOf(col, row), true);
    }
  }
  return parseTerrain(grid, data.buffer);
}

// 5 × 5 vertices (4 × 4 cells of 2 m) from -4 to 4; heights rise 1 m per column (east).
const slope = field(5, 5, (col) => 100 * col + 500);

const patchGeometry = (...of: Parameters<typeof patchSteps>) => allAtOnce(patchSteps(...of));

describe("patchGeometry", () => {
  it("has one vertex per grid point, in world X and Z", () => {
    const geometry = patchGeometry(slope, [{ col: 0, row: 0, cols: 4, rows: 4 }], [1]);
    const position = geometry.getAttribute("position");
    expect(position.count).toBe(25);
    expect([position.getX(0), position.getY(0), position.getZ(0)]).toEqual([-4, 5, -4]);
    expect([position.getX(24), position.getY(24), position.getZ(24)]).toEqual([4, 9, 4]);
    expect(geometry.index?.count).toBe(4 * 4 * 6);
  });

  it("faces up and splits each cell along the south-west to north-east diagonal", () => {
    const geometry = patchGeometry(slope, [{ col: 0, row: 0, cols: 1, rows: 1 }], [1]);
    // Vertices: 0 north-west, 1 north-east, 2 south-west, 3 south-east.
    expect(Array.from(geometry.index?.array ?? [])).toEqual([0, 2, 1, 2, 3, 1]);
  });

  it("tilts the normals away from the uphill side", () => {
    const geometry = patchGeometry(slope, [{ col: 0, row: 0, cols: 4, rows: 4 }], [1]);
    const normal = geometry.getAttribute("normal");
    const length = Math.hypot(0.5, 1);
    expect(normal.getX(12)).toBeCloseTo(-0.5 / length, 6);
    expect(normal.getY(12)).toBeCloseTo(1 / length, 6);
    expect(normal.getZ(12)).toBeCloseTo(0, 6);
  });

  it("drapes the overview image over the grid, north row at the top", () => {
    const geometry = patchGeometry(slope, [{ col: 0, row: 0, cols: 4, rows: 4 }], [1]);
    const uv = geometry.getAttribute("uv");
    expect([uv.getX(0), uv.getY(0)]).toEqual([0, 1]);
    expect([uv.getX(24), uv.getY(24)]).toEqual([1, 0]);
  });

  it("skips grid points for a coarser level but keeps the patch edges", () => {
    const geometry = patchGeometry(slope, [{ col: 0, row: 0, cols: 3, rows: 4 }], [2]);
    const position = geometry.getAttribute("position");
    // Columns 0, 2, 3 and rows 0, 2, 4.
    expect(position.count).toBe(19);
    expect([0, 1, 2].map((vertex) => position.getX(vertex))).toEqual([-4, 0, 2]);
    expect([0, 3, 6].map((vertex) => position.getZ(vertex))).toEqual([-4, 0, 4]);
  });

  it("joins coarse terrain to finer neighbours along every edge, including height breaks", () => {
    const uneven = field(5, 5, (col, row) => 500 + ((col + row) % 2) * 100);
    const patch = { col: 0, row: 0, cols: 4, rows: 4 };
    function perimeter(stride: number) {
      const geometry = patchGeometry(uneven, [patch], [stride]);
      const positions = geometry.getAttribute("position");
      const index = geometry.getIndex();
      if (!index) throw new Error("Expected indexed terrain.");
      const edges: string[] = [];
      for (let triangle = 0; triangle < index.count; triangle += 3) {
        for (let side = 0; side < 3; side++) {
          const a = index.getX(triangle + side);
          const b = index.getX(triangle + ((side + 1) % 3));
          const xyz = (vertex: number) =>
            [positions.getX(vertex), positions.getY(vertex), positions.getZ(vertex)] as const;
          const start = xyz(a);
          const end = xyz(b);
          if (
            (start[0] === end[0] && Math.abs(start[0]) === 4) ||
            (start[2] === end[2] && Math.abs(start[2]) === 4)
          ) {
            edges.push([start.join(","), end.join(",")].sort().join("/"));
          }
        }
      }
      return edges.sort();
    }
    const fine = perimeter(1);
    expect(fine).toHaveLength(16);
    expect(perimeter(2)).toEqual(fine);
    expect(perimeter(4)).toEqual(fine);
  });

  it("keeps two triangles on interior coarse cells", () => {
    const terrain = field(7, 7, () => 500);
    const geometry = patchGeometry(terrain, [{ col: 0, row: 0, cols: 6, rows: 6 }], [2]);
    const index = Array.from(geometry.getIndex()?.array ?? []);
    const inside = new Set([5, 6, 9, 10]);
    const centre = [];
    for (let vertex = 0; vertex < index.length; vertex += 3) {
      const triangle = index.slice(vertex, vertex + 3);
      if (triangle.every((id) => inside.has(id))) centre.push(...triangle);
    }
    expect(centre).toEqual([5, 9, 6, 9, 10, 6]);
    expect(index).toHaveLength(138);
  });
});

describe("patchGeometry of several squares and levels (REQ-073)", () => {
  const terrain = field(9, 5, (col, row) => 500 + 7 * col * row);
  const squares = [0, 4].map((col) => ({ col, row: 0, cols: 4, rows: 4 }));

  it("shares the points of the grid and lists the index level by level", () => {
    const { index, groups, attributes } = patchGeometry(terrain, squares, [1, 2]);
    // 9 × 5 points, and the middle of 4 coarse cells per square.
    expect(attributes.position?.count).toBe(45 + 2 * 4);
    expect(groups.map(({ start, count }) => [start, count])).toEqual([
      [0, 96],
      [96, 96],
      [192, 72],
      [264, 72],
    ]);
    expect(index?.count).toBe(336);
  });

  it("gives every part the triangles that it has alone", () => {
    const corners = ({ index, attributes }: BufferGeometry, start: number, count: number) =>
      Array.from(index?.array.slice(start, start + count) ?? [], (vertex) =>
        ["position", "normal", "uv"].flatMap((name) =>
          [0, 1].map((side) => attributes[name]?.getComponent(vertex, side)),
        ),
      );
    const all = patchGeometry(terrain, squares, [1, 2]);
    all.groups.forEach(({ start, count }, at) => {
      const alone = patchGeometry(terrain, [squares[at % 2] as Patch], [at < 2 ? 1 : 2]);
      expect(corners(all, start, count)).toEqual(corners(alone, 0, Infinity));
    });
  });
});

function meshesOf(ground: ReturnType<typeof createLookGround>): Mesh[] {
  return ground.group.children.filter((child): child is Mesh => child instanceof Mesh);
}

/** Lets a patch take part in one picture. */
function draw(patch: Mesh, camera = new PerspectiveCamera()) {
  patch.onBeforeRender(
    ...([undefined, undefined, camera] as unknown as Parameters<Mesh["onBeforeRender"]>),
  );
}

/** The patches that are drawn, and so uploaded, also when the camera does not see them. */
function ahead(ground: ReturnType<typeof createLookGround>) {
  return meshesOf(ground).flatMap(({ frustumCulled }, at) => (frustumCulled ? [] : [at]));
}

describe("createLookGround", () => {
  // 9 × 9 vertices from -8 to 8 (16 m) in patches of 4 cells (8 m); tiles of 8 m.
  const flat = parseTerrain(
    { width: 9, height: 9, step: 2, xMin: -8, zMin: -8, heightUnit: 0.01 },
    new ArrayBuffer(81 * 2),
  );
  const rects = tileRects({
    size: 8,
    px: 4,
    xMin: -8,
    zMin: -8,
    files: ["g/0_0.webp", "g/1_0.webp", "g/0_1.webp", "g/1_1.webp"],
  });

  function setup() {
    const overview = new MeshStandardMaterial();
    const made: MeshStandardMaterial[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const tileMaterial = vi.fn(async (rect: TileRect) => {
      await gate;
      const material = new MeshStandardMaterial({ map: new Texture(), name: rect.file });
      made.push(material);
      return material;
    });
    const ground = createLookGround(flat, {
      rects,
      overview,
      tileMaterial,
      patchCells: [4, 4],
      squareCells: 2,
      lodDistances: [0, 10],
      loadRadius: 1,
      unloadRadius: 5,
    });
    return { overview, made, release, tileMaterial, ground };
  }

  it("builds one mesh per patch, on the overview", () => {
    const { ground, overview } = setup();
    const meshes = meshesOf(ground);
    expect(meshes.map(({ position }) => position.toArray())).toEqual([
      [-4, 0, -4],
      [4, 0, -4],
      [-4, 0, 4],
      [4, 0, 4],
    ]);
    expect(meshes.every((mesh) => mesh.material === overview && mesh.receiveShadow)).toBe(true);
    // Patches of one size share one index on the graphics card (REQ-073).
    expect(new Set(meshes.map(({ geometry }) => geometry.index)).size).toBe(1);
  });

  it("covers a wide strip of the map with one mesh, so with one draw call (REQ-073)", () => {
    const ground = createLookGround(flat, {
      rects,
      overview: new MeshStandardMaterial(),
      tileMaterial: vi.fn(),
      patchCells: [8, 4],
      squareCells: 2,
      lodDistances: [0],
      loadRadius: 1,
      unloadRadius: 5,
    });
    expect(meshesOf(ground).map(({ position }) => position.toArray())).toEqual([
      [0, 0, -4],
      [0, 0, 4],
    ]);
  });

  it("puts one unseen patch per picture on the graphics card, the nearest first (REQ-073)", () => {
    const { ground } = setup();
    const meshes = meshesOf(ground);
    expect(ahead(ground)).toEqual([]);
    // The player stands on patch 3. The camera sees patch 1.
    ground.update(4, 3);
    draw(meshes[1] as Mesh);
    expect(ahead(ground)).toEqual([3]);
    // Without a picture in between the patch keeps its turn.
    ground.update(4, 3);
    expect(ahead(ground)).toEqual([3]);
    const order = [0, 1, 2].map(() => {
      for (const at of ahead(ground)) draw(meshes[at] as Mesh);
      ground.update(4, 3);
      return ahead(ground);
    });
    expect(order).toEqual([[2], [0], []]);
  });

  it("REQ-104 loads and keeps the tiles near each view, and first uploads what is near one", async () => {
    const { ground, release, tileMaterial } = setup();
    const at = (x: number, z: number) => [{ position: { x, z } }];
    const asked = () => tileMaterial.mock.calls.map(([rect]) => rect.file);
    ground.update(-6, -6);
    ground.update(-6, -6, undefined, at(7, 7));
    expect(asked()).toEqual(["g/0_0.webp", "g/1_1.webp"]);
    expect(ahead(ground)).toEqual([0]);
    draw(meshesOf(ground)[0] as Mesh);
    ground.update(-6, -6, undefined, at(7, 7));
    expect(ahead(ground)).toEqual([3]);
    release();
    await ground.settled();
    expect(ground.loaded()).toEqual(["g/0_0.webp", "g/1_1.webp"]);
    // Only the other one goes on, and then it is gone.
    ground.update(-6, -6, undefined, at(7, -9));
    expect(asked().slice(2)).toEqual(["g/1_0.webp"]);
    ground.update(-6, -6);
    expect(ground.loaded()).toEqual(["g/0_0.webp"]);
  });

  it("uploads no patch ahead in the picture that gets a new tile (REQ-073)", async () => {
    const { ground, made, release } = setup();
    ground.update(-6, -7);
    expect(ahead(ground)).toEqual([0]);
    draw(meshesOf(ground)[0] as Mesh);
    release();
    await vi.waitFor(() => expect(made).toHaveLength(1));
    ground.update(-6, -7);
    expect([ground.loaded(), ahead(ground)]).toEqual([["g/0_0.webp"], [0]]);
    ground.update(-6, -7);
    expect(ahead(ground)).toEqual([1]);
  });

  describe("draws each square in the level of its own distance (REQ-073)", () => {
    // 33 × 33 vertices from 0 to 64 m: one patch of four squares of 32 m.
    const plain = parseTerrain(
      { width: 33, height: 33, step: 2, xMin: 0, zMin: 0, heightUnit: 0.01 },
      new ArrayBuffer(33 * 33 * 2),
    );
    const FINE = 16 * 16 * 2;
    /** Inside 6 × 6 coarse cells; 28 on the edge that keep each fine edge. */
    const MIDDLE = 6 * 6 * 2 + 28 * 4 + 32;

    function newPatch() {
      const ground = createLookGround(plain, {
        rects: [],
        overview: new MeshStandardMaterial(),
        tileMaterial: vi.fn(),
        patchCells: [32, 32],
        squareCells: 16,
        lodDistances: [0, 10, 50],
        loadRadius: 1,
        unloadRadius: 5,
      });
      expect(ground.group.children).toHaveLength(1);
      // The player is there, so the finest level is built.
      ground.update(32, 32);
      return ground.group.children[0] as Mesh;
    }

    /** The triangles that the graphics card gets per level, looking north from (x, y, z). */
    function drawn(x: number, y: number, z: number, patch = newPatch()) {
      const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
      camera.position.set(x, y, z);
      camera.updateMatrixWorld(true);
      draw(patch, camera);
      const batch = patch as unknown as Record<
        "_multiDrawStarts" | "_multiDrawCounts",
        Int32Array
      > & { _multiDrawCount: number };
      const bytes = patch.geometry.index?.array.BYTES_PER_ELEMENT ?? NaN;
      // The index holds the four squares of the full level, then those of the coarser ones.
      const levels = [0, 0, 0];
      for (let part = 0; part < batch._multiDrawCount; part++) {
        const first = (batch._multiDrawStarts[part] as number) / bytes / 3;
        const level = first < 4 * FINE ? 0 : first < 4 * (FINE + MIDDLE) ? 1 : 2;
        levels[level] = (levels[level] as number) + (batch._multiDrawCounts[part] as number) / 3;
      }
      return levels;
    }

    it("shows the near squares in full and those at a limit coarser", () => {
      // 9.9 m and 10 m from the southern squares; the northern ones start 32 m farther away.
      expect(drawn(32, 0, 73.9)).toEqual([2 * FINE, 2 * MIDDLE, 0]);
      expect(drawn(32, 0, 74)).toEqual([0, 4 * MIDDLE, 0]);
    });

    it("works out a level only for a square that has crossed a limit", () => {
      const patch = newPatch();
      const search = vi.spyOn(Array.prototype, "findLastIndex");
      expect(drawn(32, 0, 73.9, patch)).toEqual([2 * FINE, 2 * MIDDLE, 0]);
      expect(search).toHaveBeenCalledTimes(4);
      expect(drawn(32, 0, 73.5, patch)).toEqual([2 * FINE, 2 * MIDDLE, 0]);
      expect(search).toHaveBeenCalledTimes(4);
      // Away from the limit and back: two squares each time.
      expect(drawn(32, 0, 74, patch)).toEqual([0, 4 * MIDDLE, 0]);
      expect(search).toHaveBeenCalledTimes(6);
      expect(drawn(32, 0, 73.9, patch)).toEqual([2 * FINE, 2 * MIDDLE, 0]);
      expect(search).toHaveBeenCalledTimes(8);
      search.mockRestore();
    });

    it("leaves out the squares behind the camera, but not those below it", () => {
      expect(drawn(32, 1, 31)).toEqual([2 * FINE, 0, 0]);
      expect(drawn(32, 60, 400)[2]).toBeGreaterThan(0);
    });

    it("counts the height, so a flight high up needs no fine ground", () => {
      const [fine, middle, coarse] = drawn(32, 49, 120);
      expect([fine, middle]).toEqual([0, 0]);
      expect(coarse).toBeLessThan(4 * MIDDLE);
    });
  });

  it("loads the tiles near the focus and puts them on the patches they cover", async () => {
    const { ground, made, release, tileMaterial } = setup();
    ground.update(-6, -6);
    expect(tileMaterial.mock.calls.map(([rect]) => rect.file)).toEqual(["g/0_0.webp"]);
    // Moving less than the refresh distance does not look again.
    ground.update(-5, -6);
    expect(tileMaterial).toHaveBeenCalledTimes(1);
    release();
    await vi.waitFor(() => expect(made).toHaveLength(1));
    await ground.settled();
    const [first, second] = meshesOf(ground);
    expect(first?.material).toBe(made[0]);
    expect(second?.material).not.toBe(made[0]);
    expect(ground.loaded()).toEqual(["g/0_0.webp"]);
  });

  it("puts the overview back and frees a tile once the focus is far away", async () => {
    const { ground, made, release, overview } = setup();
    ground.update(-6, -6);
    release();
    await ground.settled();
    expect(ground.loaded()).toEqual(["g/0_0.webp"]);
    const material = made[0] as MeshStandardMaterial;
    const disposeMaterial = vi.spyOn(material, "dispose");
    const disposeMap = vi.spyOn(material.map as Texture, "dispose");
    ground.update(6, 6);
    expect(ground.loaded()).toEqual([]);
    expect(meshesOf(ground)[0]?.material).toBe(overview);
    expect([disposeMaterial.mock.calls.length, disposeMap.mock.calls.length]).toEqual([1, 1]);
  });

  it("frees a tile that arrives after the focus has left it", async () => {
    const { ground, made, release, overview } = setup();
    ground.update(-6, -6);
    ground.update(6, 6);
    release();
    await ground.settled();
    const late = made.find(({ name }) => name === "g/0_0.webp") as MeshStandardMaterial;
    expect(meshesOf(ground)[0]?.material).toBe(overview);
    expect(late.map).toBeNull();
  });

  it("forgets a tile that failed to load, so a later update can try again", async () => {
    const overview = new MeshStandardMaterial();
    let fail = true;
    const tileMaterial = vi.fn(() =>
      fail
        ? Promise.reject(new Error("offline"))
        : Promise.resolve(new MeshStandardMaterial({ map: new Texture() })),
    );
    const ground = createLookGround(flat, {
      rects,
      overview,
      tileMaterial,
      patchCells: [4, 4],
      squareCells: 2,
      lodDistances: [0],
      loadRadius: 1,
      unloadRadius: 5,
    });
    ground.update(-6, -6);
    await vi.waitFor(() => expect(tileMaterial).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    fail = false;
    ground.update(6, 6);
    ground.update(-6, -6);
    await ground.settled();
    expect(ground.loaded()).toEqual(["g/0_0.webp"]);
  });

  it("lets a stale failed request not cancel a newer request for the same tile", async () => {
    const overview = new MeshStandardMaterial();
    const answers: { resolve: (m: MeshStandardMaterial) => void; reject: (e: Error) => void }[] =
      [];
    const tileMaterial = vi.fn(
      () =>
        new Promise<MeshStandardMaterial>((resolve, reject) => answers.push({ resolve, reject })),
    );
    const ground = createLookGround(flat, {
      rects,
      overview,
      tileMaterial,
      patchCells: [4, 4],
      squareCells: 2,
      lodDistances: [0],
      loadRadius: 1,
      unloadRadius: 5,
    });
    ground.update(-6, -6);
    ground.update(6, 6);
    ground.update(-6, -6);
    const first = tileMaterial.mock.calls.length;
    answers[0]?.reject(new Error("offline"));
    answers.at(-1)?.resolve(new MeshStandardMaterial({ map: new Texture() }));
    await vi.waitFor(() => {
      ground.update(-6, -6);
      expect(ground.loaded()).toContain("g/0_0.webp");
    });
    expect(first).toBe(3);
  });

  it("uploads and shows one tile per frame when several arrive together (REQ-073)", async () => {
    const { ground, release, overview, tileMaterial } = setup();
    // In the middle all four tiles are within reach.
    ground.update(0, 0);
    expect(tileMaterial).toHaveBeenCalledTimes(4);
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ground.loaded()).toEqual([]);
    const uploads: Texture[] = [];
    const onScreen = () => meshesOf(ground).filter(({ material }) => material !== overview);
    for (let frame = 1; frame <= 4; frame++) {
      ground.update(0, 0, (texture) => {
        // The texture is on the graphics card before a patch shows it.
        expect(onScreen()).toHaveLength(frame - 1);
        uploads.push(texture);
      });
      expect(uploads).toHaveLength(frame);
      expect(onScreen()).toHaveLength(frame);
    }
    ground.update(0, 0, (texture) => uploads.push(texture));
    expect(new Set(uploads).size).toBe(4);
    expect(uploads).toHaveLength(4);
  });

  it("does not upload a tile that the focus has left while it waited", async () => {
    const { ground, made, release } = setup();
    ground.update(-6, -6);
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const upload = vi.fn();
    ground.update(20, 20, upload);
    expect(upload).not.toHaveBeenCalled();
    expect(made[0]?.map).toBeNull();
    expect(ground.loaded()).toEqual([]);
  });

  it("settles once every tile request so far has loaded or failed", async () => {
    const { ground, release } = setup();
    await expect(ground.settled()).resolves.toBeUndefined();
    ground.update(-6, -6);
    let done = false;
    const settled = ground.settled().then(() => (done = true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(done).toBe(false);
    release();
    await settled;
    expect(ground.loaded()).toEqual(["g/0_0.webp"]);

    const failing = createLookGround(flat, {
      rects,
      overview: new MeshStandardMaterial(),
      tileMaterial: () => Promise.reject(new Error("offline")),
      patchCells: [4, 4],
      squareCells: 2,
      lodDistances: [0],
      loadRadius: 1,
      unloadRadius: 5,
    });
    failing.update(-6, -6);
    await expect(failing.settled()).resolves.toBeUndefined();
    expect(failing.loaded()).toEqual([]);
  });

  it("builds the finest level of a patch only when the player comes near (REQ-069)", () => {
    const wide = parseTerrain(
      { width: 401, height: 5, step: 2, xMin: 0, zMin: 0, heightUnit: 0.01 },
      new ArrayBuffer(401 * 5 * 2),
    );
    const ground = createLookGround(wide, {
      rects: [],
      overview: new MeshStandardMaterial(),
      tileMaterial: vi.fn(),
      patchCells: [4, 4],
      squareCells: 4,
      lodDistances: [0, 10, 20],
      loadRadius: 1,
      unloadRadius: 5,
    });
    const meshes = meshesOf(ground);
    const geometryOf = (patch: number) => (meshes[patch] as Mesh).geometry;
    const freed: number[] = [];
    meshes.forEach(({ geometry }, at) => {
      geometry.addEventListener("dispose", () => {
        // three.js frees the index with the geometry, and the other patches share it.
        expect(geometry.index).toBeNull();
        freed.push(at);
      });
    });
    const coarse = geometryOf(0).index;
    expect(geometryOf(99).index).toBe(coarse);
    ground.update(0, 0);
    // Patches of 8 m: 0 to 5 begin within 10 + 30 m.
    expect(freed).toEqual([0, 1, 2, 3, 4, 5]);
    // Those up to 10 + 120 m follow in the next pictures, the nearest first, also while nobody moves.
    for (let picture = 0; picture < 200; picture++) ground.update(0, 0);
    expect(freed).toEqual(Array.from({ length: 17 }, (_, patch) => patch));
    expect(geometryOf(0).index).toBe(geometryOf(16).index);
    expect(geometryOf(0).index).not.toBe(coarse);
    expect(geometryOf(17).index).toBe(coarse);
    ground.update(104, 0);
    expect(freed.slice(17)).toEqual([17, 18]);
    // Patch 99 begins at x = 792. It is ready 30 m before the level is drawn.
    ground.update(792 - 10 - 121, 4);
    expect(freed).not.toContain(99);
    // REQ-104: also for a view beside the first one.
    ground.update(792 - 10 - 121, 4, undefined, [{ position: { x: 792 - 10 - 30, z: 4 } }]);
    expect(freed).toContain(99);
  });

  it("builds the finest level ahead in shares, one for each picture (REQ-073)", () => {
    // Two patches of 256 m on hills, with 16,641 heights each.
    const wide = parseTerrain(
      { width: 257, height: 129, step: 2, xMin: 0, zMin: 0, heightUnit: 0.01 },
      Int16Array.from({ length: 257 * 129 }, (_, at) => 900 * Math.sin(at / 40)).buffer,
    );
    const make = () =>
      createLookGround(wide, {
        rects: [],
        overview: new MeshStandardMaterial(),
        tileMaterial: vi.fn(),
        patchCells: [128, 128],
        squareCells: 64,
        lodDistances: [0, 10],
        loadRadius: 1,
        unloadRadius: 5,
      });
    const ground = make();
    const [west, east] = meshesOf(ground) as [Mesh, Mesh];
    const before = [west.geometry, east.geometry];
    const heights = vi.spyOn(wide.data, "getInt16");
    const spheres = vi.spyOn(BufferGeometry.prototype, "computeBoundingSphere");
    /** The heights that one picture reads. */
    const reads = (x: number) => {
      heights.mockClear();
      ground.update(x, 0);
      return heights.mock.calls.length;
    };
    // The east patch begins at 256 m: 120 m before it is drawn its work begins, but not all at once.
    const first = reads(256 - 10 - 100);
    expect(west.geometry).not.toBe(before[0]);
    expect(first).toBeGreaterThan(16_641);
    let [pictures, most] = [0, 0];
    while (east.geometry === before[1]) {
      most = Math.max(most, reads(256 - 10 - 100));
      pictures += 1;
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThan(5000);
    expect(pictures).toBeGreaterThan(10);
    expect(pictures).toBeLessThan(40);
    // It would look at all points in one picture.
    expect(spheres).not.toHaveBeenCalled();
    spheres.mockRestore();
    // Who is there before the last share gets the rest at once, and the same ground.
    const quick = make();
    const [, late] = meshesOf(quick) as [Mesh, Mesh];
    const coarse = late.geometry;
    for (let picture = 0; picture < 5; picture++) quick.update(256 - 10 - 100, 0);
    expect(late.geometry).toBe(coarse);
    quick.update(256 - 10 - 30, 0);
    expect(late.geometry).not.toBe(coarse);
    for (const name of ["position", "normal", "uv"])
      expect(late.geometry.getAttribute(name).array).toEqual(
        east.geometry.getAttribute(name).array,
      );
    // The camera leaves a patch out by the sphere that three.js would find.
    const sphere = late.geometry.boundingSphere?.clone();
    late.geometry.computeBoundingSphere();
    expect(sphere).toEqual(late.geometry.boundingSphere);
  });

  it("works out the triangles of each size of patch once, and none on the way (REQ-073)", () => {
    // 25 patches of 4 x 4 cells and one of 2 x 4.
    const wide = parseTerrain(
      { width: 103, height: 5, step: 2, xMin: 0, zMin: 0, heightUnit: 0.01 },
      new ArrayBuffer(103 * 5 * 2),
    );
    const listed = vi.spyOn(BufferGeometry.prototype, "setIndex");
    /** How many lists of triangles were made: the others are shared ones. */
    const made = () => listed.mock.calls.filter(([index]) => Array.isArray(index)).length;
    const ground = createLookGround(wide, {
      rects: [],
      overview: new MeshStandardMaterial(),
      tileMaterial: vi.fn(),
      patchCells: [4, 4],
      squareCells: 4,
      lodDistances: [0, 10, 20],
      loadRadius: 1,
      unloadRadius: 5,
    });
    expect(meshesOf(ground)).toHaveLength(26);
    // The coarse levels and all levels, for both sizes.
    expect(made()).toBe(4);
    const before = meshesOf(ground).map(({ geometry }) => geometry);
    for (let x = 0; x <= 204; x += 17) ground.update(x, 4);
    expect(meshesOf(ground).filter(({ geometry }, at) => geometry === before[at])).toEqual([]);
    expect(made()).toBe(4);
    listed.mockRestore();
  });

  it("draws the next level until the finest one is built, then the finest (REQ-069)", () => {
    const { ground } = setup();
    const [patch] = meshesOf(ground) as [Mesh];
    const corners = () => {
      const camera = new PerspectiveCamera(60, 1, 0.1, 100);
      camera.position.set(-4, 9, -4);
      camera.rotation.x = -Math.PI / 2;
      camera.updateMatrixWorld(true);
      draw(patch, camera);
      const batch = patch as unknown as { _multiDrawCounts: Int32Array; _multiDrawCount: number };
      return batch._multiDrawCounts.slice(0, batch._multiDrawCount).reduce((a, b) => a + b, 0);
    };
    // One cell of 4 m per square has eight triangles, because its edges keep every point.
    expect(corners()).toBe(4 * 8 * 3);
    ground.update(-4, -4);
    // The patch waits for its upload again.
    expect(ahead(ground)).toEqual([0]);
    expect(corners()).toBe(4 * 2 * 2 * 2 * 3);
    ground.update(-4, -4);
    expect(ahead(ground)).toEqual([1]);
  });

  it("cuts the patches at the edges of the tiles, also when the terrain begins within one", () => {
    // Tiles of 16 m from -12; the terrain begins at -8, so the first patch is a short one.
    const shifted = [-12, 4].map((x0, i) => ({ file: `${i}`, i, j: 0, x0, z0: -8, size: 16 }));
    const ground = createLookGround(flat, {
      rects: shifted,
      overview: new MeshStandardMaterial(),
      tileMaterial: vi.fn(),
      patchCells: [8, 8],
      squareCells: 4,
      lodDistances: [0],
      loadRadius: 1,
      unloadRadius: 5,
    });
    const spans = meshesOf(ground).map(({ geometry, position }) => {
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox as Box3;
      return [position.x + min.x, position.x + max.x];
    });
    expect(spans).toEqual([
      [-8, 4],
      [4, 8],
    ]);
  });

  it("shows only one photo tile on each patch of the real world (REQ-069)", () => {
    const { terrain, groundTiles } = JSON.parse(
      readFileSync(
        new URL("../../../web/public/world/turnerschule/manifest.json", import.meta.url),
        "utf8",
      ),
    ) as { terrain: TerrainGrid; groundTiles: GroundTiles };
    const all = tileRects(groundTiles);
    const { width, height, step, xMin, zMin } = terrain;
    const first = firstCut(terrain, all, PATCH_CELLS);
    for (const { col, row, cols, rows } of groundPatches(width, height, ...PATCH_CELLS, first)) {
      const [west, east] = [xMin + col * step, xMin + (col + cols) * step];
      const [north, south] = [zMin + row * step, zMin + (row + rows) * step];
      for (const { x0, z0, size } of all) {
        const inside = west >= x0 && east <= x0 + size && north >= z0 && south <= z0 + size;
        const apart = east <= x0 || west >= x0 + size || south <= z0 || north >= z0 + size;
        expect(inside || apart, `patch ${col}, ${row}`).toBe(true);
      }
    }
  });

  it("draws no ground where the world has no tile (REQ-069)", () => {
    const ground = createLookGround(flat, {
      rects: [
        { file: "west", i: 0, j: 0, x0: -8, z0: -8, size: 8 },
        { file: "east", i: 1, j: 1, x0: 0, z0: 0, size: 8 },
      ],
      overview: new MeshStandardMaterial(),
      tileMaterial: vi.fn(),
      patchCells: [4, 4],
      squareCells: 4,
      lodDistances: [0],
      loadRadius: 1,
      unloadRadius: 5,
    });
    expect(ground.group.children.map(({ position }) => [position.x, position.z])).toEqual([
      [-4, -4],
      [4, 4],
    ]);
  });

  it("keeps the overview everywhere when there are no tiles (low quality)", () => {
    const overview = new MeshStandardMaterial();
    const tileMaterial = vi.fn();
    const ground = createLookGround(flat, {
      rects: [],
      overview,
      tileMaterial,
      patchCells: [8, 8],
      squareCells: 4,
      lodDistances: [0],
      loadRadius: 600,
      unloadRadius: 800,
    });
    ground.update(0, 0);
    expect(ground.group.children).toHaveLength(1);
    expect(tileMaterial).not.toHaveBeenCalled();
  });

  it("streams only tiles that cover patches and keeps an in-flight request after moving", () => {
    const tileMaterial = vi.fn<(rect: TileRect) => Promise<MeshStandardMaterial>>(
      () => new Promise<MeshStandardMaterial>(() => undefined),
    );
    const ground = createLookGround(flat, {
      rects: [
        { file: "whole", i: 0, j: 0, x0: -8, z0: -8, size: 16 },
        { file: "outside", i: 0, j: 1, x0: -8, z0: 8, size: 16 },
      ],
      overview: new MeshStandardMaterial(),
      tileMaterial,
      patchCells: [8, 8],
      squareCells: 4,
      lodDistances: [0],
      loadRadius: 2,
      unloadRadius: 3,
    });
    ground.update(-6, -6);
    ground.update(6, 6);
    expect(ground.loaded()).toEqual([]);
    expect(tileMaterial.mock.calls.map(([rect]) => rect.file)).toEqual(["whole"]);
  });
});
