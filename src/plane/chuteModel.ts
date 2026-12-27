// SPDX-License-Identifier: GPL-3.0-or-later
/** The small parachute (REQ-071), made in code. Its origin is at the feet of the figure. */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { canopyAt, hangingBody, LANDING, LIES_ASIDE, RIM } from "./landingPose";

const RADIUS = 1.3;
/** The canopy is a flat cap: this share of a ball from the top, then squashed. */
const CAP = 0.42 * Math.PI;
const SQUASH = 0.7;
/** Height of the shoulders above the feet, in metres. */
const SHOULDERS = 1.4;
const SHOULDER_HALF = 0.2;
const PANELS = 12;
const COLOURS = [new Color(0xd63a2f), new Color(0xf4f1e8)] as const;

/** The cap with its panels in two colours. */
function canopyGeometry(): BufferGeometry {
  const geometry = new SphereGeometry(RADIUS / Math.sin(CAP), PANELS, 5, 0, 2 * Math.PI, 0, CAP)
    .toNonIndexed()
    .scale(1, SQUASH, 1);
  geometry.computeBoundingBox();
  geometry.translate(0, RIM - (geometry.boundingBox?.min.y as number), 0);
  const position = geometry.getAttribute("position");
  const colours = new Float32Array(3 * position.count);
  for (let i = 0; i < position.count; i += 3) {
    // The middle of each triangle tells which panel it belongs to.
    const x = position.getX(i) + position.getX(i + 1) + position.getX(i + 2);
    const z = position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2);
    const turn = (Math.atan2(z, x) + Math.PI) / (2 * Math.PI);
    const colour = COLOURS[Math.floor(turn * PANELS) % 2] as Color;
    for (let k = 0; k < 3; k++) colour.toArray(colours, 3 * (i + k));
  }
  geometry.setAttribute("color", new BufferAttribute(colours, 3));
  return geometry;
}

/** One line from a shoulder to the rim for every second panel. */
function lineGeometry(): BufferGeometry {
  const points: Vector3[] = [];
  for (let i = 0; i < PANELS / 2; i++) {
    const angle = (4 * Math.PI * i) / PANELS;
    const [x, z] = [Math.cos(angle) * RADIUS, Math.sin(angle) * RADIUS];
    points.push(new Vector3(Math.sign(x) * SHOULDER_HALF, SHOULDERS, 0), new Vector3(x, RIM, z));
  }
  return new BufferGeometry().setFromPoints(points);
}

export function createChuteModel() {
  const canopy = new Mesh(
    canopyGeometry(),
    new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.8 }),
  );
  canopy.castShadow = true;
  const lines = new LineSegments(lineGeometry(), new LineBasicMaterial({ color: 0x33363b }));
  const group = new Group();
  group.name = "parachute";
  group.add(canopy, lines);

  /** The canopy with its rim at a height, beside and behind the feet, and the lines below it. */
  function place(x: number, back: number, rim: number, tall: number, wide: number) {
    canopy.position.set(x, rim - RIM * tall, -back);
    canopy.scale.set(wide, tall, wide);
    // The shares of the heights are the same, so the lines keep to the rim.
    lines.position.set(x, 0, -back);
    lines.scale.set(wide, rim / RIM, wide);
    canopy.rotation.z = lines.rotation.z = 0;
  }

  // The game does not call these two yet (REQ-071, CR-15): they wait for the module of the flight.
  return {
    group,
    canopy,
    lines,
    /** Open over the figure of hangingPose, with the same lean and height above the ground. */
    hang(lean: number, height: number) {
      const body = hangingBody(lean, height);
      group.rotation.z = body.lean;
      group.visible = true;
      place(0, body.back, RIM, 1, 1);
    },
    /**
     * Falling and lying, `at` seconds after the landing. The group stays where the figure landed.
     * `side`: 1 falls to its left, -1 to its right. `rise`: how much higher the ground is there,
     * LIES_ASIDE metres beside that place.
     */
    fall(at: number, side: 1 | -1 = 1, rise = 0) {
      const { aside, back, drop, tall, wide } = canopyAt(at);
      const down = aside / LIES_ASIDE;
      group.rotation.z = 0;
      group.visible = at < LANDING.gone;
      place(side * aside, back, RIM - drop, tall, wide);
      for (const part of [canopy, lines]) {
        part.position.y += down * rise;
        part.rotation.z = side * down * Math.atan2(rise, LIES_ASIDE);
      }
    },
  };
}
