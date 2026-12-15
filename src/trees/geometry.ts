// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Box3,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix4,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const treeArchetypes = ["spruce", "broadleaf", "pine"] as const;
export type TreeArchetype = (typeof treeArchetypes)[number];
export type TreeDetail = "near" | "middle" | "far";

function wood(
  start: Vector3,
  end: Vector3,
  baseRadius: number,
  tipRadius: number,
  sides: number,
): BufferGeometry {
  const axis = end.clone().sub(start);
  const piece = new CylinderGeometry(tipRadius, baseRadius, axis.length(), sides, 1, true);
  piece.rotateY(Math.PI / sides);
  piece.applyQuaternion(
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize()),
  );
  piece.translate(...start.clone().lerp(end, 0.5).toArray());
  const geometry = piece.toNonIndexed();
  geometry.deleteAttribute("uv");
  const positions = geometry.getAttribute("position");
  const colours = [];
  const bark = new Color(0x73513a);
  for (let face = 0; face < positions.count / 3; face++) {
    const shade = bark.clone().multiplyScalar(0.73 + 0.1 * (Math.floor(face / 2) % 4));
    for (let corner = 0; corner < 3; corner++) colours.push(...shade.toArray());
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  return geometry;
}

function needleTier(
  base: number,
  tip: number,
  radius: number,
  turn: number,
  sides = 9,
): BufferGeometry {
  const positions: number[] = [];
  const colours: number[] = [];
  const offsetX = 0.022 * Math.cos(turn * 5);
  const offsetZ = 0.018 * Math.sin(turn * 5);
  const upper = new Vector3(offsetX, tip, offsetZ);
  const underside = new Vector3(0, base + 0.015, 0);
  const point = (side: number, shoulder: boolean) => {
    const angle = turn + (side * Math.PI * 2) / sides;
    const spread = 0.9 + 0.12 * Math.cos(angle * 4 + turn);
    const reach = radius * spread * (shoulder ? 0.64 : 1);
    const y = base + (shoulder ? (tip - base) * 0.34 : radius * 0.09 * Math.sin(angle * 3));
    return new Vector3(offsetX + reach * Math.cos(angle), y, offsetZ + reach * Math.sin(angle));
  };
  const needles = new Color(0x336c5b);
  const face = (a: Vector3, b: Vector3, c: Vector3, shade: number) => {
    positions.push(...a.toArray(), ...b.toArray(), ...c.toArray());
    const colour = needles.clone().multiplyScalar(shade);
    for (let corner = 0; corner < 3; corner++) colours.push(...colour.toArray());
  };

  for (let side = 0; side < sides; side++) {
    const next = (side + 1) % sides;
    const shoulder = point(side, true);
    const nextShoulder = point(next, true);
    const skirt = point(side, false);
    const nextSkirt = point(next, false);
    const shade = 0.91 + 0.12 * Math.cos(side * 2 + turn);
    face(upper, nextShoulder, shoulder, shade * 1.15);
    face(shoulder, nextShoulder, skirt, shade);
    face(nextShoulder, nextSkirt, skirt, shade * 0.88);
    face(skirt, nextSkirt, underside, shade * 0.55);
  }

  const geometry = new BufferGeometry()
    .setAttribute("position", new Float32BufferAttribute(positions, 3))
    .setAttribute("color", new Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function crown(
  centre: Vector3,
  size: Vector3,
  turn: number,
  topColour: number,
  bottomColour: number,
  detail = 1,
): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, detail).rotateY(turn);
  geometry.deleteAttribute("uv");
  const positions = geometry.getAttribute("position");
  const top = new Color(topColour);
  const bottom = new Color(bottomColour);
  const colours = [];
  const point = new Vector3();
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i);
    const ripple = 1 + 0.16 * Math.sin(point.x * 9 + point.z * 7 + turn) * Math.cos(point.y * 6);
    const light = (point.y + 1) / 2;
    const colour = bottom.clone().lerp(top, light);
    colours.push(...colour.toArray());
    point.multiplyScalar(ripple).multiply(size).add(centre);
    positions.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function spruce(): BufferGeometry[] {
  return [
    wood(new Vector3(), new Vector3(0, 0.8, 0), 0.023, 0.007, 6),
    needleTier(0.21, 0.53, 0.194, 0.2),
    needleTier(0.35, 0.66, 0.166, 0.64),
    needleTier(0.49, 0.78, 0.141, 0.36),
    needleTier(0.64, 0.9, 0.11, 0.88),
    needleTier(0.77, 1, 0.079, 0.49),
  ];
}

function broadleaf(): BufferGeometry[] {
  const fork = new Vector3(0.015, 0.31, 0);
  return [
    wood(new Vector3(), new Vector3(0.025, 0.73, 0.015), 0.036, 0.012, 6),
    wood(fork, new Vector3(-0.19, 0.62, 0.065), 0.025, 0.009, 5),
    wood(fork, new Vector3(0.202, 0.7, 0.015), 0.022, 0.008, 5),
    crown(
      new Vector3(-0.179, 0.643, 0.074),
      new Vector3(0.171, 0.189, 0.159),
      0.2,
      0x7d9e47,
      0x476237,
    ),
    crown(
      new Vector3(0.159, 0.723, 0.006),
      new Vector3(0.164, 0.17, 0.184),
      0.9,
      0x8aa653,
      0x4c683c,
    ),
    crown(
      new Vector3(0.019, 0.66, -0.136),
      new Vector3(0.175, 0.17, 0.153),
      2.4,
      0x77954b,
      0x415e36,
    ),
    crown(
      new Vector3(-0.033, 0.816, 0.026),
      new Vector3(0.193, 0.181, 0.169),
      1.5,
      0x8ca954,
      0x526d3e,
    ),
  ];
}

function pine(): BufferGeometry[] {
  const fork = new Vector3(0, 0.58, 0);
  return [
    wood(new Vector3(), new Vector3(0, 0.87, 0), 0.023, 0.011, 6),
    wood(fork, new Vector3(-0.11, 0.8, 0.015), 0.014, 0.005, 5),
    wood(fork, new Vector3(0.13, 0.86, -0.03), 0.013, 0.005, 5),
    crown(
      new Vector3(-0.073, 0.807, 0.028),
      new Vector3(0.147, 0.093, 0.119),
      0.4,
      0x638653,
      0x354e3a,
    ),
    crown(
      new Vector3(0.074, 0.892, -0.026),
      new Vector3(0.158, 0.106, 0.122),
      1.7,
      0x6f9158,
      0x3e5941,
    ),
  ];
}

const parts = {
  near: { spruce, broadleaf, pine },
  middle: {
    spruce: () => [
      wood(new Vector3(), new Vector3(0, 0.8, 0), 0.023, 0.007, 4),
      needleTier(0.21, 0.72, 0.194, 0.2, 5),
      needleTier(0.52, 1, 0.141, 0.64, 5),
    ],
    broadleaf: () => [
      wood(new Vector3(), new Vector3(0.025, 0.73, 0.015), 0.036, 0.012, 4),
      crown(new Vector3(-0.15, 0.65, 0), new Vector3(0.21, 0.22, 0.18), 0.2, 0x7d9e47, 0x476237, 0),
      crown(new Vector3(0.12, 0.76, 0), new Vector3(0.21, 0.24, 0.21), 0.9, 0x8aa653, 0x4c683c, 0),
    ],
    pine: () => [
      wood(new Vector3(), new Vector3(0, 0.87, 0), 0.023, 0.011, 4),
      crown(
        new Vector3(-0.065, 0.81, 0),
        new Vector3(0.16, 0.11, 0.13),
        0.4,
        0x638653,
        0x354e3a,
        0,
      ),
      crown(new Vector3(0.075, 0.89, 0), new Vector3(0.16, 0.11, 0.13), 1.7, 0x6f9158, 0x3e5941, 0),
    ],
  },
  far: {
    spruce: () => [
      wood(new Vector3(), new Vector3(0, 0.55, 0), 0.023, 0.007, 3),
      needleTier(0.23, 1, 0.19, 0.2, 4),
    ],
    broadleaf: () => [
      wood(new Vector3(), new Vector3(0, 0.74, 0), 0.036, 0.012, 3),
      crown(new Vector3(0, 0.7, 0), new Vector3(0.3, 0.3, 0.24), 0.2, 0x7d9e47, 0x476237, 0),
    ],
    pine: () => [
      wood(new Vector3(), new Vector3(0, 0.88, 0), 0.023, 0.011, 3),
      crown(new Vector3(0, 0.86, 0), new Vector3(0.2, 0.14, 0.15), 0.4, 0x638653, 0x354e3a, 0),
    ],
  },
};

export function createTreeGeometry(
  archetype: TreeArchetype,
  detail: TreeDetail = "near",
): BufferGeometry {
  const geometry = mergeGeometries(parts[detail][archetype]());
  const { min, max } = new Box3().setFromArray(geometry.getAttribute("position").array);
  // Apply the same scale to crown and trunk, with the lowest point on the ground.
  const scale = 1 / (max.y - min.y);
  const normalize = new Matrix4().makeScale(scale, scale, scale).setPosition(0, -min.y * scale, 0);
  return geometry.applyMatrix4(normalize);
}
