// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The pogo stick (REQ-047), made in code: a rubber tip, a steel spring, and the upper part with
 * the pole, the two foot pegs and the handle with its grips. Stick frame: the tip stands at
 * y = 0 on the pole axis (x = z = 0), facing +z like the figure. On landing the spring squashes
 * and the upper part, and the rider on it, sinks by up to SPRING_TRAVEL.
 */
import {
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  TubeGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GRIP } from "./pose";

/** Top of the rubber tip, length of the spring above it and its squash, in metres. */
export const TIP_TOP = 0.05;
export const SPRING_LENGTH = 0.26;
export const SPRING_TRAVEL = 0.12;
/** Top of the foot pegs above the tip: the rider's soles stand here. */
export const PEG_Y = TIP_TOP + SPRING_LENGTH;
const PEG_HEIGHT = 0.02;
const POLE_RADIUS = 0.017;
/** The pole reaches a little above the handle; the handle sits at the hands. */
const HANDLE_Y = PEG_Y + GRIP.y;
const POLE_TOP = HANDLE_Y + 0.06;
const HANDLE_HALF = GRIP.x + 0.06;
const COIL_RADIUS = 0.034;
const COIL_TURNS = 9;
const WIRE_RADIUS = 0.006;

const BLUE = 0x2a7de1;
const GRIP_RED = 0xd63a2f;
const STEEL_DARK = 0x3a3d42;

/** Height of the soles above the tip for a spring compression from 0 to 1. */
export function soleHeight(spring: number): number {
  return PEG_Y - spring * SPRING_TRAVEL;
}

/** A coil from y = 0 up to SPRING_LENGTH around the pole axis, 12 points per turn. */
function coil(): CatmullRomCurve3 {
  const count = COIL_TURNS * 12;
  const points = Array.from({ length: count + 1 }, (_, i) => {
    const angle = (2 * Math.PI * i) / 12;
    const y = (SPRING_LENGTH * i) / count;
    return new Vector3(COIL_RADIUS * Math.cos(angle), y, COIL_RADIUS * Math.sin(angle));
  });
  return new CatmullRomCurve3(points);
}

function painted(geometry: BufferGeometry, color: number): BufferGeometry {
  const count = geometry.getAttribute("position").count;
  const tint = new Color(color);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  return geometry;
}

/** A cylinder along x from x0 to x1 at height y and depth z. */
function bar(x0: number, x1: number, y: number, z: number, radius: number, color: number) {
  const geometry = new CylinderGeometry(radius, radius, x1 - x0, 12);
  geometry.rotateZ(Math.PI / 2).translate((x0 + x1) / 2, y, z);
  return painted(geometry, color);
}

function upperGeometry(): BufferGeometry {
  const pole = new CylinderGeometry(POLE_RADIUS, POLE_RADIUS, POLE_TOP - PEG_Y, 14);
  pole.translate(0, (PEG_Y + POLE_TOP) / 2, 0);
  const parts = [painted(pole, BLUE)];
  // Foot pegs: flat plates left and right of the pole, under the middle of each foot.
  for (const side of [1, -1]) {
    const peg = new BoxGeometry(0.12, PEG_HEIGHT, 0.11);
    parts.push(painted(peg.translate(side * 0.1, PEG_Y - PEG_HEIGHT / 2, -0.03), STEEL_DARK));
  }
  // The handle: a bracket forward from the pole, the bar across, and a grip at each end.
  const bracket = new BoxGeometry(0.03, 0.03, GRIP.z + 0.04);
  parts.push(painted(bracket.translate(0, HANDLE_Y, GRIP.z / 2), STEEL_DARK));
  parts.push(bar(-HANDLE_HALF, HANDLE_HALF, HANDLE_Y, GRIP.z, 0.014, BLUE));
  for (const side of [1, -1]) {
    const inner = side * (GRIP.x - 0.07);
    parts.push(
      bar(
        Math.min(inner, side * HANDLE_HALF),
        Math.max(inner, side * HANDLE_HALF),
        HANDLE_Y,
        GRIP.z,
        0.022,
        GRIP_RED,
      ),
    );
  }
  const merged = mergeGeometries(parts) as BufferGeometry;
  for (const part of parts) part.dispose();
  return merged;
}

export function createPogoModel() {
  const tipGeometry = new CylinderGeometry(0.026, 0.034, TIP_TOP, 14).translate(0, TIP_TOP / 2, 0);
  const tip = new Mesh(tipGeometry, new MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.9 }));
  const springGeometry = new TubeGeometry(coil(), COIL_TURNS * 14, WIRE_RADIUS, 6, false);
  const spring = new Mesh(
    springGeometry,
    new MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.85, roughness: 0.3 }),
  );
  spring.position.y = TIP_TOP;
  const upper = new Mesh(
    upperGeometry(),
    new MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.45 }),
  );
  const group = new Group();
  group.name = "pogo stick";
  for (const mesh of [tip, spring, upper]) {
    mesh.castShadow = true;
    group.add(mesh);
  }

  /** Squashes the spring by the compression (0 to 1) and lowers the upper part with it. */
  function update(compression: number) {
    const travel = compression * SPRING_TRAVEL;
    spring.scale.y = (SPRING_LENGTH - travel) / SPRING_LENGTH;
    upper.position.y = -travel;
  }

  return { group, tip, spring, upper, update };
}
