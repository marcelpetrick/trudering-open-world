// SPDX-License-Identifier: GPL-3.0-or-later
// What the minimap (REQ-054) and the big map (REQ-063) draw in the same way: the streets of a road
// tile and the route. src/map/markPen.ts has the marks.

/** The dark outline of every mark. */
export const OUTLINE = "#10191c";
export const STREET = "#c3cfc9";
export const TEXT = "#f5f4ed";
/** The colour of the target marker in the 3D view (src/missions/marker.ts). */
export const ERRAND = "#b45cff";
export const CAR = "#ff4a3d";
export const PLAYER = "#ffdc72";
/** Width of a route and of its outline, in CSS pixels. */
const ROUTE_WIDTH = 3;
const ROUTE_OUTLINE = 5;

/**
 * A 2D context that the browser draws on the CPU (willReadFrequently). The pictures are small,
 * and where WebGL runs in software this is more than ten times faster (docs/tech.md B37).
 */
export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("The map needs a 2D canvas.");
  return context;
}

/** Fills the streets of a road tile. The context is scaled to metres from the tile corner. */
export function fillStreets(
  ink: CanvasRenderingContext2D,
  triangles: readonly number[],
  scale: number,
): void {
  ink.beginPath();
  triangles.forEach((x, index) => {
    if (index % 2 === 1) return;
    const z = triangles[index + 1] as number;
    if (index % 6 === 0) ink.moveTo(x, z);
    else ink.lineTo(x, z);
    if (index % 6 === 4) ink.closePath();
  });
  ink.fillStyle = STREET;
  ink.fill();
  // One pixel of outline closes the seams between triangles and keeps narrow lanes visible.
  ink.strokeStyle = STREET;
  ink.lineWidth = 1 / scale;
  ink.lineJoin = "round";
  ink.stroke();
}

/** Draws the route; the marks on it have a pen of their own (src/map/markPen.ts). */
export function createPen(context: CanvasRenderingContext2D, ratio: number) {
  return {
    /** Draws a way with a dark outline, in the transform that the caller has set. */
    route(points: readonly (readonly [x: number, y: number])[], colour: string) {
      context.beginPath();
      points.forEach(([x, y], index) => {
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.lineJoin = "round";
      for (const [ink, width] of [
        [OUTLINE, ROUTE_OUTLINE],
        [colour, ROUTE_WIDTH],
      ] as const) {
        context.strokeStyle = ink;
        context.lineWidth = width * ratio;
        context.stroke();
      }
    },
  };
}
