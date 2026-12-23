// SPDX-License-Identifier: GPL-3.0-or-later
/** Building blocks for vehicles made in code: bent pipes, convex plates and coloured merges. */
import {
  BoxGeometry,
  Color,
  Curve,
  Float32BufferAttribute,
  QuadraticBezierCurve3,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
} from "three";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type Spot = readonly [x: number, y: number, z: number];

/** The same place on the other side of the vehicle. */
export const mirrored = ([x, y, z]: Spot): Spot => [-x, y, z];
/** Both sides of a part that is described for the left one. */
export const bothSides = (points: readonly Spot[]) => [points, points.map(mirrored)];

/** Places on each bend of a pipe. */
const BEND_STEPS = 4;

/** Straight lines from place to place; a tube around it has a ring at each place, only there. */
class PipeLine extends Curve<Vector3> {
  constructor(readonly places: readonly Vector3[]) {
    super();
  }

  override getPoint(t: number, target = new Vector3()): Vector3 {
    const way = t * (this.places.length - 1);
    const index = Math.min(Math.floor(way), this.places.length - 2);
    const [from, to] = this.places.slice(index, index + 2) as [Vector3, Vector3];
    return target.lerpVectors(from, to, way - index);
  }

  // Three.js would spread the rings evenly over the length and miss the short bends.
  override getPointAt(u: number, target?: Vector3): Vector3 {
    return this.getPoint(u, target);
  }

  override getTangentAt(u: number, target?: Vector3): Vector3 {
    return this.getTangent(u, target);
  }
}

/** A round pipe through the points, bent with the radius `bend` at each inner point. */
export function pipe(points: readonly Spot[], radius: number, bend = 0.09, sides = 7) {
  const spots = points.map((point) => new Vector3(...point));
  const places = spots.flatMap((corner, index) => {
    const [before, after] = [spots[index - 1], spots[index + 1]];
    if (!before || !after) return [corner];
    const cut = (to: Vector3) =>
      corner.clone().lerp(to, Math.min(0.45, bend / corner.distanceTo(to)));
    return new QuadraticBezierCurve3(cut(before), corner, cut(after)).getPoints(BEND_STEPS);
  });
  return new TubeGeometry(new PipeLine(places), places.length - 1, radius, sides);
}

/** The smallest convex body around the points: a plate, a wedge or a box with cut corners. */
export function plate(points: readonly Spot[]): BufferGeometry {
  return new ConvexGeometry(points.map((point) => new Vector3(...point)));
}

/** A box by its size and centre. */
export function block(size: Spot, at: Spot): BufferGeometry {
  return new BoxGeometry(...size).translate(...at);
}

/** One geometry with only positions and normals from many; `shade` adds a colour per vertex. */
export function merged(
  parts: readonly BufferGeometry[],
  shade?: (point: Vector3, normal: Vector3, colour: Color) => void,
): BufferGeometry {
  const geometry = mergeGeometries(
    parts.map((part) => {
      const flat = part.index ? part.toNonIndexed() : part.clone();
      for (const name of Object.keys(flat.attributes))
        if (name !== "position" && name !== "normal") flat.deleteAttribute(name);
      return flat;
    }),
  );
  if (!shade) return geometry;
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const colours = new Float32Array(position.count * 3);
  const [point, up, colour] = [new Vector3(), new Vector3(), new Color()];
  for (let index = 0; index < position.count; index++) {
    colour.setRGB(1, 1, 1);
    shade(
      point.fromBufferAttribute(position, index),
      up.fromBufferAttribute(normal, index),
      colour,
    );
    colour.toArray(colours, index * 3);
  }
  return geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
}
