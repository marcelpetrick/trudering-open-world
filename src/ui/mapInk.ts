// SPDX-License-Identifier: GPL-3.0-or-later
// What the minimap (REQ-054) and the big map (REQ-063) draw in the same way: the streets of a road
// tile, the marks and the route.

/** The dark outline of every mark. */
export const OUTLINE = "#10191c";
export const STREET = "#c3cfc9";
export const TEXT = "#f5f4ed";
/** The colour of the target marker in the 3D view (src/missions/marker.ts). */
export const ERRAND = "#b45cff";
/** REQ-063: the goal that the player chose on the big map. */
export const OWN_GOAL = "#2fe0c8";
export const CAR = "#ff4a3d";
export const POLICE = "#3f8cff";
export const PLAYER = "#ffdc72";
/** The lamps of the traffic light mark, from the top. */
const LAMPS = ["#ff4a3d", "#ffc23d", "#4be38a"] as const;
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

/** Draws the marks at places in canvas pixels; the sizes are CSS pixels. */
export function createPen(context: CanvasRenderingContext2D, ratio: number) {
  /** Draws a filled and outlined shape, given in CSS pixels, turned about its place. */
  function shape(x: number, y: number, angle: number, colour: string, path: () => void) {
    const cos = ratio * Math.cos(angle);
    const sin = ratio * Math.sin(angle);
    context.setTransform(cos, sin, -sin, cos, x, y);
    context.beginPath();
    path();
    context.fillStyle = colour;
    context.fill();
    context.strokeStyle = OUTLINE;
    context.lineWidth = 1;
    context.stroke();
  }

  return {
    disc(x: number, y: number, colour: string, radius = 4) {
      shape(x, y, 0, colour, () => context.arc(0, 0, radius, 0, 2 * Math.PI));
    },
    /** REQ-021: red over amber over green. */
    light(x: number, y: number) {
      shape(x, y, 0, OUTLINE, () => context.rect(-3, -7, 6, 14));
      LAMPS.forEach((colour, lamp) => {
        context.beginPath();
        context.arc(0, 4 * lamp - 4, 1.7, 0, 2 * Math.PI);
        context.fillStyle = colour;
        context.fill();
      });
    },
    /** A diamond, so a goal differs from the round marks also without its colour. */
    goal(x: number, y: number, colour: string, half = 4.5) {
      shape(x, y, Math.PI / 4, colour, () => context.rect(-half, -half, 2 * half, 2 * half));
    },
    car(x: number, y: number, angle: number) {
      shape(x, y, angle, CAR, () => context.rect(-4.5, -8, 9, 16));
    },
    player(x: number, y: number, angle: number) {
      shape(x, y, angle, PLAYER, () => {
        context.moveTo(0, -6.5);
        context.lineTo(4, 5);
        context.lineTo(0, 2.5);
        context.lineTo(-4, 5);
        context.closePath();
      });
    },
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
