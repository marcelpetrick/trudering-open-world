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
import { SHOUT_LINES } from "./shout";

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

/** One atlas row in pixels. */
export const BUBBLE_CELL = { width: 256, height: 96 } as const;
/** A bubble in metres, with the aspect of an atlas row. */
export const BUBBLE_SIZE = { width: 1.6, height: 0.6 } as const;
/** The bubble's centre stands this far (m) above the person's feet. */
export const BUBBLE_LIFT = 2.3;

/** Margins, corner radius, tail size and outline in pixels. */
const PAD = 6;
const CORNER = 26;
const TAIL = 14;
const OUTLINE = 4;

/** Draws one bubble per line, row by row from the top. */
export function drawBubbleAtlas(context: BubblePainter, lines: readonly string[]): void {
  const { width, height } = BUBBLE_CELL;
  context.clearRect(0, 0, width, lines.length * height);
  context.lineWidth = OUTLINE;
  context.font = "bold 34px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  lines.forEach((line, row) => {
    const top = row * height + PAD;
    const bottom = (row + 1) * height - PAD - TAIL;
    const [left, right, middle] = [PAD, width - PAD, width / 2];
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
    context.strokeStyle = "#20242c";
    context.stroke();
    context.fillStyle = "#20242c";
    context.fillText(line, middle, (top + bottom) / 2, right - left - CORNER);
  });
}

const VERTEX = `
attribute float bubbleRow;
uniform float rows;
uniform float grow;
varying vec2 vUv;
void main() {
  vUv = vec2(uv.x, 1.0 - (bubbleRow + 1.0 - uv.y) / rows);
  vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  // REQ-072: a larger bubble grows upwards, so it does not reach into the head.
  centre.xy += position.xy * grow + vec2(0.0, (grow - 1.0) * ${(BUBBLE_SIZE.height / 2).toFixed(2)});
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

/** An instanced mesh for up to `capacity` bubbles with the given lines: those of the shouts. */
export function createBubbles(
  canvas: BubbleCanvas,
  capacity: number,
  lines: readonly string[] = SHOUT_LINES,
) {
  canvas.width = BUBBLE_CELL.width;
  canvas.height = lines.length * BUBBLE_CELL.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Speech bubbles need a 2D canvas.");
  drawBubbleAtlas(context, lines);
  const map = new CanvasTexture(canvas as unknown as HTMLCanvasElement);
  map.colorSpace = SRGBColorSpace;
  const geometry = new PlaneGeometry(BUBBLE_SIZE.width, BUBBLE_SIZE.height);
  const rows = new InstancedBufferAttribute(new Float32Array(capacity), 1);
  rows.setUsage(DynamicDrawUsage);
  geometry.setAttribute("bubbleRow", rows);
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { map: { value: map }, rows: { value: lines.length }, grow: worldText },
    toneMapped: false,
  });
  material.addEventListener("dispose", () => {
    map.dispose();
  });
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = "Speech bubbles";
  mesh.count = 0;
  mesh.visible = false;
  // Instances are repacked every frame, so cached bounds would be stale.
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const matrices = mesh.instanceMatrix.array as Float32Array;
  return {
    mesh,
    /** Puts bubble `slot` above the feet at (x, y, z), with line number `line`. */
    write(slot: number, x: number, y: number, z: number, line: number) {
      writeTransform(matrices, slot, x, y + BUBBLE_LIFT, z, 0);
      rows.setX(slot, line);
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
