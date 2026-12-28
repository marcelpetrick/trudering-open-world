// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Speech bubbles above people who shout at the driver (REQ-031). Every line is drawn once
 * into a canvas atlas (one row per line); one instanced quad mesh shows all bubbles, so they
 * cost at most one draw call. The quads always face the camera.
 */
import {
  CanvasTexture,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
} from "three";
import { worldText } from "../ui/worldText";
import { uploadSlots } from "../uploadSlots";
import { writeTransform } from "../cars/instances";
import type { Fit, Shape } from "./bubbleLayout";
import { SHOUTS } from "./shout";

/** The part of a 2D canvas context the atlas needs. */
export interface BubblePainter {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
}

export interface BubbleCanvas {
  width: number;
  height: number;
  getContext(type: "2d"): BubblePainter | null;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

/** One atlas row in pixels. */
export const BUBBLE_CELL = { width: 256, height: 96 } as const;
/** A bubble in metres, with the aspect of an atlas row. */
export const BUBBLE_SIZE = { width: 1.6, height: 0.6 } as const;
/** The bubble's centre stands this far (m) above the person's feet. */
export const BUBBLE_LIFT = 2.3;
/** What is drawn of it, for the place on the screen. */
const SHAPE: Shape = {
  half: BUBBLE_SIZE.height / 2,
  wide: BUBBLE_SIZE.width / 2,
  high: BUBBLE_SIZE.height,
};

/** Margins, corner radius, tail size and outline in pixels. */
const PAD = 6;
const CORNER = 26;
const TAIL = 14;
const OUTLINE = 4;

/** The room (px) that a bubble keeps to the edge of its cell, below also for its tail. */
export const BUBBLE_EDGE = { side: PAD, below: PAD + TAIL } as const;
/** The letters. */
export const INK = "#20242c";

/** Draws an empty bubble with its tail below, and sets the context up for the words in it. */
export function drawBubble(
  context: BubblePainter,
  [left, right]: readonly [number, number],
  [top, bottom]: readonly [number, number],
): void {
  const middle = (left + right) / 2;
  context.lineWidth = OUTLINE;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.beginPath();
  context.moveTo(left + CORNER, top);
  context.lineTo(right - CORNER, top);
  context.arc(right - CORNER, top + CORNER, CORNER, -Math.PI / 2, 0);
  context.lineTo(right, bottom - CORNER);
  context.arc(right - CORNER, bottom - CORNER, CORNER, 0, Math.PI / 2);
  context.lineTo(middle + TAIL, bottom);
  context.lineTo(middle, bottom + TAIL);
  context.lineTo(middle - TAIL, bottom);
  context.lineTo(left + CORNER, bottom);
  context.arc(left + CORNER, bottom - CORNER, CORNER, Math.PI / 2, Math.PI);
  context.lineTo(left, top + CORNER);
  context.arc(left + CORNER, top + CORNER, CORNER, Math.PI, 1.5 * Math.PI);
  context.closePath();
  context.fillStyle = "#fffdf6";
  context.fill();
  context.strokeStyle = INK;
  context.stroke();
  context.fillStyle = INK;
}

/** Draws one bubble per line, row by row from the top. */
export function drawBubbleAtlas(context: BubblePainter, lines: readonly string[]): void {
  const { width, height } = BUBBLE_CELL;
  context.clearRect(0, 0, width, lines.length * height);
  context.font = "bold 34px sans-serif";
  const [left, right] = [BUBBLE_EDGE.side, width - BUBBLE_EDGE.side];
  lines.forEach((line, row) => {
    const top = row * height + BUBBLE_EDGE.side;
    const bottom = (row + 1) * height - BUBBLE_EDGE.below;
    drawBubble(context, [left, right], [top, bottom]);
    context.fillText(line, width / 2, (top + bottom) / 2, right - left - CORNER);
  });
}

/** `half` is half the height (m) of a bubble. */
const vertex = (half: number) => `
attribute float bubbleRow;
uniform float rows;
uniform float grow;
varying vec2 vUv;
void main() {
  vUv = vec2(uv.x, 1.0 - (bubbleRow + 1.0 - uv.y) / rows);
  vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  // REQ-088: the matrix never turns, so this is its scale. A quiet line has a smaller bubble.
  float size = instanceMatrix[0][0];
  // REQ-072: a larger bubble grows upwards, so it does not reach into the head.
  centre.xy += position.xy * grow * size + vec2(0.0, (grow - 1.0) * size * ${half.toFixed(2)});
  gl_Position = projectionMatrix * centre;
}
`;

const FRAGMENT = `
uniform sampler2D map;
varying vec2 vUv;
void main() {
  vec4 colour = texture2D(map, vUv);
  if (colour.a < 0.5) discard;
  gl_FragColor = colour;
  #include <colorspace_fragment>
}
`;

/** The canvas gets one cell for each row of the picture. */
export function prepareCanvas<Painter>(
  canvas: { width: number; height: number; getContext(type: "2d"): Painter | null },
  { width, height }: Size,
  count: number,
): Painter {
  canvas.width = width;
  canvas.height = count * height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Speech bubbles need a 2D canvas.");
  return context;
}

/** An instanced mesh of up to `capacity` bubbles, each with one of the `count` rows of the picture. */
export function createBubbleMesh(
  canvas: BubbleCanvas,
  name: string,
  { width, height }: Size,
  count: number,
  capacity: number,
) {
  const map = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
  map.colorSpace = SRGBColorSpace;
  const geometry = new PlaneGeometry(width, height);
  const rows = new InstancedBufferAttribute(new Float32Array(capacity), 1);
  rows.setUsage(DynamicDrawUsage);
  geometry.setAttribute("bubbleRow", rows);
  const material = new ShaderMaterial({
    vertexShader: vertex(height / 2),
    fragmentShader: FRAGMENT,
    uniforms: { map: { value: map }, rows: { value: count }, grow: worldText },
    toneMapped: false,
  });
  material.addEventListener("dispose", () => {
    map.dispose();
  });
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.visible = false;
  // Instances are repacked every frame, so cached bounds would be stale.
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const matrices = mesh.instanceMatrix.array as Float32Array;
  return {
    mesh,
    map,
    /** Puts the middle of bubble `slot` to (x, y, z), with this row of the picture. */
    place(slot: number, x: number, y: number, z: number, row: number, size = 1) {
      writeTransform(matrices, slot, x, y, z, 0);
      matrices[slot * 16] = size;
      rows.setX(slot, row);
    },
    /** Shows the first `count` bubbles; none means no draw call. */
    show(count: number) {
      mesh.count = count;
      mesh.visible = count > 0;
      uploadSlots(mesh.instanceMatrix, 0, count);
      uploadSlots(rows, 0, count);
    },
  };
}

/** Bubbles with the given lines, drawn once: those of the shouts. */
export function createBubbles(
  canvas: BubbleCanvas,
  capacity: number,
  lines: readonly string[] = SHOUTS,
) {
  drawBubbleAtlas(prepareCanvas(canvas, BUBBLE_CELL, lines.length), lines);
  const bubbles = createBubbleMesh(canvas, "Speech bubbles", BUBBLE_SIZE, lines.length, capacity);
  return {
    mesh: bubbles.mesh,
    /**
     * Puts bubble `slot` above the feet at (x, y, z), with line number `line`. `fit` keeps it in the
     * picture and off the others.
     */
    write(slot: number, x: number, y: number, z: number, line: number, fit: Fit = (at) => at) {
      const at = fit({ x, y: y + BUBBLE_LIFT, z, size: 1 }, SHAPE);
      bubbles.place(slot, at.x, at.y, at.z, line, at.size);
    },
    /** Shows the first `count` bubbles; none means no draw call. */
    show(count: number) {
      bubbles.show(count);
    },
  };
}
