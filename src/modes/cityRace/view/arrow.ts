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
  RingGeometry,
  Shape,
  Vector3,
  type Camera,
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
export const ARROW_ABOVE = 1.3;
export const ARROW_COLOUR = 0x39ff14;
const EDGE_COLOUR = 0x041a02;

/** The arrow (m): half its length and widths, where the head begins, how thick it is, and its edge. */
const SIZE = { long: 2, head: 1.05, shaft: 0.4, neck: -0.35, thick: 0.1, edge: 0.06 } as const;
/** The halo of the night (m), and how strong it is in the middle. */
const HALO = { radius: 2.3, light: 0.12, rings: 8 } as const;
/** From so far (m) the arrow has its own size; nearer to the eye it is smaller, but not below LEAST. */
const FULL_FROM = 12;
const LEAST = 0.3;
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

/** A round glow that gets darker to its rim. */
function halo(): BufferGeometry {
  const { radius, light, rings } = HALO;
  const disc = new RingGeometry(0, radius, 32, rings);
  const places = disc.getAttribute("position");
  const paint = new Color(ARROW_COLOUR);
  const colours = Array.from({ length: places.count }, (_, corner) => {
    const share = 1 - Math.hypot(places.getX(corner), places.getY(corner)) / radius;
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
  const target = new Vector3();
  return {
    group,
    /**
     * Once per picture: from the top of the vehicle or of the head to the next arch, for the eye of
     * that racer. Without an arch the arrow is away.
     */
    point(
      roof: Point,
      to: Point | undefined,
      camera: Pick<Camera, "position" | "quaternion">,
      night: boolean,
    ) {
      group.visible = to !== undefined;
      if (!to) return;
      group.position.set(roof.x, roof.y + ARROW_ABOVE, roof.z);
      // It rolls about its way, so that the eye sees its flat side.
      group.up.subVectors(camera.position, group.position);
      group.scale.setScalar(Math.max(group.up.length() / FULL_FROM, LEAST));
      group.lookAt(target.set(to.x, to.y, to.z));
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
