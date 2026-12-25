// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Box3,
  BufferGeometry,
  Float32BufferAttribute,
  Frustum,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Uint16BufferAttribute,
  Uint32BufferAttribute,
  Vector3,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { sortByCell } from "../../../src/look/cells";
import { plainBatching } from "../../../src/look/plainBatching";
import { cullRanges } from "../../../src/look/ranges";

const at = (x: number, z: number) => [x, 0, z, x + 3, 0, z, x, 0, z + 3];

/** A mesh with one triangle per square of 100 m. */
function field(places: readonly (readonly [number, number])[], short = false) {
  const positions = places.flatMap(([x, z]) => at(x, z));
  const { index, cells } = sortByCell(positions, undefined, 100);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(new (short ? Uint16BufferAttribute : Uint32BufferAttribute)(index, 1));
  return { mesh: new Mesh(geometry), cells };
}

/** Looks along -z from (x, 2, z). */
function lookNorth(x: number, z: number) {
  const camera = new PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.set(x, 2, z);
  camera.updateMatrixWorld();
  return camera;
}

type Drawn = Mesh & {
  _multiDrawStarts: Int32Array;
  _multiDrawCounts: Int32Array;
  _multiDrawCount: number;
};
/** What three.js would draw: the first byte and the length of each range. */
function draw(mesh: Mesh, camera: PerspectiveCamera) {
  const drawn = mesh as Drawn;
  const args = [undefined, undefined, camera] as unknown as Parameters<Mesh["onBeforeRender"]>;
  mesh.onBeforeRender(...args);
  return Array.from({ length: drawn._multiDrawCount }, (_, i) => [
    drawn._multiDrawStarts[i],
    drawn._multiDrawCounts[i],
  ]);
}

describe("cullRanges", () => {
  it("draws the squares in view only, the nearest first", () => {
    const { mesh, cells } = field([
      [0, -550],
      [0, -150],
      [0, 150],
      [900, -150],
    ]);
    cullRanges(mesh, cells);
    const camera = lookNorth(1, 0);
    expect(draw(mesh, camera)).toEqual([
      [3 * 4, 3],
      [0, 3],
    ]);
    // Turned round, only the square behind is left.
    camera.rotation.y = Math.PI;
    camera.updateMatrixWorld();
    expect(draw(mesh, camera)).toEqual([[6 * 4, 3]]);
    // Beside everything: nothing is drawn.
    expect(draw(mesh, lookNorth(5000, 0))).toEqual([]);
  });

  it("draws exactly the squares that three.js finds in the view, from any place", () => {
    // 20 × 20 squares: more than one block of squares in each direction of the view.
    const places = Array.from(
      { length: 400 },
      (_, i) => [100 * (i % 20) - 990, 100 * Math.floor(i / 20) - 990] as const,
    );
    const { mesh, cells } = field(places);
    cullRanges(mesh, cells);
    const frustum = new Frustum();
    const drawnSquares = [0, 1, 2, 3, 4, 5, 6, 7].map((step) => {
      const camera = lookNorth(300 * Math.sin(step), 250 * Math.cos(step));
      camera.rotation.set(-0.05 * step, 0.8 * step, 0, "YXZ");
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      const expected = cells.filter(({ box: [x0, y0, z0, x1, y1, z1] }) =>
        frustum.intersectsBox(new Box3(new Vector3(x0, y0, z0), new Vector3(x1, y1, z1))),
      );
      const starts = draw(mesh, camera).map(([start]) => (start as number) / 4);
      expect(starts.toSorted((a, b) => a - b)).toEqual(expected.map(({ start }) => start));
      return starts.length;
    });
    expect(Math.min(...drawnSquares)).toBeGreaterThan(10);
    expect(Math.max(...drawnSquares)).toBeLessThan(200);
  });

  it("works out the view once for all meshes of a picture", () => {
    const [first, second] = [field([[0, -150]]), field([[0, -250]])];
    for (const { mesh, cells } of [first, second]) cullRanges(mesh, cells);
    const camera = lookNorth(1.5, 0);
    const multiply = vi.spyOn(Matrix4.prototype, "multiplyMatrices");
    expect(draw(first.mesh, camera)).toEqual([[0, 3]]);
    expect(draw(second.mesh, camera)).toEqual([[0, 3]]);
    expect(multiply).toHaveBeenCalledTimes(1);
    // A narrower lens is another view from the same place.
    camera.projectionMatrix.makePerspective(1, 2, 1, -1, 1, 100);
    expect(draw(first.mesh, camera)).toEqual([]);
    expect(multiply).toHaveBeenCalledTimes(2);
    multiply.mockRestore();
  });

  it("counts bytes, so a short index has half of them", () => {
    const { mesh, cells } = field(
      [
        [0, 150],
        [0, -150],
      ],
      true,
    );
    cullRanges(mesh, cells);
    expect(draw(mesh, lookNorth(1, 0))).toEqual([[3 * 2, 3]]);
  });

  it("follows a square whose length changes, and leaves out an empty one", () => {
    const { mesh, cells } = field([[0, -150]]);
    cullRanges(mesh, cells);
    const cell = cells[0] as (typeof cells)[number];
    cell.count = 0;
    expect(draw(mesh, lookNorth(1, 0))).toEqual([]);
    cell.count = 3;
    expect(draw(mesh, lookNorth(1, 0))).toEqual([[0, 3]]);
  });

  it("leaves out squares beyond the reach, measured on the ground", () => {
    const { mesh, cells } = field([
      [0, -100],
      [0, -250],
    ]);
    cullRanges(mesh, cells, 150);
    const camera = lookNorth(1, 0);
    expect(draw(mesh, camera)).toEqual([[0, 3]]);
    // High above, both are far from the eye, but the first is still near on the ground.
    camera.position.y = 400;
    camera.rotation.x = -Math.PI / 2;
    camera.updateMatrixWorld();
    expect(draw(mesh, camera)).toEqual([[0, 3]]);
  });

  it("looks to three.js like its own mesh of many parts, without a matrix for each", () => {
    const { mesh, cells } = field([[0, 0]]);
    cullRanges(mesh, cells);
    expect(mesh).toMatchObject({ isBatchedMesh: true, _colorsTexture: null });
  });
});

describe("plainBatching", () => {
  it("replaces the look-up of a matrix per vertex", () => {
    const vertexShader =
      "#include <common>\n#include <batching_pars_vertex>\nvoid main() {\n#include <batching_vertex>\n}";
    const shader = { vertexShader };
    plainBatching(shader);
    expect(shader.vertexShader).not.toContain("#include <batching");
    expect(shader.vertexShader).toContain("mat4 batchingMatrix = mat4( 1.0 );");
  });

  it("fails when three.js has moved a step", () => {
    expect(() => {
      plainBatching({ vertexShader: "#include <batching_vertex>" });
    }).toThrow("batching_pars_vertex");
  });
});
