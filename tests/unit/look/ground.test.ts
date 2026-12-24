// SPDX-License-Identifier: GPL-3.0-or-later
import { LOD, Mesh, MeshStandardMaterial, Texture, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { parseTerrain, type TerrainGrid } from "../../../src/game/terrainHeight";
import { tileRects, type TileRect } from "../../../src/look/format2";
import { createLookGround, patchGeometry } from "../../../src/look/ground";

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

describe("patchGeometry", () => {
  it("has one vertex per grid point, in world X and Z", () => {
    const geometry = patchGeometry(slope, { col: 0, row: 0, cols: 4, rows: 4 }, 1);
    const position = geometry.getAttribute("position");
    expect(position.count).toBe(25);
    expect([position.getX(0), position.getY(0), position.getZ(0)]).toEqual([-4, 5, -4]);
    expect([position.getX(24), position.getY(24), position.getZ(24)]).toEqual([4, 9, 4]);
    expect(geometry.index?.count).toBe(4 * 4 * 6);
  });

  it("faces up and splits each cell along the south-west to north-east diagonal", () => {
    const geometry = patchGeometry(slope, { col: 0, row: 0, cols: 1, rows: 1 }, 1);
    // Vertices: 0 north-west, 1 north-east, 2 south-west, 3 south-east.
    expect(Array.from(geometry.index?.array ?? [])).toEqual([0, 2, 1, 2, 3, 1]);
  });

  it("tilts the normals away from the uphill side", () => {
    const geometry = patchGeometry(slope, { col: 0, row: 0, cols: 4, rows: 4 }, 1);
    const normal = geometry.getAttribute("normal");
    const length = Math.hypot(0.5, 1);
    expect(normal.getX(12)).toBeCloseTo(-0.5 / length, 6);
    expect(normal.getY(12)).toBeCloseTo(1 / length, 6);
    expect(normal.getZ(12)).toBeCloseTo(0, 6);
  });

  it("drapes the overview image over the grid, north row at the top", () => {
    const geometry = patchGeometry(slope, { col: 0, row: 0, cols: 4, rows: 4 }, 1);
    const uv = geometry.getAttribute("uv");
    expect([uv.getX(0), uv.getY(0)]).toEqual([0, 1]);
    expect([uv.getX(24), uv.getY(24)]).toEqual([1, 0]);
  });

  it("skips grid points for a coarser level but keeps the patch edges", () => {
    const geometry = patchGeometry(slope, { col: 0, row: 0, cols: 3, rows: 4 }, 2);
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
      const geometry = patchGeometry(uneven, patch, stride);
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
    const geometry = patchGeometry(terrain, { col: 0, row: 0, cols: 6, rows: 6 }, 2);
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

function meshesOf(ground: ReturnType<typeof createLookGround>) {
  return ground.group.children.map((lod) => lod.children as (Object3D & Pick<Mesh, "material">)[]);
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
      patchCells: 4,
      lodDistances: [0, 10],
      loadRadius: 1,
      unloadRadius: 5,
    });
    return { overview, made, release, tileMaterial, ground };
  }

  it("builds one LOD per patch with a mesh per level, all on the overview", () => {
    const { ground, overview } = setup();
    expect(ground.group.children).toHaveLength(4);
    expect(ground.group.children.every((child) => child instanceof LOD)).toBe(true);
    const lod = ground.group.children[0] as LOD;
    expect(lod.levels.map(({ distance }) => distance)).toEqual([0, 10]);
    expect(lod.position.toArray()).toEqual([-4, 0, -4]);
    for (const meshes of meshesOf(ground)) {
      expect(meshes).toHaveLength(2);
      expect(meshes.every((mesh) => mesh.material === overview && mesh.receiveShadow)).toBe(true);
    }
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
    expect(first?.every((mesh) => mesh.material === made[0])).toBe(true);
    expect(second?.every((mesh) => mesh.material !== made[0])).toBe(true);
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
    expect(meshesOf(ground)[0]?.every((mesh) => mesh.material === overview)).toBe(true);
    expect([disposeMaterial.mock.calls.length, disposeMap.mock.calls.length]).toEqual([1, 1]);
  });

  it("frees a tile that arrives after the focus has left it", async () => {
    const { ground, made, release, overview } = setup();
    ground.update(-6, -6);
    ground.update(6, 6);
    release();
    await ground.settled();
    const late = made.find(({ name }) => name === "g/0_0.webp") as MeshStandardMaterial;
    expect(meshesOf(ground)[0]?.every((mesh) => mesh.material === overview)).toBe(true);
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
      patchCells: 4,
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
      patchCells: 4,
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
    const onScreen = () =>
      meshesOf(ground).filter((meshes) => meshes.every(({ material }) => material !== overview));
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
      patchCells: 4,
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
      patchCells: 4,
      lodDistances: [0, 10, 20],
      loadRadius: 1,
      unloadRadius: 5,
    });
    const vertices = (patch: number) =>
      meshesOf(ground)[patch]?.map(
        (mesh) => (mesh as unknown as Mesh).geometry.getAttribute("position").count,
      );
    // Until then the next level stands in for it: 9 grid points, and 12 more for the edges.
    expect(vertices(0)).toEqual([21, 21, 17]);
    ground.update(0, 0);
    expect(vertices(0)).toEqual([25, 21, 17]);
    // Patches 0 to 4 have their middle within 40 m; 5 is the one ahead that each check builds.
    const built = () =>
      Array.from({ length: 100 }, (_, n) => n).filter((n) => vertices(n)?.[0] === 25);
    expect(built()).toEqual([0, 1, 2, 3, 4, 5]);
    ground.update(16, 0);
    expect(built()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(vertices(99)).toEqual([21, 21, 17]);
    // Patch 99 has its middle at x = 796. It is ready 30 m before the level is drawn.
    ground.update(796 - 10 - 121, 4);
    expect(vertices(99)).toEqual([21, 21, 17]);
    ground.update(796 - 10 - 30, 4);
    expect(vertices(99)).toEqual([25, 21, 17]);
  });

  it("draws no ground where the world has no tile (REQ-069)", () => {
    const ground = createLookGround(flat, {
      rects: [
        { file: "west", i: 0, j: 0, x0: -8, z0: -8, size: 8 },
        { file: "east", i: 1, j: 1, x0: 0, z0: 0, size: 8 },
      ],
      overview: new MeshStandardMaterial(),
      tileMaterial: vi.fn(),
      patchCells: 4,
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
      patchCells: 8,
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
      patchCells: 8,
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
