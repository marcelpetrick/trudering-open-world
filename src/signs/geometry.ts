// SPDX-License-Identifier: GPL-3.0-or-later
// The street-name plate as one shared slab with rounded corners (REQ-016). Each vertex keeps
// its corner (plateAnchor, ±0.5) and its offset from that corner in metres, so the vertex
// shader in index.ts sizes the slab per instance without stretching the corners.
import { BufferGeometry, Float32BufferAttribute } from "three";

/** Aluminium plate thickness in metres. */
export const PLATE_THICKNESS = 0.02;
/** Corner radius of the plate in metres. */
export const CORNER_RADIUS = 0.025;
const CORNER_STEPS = 4;
const CORNERS = [
  [0.5, -0.5],
  [0.5, 0.5],
  [-0.5, 0.5],
  [-0.5, -0.5],
] as const;

/** Values of the platePart attribute. */
export const FRONT = 0;
export const BACK = 1;
export const EDGE = 2;

export interface OutlinePoint {
  anchor: readonly [number, number];
  offset: readonly [number, number];
  normal: readonly [number, number];
}

/** The plate outline, counter-clockwise from the lower right corner. */
export function plateOutline(): OutlinePoint[] {
  return CORNERS.flatMap(([ax, ay], corner) =>
    Array.from({ length: CORNER_STEPS + 1 }, (_, step) => {
      const angle = ((corner - 1 + step / CORNER_STEPS) * Math.PI) / 2;
      const normal = [Math.cos(angle), Math.sin(angle)] as const;
      return {
        anchor: [ax, ay] as const,
        offset: [
          (normal[0] - Math.sign(ax)) * CORNER_RADIUS,
          (normal[1] - Math.sign(ay)) * CORNER_RADIUS,
        ] as const,
        normal,
      };
    }),
  );
}

/** Front and back faces (fans around the centre) and the edge band of the plate slab. */
export function plateGeometry(): BufferGeometry {
  const outline = plateOutline();
  const count = outline.length;
  const position: number[] = [];
  const normal: number[] = [];
  const anchor: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  const vertex = (
    point: Pick<OutlinePoint, "anchor" | "offset">,
    z: number,
    n: readonly number[],
    kind: number,
  ) => {
    position.push(point.offset[0], point.offset[1], z);
    normal.push(...n);
    anchor.push(...point.anchor);
    part.push(kind);
    return part.length - 1;
  };

  const middle = { anchor: [0, 0], offset: [0, 0] } as const;
  for (const [kind, z] of [
    [FRONT, PLATE_THICKNESS / 2],
    [BACK, -PLATE_THICKNESS / 2],
  ] as const) {
    const n = [0, 0, Math.sign(z)];
    const centre = vertex(middle, z, n, kind);
    for (const point of outline) vertex(point, z, n, kind);
    for (let i = 0; i < count; i++) {
      const [a, b] = [centre + 1 + i, centre + 1 + ((i + 1) % count)];
      index.push(...(kind === FRONT ? [centre, a, b] : [centre, b, a]));
    }
  }

  const edge = outline.map((point) => {
    const n = [...point.normal, 0];
    return [
      vertex(point, PLATE_THICKNESS / 2, n, EDGE),
      vertex(point, -PLATE_THICKNESS / 2, n, EDGE),
    ] as const;
  });
  edge.forEach(([front, back], i) => {
    const [nextFront, nextBack] = edge[(i + 1) % count] as (typeof edge)[number];
    index.push(front, back, nextBack, front, nextBack, nextFront);
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("plateAnchor", new Float32BufferAttribute(anchor, 2));
  geometry.setAttribute("platePart", new Float32BufferAttribute(part, 1));
  // The shader computes the texture coordinates; three.js still expects a uv attribute.
  geometry.setAttribute("uv", new Float32BufferAttribute(new Float32Array(part.length * 2), 2));
  geometry.setIndex(index);
  return geometry;
}
