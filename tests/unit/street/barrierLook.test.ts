// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059, REQ-033: fences and hedges that look like fences and hedges.
import { BufferGeometry, Float32BufferAttribute, MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";
import {
  barrierLook,
  BOX_VERTICES,
  createBarrierMaterial,
  NO_CUT,
  writeBarrier,
  type BarrierLook,
} from "../../../src/street/barrierLook";
import { barrierPieces, type BarrierPiece, type Stretch } from "../../../src/street/barriers";

const line = (kind: "hedges" | "fences", from: number, h = 1.2, count = 1) => {
  const p = [
    [from, 0],
    [from + 10, 0],
    [from + 10, 5],
  ] as [number, number][];
  const none = { hedges: [], fences: [] };
  const lines = Array.from({ length: count }, (_, i) => ({
    p: p.map(([x, z]): [number, number] => [x, z + 20 * i]),
    h,
  }));
  return barrierPieces({ ...none, [kind]: lines });
};

/** The faces of a box as written: four corners each, as [x, y, z] rounded to mm. */
function faces(piece: BarrierPiece, stretch: Stretch | undefined, look?: BarrierLook) {
  const geometry = new BufferGeometry();
  for (const [name, size] of Object.entries({
    position: 3,
    normal: 3,
    color: 3,
    uv: 2,
    barrier: 4,
  }))
    geometry.setAttribute(name, new Float32BufferAttribute(new Float32Array(40 * size), size));
  const ground = (x: number, z: number) => 3 + x * 0.1 + z * 0;
  writeBarrier(geometry, 20, piece, look ?? barrierLook(piece), ground, stretch);
  const read = (name: string) => {
    const attribute = geometry.getAttribute(name);
    // Nothing is written before the box.
    for (let i = 0; i < 20; i++) expect(attribute.getX(i)).toBe(0);
    return Array.from({ length: 5 }, (_, face) =>
      Array.from({ length: 4 }, (_, corner) =>
        Array.from(
          { length: attribute.itemSize },
          (_, k) => +attribute.getComponent(20 + face * 4 + corner, k).toFixed(3) + 0,
        ),
      ),
    );
  };
  const [sideA, sideB, top, end, start] = read("position");
  return { sideA, sideB, top, end, start, uv: read("uv"), barrier: read("barrier"), read };
}
const ys = (face: number[][] | undefined) => (face ?? []).map(([, y]) => y);
const xs = (face: number[][] | undefined) => (face ?? []).map(([x]) => x);

describe("the look of a mapped line", () => {
  it("is mesh for a fence of a sports ground (REQ-069)", () => {
    const p = [0, 1, 2].map((x): [number, number] => [x, 0]);
    const fences = Array.from({ length: 30 }, (_, i) => ({
      p: p.map(([x]): [number, number] => [x + i, i]),
      h: 4,
      look: "mesh" as const,
    }));
    const pieces = barrierPieces({ hedges: [], fences });
    expect(new Set(pieces.map((piece) => barrierLook(piece).kind))).toEqual(new Set(["mesh"]));
  });
  it("is what the map tells, in the colours of that kind (CR-09)", () => {
    const looks = (look?: "mesh" | "pickets" | "boards" | "bars") =>
      barrierPieces({
        hedges: [],
        fences: Array.from({ length: 60 }, (_, i) => ({
          p: [
            [i, 7],
            [i, 9],
          ] as const,
          h: 1,
          ...(look && { look }),
        })),
      }).map((piece) => barrierLook(piece));
    const colours = (list: readonly BarrierLook[]) =>
      new Set(list.map(({ color }) => color.join()));
    const byChance = looks();
    for (const kind of ["mesh", "pickets", "boards"] as const) {
      const mapped = looks(kind);
      expect(new Set(mapped.map((look) => look.kind))).toEqual(new Set([kind]));
      expect(colours(mapped)).toEqual(colours(byChance.filter((look) => look.kind === kind)));
    }
    // Metal bars: the pattern of the pickets in the colours of the wire.
    const bars = looks("bars");
    expect(new Set(bars.map(({ kind }) => kind))).toEqual(new Set(["pickets"]));
    expect(colours(bars)).toEqual(colours(looks("mesh")));
  });

  it("is one of three fences, the same for the whole line, and every kind occurs", () => {
    const pieces = line("fences", 0, 1, 60);
    const kinds = pieces.map((piece) => barrierLook(piece).kind);
    for (let i = 0; i < pieces.length; i += 2) expect(kinds[i]).toBe(kinds[i + 1]);
    for (const kind of ["boards", "pickets", "mesh"]) {
      const share = kinds.filter((one) => one === kind).length / kinds.length;
      expect(share, kind).toBeGreaterThan(0.15);
      expect(share, kind).toBeLessThan(0.6);
    }
    expect(line("fences", 0, 1, 60).map((piece) => barrierLook(piece).kind)).toEqual(kinds);
  });

  it("is a hedge in a natural green of its own", () => {
    const greens = line("hedges", 0, 1.2, 40).map((piece) => barrierLook(piece));
    expect(new Set(greens.map(({ kind }) => kind))).toEqual(new Set(["hedge"]));
    expect(new Set(greens.map(({ color }) => color.join())).size).toBeGreaterThan(30);
    for (const { color } of greens) {
      const [r, g, b] = color;
      expect(g).toBeGreaterThan(1.3 * r);
      expect(r).toBeGreaterThan(b);
      expect(g).toBeLessThan(0.25);
    }
  });
});

describe("the box of a barrier", () => {
  const [hedge] = line("hedges", 0) as [BarrierPiece];
  const [fence] = line("fences", 0, 1) as [BarrierPiece];
  const look = (kind: BarrierLook["kind"]): BarrierLook => ({ ...barrierLook(fence), kind });

  it("follows the ground at both ends and has its foot in it", () => {
    const { sideA, sideB } = faces(fence, [0, 10], look("boards"));
    // The ground is 3 m at the start and 4 m at the end; the fence is 1 m high.
    const at = (face: number[][] | undefined, x: number) =>
      (face ?? []).filter((corner) => corner[0] === x).map(([, y]) => y);
    for (const side of [sideA, sideB]) {
      expect(at(side, 0).sort()).toEqual([2.7, 4]);
      expect(at(side, 10).sort()).toEqual([3.7, 5]);
    }
  });

  it("is as thick as the line that stops the car, and faces outwards", () => {
    const { sideA, sideB, read } = faces(fence, [0, 10], look("boards"));
    expect((sideA ?? []).map(([, , z]) => z)).toEqual([-0.025, -0.025, -0.025, -0.025]);
    expect((sideB ?? []).map(([, , z]) => z)).toEqual([0.025, 0.025, 0.025, 0.025]);
    const normals = read("normal");
    [sideA, sideB].forEach((face, i) => {
      const [a, b, c] = face as [number[], number[], number[]];
      const edge = (p: number[], q: number[]) => p.map((v, k) => (q[k] as number) - v);
      const [u, v] = [edge(a, b), edge(b, c)] as [number[], number[]];
      const [ux = 0, uy = 0] = u;
      const [vx = 0, vy = 0] = v;
      // The corners run anticlockwise seen from the side that the normal points to.
      expect(Math.sign(ux * vy - uy * vx)).toBe(normals[i]?.[0]?.[2]);
    });
  });

  it("keeps its usual thickness when it is too low to stop a car", () => {
    const width = (kind: "hedges" | "fences") => {
      const [low] = line(kind, 0, 0.15) as [BarrierPiece];
      expect(low.halfWidth).toBeUndefined();
      return faces(low, [0, 10], look("boards")).sideB?.map(([, , z]) => z);
    };
    expect(width("fences")).toEqual([0.025, 0.025, 0.025, 0.025]);
    expect(width("hedges")).toEqual([0.4, 0.4, 0.4, 0.4]);
  });

  it("measures the pattern in metres along the piece and up from the ground", () => {
    const { uv, barrier } = faces(fence, [2, 7], look("pickets"));
    const [side] = uv;
    expect(new Set((side ?? []).map(([along]) => along))).toEqual(new Set([2, 7]));
    expect(new Set((side ?? []).map(([, up]) => up))).toEqual(new Set([-0.3, 1]));
    expect(barrier[0]?.[0]?.[1]).toBe(1);
  });

  it("has no top and no ends where one looks between the pickets or the wires", () => {
    for (const kind of ["pickets", "mesh"] as const) {
      const { top, end, start } = faces(fence, [0, 10], look(kind));
      for (const face of [top, end, start]) expect(new Set((face ?? []).map(String)).size).toBe(1);
    }
    const { top, end, start } = faces(fence, [0, 10], look("boards"));
    for (const face of [top, end, start]) expect(new Set((face ?? []).map(String)).size).toBe(4);
  });

  it("lets the leaves of a hedge stand over its top, and leans its sides in", () => {
    const { sideA, sideB, top } = faces(hedge, [0, 10]);
    expect(Math.max(...(ys(sideA) as number[]))).toBeCloseTo(4 + 1.2 + 0.14, 3);
    expect(Math.max(...(ys(top) as number[]))).toBeCloseTo(4 + 1.2 - 0.04, 3);
    const widths = (sideB ?? []).map(([, , z]) => z as number);
    expect(Math.max(...widths)).toBe(0.4);
    expect(Math.min(...widths)).toBeCloseTo(0.33, 3);
  });

  it("marks an end that was torn, and only that one", () => {
    const ends = (stretch: Stretch) => faces(hedge, stretch).barrier[0]?.[0]?.slice(2);
    expect(ends([0, 10])).toEqual([-NO_CUT, NO_CUT]);
    expect(ends([0, 4])).toEqual([-NO_CUT, 4]);
    expect(ends([6, 10])).toEqual([6, NO_CUT]);
    expect(ends([3, 7])).toEqual([3, 7]);
    // The dark inside of a hedge shows behind its torn leaves; broken boards have no end face.
    const { end, start, barrier } = faces(hedge, [0, 4]);
    expect(new Set(xs(end))).toEqual(new Set([3.82]));
    expect(new Set(xs(start))).toEqual(new Set([0]));
    expect(Math.floor(barrier[3]?.[0]?.[0] as number)).toBe(5);
    expect(Math.floor(barrier[4]?.[0]?.[0] as number)).toBe(4);
    const boards = faces(fence, [0, 4], look("boards"));
    expect(new Set((boards.end ?? []).map(String)).size).toBe(1);
    expect(new Set((boards.start ?? []).map(String)).size).toBe(4);
  });

  it("shrinks to a point without a stretch", () => {
    const all = faces(hedge, undefined);
    const corners = [all.sideA, all.sideB, all.top, all.end, all.start].flat();
    expect(new Set(corners.map(String)).size).toBe(1);
    expect(BOX_VERTICES).toBe(20);
  });
});

it("draws the pattern in the fragment shader of one opaque material", () => {
  const material = createBarrierMaterial();
  expect(material).toBeInstanceOf(MeshStandardMaterial);
  // Smooth gaps by the samples of a pixel: no blending, no sorting, no second draw call.
  expect([material.transparent, material.alphaToCoverage]).toEqual([false, true]);
  const shader = {
    vertexShader:
      "#include <common>\n#include <batching_pars_vertex>\n#include <batching_vertex>\n#include <begin_vertex>",
    fragmentShader: "#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>",
  };
  material.onBeforeCompile(shader as never, {} as never);
  expect(shader.vertexShader).toContain("attribute vec4 barrier;");
  expect(shader.vertexShader).toContain("vPlace = uv;");
  // REQ-073: the squares of the mesh never move, so the shader looks up no matrix.
  expect(shader.vertexShader).toContain("mat4 batchingMatrix = mat4( 1.0 );");
  // Not interpolated: a rounding error of the seed would give each pixel its own leaf and board.
  for (const text of [shader.vertexShader, shader.fragmentShader])
    expect(text).toContain("flat varying vec4 vBarrier;");
  expect(shader.fragmentShader).toContain("#include <color_fragment>\n");
  expect(shader.fragmentShader).toContain("if (kind > 0)");
  expect(shader.fragmentShader).toContain("normal = normalize(normal + ");
  expect(material.customProgramCacheKey()).toBe("Street furniture");
});
