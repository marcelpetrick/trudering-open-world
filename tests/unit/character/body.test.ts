// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-079: the soft lines of the clothed figure in its bind pose.
import {
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
  type BufferAttribute,
} from "three";
import { expect, it } from "vitest";
import { buildBody } from "../../../src/character/body";
import { PALETTE } from "../../../src/character/cloth";
import { BONES } from "../../../src/character/dimensions";
import { SKULL } from "../../../src/character/head";

const body = buildBody();
const { position, color, skinIndex } = body.attributes as Record<
  "position" | "color" | "skinIndex",
  BufferAttribute
>;
const corners = Array.from({ length: position.count }, (_, i) => ({
  at: new Vector3().fromBufferAttribute(position, i),
  colour: new Color().fromBufferAttribute(color, i),
  bone: skinIndex.getX(i),
}));

it("REQ-079 has round shoulders: the line falls from the collar over the sleeve, without a ridge", () => {
  const figure = new Mesh(body, new MeshBasicMaterial({ side: DoubleSide }));
  const down = new Vector3(0, -1, 0);
  /** The height of the outline of the figure, seen from the front, in steps of 5 mm. */
  const line = Array.from({ length: 24 }, (_, i) => {
    const above = new Vector3(0.09 + 0.005 * i, 2, -0.004);
    return new Raycaster(above, down).intersectObject(figure)[0]?.point.y ?? NaN;
  });
  const falls = line.slice(1).map((height, i) => (line[i] ?? NaN) - height);
  // It never goes up again towards the arm, and it does not break off.
  expect(Math.min(...falls)).toBeGreaterThan(-0.001);
  expect(Math.max(...falls)).toBeLessThan(0.012);
  // The edge of the jacket ends inside the sleeve, which is roundest over the joint.
  const [{ upper, clavicle }] = BONES.arm;
  const onArm = corners.filter(({ bone }) => bone === upper || bone === clavicle);
  const half = (from: number, to: number) =>
    Math.max(...onArm.filter(({ at }) => at.y > from && at.y < to).map(({ at }) => at.z));
  expect(half(1.38, 1.42)).toBeGreaterThan(1.2 * half(1.17, 1.22));
  const trunk = corners.filter(({ at, bone }) => bone === BONES.chest && at.y > 1.38);
  expect(Math.max(...trunk.map(({ at }) => at.x))).toBeLessThan(0.182);
});

it("REQ-079 wears the jacket over the trousers: no thigh looks out at the hem", () => {
  const legs = BONES.leg.map(({ thigh }) => thigh as number);
  for (const side of [1, -1]) {
    const front = (jacket: boolean) =>
      Math.max(
        ...corners
          .filter(({ at }) => at.y > 0.872 && at.y < 0.93 && Math.abs(side * at.x - 0.1) < 0.012)
          .filter(({ bone }) => legs.includes(bone) !== jacket)
          .map(({ at }) => at.z),
      );
    expect(front(true)).toBeGreaterThan(front(false) + 0.012);
  }
});

it("REQ-079 has level brows, which do not hang down at their outer ends", () => {
  const brow = new Color(...PALETTE.brow).lerp(new Color(...PALETTE.skin), 0.25);
  const found = corners.filter(
    ({ at, colour }) =>
      at.x > 0 &&
      at.z > 0 &&
      Math.hypot(colour.r - brow.r, colour.g - brow.g, colour.b - brow.b) < 0.01,
  );
  // Each one is a whole line over the eye.
  expect(found.length).toBeGreaterThan(6);
  const xs = found.map(({ at }) => at.x);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.02);
  const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
  const height = (outer: boolean) => {
    const half = found.filter(({ at }) => at.x > middle === outer);
    return half.reduce((sum, { at }) => sum + at.y, 0) / half.length;
  };
  expect(height(true)).toBeGreaterThan(height(false) - 0.001);
  // They lie above the eyes and below the hair.
  for (const { at } of found) {
    expect(at.y).toBeGreaterThan(SKULL.y + 0.012);
    expect(at.y).toBeLessThan(SKULL.y + 0.045);
  }
});
