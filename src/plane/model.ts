// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The toy airplane (REQ-057), made in code: a yellow low-wing plane with red tips, tail and nose,
 * a cream belly, an open cockpit with a pilot, two wheels and a turning propeller. Model frame:
 * the nose points to +z, the left wing to +x, and the origin is the middle of the ball that stands
 * for the plane in contacts (PLANE_RADIUS); every part lies inside it.
 */
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { dimWithLight } from "../look/unlit";
import type { PlanePose } from "./flight";

const YELLOW = 0xffc21a;
const RED = 0xd8281f;
const CREAM = 0xfff3d6;
const DARK = 0x2b2d33;
const STEEL = 0x9aa1ab;
const GLASS = 0x9fd4ee;
const LEATHER = 0x6b3f22;
const SKIN = 0xe9b48f;
const SCARF = 0xffffff;

/** Turns of the propeller in rad/s when idle, and what full power adds. */
const SPIN = 14;
const SPIN_POWER = 40;

/** An ellipse across an axis: its place on the axis, its centre and its two half sizes. */
type Section = readonly [w: number, u: number, v: number, halfU: number, halfV: number];
/** The axis a loft runs along; (u, v, w) are the axes in turn, so its faces look outwards. */
const AXES = { x: [1, 2, 0], y: [2, 0, 1], z: [0, 1, 2] } as const;

/** A closed skin over sections in rising order; `tint` colours each face by section and side. */
function loft(
  axis: keyof typeof AXES,
  sections: readonly Section[],
  sides: number,
  tint: (section: number, side: number) => number,
): BufferGeometry {
  const [iu, iv, iw] = AXES[axis];
  const positions: number[] = [];
  const colours: number[] = [];
  const colour = new Color();
  const point = (section: number, side: number) => {
    const [w, u, v, halfU, halfV] = sections[section] as Section;
    const angle = ((side + 0.5) / sides) * 2 * Math.PI;
    const out = [0, 0, 0];
    out[iu] = u + halfU * Math.cos(angle);
    out[iv] = v + halfV * Math.sin(angle);
    out[iw] = w;
    return out;
  };
  const middle = (section: number) => {
    const [w, u, v] = sections[section] as Section;
    const out = [0, 0, 0];
    out[iu] = u;
    out[iv] = v;
    out[iw] = w;
    return out;
  };
  const face = (hex: number, ...corners: number[][]) => {
    colour.set(hex);
    for (const corner of corners) {
      positions.push(...corner);
      colours.push(colour.r, colour.g, colour.b);
    }
  };
  const last = sections.length - 1;
  for (let side = 0; side < sides; side++) {
    for (let i = 0; i < last; i++) {
      const [a, b, c, d] = [
        point(i, side),
        point(i, side + 1),
        point(i + 1, side + 1),
        point(i + 1, side),
      ] as const;
      face(tint(i, side), a, b, c, a, c, d);
    }
    face(tint(0, side), middle(0), point(0, side + 1), point(0, side));
    face(tint(last - 1, side), middle(last), point(last, side), point(last, side + 1));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** One of three.js' shapes as plain triangles in one colour. */
function painted(shape: BufferGeometry, hex: number): BufferGeometry {
  const geometry = shape.index ? shape.toNonIndexed() : shape;
  geometry.deleteAttribute("uv");
  const colour = new Color(hex);
  const { count } = geometry.getAttribute("position");
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colour.toArray(colours, i * 3);
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function join(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

/** The sections of a wing from the root outwards, for the side +1 (left) or -1 (right). */
function wing(side: 1 | -1): BufferGeometry {
  const sections: Section[] = [
    [0.08, -0.085, 0.14, 0.036, 0.235],
    [0.6, -0.035, 0.12, 0.028, 0.195],
    [0.78, -0.017, 0.11, 0.024, 0.18],
    [0.93, -0.002, 0.095, 0.019, 0.14],
    [0.98, 0.003, 0.085, 0.01, 0.08],
  ];
  const rising =
    side === 1 ? sections : sections.map(([w, ...rest]): Section => [-w, ...rest]).reverse();
  const tip = (i: number) => (side === 1 ? i >= 2 : i <= 1);
  return loft("x", rising, 8, (i) => (tip(i) ? RED : YELLOW));
}

function bodyGeometry(): BufferGeometry {
  const hull: Section[] = [
    [-0.93, 0, 0.075, 0.018, 0.03],
    [-0.6, 0, 0.055, 0.075, 0.09],
    [-0.28, 0, 0.03, 0.135, 0.155],
    [0.08, 0, 0.01, 0.175, 0.195],
    [0.42, 0, 0, 0.18, 0.19],
    [0.62, 0, 0, 0.165, 0.165],
    [0.72, 0, 0, 0.12, 0.12],
  ];
  const parts = [
    // Sides 5 to 8 of the ten look down: the cream belly. The nose is red.
    loft("z", hull, 10, (i, side) => (i >= 4 ? RED : side >= 5 && side <= 8 ? CREAM : YELLOW)),
    wing(1),
    wing(-1),
    // Tailplane and fin.
    loft(
      "x",
      [
        [-0.36, 0.09, -0.8, 0.01, 0.06],
        [-0.29, 0.09, -0.79, 0.016, 0.095],
        [0.29, 0.09, -0.79, 0.016, 0.095],
        [0.36, 0.09, -0.8, 0.01, 0.06],
      ],
      8,
      (i) => (i === 1 ? YELLOW : RED),
    ),
    loft(
      "y",
      [
        [0.06, -0.74, 0, 0.17, 0.018],
        [0.26, -0.8, 0, 0.115, 0.015],
        [0.38, -0.83, 0, 0.065, 0.01],
      ],
      8,
      () => RED,
    ),
    // Cockpit rim, windscreen and the pilot with a leather cap, goggles and a white scarf.
    painted(new CylinderGeometry(0.115, 0.125, 0.05, 10).translate(0, 0.195, -0.02), LEATHER),
    painted(new BoxGeometry(0.2, 0.1, 0.015).rotateX(-0.45).translate(0, 0.25, 0.115), GLASS),
    painted(new IcosahedronGeometry(0.085, 1).translate(0, 0.31, -0.03), SKIN),
    painted(new IcosahedronGeometry(0.093, 1).translate(0, 0.327, -0.046), LEATHER),
    painted(new BoxGeometry(0.13, 0.034, 0.03).translate(0, 0.325, 0.048), DARK),
    painted(new CylinderGeometry(0.065, 0.075, 0.04, 8).translate(0, 0.235, -0.03), SCARF),
    painted(new BoxGeometry(0.045, 0.014, 0.17).rotateX(0.2).translate(0.03, 0.25, -0.15), SCARF),
  ];
  for (const side of [1, -1]) {
    const strut = new CylinderGeometry(0.014, 0.014, 0.24, 6).rotateZ(side * 0.35);
    parts.push(painted(strut.translate(side * 0.18, -0.24, 0.26), STEEL));
    const wheel = new CylinderGeometry(0.08, 0.08, 0.05, 12).rotateZ(Math.PI / 2);
    parts.push(painted(wheel.translate(side * 0.23, -0.35, 0.26), DARK));
    const hub = new CylinderGeometry(0.035, 0.035, 0.06, 8).rotateZ(Math.PI / 2);
    parts.push(painted(hub.translate(side * 0.23, -0.35, 0.26), CREAM));
  }
  return join(parts);
}

function propellerGeometry(): BufferGeometry {
  const spinner = new ConeGeometry(0.06, 0.12, 10).rotateX(Math.PI / 2).translate(0, 0, 0.05);
  const parts = [painted(spinner, CREAM)];
  for (const side of [1, -1]) {
    const blade = new BoxGeometry(0.055, 0.24, 0.014).rotateY(side * 0.5);
    parts.push(painted(blade.translate(0, side * 0.15, 0.02), DARK));
    const tip = new BoxGeometry(0.056, 0.05, 0.016).rotateY(side * 0.5);
    parts.push(painted(tip.translate(0, side * 0.29, 0.02), YELLOW));
  }
  return join(parts);
}

export function createPlaneModel() {
  const paint = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    flatShading: true,
  });
  const body = new Mesh(bodyGeometry(), paint);
  const propeller = new Mesh(propellerGeometry(), paint);
  propeller.position.z = 0.73;
  // The blur of the turning blades.
  const disc = dimWithLight(
    new Mesh(
      new CircleGeometry(0.31, 24),
      new MeshBasicMaterial({
        color: 0xf4efe2,
        transparent: true,
        opacity: 0.16,
        side: DoubleSide,
        depthWrite: false,
      }),
    ),
  );
  disc.position.z = 0.755;
  body.castShadow = true;
  const group = new Group();
  group.name = "toy airplane";
  group.rotation.order = "YXZ";
  group.add(body, propeller, disc);
  let time = 0;

  /** Places the model at a pose and turns the propeller; the air rocks it a little. */
  function update(pose: Readonly<PlanePose>, power: number, seconds: number) {
    time += seconds;
    propeller.rotation.z =
      (propeller.rotation.z + (SPIN + SPIN_POWER * power) * seconds) % (2 * Math.PI);
    group.position.set(pose.x, pose.y, pose.z);
    group.rotation.x = 0.02 * Math.sin(1.3 * time) - pose.pitch;
    group.rotation.y = pose.heading;
    group.rotation.z = pose.bank + 0.035 * Math.sin(1.9 * time);
  }

  return { group, propeller, update };
}
