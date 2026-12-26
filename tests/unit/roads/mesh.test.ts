// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  RepeatWrapping,
  ShaderLib,
  SRGBColorSpace,
  Texture,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { parseTerrain } from "../../../src/game/terrainHeight";
import { createRoadMount, type RoadBatch, type RoadViewReply } from "../../../src/roads/batches";
import { parseRoads } from "../../../src/roads/format";
import {
  ROAD_FADE,
  ROAD_MATERIALS,
  createRoadMaterials,
  patchShader,
  uploadRoadTextures,
} from "../../../src/roads/materials";
import { ROAD_KEEP, ROAD_PREFETCH, createRoads, createRoadView } from "../../../src/roads/mesh";
import { findGap } from "../../../src/roads/surface";
import { bumpyField, fixtureBuffer } from "./fixture";

describe("createRoadMaterials", () => {
  it("pulls every surface towards the camera, paint the most", () => {
    const materials = createRoadMaterials({});
    for (const name of ["asphalt", "paving", "concrete", "paint", "grass"] as const) {
      expect(materials[name]).toBeInstanceOf(MeshStandardMaterial);
      expect(materials[name].polygonOffset).toBe(true);
      expect(materials[name].polygonOffsetFactor).toBeLessThan(0);
      expect(materials[name].map).toBeNull();
    }
    expect(materials.paint.polygonOffsetUnits).toBeLessThan(materials.asphalt.polygonOffsetUnits);
  });

  it("repeats a texture and reads it as sRGB", () => {
    const texture = new Texture();
    const materials = createRoadMaterials({ asphalt: texture });
    expect(materials.asphalt.map).toBe(texture);
    expect(texture.wrapS).toBe(RepeatWrapping);
    expect(texture.wrapT).toBe(RepeatWrapping);
    expect(texture.colorSpace).toBe(SRGBColorSpace);
    expect(materials.asphalt.color.getHex()).toBe(0xe0e0e0);
    expect(materials.asphalt.roughness).toBe(0.92);
    expect(texture.anisotropy).toBe(8);
  });

  it("uploads each road picture once, also of surfaces not in view yet (REQ-073)", () => {
    const [asphalt, paving] = [new Texture(), new Texture()];
    const uploads: Texture[] = [];
    const materials = createRoadMaterials({ asphalt, paving });
    uploadRoadTextures(materials, (texture) => uploads.push(texture));
    expect(uploads).toEqual([asphalt, paving]);
  });

  it("adds wear and resurfaced patches to vehicle asphalt and keeps the tyre tracks", () => {
    const asphalt = { ...ShaderLib.standard, uniforms: {} };
    patchShader(asphalt, ROAD_MATERIALS.asphalt, false);
    expect(asphalt.fragmentShader).toContain("if (halfWidth > 0.0) {");
    expect(asphalt.fragmentShader).toContain("float repair = roadRepair(vRoadWorld.xz);");
    expect(asphalt.fragmentShader).toContain(
      "diffuseColor.rgb *= 1.0 + 0.14 * wear - 0.24 * repair;",
    );
    expect(asphalt.fragmentShader).toContain("track *= 1.0 - 0.65 * repair;");
    expect(asphalt.fragmentShader).toContain("diffuseColor.rgb *= 1.0 - 0.19 * track;");
    expect(asphalt.fragmentShader).toContain("diffuseColor.rgb *= 1.1;");
    const paving = { ...ShaderLib.standard, uniforms: {} };
    patchShader(paving, ROAD_MATERIALS.paving, false);
    expect(paving.fragmentShader).not.toContain("roadRepair");
  });

  it("adds the paving and distance fade to the standard shader", () => {
    const material = createRoadMaterials({}, true).paving;
    const shader = { ...ShaderLib.standard, uniforms: {} };
    // Blended into the photo: dropped pixels broke the street up into dots, seen from the air.
    expect([material.transparent, material.depthWrite]).toEqual([true, true]);
    expect(material.alphaHash).toBe(false);
    expect(material.customProgramCacheKey()).toBe("roads-paving-true");
    // Three.js calls this hook with the program source before it compiles the material.
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.uniforms).toEqual({
      roadRepeat: { value: [1.5, 1.8] },
      roadDesaturate: { value: 0.75 },
    });
    expect(shader.vertexShader).toContain("vRoadWorld = (modelMatrix");
    expect(shader.fragmentShader).toContain("float slab = roadHash");
    expect(shader.fragmentShader).toContain("smoothstep(85.0, 115.0");

    const opaque = createRoadMaterials({}).concrete;
    expect(opaque.transparent).toBe(false);
    patchShader({ ...ShaderLib.standard, uniforms: {} }, ROAD_MATERIALS.concrete, false);
    const vertexShader = "#include <batching_pars_vertex>\n#include <batching_vertex>";
    const broken = { vertexShader, fragmentShader: "", uniforms: {} };
    expect(() => patchShader(broken, ROAD_MATERIALS.asphalt, false)).toThrow("Shader anchor");
  });
});

const names = (batches: readonly RoadBatch[]) => batches.map(({ material }) => material);
const ALL = ["asphalt", "concrete", "paint", "paving"];

describe("createRoads", () => {
  it("merges each material across tiles and joins kerb faces into the concrete", () => {
    const batches = createRoads(parseRoads(fixtureBuffer()), bumpyField());
    expect(names(batches)).toEqual(ALL);
    for (const { positions, normals, uv, index } of batches) {
      expect(positions.length).toBeGreaterThan(0);
      expect(normals).toHaveLength(positions.length);
      expect(uv).toHaveLength((2 * positions.length) / 3);
      expect(index).toBeInstanceOf(Uint16Array);
    }
    const [asphalt, concrete] = batches as [RoadBatch, RoadBatch];
    expect(concrete.normals.some((y, i) => i % 3 === 1 && y === 0)).toBe(true);
    // World-space UVs: u = x / repeat for the surfaces.
    const [x = 0, , z = 0] = asphalt.positions;
    expect(asphalt.uv[0]).toBeCloseTo(x / ROAD_MATERIALS.asphalt.repeat, 5);
    expect(asphalt.uv[1]).toBeCloseTo(-z / ROAD_MATERIALS.asphalt.repeat, 5);
  });

  it("has the normals that Three.js computes", () => {
    for (const batch of createRoads(parseRoads(fixtureBuffer()), bumpyField())) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(batch.positions, 3));
      geometry.setIndex(new BufferAttribute(batch.index, 1));
      geometry.computeVertexNormals();
      const expected = geometry.getAttribute("normal").array;
      expect(Math.max(...batch.normals.map((n, i) => Math.abs(n - (expected[i] ?? 9))))).toBe(0);
    }
  });

  it("numbers the corners with 32 bits when 16 are too few", () => {
    const flat = parseTerrain(
      { width: 2, height: 2, xMin: 0, zMin: 0, step: 400, heightUnit: 1 },
      new ArrayBuffer(8),
    );
    const triangles = (count: number) => {
      const corner = (i: number) => {
        const t = Math.floor(i / 6);
        const [x, z] = [1 + (t % 150) * 2, 1 + Math.floor(t / 150) * 2];
        return [x, z, x, z + 1, x + 1, z][i % 6] as number;
      };
      return {
        material: "grass",
        x: 0,
        z: 0,
        positions: Float32Array.from({ length: 6 * count }, (_, i) => corner(i)),
        lifts: new Float32Array(3 * count),
        indices: Uint32Array.from({ length: 3 * count }, (_, i) => i),
      } as const;
    };
    const indexOf = (count: number) =>
      createRoads({ meshes: [triangles(count)], edges: [] }, flat)[0]?.index;
    expect(indexOf(21_845)).toBeInstanceOf(Uint16Array);
    expect(indexOf(21_846)).toBeInstanceOf(Uint32Array);
  });

  it("skips a tile with no triangles and leaves out the kerb faces without kerbs", () => {
    const roads = parseRoads(fixtureBuffer());
    const first = roads.meshes[0];
    if (!first) throw new Error("The fixture has no meshes.");
    // The empty tile has a material of its own, so a batch for it would show up.
    const other = first.material === "grass" ? "paving" : "grass";
    const empty = { ...first, material: other, indices: new Uint32Array() } as const;
    expect(names(createRoads({ meshes: [empty, first], edges: [] }, bumpyField()))).toEqual([
      first.material,
    ]);
  });

  it("builds nothing for an empty file", () => {
    expect(createRoads({ meshes: [], edges: [] }, bumpyField())).toEqual([]);
  });

  it("still builds a kerb when its last point has no z coordinate", () => {
    const edge = {
      points: new Float32Array([0, 0, 1]),
      tops: new Float32Array([0.25, 0.25]),
      bottom: 0,
    };
    const flat = parseTerrain(
      { width: 2, height: 2, xMin: 0, zMin: 0, step: 2, heightUnit: 1 },
      new ArrayBuffer(8),
    );
    const view = createRoadView({ tileSize: 2, meshes: [], edges: [edge], stats: {} }, flat);
    const kerb = view.update(0, 0)?.add[0]?.batches[0];
    expect(kerb?.material).toBe("concrete");
    expect(kerb?.positions).toEqual(new Float32Array([0, 0.25, 0, 0, 0, 0, 1, 0.25, 0, 1, 0, 0]));
    expect(kerb?.index).toEqual(new Uint16Array([1, 3, 2, 1, 2, 0]));
  });

  it("gives the corners of a lowered kerb no direction, because no face uses them", () => {
    const run = {
      points: new Float32Array([0, 0, 0.5, 0, 1, 0, 1.5, 0]),
      // The kerb goes down to the road at 0.5 m and stays there.
      tops: new Float32Array([0.25, 0, 0, 0]),
      bottom: 0,
    };
    const flat = parseTerrain(
      { width: 2, height: 2, xMin: 0, zMin: 0, step: 2, heightUnit: 1 },
      new ArrayBuffer(8),
    );
    const [kerb] = createRoads({ meshes: [], edges: [run] }, flat) as [RoadBatch];
    expect(kerb.index).toHaveLength(3);
    const at = (corner: number) => [...kerb.normals.slice(3 * corner, 3 * corner + 3)];
    for (const corner of kerb.index) expect(at(corner).map(Math.abs)).toEqual([0, 0, 1]);
    for (const corner of [4, 5, 6, 7]) expect(at(corner)).toEqual([0, 0, 0]);
  });

  it("sorts the triangles of a batch by square and gives each square its box (REQ-073)", () => {
    const flat = parseTerrain(
      { width: 2, height: 2, xMin: 0, zMin: 0, step: 400, heightUnit: 1 },
      new ArrayBuffer(8),
    );
    const at = (x: number, z: number) => [x, z, x, z + 1, x + 1, z];
    const mesh = {
      material: "grass",
      x: 0,
      z: 0,
      positions: new Float32Array([...at(1, 1), ...at(70, 1), ...at(5, 5)]),
      lifts: new Float32Array(9).fill(0.5),
      indices: Uint32Array.from({ length: 9 }, (_, i) => i),
    } as const;
    const [grass] = createRoads({ meshes: [mesh], edges: [] }, flat) as [RoadBatch];
    expect(grass.cells.map(({ x, z, start, count }) => [x, z, start, count])).toEqual([
      [0, 0, 0, 6],
      [2, 0, 6, 3],
    ]);
    expect(grass.cells.map(({ box }) => box)).toEqual([
      [1, 0.5, 1, 6, 0.5, 6],
      [70, 0.5, 1, 71, 0.5, 2],
    ]);
    const firstX = (corner: number) => grass.positions[3 * (grass.index[corner] ?? NaN)] ?? NaN;
    expect([0, 3, 6].map((corner) => Math.floor(firstX(corner) / 32))).toEqual([0, 0, 2]);
  });

  describe("the tiles around the camera (REQ-073)", () => {
    const flat = parseTerrain(
      { width: 2, height: 2, xMin: -5000, zMin: -5000, step: 10_000, heightUnit: 1 },
      new ArrayBuffer(8),
    );
    /** One triangle in the tile that starts at x, 100 m wide. */
    const tile = (x: number) =>
      ({
        material: "asphalt",
        x,
        z: 0,
        positions: new Float32Array([x + 1, 1, x + 1, 2, x + 2, 1]),
        lifts: new Float32Array(3),
        indices: new Uint32Array([0, 1, 2]),
      }) as const;
    const kerb = (x: number) => ({
      points: new Float32Array([x + 1, 5, x + 9, 5]),
      tops: new Float32Array([0.1, 0.1]),
      bottom: 0,
    });
    const roads = {
      tileSize: 100,
      meshes: [0, 100, 200, 300, 400].map(tile),
      edges: [kerb(0), kerb(100)],
      stats: {},
    };
    const keys = (reply: RoadViewReply) => reply && [reply.add.map(({ key }) => key), reply.drop];

    it("sends every tile in sight at once, with its kerbs, and then one more per step", () => {
      expect([ROAD_FADE.end, ROAD_PREFETCH, ROAD_KEEP]).toEqual([115, 175, 215]);
      const view = createRoadView(roads, flat);
      const first = view.update(5, 5);
      // The place may move 10 m before the next question, so 10 + 115 m are in sight.
      expect(keys(first)).toEqual([["0,0", "1,0"], []]);
      expect(first?.add.map(({ batches }) => names(batches))).toEqual([
        ["asphalt", "concrete"],
        ["asphalt", "concrete"],
      ]);
      expect(view.update(9, 9)).toBeNull();
      // The next tile starts 190 m away from the first square and 170 m from the third.
      expect(view.update(15, 5)).toBeNull();
      expect(keys(view.update(25, 5))).toEqual([["2,0"], []]);
      expect(view.update(35, 5)).toBeNull();
    });

    it("sends what stands once and drops only the tiles far behind", () => {
      const view = createRoadView(roads, flat);
      const sent = [];
      const dropped = [];
      for (let x = 5; x < 400; x += 10) {
        const reply = view.update(x, 5);
        sent.push(...(reply?.add ?? []).map(({ key }) => key));
        dropped.push(...(reply?.drop ?? []));
      }
      expect(sent).toEqual(["0,0", "1,0", "2,0", "3,0", "4,0"]);
      expect(dropped).toEqual(["0,0"]);
      // Tile 0 ends at 100 m: it goes when the square starts more than 215 m behind it.
      expect(keys(view.update(5, 5))).toEqual([["0,0"], ["3,0", "4,0"]]);
    });

    it("answers with nothing away from the roads", () => {
      const view = createRoadView(roads, flat);
      expect(view.update(3000, 3000)).toBeNull();
      expect(keys(view.update(5, 5))).toEqual([["0,0", "1,0"], []]);
      expect(keys(view.update(3000, 3000))).toEqual([[], ["0,0", "1,0"]]);
    });
  });
});

describe("createRoadMount", () => {
  const triangles = (mesh: Mesh, camera: PerspectiveCamera) => {
    camera.updateMatrixWorld(true);
    mesh.onBeforeRender(
      ...([undefined, undefined, camera] as unknown as Parameters<Mesh["onBeforeRender"]>),
    );
    const batch = mesh as unknown as { _multiDrawCounts: Int32Array; _multiDrawCount: number };
    const counts = batch._multiDrawCounts.slice(0, batch._multiDrawCount);
    return counts.reduce((sum, count) => sum + count / 3, 0);
  };

  const meshesOf = ({ children }: Group) =>
    children.filter((child): child is Mesh => child instanceof Mesh);
  const fixture = () => createRoads(parseRoads(fixtureBuffer()), bumpyField());
  /** The fixture, moved east, as another tile. */
  const moved = (metres: number) =>
    fixture().map((batch) => ({
      ...batch,
      positions: batch.positions.map((value, i) => (i % 3 ? value : value + metres)),
      cells: batch.cells.map((cell) => {
        const [x0, y0, z0, x1, y1, z1] = cell.box;
        return { ...cell, box: [x0 + metres, y0, z0, x1 + metres, y1, z1] as typeof cell.box };
      }),
    }));
  const above = () => {
    const camera = new PerspectiveCamera(90, 1, 0.1, 3000);
    camera.position.set(20, 100, 0);
    camera.rotation.x = -Math.PI / 2;
    return camera;
  };
  /** All values of the corners that a picture from above draws, sorted. */
  const corners = (mesh: Mesh) => {
    triangles(mesh, above());
    const { attributes, index } = mesh.geometry;
    const batch = mesh as unknown as Record<"_multiDrawStarts" | "_multiDrawCounts", Int32Array> & {
      _multiDrawCount: number;
    };
    const drawn = Array.from({ length: batch._multiDrawCount }, (_, part) => {
      const start = (batch._multiDrawStarts[part] as number) / 4;
      return Array.from(
        index?.array.slice(start, start + (batch._multiDrawCounts[part] as number)) ?? [],
      );
    });
    return cornersOf(drawn.flat(), (name) => attributes[name]?.array);
  };
  const cornersOf = (
    index: Iterable<number>,
    read: (name: string) => ArrayLike<number> | undefined,
  ) =>
    Array.from(index, (vertex) =>
      ["position", "normal", "uv", "across"]
        .flatMap((name) => {
          const size = name === "position" || name === "normal" ? 3 : 2;
          return Array.from({ length: size }, (_, k) => read(name)?.[size * vertex + k] ?? 0);
        })
        .join(),
    ).sort();
  const expected = (batches: readonly RoadBatch[]) =>
    batches
      .flatMap((batch) =>
        cornersOf(
          batch.index,
          (name) =>
            ({
              position: batch.positions,
              normal: batch.normals,
              uv: batch.uv,
              across: batch.across,
            })[name],
        ),
      )
      .sort();
  /** The places that wait for their upload, per buffer; then pretends that they were uploaded. */
  const upload = ({ geometry: { attributes, index } }: Mesh) =>
    [attributes.position, attributes.normal, attributes.uv, index].map((buffer) => {
      const { updateRanges, itemSize, onUploadCallback } = buffer as BufferAttribute;
      const places = updateRanges.map(({ start, count }) => [start / itemSize, count / itemSize]);
      onUploadCallback();
      return places;
    });

  it("keeps one mesh per material, however many tiles there are (REQ-073)", () => {
    const materials = createRoadMaterials({});
    const target = new Group();
    const mount = createRoadMount(target, materials);
    mount({ add: [{ key: "a", batches: fixture() }], drop: [] });
    mount({ add: [{ key: "b", batches: moved(40) }], drop: [] });
    expect(target.children.map(({ name }) => name)).toEqual(ALL.map((name) => `roads ${name}`));
    const meshes = meshesOf(target);
    expect(meshes.map(({ material }) => material)).toEqual([
      ...[materials.asphalt, materials.concrete, materials.paint, materials.paving],
    ]);
    expect(meshes.every((mesh) => mesh.receiveShadow && !mesh.frustumCulled)).toBe(true);
    meshes.forEach((mesh, at) => {
      expect(corners(mesh)).toEqual(
        expected([fixture()[at] as RoadBatch, moved(40)[at] as RoadBatch]),
      );
    });
  });

  it("blends the surfaces before all other see-through things, and the paint last (REQ-079)", () => {
    const orders = (fade: boolean) => {
      const target = new Group();
      const batches = fixture();
      createRoadMount(
        target,
        createRoadMaterials({}, fade),
      )({
        add: [{ key: "a", batches }],
        drop: [],
      });
      return target.children.map(({ name, renderOrder }) => [name, renderOrder]);
    };
    expect(orders(true)).toEqual([
      ["roads asphalt", -3],
      ["roads concrete", -3],
      ["roads paint", -2],
      ["roads paving", -3],
    ]);
    // A surface that never fades, such as a pitch, stays among the solid things.
    expect(orders(false).map(([, order]) => order)).toEqual([0, 0, 0, 0]);
  });

  it("uploads only a new tile, in the place of one that is gone (REQ-073)", () => {
    const target = new Group();
    const mount = createRoadMount(target, createRoadMaterials({}));
    const [asphalt] = fixture() as [RoadBatch];
    const [vertices, values] = [asphalt.positions.length / 3, asphalt.index.length];
    mount({ add: [{ key: "a", batches: fixture() }], drop: [] });
    const mesh = target.children[0] as Mesh;
    const { geometry } = mesh;
    // The first upload takes whole buffers. It leaves nothing to upload a second time.
    upload(mesh);
    expect(upload(mesh)).toEqual([[], [], [], []]);
    const second = [[vertices, vertices]];
    mount({ add: [{ key: "b", batches: moved(40) }], drop: [] });
    expect(upload(mesh)).toEqual([second, second, second, [[values, values]]]);
    const first = [[0, vertices]];
    mount({ add: [{ key: "c", batches: moved(20) }], drop: ["a"] });
    expect(upload(mesh)).toEqual([first, first, first, [[0, values]]]);
    expect(mesh.geometry).toBe(geometry);
    expect(corners(mesh)).toEqual(expected([moved(20)[0] as RoadBatch, moved(40)[0] as RoadBatch]));
    mount({ add: [], drop: ["b", "c"] });
    expect(upload(mesh)).toEqual([[], [], [], []]);
    expect(triangles(mesh, above())).toBe(0);
  });

  it("has room for three times the first tiles, so a drive uploads no whole buffer (REQ-073)", () => {
    const target = new Group();
    const mount = createRoadMount(target, createRoadMaterials({}));
    const tile = (metres: number) => ({ key: `${metres}`, batches: moved(metres) });
    mount({ add: [tile(0), tile(20)], drop: [] });
    const mesh = target.children[0] as Mesh;
    const { geometry } = mesh;
    const vertices = (fixture()[0] as RoadBatch).positions.length / 3;
    expect(geometry.attributes.position?.count).toBe(6 * vertices);
    upload(mesh);
    for (const place of [2, 3, 4, 5]) {
      mount({ add: [tile(20 * place)], drop: [] });
      expect(upload(mesh)[0]).toEqual([[place * vertices, vertices]]);
    }
    expect(mesh.geometry).toBe(geometry);
  });

  it("makes larger buffers when a tile does not fit and frees the old ones", () => {
    const target = new Group();
    const mount = createRoadMount(target, createRoadMaterials({}));
    mount({ add: [{ key: "a", batches: fixture() }], drop: [] });
    const mesh = target.children[0] as Mesh;
    const disposed = vi.fn();
    mesh.geometry.addEventListener("dispose", disposed);
    mount({ add: [{ key: "b", batches: moved(40) }], drop: [] });
    mount({ add: [{ key: "c", batches: moved(20) }], drop: ["a"] });
    mount({ add: [{ key: "d", batches: moved(-10) }], drop: [] });
    expect(disposed).not.toHaveBeenCalled();
    mount({ add: [{ key: "e", batches: moved(60) }], drop: [] });
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(corners(mesh)).toEqual(
      expected([moved(40), moved(20), moved(-10), moved(60)].map(([batch]) => batch as RoadBatch)),
    );
    mount({ add: [{ key: "f", batches: moved(80) }], drop: [] });
    expect(disposed).toHaveBeenCalledTimes(1);
  });

  it("gives a tile of paths no tyre tracks, also in a place that had them", () => {
    const target = new Group();
    const mount = createRoadMount(target, createRoadMaterials({}));
    const [asphalt] = fixture() as [RoadBatch];
    const path = { ...asphalt, across: undefined };
    mount({ add: [{ key: "a", batches: [asphalt] }], drop: [] });
    expect(corners(meshesOf(target)[0] as Mesh)).toEqual(expected([asphalt]));
    mount({ add: [{ key: "b", batches: [path] }], drop: ["a"] });
    expect(corners(meshesOf(target)[0] as Mesh)).toEqual(expected([path]));
  });

  it("draws only squares in view that have not faded out (REQ-073)", () => {
    const batches = createRoads(parseRoads(fixtureBuffer()), bumpyField());
    const target = new Group();
    createRoadMount(target, createRoadMaterials({}))({ add: [{ key: "a", batches }], drop: [] });
    const asphalt = target.children[0] as Mesh;
    const whole = (batches[0]?.index.length ?? 0) / 3;
    const camera = new PerspectiveCamera(60, 1, 0.1, 3000);
    camera.position.set(0, 90, 0);
    camera.rotation.x = -Math.PI / 2;
    expect(triangles(asphalt, camera)).toBe(whole);
    camera.position.set(0, 14, 20);
    camera.rotation.set(0, Math.PI, 0);
    const south = triangles(asphalt, camera);
    expect(south).toBeGreaterThan(0);
    expect(south).toBeLessThan(whole);
    camera.rotation.y = 0;
    camera.position.set(0, 14, 1000);
    expect(triangles(asphalt, camera)).toBe(0);
  });
});

describe("findGap", () => {
  const parts = [
    { start: 10, count: 5 },
    { start: 2, count: 4 },
  ];
  it("finds the first gap that is long enough", () => {
    expect(findGap(parts, 2, 20)).toBe(0);
    expect(findGap(parts, 4, 20)).toBe(6);
    expect(findGap(parts, 5, 20)).toBe(15);
    expect(findGap(parts, 6, 20)).toBe(-1);
    expect(findGap([], 6, 6)).toBe(0);
    expect(findGap([], 1, 0)).toBe(-1);
  });
});
