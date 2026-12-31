// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the large neon-green arrow above a racer, a solid body with light and shade. It points
 * straight to their next arch, up and down too. Each racer has an arrow on a layer of its own, so only the
 * camera that enables `arrowLayer(racer)` sees it. Nothing in the world hides it, and at night it glows.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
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

/** The arrow (m) from its middle: to the tip, the tail and the head; the radii of head and shaft; its edge. */
const SIZE = { tip: 1.85, tail: -1.65, neck: -0.2, head: 0.8, shaft: 0.34, edge: 0.06 } as const;
/** So many flat sides make it round. */
const SIDES = 16;
/**
 * The light comes over the left shoulder of the racer, so one side of the arrow is always brighter than
 * the other, wherever it points. In the shade it keeps this part of its neon green.
 */
const LIGHT = new Vector3(-0.4, 0.6, 0.7).normalize();
const SHADE = 0.36;
/** The halo of the night (m), and how strong it is in the middle. */
const HALO = { radius: 2.3, light: 0.12, parts: 24 } as const;
/** From so far (m) the arrow has its own size; nearer to the eye it is smaller, but not below LEAST. */
const FULL_FROM = 30;
const LEAST = 0.13;
/**
 * The arrow is never nearer than this (radians) to the line of the eye, where nobody could read it. One
 * that points away from the eye lifts its tip, and one that points at the eye lowers it.
 */
const LEAST_ANGLE = 0.8;
/**
 * So far it reaches up from its middle, with room for the frame of the half: the tangent for the eye. On a
 * way ahead the tip is on top, and on a way back the rim of the shaft, which reaches farther.
 */
const REACH =
  (SIZE.shaft * Math.cos(LEAST_ANGLE) - SIZE.tail * Math.sin(LEAST_ANGLE) + 0.35) / FULL_FROM;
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

/** A round shaft and a cone, with the tip towards +z; it is larger by `grow` on all sides. */
function solid(grow: number): BufferGeometry {
  const { head, shaft } = SIZE;
  const part = (made: BufferGeometry, from: number, to: number) =>
    made.translate(0, (from + to) / 2, 0).rotateX(Math.PI / 2);
  const [tail, back, tip] = [SIZE.tail - grow, SIZE.neck - grow, SIZE.tip + 1.7 * grow];
  const round = shaft + grow;
  return mergeGeometries([
    part(new CylinderGeometry(round, round, back - tail, SIDES), tail, back),
    part(new ConeGeometry(head + 1.5 * grow, tip - back, SIDES), back, tip),
  ]);
}

/** Every corner gets the colour; the shader adds the light. */
function painted(geometry: BufferGeometry, colour: number) {
  const paint = new Color(colour).toArray();
  const { count } = geometry.getAttribute("position");
  const colours = Array.from({ length: count }, () => paint);
  return geometry.setAttribute("color", new Float32BufferAttribute(colours.flat(), 3));
}

/** A larger arrow that shows only its far side: a dark edge before a bright sky or green trees. */
const edge = () =>
  // The mirror turns its faces inwards, and a round body stays as it is.
  painted(solid(SIZE.edge).scale(-1, 1, 1), EDGE_COLOUR);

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
        `${chunk}
gl_Position.z = ${FRONT} * gl_Position.z - ${1 - FRONT} * gl_Position.w;
float lit = max(dot(normalize(normalMatrix * normal), vec3(${LIGHT.toArray().join()})), 0.0);
vColor.rgb *= mix(${SHADE}, 1.0, lit);`,
    );
  };
  const glow = { blending: AdditiveBlending, depthWrite: false, depthTest: false } as const;
  return { body, halo: new MeshBasicMaterial({ ...neon, ...glow }) };
}
export type ArrowMaterials = ReturnType<typeof arrowMaterials>;

/** The arrow of a racer: 0 is red, 1 is blue. */
export function createArrow(racer: number, materials: ArrowMaterials) {
  const top = painted(solid(0), ARROW_COLOUR);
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
      // "Up" is the way to the eye. The arrow never points along it, so it turns without a jump.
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
