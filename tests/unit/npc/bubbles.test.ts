// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-031: the speech bubbles of shouting people, all in one instanced mesh (1 draw call).
import {
  CanvasTexture,
  InstancedBufferAttribute,
  InstancedMesh,
  SRGBColorSpace,
  type Texture,
} from "three";
import { describe, expect, it, vi } from "vitest";
import { worldText } from "../../../src/ui/worldText";
import {
  BUBBLE_CELL,
  BUBBLE_LIFT,
  BUBBLE_SIZE,
  createBubbles,
  drawBubbleAtlas,
} from "../../../src/npc/bubbles";
import { DRIVER_LINES } from "../../../src/npc/drivers";
import { SHOUTS } from "../../../src/npc/shout";
import { fakeCanvas, fakeContext } from "../street/fakeCanvas";

describe("speech bubbles (REQ-031)", () => {
  it("draw one bubble with its line per atlas row", () => {
    const context = fakeContext();
    drawBubbleAtlas(context, ["Hey!", "Gemütlich!"]);
    const texts = context.calls.filter(([name]) => name === "fillText");
    expect(texts).toEqual([
      ["fillText", "Hey!", BUBBLE_CELL.width / 2, expect.any(Number), expect.any(Number)],
      ["fillText", "Gemütlich!", BUBBLE_CELL.width / 2, expect.any(Number), expect.any(Number)],
    ]);
    // The second line sits one row lower, inside its row, and fits between the rounded ends.
    const [first, second] = texts.map((call) => call[3] as number);
    expect((second ?? 0) - (first ?? 0)).toBe(BUBBLE_CELL.height);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(BUBBLE_CELL.height);
    expect(texts[0]?.[4]).toBeLessThan(BUBBLE_CELL.width);
    // Each bubble is filled and outlined once.
    expect(context.calls.filter(([name]) => name === "fill")).toHaveLength(2);
    expect(context.calls.filter(([name]) => name === "stroke")).toHaveLength(2);
    expect(context.calls.filter(([name]) => name === "clearRect")).toEqual([
      ["clearRect", 0, 0, BUBBLE_CELL.width, 2 * BUBBLE_CELL.height],
    ]);
  });

  it("keep every bubble in one instanced mesh that faces the camera", () => {
    const canvas = fakeCanvas();
    const bubbles = createBubbles(canvas, 8);
    expect([canvas.width, canvas.height]).toEqual([
      BUBBLE_CELL.width,
      SHOUTS.length * BUBBLE_CELL.height,
    ]);
    const { mesh } = bubbles;
    expect(mesh).toBeInstanceOf(InstancedMesh);
    expect(mesh.name).toBe("Speech bubbles");
    expect([mesh.count, mesh.visible, mesh.frustumCulled, mesh.castShadow]).toEqual([
      0,
      false,
      false,
      false,
    ]);
    const material = mesh.material;
    expect(material.vertexShader).toContain("attribute float bubbleRow;");
    expect(material.vertexShader).toContain("centre.xy += position.xy * grow");
    // REQ-072: every bubble follows the one text size of the 3D world.
    expect(material.uniforms.grow).toBe(worldText);
    expect(worldText.value).toBe(1);
    expect(material.fragmentShader).toContain("if (colour.a < 0.5) discard;");
    expect(material.uniforms.rows?.value).toBe(SHOUTS.length);
    const map = material.uniforms.map?.value as CanvasTexture;
    expect(map).toBeInstanceOf(CanvasTexture);
    expect(map.colorSpace).toBe(SRGBColorSpace);
    expect(material.toneMapped).toBe(false);
    // The quad has the bubble's size in metres.
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    expect(box?.max.x).toBeCloseTo(BUBBLE_SIZE.width / 2, 6);
    expect(box?.max.y).toBeCloseTo(BUBBLE_SIZE.height / 2, 6);
    expect(BUBBLE_SIZE.width / BUBBLE_SIZE.height).toBeCloseTo(
      BUBBLE_CELL.width / BUBBLE_CELL.height,
      9,
    );

    // Two shouting people: two bubbles above their heads.
    bubbles.write(0, 10, 1, 20, 3);
    bubbles.write(1, -4, 0, 2, 9);
    bubbles.show(2);
    expect([mesh.count, mesh.visible]).toEqual([2, true]);
    const rows = mesh.geometry.getAttribute("bubbleRow");
    expect([rows.getX(0), rows.getX(1)]).toEqual([3, 9]);
    const matrix = mesh.instanceMatrix.array;
    expect([matrix[12], matrix[13], matrix[14]]).toEqual([10, Math.fround(1 + BUBBLE_LIFT), 20]);
    expect([matrix[28], matrix[29], matrix[30]]).toEqual([-4, Math.fround(BUBBLE_LIFT), 2]);
    expect((rows as InstancedBufferAttribute).version).toBeGreaterThan(0);
    // Nobody shouts: no draw call.
    bubbles.show(0);
    expect([mesh.count, mesh.visible]).toEqual([0, false]);
  });

  it("carry other lines when they are given (REQ-061)", () => {
    const canvas = fakeCanvas();
    const { mesh } = createBubbles(canvas, 2, ["Zack!", "Aua!"]);
    expect(canvas.height).toBe(2 * BUBBLE_CELL.height);
    expect(mesh.material.uniforms.rows?.value).toBe(2);
  });

  it("have room for the lines of everybody in a picture of at most 4,096 px", () => {
    // The graphics cards that the game is made for take 4,096 px. New lines go to the long bubbles (REQ-088).
    const canvas = fakeCanvas();
    createBubbles(canvas, 1, [...SHOUTS, ...DRIVER_LINES]);
    expect(canvas.height).toBe(42 * 96);
    expect(canvas.height).toBeLessThanOrEqual(4096);
  });

  it("take their size from the matrix, so that a quiet one is smaller (REQ-088)", () => {
    const { vertexShader } = createBubbles(fakeCanvas(), 1).mesh.material;
    expect(vertexShader).toContain("float size = instanceMatrix[0][0];");
  });

  it("free their picture with their material (REQ-080)", () => {
    const { material } = createBubbles(fakeCanvas(), 1).mesh;
    const freed = vi.fn();
    (material.uniforms.map as { value: Texture }).value.addEventListener("dispose", freed);
    material.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
  });

  it("need a 2D canvas", () => {
    expect(() => createBubbles(fakeCanvas(null), 4)).toThrow("Speech bubbles need a 2D canvas.");
  });
});
