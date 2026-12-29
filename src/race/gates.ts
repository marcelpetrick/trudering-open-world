// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-099: the gates of a race as things in the world: two posts and a banner, the start line with a
 * chequered one, and an arrow above the vehicle. They are three draw calls with one shader, and
 * nothing collides with them. All of it is made at the start of a race and freed at its end.
 */
import {
  BoxGeometry,
  type BufferGeometry,
  type Camera,
  Color,
  ConeGeometry,
  Float32BufferAttribute,
  Group,
  type InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Track } from "./tracks";

/** So high is the way below the banner (m): the tallest vehicle is lower. */
export const CLEAR_HEIGHT = 5.2;
/** The banner and its cells, and how far a post goes into a slope (m). */
const BANNER = { height: 1.3, depth: 0.2 } as const;
const POST = { side: 0.32, below: 2 } as const;
const ROWS = 2;
/** The arrow (m). */
const ARROW = { long: 1.2, wide: 0.4, high: 0.14 } as const;
/** The arrow leans to the eye by asin 0.8, so ahead shows as up and behind as down. */
const LEAN = Math.asin(0.8);
const UP = new Vector3(0, 1, 0);
const RIGHT = new Vector3(1, 0, 0);

/** Who comes from the wrong side sees a dark banner. */
const BACK = 0.12;
const DARK = 0.03;

/** How a gate shows: the next one is bright, the one after it paler, and a passed one is green. */
export type GateLook = "next" | "after" | "passed" | "plain" | "hidden";
export const GATE_COLOURS: Readonly<Record<GateLook, number>> = {
  next: 0xff7a00,
  after: 0xffdcae,
  passed: 0x2fbf5b,
  plain: 0xffffff,
  hidden: 0xffffff,
};

/** The look of the gate with this number, from 1 to the start line, while `next` counts. */
export function lookOf(gate: number, next: number, gates: number): GateLook {
  if (gate === next) return "next";
  if (gate === next + 1) return "after";
  if (gate === gates) return "plain";
  return gate < next ? "passed" : "hidden";
}

/** Writes a grey into each corner; the colour of the gate comes on top. */
function shaded(geometry: BufferGeometry, light: (x: number, y: number, z: number) => number) {
  const normals = geometry.getAttribute("normal").array;
  const greys = Array.from(normals, (_, index) => {
    const corner = index - (index % 3);
    return light(
      normals[corner] as number,
      normals[corner + 1] as number,
      normals[corner + 2] as number,
    );
  });
  return geometry.setAttribute("color", new Float32BufferAttribute(greys, 3));
}

const posts = (width: number) =>
  [-1, 1].map((side) => {
    const { side: thick, below } = POST;
    const height = CLEAR_HEIGHT + BANNER.height + below;
    const post = new BoxGeometry(thick, height, thick);
    return shaded(post.translate((side * width) / 2, height / 2 - below, 0), () => 1);
  });

/** A gate in the middle of the world; the way through it is +z. */
export function gateGeometry(width: number): BufferGeometry {
  const banner = new BoxGeometry(width, BANNER.height, BANNER.depth);
  banner.translate(0, CLEAR_HEIGHT + BANNER.height / 2, 0);
  return mergeGeometries([...posts(width), shaded(banner, (_x, _y, z) => (z > 0 ? BACK : 1))]);
}

export function startGeometry(width: number): BufferGeometry {
  const high = BANNER.height / ROWS;
  const columns = Math.round(width / high);
  const wide = width / columns;
  const cells = Array.from({ length: ROWS * columns }, (_, index) => {
    const [row, column] = [Math.floor(index / columns), index % columns];
    const cell = new BoxGeometry(wide, high, BANNER.depth);
    cell.translate((column + 0.5) * wide - width / 2, CLEAR_HEIGHT + (row + 0.5) * high, 0);
    return shaded(cell, () => ((row + column) % 2 === 0 ? 1 : DARK));
  });
  return mergeGeometries([...posts(width), ...cells]);
}

function arrowGeometry(): BufferGeometry {
  const { long, wide, high } = ARROW;
  const head = new ConeGeometry(wide, long / 2, 4, 1).rotateY(Math.PI / 4);
  head.scale(1, 1, high / wide).rotateX(Math.PI / 2);
  const shaft = new BoxGeometry(wide * 0.6, high, long / 2);
  const light = (_x: number, y: number) => 0.75 + 0.25 * y;
  return mergeGeometries([
    shaded(head.translate(0, 0, long / 4), light),
    shaded(shaft.translate(0, 0, -long / 4), light),
  ]);
}

/** One material for all races, so its shader is built once. */
export const gateMaterial = () => new MeshBasicMaterial({ vertexColors: true });

/** True when the camera sees a place, if nothing stands before it. */
export function inPicture(camera: Camera, x: number, y: number, z: number): boolean {
  const at = new Vector3(x, y, z).project(camera);
  return Math.abs(at.x) < 1 && Math.abs(at.y) < 1 && at.z < 1;
}

export function buildGates(
  { gates, width }: Track,
  groundAt: (x: number, z: number) => number,
  material: MeshBasicMaterial,
) {
  const group = new Group();
  group.name = "race";
  const colour = new Color();
  const make = (name: string, geometry: BufferGeometry, count: number) => {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.name = name;
    // The gates stand all over the track, so it is always near one of them.
    mesh.frustumCulled = false;
    for (let index = 0; index < count; index++)
      mesh.setColorAt(index, colour.setHex(GATE_COLOURS.next));
    group.add(mesh);
    return mesh;
  };
  const line = make("gates", gateGeometry(width), gates.length - 1);
  const start = make("start", startGeometry(width), 1);
  const arrow = make("arrow", arrowGeometry(), 1);
  arrow.setMatrixAt(0, new Matrix4());

  const places = gates.map(({ x, z, heading }) =>
    new Matrix4().makeRotationY(heading).setPosition(x, groundAt(x, z), z),
  );
  const nowhere = new Matrix4().makeScale(0, 0, 0);
  const turn = new Quaternion();

  return {
    group,
    /** `next` is the number of the gate that counts now. */
    show: (next: number) => {
      for (let gate = 1; gate <= gates.length; gate++) {
        const look = lookOf(gate, next, gates.length);
        const [mesh, index] = gate === gates.length ? [start, 0] : [line, gate - 1];
        const place = places[gate % gates.length] as Matrix4;
        mesh.setMatrixAt(index, look === "hidden" ? nowhere : place);
        mesh.setColorAt(index, colour.setHex(GATE_COLOURS[look]));
      }
      for (const { instanceMatrix, instanceColor } of [line, start]) {
        instanceMatrix.needsUpdate = true;
        (instanceColor as InstancedBufferAttribute).needsUpdate = true;
      }
    },
    /**
     * The arrow at a place, with its way and the compass direction of the camera (radians);
     * undefined hides it.
     */
    point: (
      at: { readonly x: number; readonly y: number; readonly z: number } | undefined,
      way = 0,
      view = 0,
    ) => {
      arrow.visible = at !== undefined;
      if (at) arrow.position.set(at.x, at.y, at.z);
      arrow.quaternion
        .setFromAxisAngle(UP, view)
        .multiply(turn.setFromAxisAngle(RIGHT, -LEAN))
        .multiply(turn.setFromAxisAngle(UP, way - view));
    },
    /** Out of the scene and off the graphics card; the shader stays for the next race. */
    free: () => {
      group.removeFromParent();
      for (const mesh of [line, start, arrow]) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
    },
  };
}
export type Gates = ReturnType<typeof buildGates>;
