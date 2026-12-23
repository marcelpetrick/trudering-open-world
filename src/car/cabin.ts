// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type MeshPhysicalMaterial,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { GLASS_NAMES, type GlassName } from "./damage";

type Corner = readonly [number, number, number];

const frontSill: Corner = [0.682, 0.888, 0.81];
const frontRoof: Corner = [0.49, 1.402, 0.16];
const rearRoof: Corner = [0.49, 1.402, -1.18];
const rearSill: Corner = [0.684, 0.892, -1.83];
const pillarRoof: Corner = [0.49, 1.404, -0.37];
const pillarSill: Corner = [0.684, 0.892, -0.27];
const quarter: Corner = [0.664, 0.893, -1.61];

const mirror = ([x, y, z]: Corner): Corner => [-x, y, z];
const side = (name: GlassName, points: readonly Corner[]) =>
  name.endsWith("Right") ? points.map(mirror) : points;

export const PANE_CORNERS: Readonly<Record<GlassName, readonly Corner[]>> = {
  windshield: [mirror(frontSill), frontSill, frontRoof, mirror(frontRoof)],
  rear: [rearSill, mirror(rearSill), mirror(rearRoof), rearRoof],
  frontLeft: [pillarSill, frontSill, frontRoof, pillarRoof],
  frontRight: side("frontRight", [pillarSill, frontSill, frontRoof, pillarRoof]),
  rearLeft: [quarter, pillarSill, pillarRoof, rearRoof],
  rearRight: side("rearRight", [quarter, pillarSill, pillarRoof, rearRoof]),
};

export function paneGeometry(name: GlassName): BufferGeometry {
  const points = PANE_CORNERS[name];
  const center = new Vector3();
  for (const point of points) center.add(new Vector3(...point).multiplyScalar(0.25));
  const geometry = new BufferGeometry()
    .setAttribute(
      "position",
      new Float32BufferAttribute(
        points.flatMap((p) => new Vector3(...p).lerp(center, 0.046).toArray()),
        3,
      ),
    )
    .setAttribute("uv", new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    .setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  return geometry;
}

export type Part = readonly [BufferGeometry, number];
const dark = 0x22262a;
const steel = 0x697077;
const cloth = 0x3e454c;
const leather = 0x292c30;

export function colored(parts: readonly Part[], name: string) {
  const geometry = mergeGeometries(
    parts.map(([original, color]) => {
      const part = original.index ? original.toNonIndexed() : original;
      // No texture lies on these parts, and plates without uv must merge with boxes that have it.
      part.deleteAttribute("uv");
      const vertex = new Color(color);
      const colors = new Float32Array(part.getAttribute("position").count * 3);
      for (let index = 0; index < colors.length; index += 3) vertex.toArray(colors, index);
      return part.setAttribute("color", new Float32BufferAttribute(colors, 3));
    }),
  );
  const mesh = new Mesh(
    geometry,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: DoubleSide }),
  );
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

export const padded = (width: number, height: number, length: number, radius: number) =>
  new RoundedBoxGeometry(width, height, length, 2, radius);

function bar(a: Corner, b: Corner, width: number, depth = width) {
  const start = new Vector3(...a);
  const end = new Vector3(...b);
  const delta = end.clone().sub(start);
  const geometry = new BoxGeometry(width, delta.length() + 0.024, depth);
  const pivot = new Group();
  pivot.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), delta.normalize());
  pivot.updateMatrix();
  return geometry.applyMatrix4(pivot.matrix).translate(...start.lerp(end, 0.5).toArray());
}

export function limb(a: Corner, b: Corner, radius: number) {
  const start = new Vector3(...a);
  const end = new Vector3(...b);
  const direction = end.clone().sub(start);
  const pivot = new Group();
  pivot.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), direction.clone().normalize());
  pivot.updateMatrix();
  return new CapsuleGeometry(radius, direction.length(), 4, 10)
    .applyMatrix4(pivot.matrix)
    .translate(...start.lerp(end, 0.5).toArray());
}

export function seat(x: number, z: number, width: number): Part[] {
  return [
    [padded(width, 0.14, 0.49, 0.065).translate(x, 0.56, z), leather],
    [padded(width * 0.72, 0.032, 0.41, 0.015).translate(x, 0.634, z + 0.012), cloth],
    [
      padded(width, 0.49, 0.12, 0.055)
        .rotateX(-0.15)
        .translate(x, 0.826, z - 0.205),
      leather,
    ],
    [
      padded(width * 0.7, 0.4, 0.027, 0.012)
        .rotateX(-0.15)
        .translate(x, 0.82, z - 0.138),
      cloth,
    ],
    [padded(0.2, 0.14, 0.11, 0.045).translate(x, 1.132, z - 0.247), leather],
  ];
}

/** The steering wheel, facing the driver behind it. */
export function steeringWheel() {
  return colored(
    [
      [new TorusGeometry(0.131, 0.015, 8, 24), dark],
      [new CylinderGeometry(0.049, 0.054, 0.03, 12).rotateX(Math.PI / 2), leather],
      [bar([-0.12, 0, 0], [0.12, 0, 0], 0.019), steel],
      [bar([0, -0.12, 0], [0, 0, 0], 0.023), dark],
    ],
    "steering wheel",
  );
}

/** The driver at the wheel, on the left seat (x 0.35 m) with the hips at 0.65 m. */
export function driverFigure() {
  return colored(
    [
      [padded(0.31, 0.38, 0.18, 0.075).rotateX(-0.12).translate(0.35, 0.87, -0.225), 0x294351],
      [new CylinderGeometry(0.047, 0.05, 0.08, 12).translate(0.35, 1.066, -0.23), 0xb77b5d],
      [
        new SphereGeometry(0.115, 16, 12).scale(0.83, 1.14, 0.87).translate(0.35, 1.182, -0.233),
        0xc89270,
      ],
      [
        new SphereGeometry(0.113, 16, 10, 0, Math.PI * 2, 0, 1.25)
          .scale(0.88, 1.07, 0.91)
          .translate(0.35, 1.207, -0.25),
        0x282320,
      ],
      ...[-1, 1].flatMap((s): Part[] => {
        const leg = 0.35 + s * 0.078;
        const shoulder = 0.35 + s * 0.145;
        const grip = 0.345 + s * 0.105;
        return [
          [limb([leg, 0.65, -0.2], [leg, 0.68, 0.19], 0.064), 0x303d48],
          [limb([leg, 0.66, 0.2], [leg, 0.47, 0.46], 0.048), 0x303d48],
          [limb([shoulder, 0.99, -0.2], [shoulder, 0.87, 0.105], 0.046), 0x294351],
          [limb([shoulder, 0.87, 0.105], [grip, 0.95, 0.407], 0.035), 0x294351],
          [new SphereGeometry(0.036, 10, 8).translate(grip, 0.95, 0.437), 0xc89270],
        ];
      }),
    ],
    "driver",
  );
}

export function buildCabin(paint: MeshPhysicalMaterial) {
  const interior = colored(
    [
      [padded(1.48, 0.13, 2.73, 0.06).translate(0, 0.368, -0.47), dark],
      [padded(1.43, 0.27, 0.38, 0.08).translate(0, 0.77, 0.7), dark],
      [padded(1.35, 0.023, 0.026, 0.01).translate(0, 0.81, 0.505), steel],
      [padded(0.39, 0.1, 0.12, 0.04).translate(0.35, 0.907, 0.62), dark],
      [padded(0.29, 0.07, 0.014, 0.005).translate(0.35, 0.905, 0.554), 0x334a60],
      [padded(0.22, 0.27, 0.84, 0.06).translate(0, 0.52, 0.23), dark],
      [padded(0.11, 0.05, 0.13, 0.02).translate(0, 0.67, 0.22), leather],
      [new CylinderGeometry(0.012, 0.016, 0.16, 10).rotateX(-0.24).translate(0, 0.73, 0.22), steel],
      [new SphereGeometry(0.037, 12, 8).translate(0, 0.81, 0.2), dark],
      [padded(0.42, 0.2, 0.48, 0.07).translate(0, 0.57, 1.38), steel],
      [padded(1.15, 0.13, 0.57, 0.04).translate(0, 0.39, 1.38), dark],
      ...[-0.365, 0.365].flatMap((x) => [...seat(x, -0.13, 0.43), ...seat(x, -1.06, 0.48)]),
    ],
    "interior",
  );
  const steering = steeringWheel();
  steering.position.set(0.345, 0.927, 0.455);
  steering.rotation.x = 0.28;
  const driver = driverFigure();
  const structure = colored(
    [
      ...[1, -1].flatMap((s): Part[] => {
        const flip = (p: Corner): Corner => (s === 1 ? p : mirror(p));
        return [
          [bar(flip(frontSill), flip(frontRoof), 0.057), paint.color.getHex()],
          [bar(flip(rearSill), flip(rearRoof), 0.085), paint.color.getHex()],
          [bar(flip(pillarSill), flip(pillarRoof), 0.063), dark],
          [bar(flip(frontRoof), flip(rearRoof), 0.065), paint.color.getHex()],
          [bar([s * 0.73, 0.396, -1.49], [s * 0.73, 0.396, 0.78], 0.08, 0.14), dark],
        ];
      }),
      [bar(mirror(frontRoof), frontRoof, 0.038), dark],
      [bar(mirror(rearRoof), rearRoof, 0.055), dark],
    ],
    "pillars",
  );
  // The painted bars have the paint as a vertex colour, so a new paint goes into their vertices.
  const colours = structure.geometry.getAttribute("color");
  const own = new Color(paint.color.getHex());
  const painted = Array.from({ length: colours.count }, (_, index) => index).filter(
    (index) => colours.getX(index) === Math.fround(own.r),
  );
  const repaint = ({ r, g, b }: Color) => {
    for (const index of painted) colours.setXYZ(index, r, g, b);
    colours.needsUpdate = true;
  };
  return { interior, structure, steering, driver, repaint };
}

export function createDoorLiner(left: boolean, front: boolean) {
  const s = left ? 1 : -1;
  const z = front ? 0.26 : -0.79;
  return colored(
    [
      [padded(0.07, 0.32, 0.86, 0.035).translate(s * 0.799, 0.68, z), leather],
      [padded(0.09, 0.075, 0.61, 0.031).translate(s * 0.762, 0.7, z), dark],
      [padded(0.026, 0.032, 0.135, 0.011).translate(s * 0.714, 0.762, z + 0.13), steel],
    ],
    "door lining",
  );
}

export function buildGlass(material: MeshPhysicalMaterial) {
  return Object.fromEntries(
    GLASS_NAMES.map((name) => {
      const pane = new Mesh(paneGeometry(name), material);
      pane.name = name === "windshield" ? "glass" : name;
      pane.receiveShadow = true;
      return [name, pane];
    }),
  ) as Record<GlassName, Mesh<BufferGeometry, MeshPhysicalMaterial>>;
}
