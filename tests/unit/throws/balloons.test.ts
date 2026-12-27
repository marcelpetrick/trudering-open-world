// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-096: the balloons in the air and the one below the airplane: one mesh, one draw call.
import { Color, Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { STEP } from "../../../src/game/walker";
import { PLANE_RADIUS } from "../../../src/plane/flight";
import { createBalloons, MAX_BALLS } from "../../../src/throws/balloons";
import type { Ball } from "../../../src/throws/flight";

const ball = (over: Partial<Ball> = {}): Ball => ({
  ...{ x: 1, y: 20, z: 3, vx: 0, vy: -12, vz: 0, age: 1, load: "paint", colour: 0xe8352e },
  ...over,
});
function setup() {
  const balloons = createBalloons();
  const { mesh } = balloons;
  const matrix = new Matrix4();
  const colour = new Color();
  const placeOf = (slot: number, point = new Vector3()) => {
    mesh.getMatrixAt(slot, matrix);
    return point.applyMatrix4(matrix).toArray();
  };
  const colourOf = (slot: number) => {
    mesh.getColorAt(slot, colour);
    return colour.getHex();
  };
  return { balloons, mesh, placeOf, colourOf };
}

describe("the shape", () => {
  it("is a balloon of 0.5 m with a knot, in 336 triangles", () => {
    const { geometry } = setup().mesh;
    expect(geometry.getAttribute("position").count / 3).toBe(336);
    geometry.computeBoundingBox();
    const size = geometry.boundingBox?.getSize(new Vector3()) as Vector3;
    expect(size.x).toBeCloseTo(0.5, 1);
    // Longer than wide, and the knot is on top.
    expect(geometry.boundingBox?.min.y).toBeCloseTo(-0.2875, 2);
    expect(geometry.boundingBox?.max.y).toBeGreaterThan(0.31);
  });

  it("draws nothing while there is none, and belongs to no scene before its shader is ready", () => {
    const { mesh, balloons } = setup();
    expect([mesh.parent, mesh.visible, mesh.count]).toEqual([null, false, 0]);
    // The colours are there from the start: with them comes another shader.
    expect(mesh.instanceColor?.count).toBe(MAX_BALLS);
    expect([mesh.castShadow, mesh.frustumCulled]).toEqual([false, false]);
    expect(mesh.material.type).toBe("MeshLambertMaterial");
    balloons.update([ball()]);
    expect([mesh.visible, mesh.count]).toEqual([true, 1]);
    balloons.update([]);
    expect([mesh.visible, mesh.count]).toEqual([false, 0]);
  });
});

describe("the balls", () => {
  it("are where they fly, in their colours, with the knot behind", () => {
    const { balloons, placeOf, colourOf } = setup();
    balloons.update([ball(), ball({ x: 9, vx: 30, vy: 0, colour: 0x2fa84f })]);
    expect(placeOf(0)).toEqual([1, 20, 3]);
    expect(placeOf(1)).toEqual([9, 20, 3]);
    expect([colourOf(0), colourOf(1)]).toEqual([0xe8352e, 0x2fa84f]);
    const [, up] = placeOf(0, new Vector3(0, 1, 0));
    expect(up).toBeCloseTo(21, 9);
    const [behind] = placeOf(1, new Vector3(0, 1, 0));
    expect(behind).toBeCloseTo(8, 9);
  });

  it("are drawn between two steps, but never before the place where they began", () => {
    const { balloons, placeOf } = setup();
    // A quarter of a step has passed since the last one: three quarters behind its end.
    balloons.update([ball({ vx: 60 }), ball({ vx: 60, age: 0 })], undefined, STEP / 4);
    expect(placeOf(0)[0]).toBeCloseTo(1 - 0.75, 9);
    expect(placeOf(0)[1]).toBeCloseTo(20 + 12 * STEP * 0.75, 5);
    expect(placeOf(1)[0]).toBeCloseTo(1, 9);
  });

  it("have room for 20 in the air and one below the airplane", () => {
    const { balloons, mesh, placeOf, colourOf } = setup();
    expect(MAX_BALLS).toBe(21);
    const many = Array.from({ length: 30 }, (_, x) => ball({ x }));
    balloons.update(many, { x: 5, y: 40, z: 6, colour: 0x8fd0ff });
    expect(mesh.count).toBe(21);
    expect(placeOf(0)[1]).toBeCloseTo(40 - 0.7, 5);
    expect(colourOf(0)).toBe(0x8fd0ff);
    expect(placeOf(20)[0]).toBe(19);
  });

  it("the one below the airplane stays in its ball, the knot up", () => {
    const { balloons, mesh, placeOf } = setup();
    balloons.update([], { x: 0, y: 0, z: 0, colour: 0x8fd0ff });
    expect(mesh.visible).toBe(true);
    const position = mesh.geometry.getAttribute("position");
    let far = 0;
    for (let vertex = 0; vertex < position.count; vertex++) {
      const point = new Vector3().fromBufferAttribute(position, vertex);
      far = Math.max(far, new Vector3(...placeOf(0, point)).length());
    }
    expect(far).toBeLessThan(PLANE_RADIUS);
    expect(placeOf(0, new Vector3(0, 0.3, 0))[1]).toBeCloseTo(-0.4, 5);
  });
});
