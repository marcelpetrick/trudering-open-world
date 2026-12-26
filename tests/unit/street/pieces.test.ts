// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-059: the pieces that fly off, land and go.
import { Matrix4, Vector3, type InstancedMesh } from "three";
import { expect, it } from "vitest";
import type { BreakKind } from "../../../src/street/breakRules";
import { createPieces, MAX_PIECES, PIECE_SECONDS, PIECE_SHAPES } from "../../../src/street/pieces";

const source = {
  from: [-1, 0],
  to: [1, 0],
  height: 1.2,
  travel: [0, 1],
  speed: 12,
} as const;
const heights = (mesh: InstancedMesh) =>
  Array.from({ length: mesh.count }, (_, i) => {
    const matrix = new Matrix4();
    mesh.getMatrixAt(i, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
  });

it.each(Object.keys(PIECE_SHAPES) as BreakKind[])(
  "%s throws its own pieces from the break",
  (kind) => {
    const pieces = createPieces(() => 5);
    expect(pieces.mesh.visible).toBe(false);
    pieces.burst(kind, source);
    expect(pieces.count).toBe(PIECE_SHAPES[kind].reduce((sum, { count }) => sum + count, 0));
    expect(pieces.mesh).toMatchObject({ count: pieces.count, visible: true });
    for (const { x, y, z } of heights(pieces.mesh)) {
      expect(Math.abs(x)).toBeLessThanOrEqual(1);
      expect(y).toBeGreaterThanOrEqual(5);
      expect(y).toBeLessThanOrEqual(6.2);
      expect(z).toBe(0);
    }
  },
);

it("carries them along the hit, lays them on the ground and rests", () => {
  const pieces = createPieces(() => 5);
  pieces.burst("fence", source);
  for (let i = 0; i < 8 * 60; i++) pieces.step(1 / 60);
  const resting = heights(pieces.mesh);
  expect(resting.reduce((sum, { z }) => sum + z, 0) / resting.length).toBeGreaterThan(1);
  for (const { y } of resting) expect(y - 5).toBeLessThan(0.05);
  const { version } = pieces.mesh.instanceMatrix;
  pieces.step(1 / 60);
  expect(pieces.mesh.instanceMatrix.version).toBe(version);
});

it("keeps the newest pieces and drops all of them after 30 s", () => {
  const pieces = createPieces(() => 0);
  pieces.step(1);
  for (let i = 0; i < 12; i++) pieces.burst("hedge", source);
  expect(pieces.count).toBe(MAX_PIECES);
  for (let i = 0; i < PIECE_SECONDS - 1; i++) pieces.step(1);
  expect(pieces.count).toBe(MAX_PIECES);
  pieces.step(1);
  expect(pieces.count).toBe(0);
  expect(pieces.mesh.visible).toBe(false);
});

it("REQ-076: throws other shapes, such as the bark of a tree that stands", () => {
  const pieces = createPieces(() => 5);
  pieces.scatter([{ count: 3, color: 0xffffff, size: [0.1, 0.1, 0.1] }], { ...source, height: 8 });
  expect(pieces.count).toBe(3);
  expect(Math.max(...heights(pieces.mesh).map(({ y }) => y))).toBeGreaterThan(6.2);
});
