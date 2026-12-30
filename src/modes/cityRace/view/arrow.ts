// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the large neon-green arrow above a racer. It points straight to their next arch, up and
 * down too. Each racer has an arrow on a layer of its own, so only the camera that enables
 * `arrowLayer(racer)` sees it. Nothing in the world hides it, and at night it glows.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Shape,
  Vector3,
  type PerspectiveCamera,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Point } from "./contract";

/** The layers of src/shadows.ts end before this one. */
const FIRST_LAYER = 5;
export const arrowLayer = (racer: number) => FIRST_LAYER + racer;
/**
 * So high above the roof or the head of the racer (m): the eye looks down on it, so an arrow that
 * points away from the eye still shows its whole shape.
 */
export const ARROW_ABOVE = 1.45;
export const ARROW_COLOUR = 0x39ff14;
const EDGE_COLOUR = 0x041a02;

/** The arrow (m): half its length and widths, where the head begins, how thick it is, and its edge. */
const SIZE = { long: 2, head: 1.05, shaft: 0.4, neck: -0.35, thick: 0.1, edge: 0.06 } as const;
/** The halo of the night (m), and how strong it is in the middle. */
const HALO = { radius: 2.3, light: 0.12, parts: 24 } as const;
/** From so far (m) the arrow has its own size; nearer to the eye it is smaller, but not below LEAST. */
const FULL_FROM = 28.5;
const LEAST = 0.13;
/**
 * The arrow is never nearer than this (radians) to the line of the eye, where nobody could read it. One
 * that points away from the eye lifts its tip, and one that points at the eye lowers it.
 */
const LEAST_ANGLE = 0.7;
/** So far it reaches up from its middle on a way ahead, with some room: the tangent for the eye. */
const REACH = (SIZE.long * Math.sin(LEAST_ANGLE) + 0.3) / FULL_FROM;
const UP = new Vector3(0, 1, 0);

/** Turns a way out of the line of the eye. Both are 1 m long; `away` goes from the eye to the arrow. */
function readable(way: Vector3, away: Vector3) {
  const [along, limit] = [way.dot(away), Math.cos(LEAST_ANGLE)];
  const over = Math.abs(along) - limit;
  if (over <= 0) return;
  const side = Math.sign(along);
  // What the eye sees of it, and more and more of "up" or "down" the less that is.
  way
    .addScaledVector(away, -along)
    .addScaledVector(UP, (side * over) / (1 - limit))
    .addScaledVector(away, -way.dot(away))
    .normalize();
  way.multiplyScalar(Math.sin(LEAST_ANGLE)).addScaledVector(away, side * limit);
}

/** The eye of a racer. */
type Eye = Pick<PerspectiveCamera, "position" | "quaternion" | "projectionMatrix">;
const [seen, turn] = [new Vector3(), new Quaternion()];
/** Lowers a place until the picture shows all of the arrow there: above a tank or a bus it is too high. */
function keepInside(place: Vector3, { position, quaternion, projectionMatrix }: Eye) {
  seen.copy(place).sub(position).applyQuaternion(turn.copy(quaternion).invert());
  const top = 1 / projectionMatrix.elements[5] - REACH;
  const over = seen.y + seen.z * top;
  if (seen.z < 0 && over > 0)
    place.addScaledVector(seen.copy(UP).applyQuaternion(quaternion), -over);
}

/** The share of the depth that the arrow takes, at the very front. */
const FRONT = 0.05;

/** The arrow lies flat with its tip towards +z; it is larger by `grow` on all sides. */
function plate(grow: number): BufferGeometry {
  const { long, head, shaft, neck, thick } = SIZE;
  const [side, back, tail] = [shaft + grow, neck - grow, -long - grow];
  const outline = [
    ...[[0, long + 1.7 * grow] as const, [-head - 2 * grow, back] as const],
    ...[[-side, back] as const, [-side, tail] as const, [side, tail] as const],
    ...[[side, back] as const, [head + 2 * grow, back] as const],
  ].map(([x, y]) => ({ x, y }));
  const shape = new Shape();
  outline.forEach(({ x, y }, index) => (index === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  const depth = thick + 2 * grow;
  const made = new ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  made.deleteAttribute("uv");
  return made.translate(0, 0, -depth / 2).rotateX(Math.PI / 2);
}

/** Each corner gets the colour, as bright as `light` says for the direction in which it looks up. */
function painted(geometry: BufferGeometry, colour: number, light: (up: number) => number) {
  const normals = geometry.getAttribute("normal");
  const paint = new Color(colour);
  const colours = Array.from({ length: normals.count }, (_, corner) =>
    paint.toArray().map((part) => part * light(normals.getY(corner))),
  );
  return geometry.setAttribute("color", new Float32BufferAttribute(colours.flat(), 3));
}

/** A larger arrow that shows only its far side: a dark edge before a bright sky or green trees. */
function edge(): BufferGeometry {
  const hull = plate(SIZE.edge);
  const places = hull.getAttribute("position");
  const [a, b] = [new Vector3(), new Vector3()];
  for (let corner = 0; corner < places.count; corner += 3) {
    a.fromBufferAttribute(places, corner);
    b.fromBufferAttribute(places, corner + 1);
    places.setXYZ(corner, b.x, b.y, b.z);
    places.setXYZ(corner + 1, a.x, a.y, a.z);
  }
  return painted(hull, EDGE_COLOUR, () => 1);
}

/**
 * A round glow that gets darker to its rim. It is a square, as a ring would be one more shape of three.js
 * in the code that loads at the start.
 */
function halo(): BufferGeometry {
  const { radius, light, parts } = HALO;
  const disc = new PlaneGeometry(2 * radius, 2 * radius, parts, parts);
  const places = disc.getAttribute("position");
  const paint = new Color(ARROW_COLOUR);
  const colours = Array.from({ length: places.count }, (_, corner) => {
    const away = Math.hypot(places.getX(corner), places.getY(corner)) / radius;
    const share = Math.max(1 - away, 0);
    return paint.toArray().map((part) => part * light * share * share);
  });
  return disc.setAttribute("color", new Float32BufferAttribute(colours.flat(), 3));
}

/** The materials of both arrows. The exposure of the night and the haze leave them alone. */
export function arrowMaterials() {
  const neon = { vertexColors: true, toneMapped: false, fog: false, transparent: true } as const;
  const body = new MeshBasicMaterial(neon);
  body.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      (chunk) =>
        `${chunk}\ngl_Position.z = ${FRONT} * gl_Position.z - ${1 - FRONT} * gl_Position.w;`,
    );
  };
  const glow = { blending: AdditiveBlending, depthWrite: false, depthTest: false } as const;
  return { body, halo: new MeshBasicMaterial({ ...neon, ...glow }) };
}
export type ArrowMaterials = ReturnType<typeof arrowMaterials>;

/** The arrow of a racer: 0 is red, 1 is blue. */
export function createArrow(racer: number, materials: ArrowMaterials) {
  const top = painted(plate(0), ARROW_COLOUR, (up) => 0.7 + 0.3 * up);
  const body = new Mesh(mergeGeometries([edge(), top]), materials.body);
  const glow = new Mesh(halo(), materials.halo);
  const group = new Group();
  group.name = "city race arrow";
  group.add(glow, body);
  [glow, body].forEach((mesh, index) => {
    mesh.layers.set(arrowLayer(racer));
    // After everything else in the picture, the glow first.
    mesh.renderOrder = 20 + index;
    mesh.frustumCulled = false;
  });
  const [target, away] = [new Vector3(), new Vector3()];
  return {
    group,
    /**
     * Once per picture: from the top of the vehicle or of the head to the next arch, for the eye of
     * that racer. Without an arch the arrow is away.
     */
    point(roof: Point, to: Point | undefined, camera: Eye, night: boolean) {
      group.visible = to !== undefined;
      if (!to) return;
      group.position.set(roof.x, roof.y + ARROW_ABOVE, roof.z);
      keepInside(group.position, camera);
      // It rolls about its way, so that the eye sees its flat side.
      group.up.subVectors(camera.position, group.position);
      group.scale.setScalar(Math.max(group.up.length() / FULL_FROM, LEAST));
      target.set(to.x, to.y, to.z).sub(group.position).normalize();
      readable(target, away.copy(group.up).negate().normalize());
      group.lookAt(target.add(group.position));
      glow.visible = night;
      glow.quaternion.copy(group.quaternion).invert().multiply(camera.quaternion);
    },
    /** Out of the scene and off the graphics card; the materials stay for the next race. */
    free() {
      group.removeFromParent();
      for (const { geometry } of [glow, body]) geometry.dispose();
    },
  };
}
export type Arrow = ReturnType<typeof createArrow>;
