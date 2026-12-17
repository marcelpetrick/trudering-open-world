// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const WIDTH = 1.6;
const HALF = WIDTH / 2;
const LINEN = 0xffe6c6;
const PORCELAIN = 0xfff4db;
const GLAZE = 0x215983;
const GOLD = 0xc89239;
const TEA = 0x9b4918;
const UP = new Vector3(0, 1, 0);

interface Placement {
  x: number;
  z: number;
  yaw: number;
  ground(x: number, z: number): number;
}

/** One draw per finished piece, with the colour baked into each component's vertices. */
function piece(roughness: number) {
  const parts: BufferGeometry[] = [];
  return {
    add(geometry: BufferGeometry, color: number) {
      const tint = new Color(color);
      const vertices = geometry.getAttribute("position").count;
      const colors = new Float32Array(3 * vertices);
      for (let i = 0; i < vertices; i++) tint.toArray(colors, 3 * i);
      geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
      parts.push(geometry);
    },
    finish() {
      const geometry = mergeGeometries(parts) as BufferGeometry;
      for (const part of parts) part.dispose();
      const mesh = new Mesh(geometry, new MeshStandardMaterial({ roughness, vertexColors: true }));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    },
  };
}

function lathe(profile: readonly (readonly [number, number])[]) {
  return new LatheGeometry(
    profile.map(([r, y]) => new Vector2(r, y)),
    24,
  );
}

function ring(radius: number, thickness: number, y: number) {
  return new TorusGeometry(radius, thickness, 6, 24).rotateX(-Math.PI / 2).translate(0, y, 0);
}

function stem(points: Vector3[], segments: number, radius: number, closed = false) {
  return new TubeGeometry(new CatmullRomCurve3(points, closed), segments, radius, 6, closed);
}

/** Repeat red and ivory blocks with over-under threads and stitching at the hem. */
function wovenChecks() {
  const side = 256;
  const pixels = new Uint8Array(side * side * 4);
  const ivory = [246, 232, 209] as const;
  const crimson = [175, 29, 43] as const;
  const cotton = [250, 221, 193] as const;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const edge = Math.min(x, y, side - 1 - x, side - 1 - y);
      const stripe = edge < 6;
      const stitch = (edge === 4 || edge === 5) && (x + y) % 8 < 4;
      const red = stripe || (Math.floor(x / 25) + Math.floor(y / 25)) % 2 !== 0;
      const [r, g, b] = stitch ? cotton : red ? crimson : ivory;
      const thread = ((x ^ y) & 1) * 12 - (x % 4 === 3 || y % 4 === 3 ? 9 : 0);
      const i = 4 * (y * side + x);
      pixels[i] = Math.min(255, r - thread);
      pixels[i + 1] = g - thread;
      pixels[i + 2] = b - thread;
      pixels[i + 3] = 255;
    }
  }
  const texture = new DataTexture(pixels, side, side);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createBlanket() {
  const geometry = new PlaneGeometry(WIDTH, WIDTH, 32, 32).rotateX(-Math.PI / 2);
  const position = geometry.getAttribute("position");
  const spread = position.clone();
  const mesh = new Mesh(
    geometry,
    new MeshStandardMaterial({ map: wovenChecks(), roughness: 1, side: DoubleSide }),
  );
  mesh.name = "picnic-blanket";
  mesh.receiveShadow = true;

  function drape({ x, z, yaw, ground }: Placement, base: number, open: number) {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const width = 0.26 + 0.74 * open;
    const length = 0.07 + 0.93 * open;
    for (let i = 0; i < position.count; i++) {
      const u = spread.getX(i);
      const v = spread.getZ(i) + HALF;
      const localX = u * width;
      const localZ = v * length - HALF;
      const surface = ground(x + localX * cos + localZ * sin, z - localX * sin + localZ * cos);
      // A soft crease remains after the lifted edge settles onto the ground.
      const wrinkle = Math.sin(24 * u + 8 * v) * Math.sin(11 * v - 4 * u);
      const fold = 0.02 + 0.008 * wrinkle;
      const lift = (1 - open) * (0.035 + 0.16 * open) * Math.sin((Math.PI * v) / WIDTH);
      position.setXYZ(i, localX, surface - base + fold + lift, localZ);
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }

  return { mesh, drape };
}

const CANE = [0xbb7d43, 0xcf934e, 0xa26535, 0xd7a466] as const;

function caneColor(index: number) {
  return CANE[(index % CANE.length) as 0 | 1 | 2 | 3];
}

function caneLoop(y: number, width: number, depth: number, weave: number, row: number) {
  const points = Array.from({ length: 48 }, (_, index) => {
    const angle = (2 * Math.PI * index) / 48;
    const overUnder = weave * Math.cos(angle * 24 + row * Math.PI);
    return new Vector3(
      (width + overUnder) * Math.cos(angle),
      y,
      (depth + overUnder) * Math.sin(angle),
    );
  });
  return stem(points, 48, 0.006, true);
}

function createBasket() {
  const wall = piece(0.82);
  const bottomRadius = 0.194;
  wall.add(
    lathe([
      [0, 0.012],
      [bottomRadius, 0.012],
      [0.225, 0.205],
      [0.211, 0.205],
      [0.182, 0.024],
      [0, 0.024],
    ]).scale(1, 1, 0.68),
    0x925c37,
  );
  wall.add(
    lathe([
      [0, 0.027],
      [0.179, 0.027],
      [0.208, 0.195],
    ]).scale(1, 1, 0.68),
    LINEN,
  );
  for (let row = 0; row < 15; row++) {
    const radius = bottomRadius + row * 0.002;
    wall.add(caneLoop(0.019 + row * 0.0125, radius, radius * 0.68, 0.003, row), caneColor(row));
  }
  for (let rib = 0; rib < 48; rib++) {
    const angle = (2 * Math.PI * rib) / 48;
    const stake = Array.from({ length: 8 }, (_, row) => {
      const radius = 0.19 + row * 0.0048 + 0.003 * Math.cos((row + rib) * Math.PI);
      return new Vector3(
        radius * Math.cos(angle),
        0.016 + 0.027 * row,
        0.68 * radius * Math.sin(angle),
      );
    });
    wall.add(stem(stake, 9, 0.004), caneColor(rib + 2));
  }
  wall.add(caneLoop(0.207, 0.228, 0.155, 0, 0), 0xd2a06b);
  wall.add(
    stem(
      Array.from({ length: 17 }, (_, i) => {
        const angle = (Math.PI * i) / 16;
        return new Vector3(0.216 * Math.cos(angle), 0.189 + 0.205 * Math.sin(angle), 0.025);
      }),
      24,
      0.012,
    ),
    0x9b683c,
  );
  for (const side of [-1, 1]) {
    wall.add(new BoxGeometry(0.026, 0.062, 0.014).translate(side * 0.116, 0.183, 0.132), 0x74492f);
    wall.add(new BoxGeometry(0.015, 0.021, 0.006).translate(side * 0.116, 0.177, 0.143), GOLD);
  }

  const cover = piece(0.82);
  cover.add(
    lathe([
      [0, 0.008],
      [0.218, 0.008],
      [0.226, 0.029],
      [0, 0.045],
    ])
      .scale(1, 1, 0.68)
      .translate(0, 0, 0.155),
    0xa66b3b,
  );
  for (let row = 1; row <= 13; row++) {
    const radius = 0.0174 * row;
    const coil = caneLoop(0.046 - 0.00115 * row, radius, 0.68 * radius, 0.001, row);
    cover.add(coil.translate(0, 0, 0.155), caneColor(row + 1));
  }
  const basket = new Group();
  basket.name = "picnic-basket";
  basket.rotation.y = -0.25;
  const lid = new Group();
  lid.name = "picnic-basket-lid";
  lid.position.set(0, 0.202, -0.155);
  lid.add(cover.finish());
  basket.add(wall.finish(), lid);
  return { basket, lid };
}

function createTeapot() {
  const decoration = piece(0.32);
  decoration.add(
    lathe([
      [0, 0.004],
      [0.053, 0.004],
      [0.068, 0.018],
      [0.093, 0.037],
      [0.105, 0.067],
      [0.103, 0.105],
      [0.089, 0.131],
      [0.058, 0.149],
      [0.053, 0.151],
      [0.053, 0.154],
      [0.063, 0.157],
      [0.059, 0.167],
      [0.035, 0.177],
      [0, 0.181],
    ]),
    PORCELAIN,
  );
  decoration.add(ring(0.092, 0.003, 0.037), GLAZE);
  decoration.add(ring(0.099, 0.002, 0.05), GOLD);
  decoration.add(ring(0.06, 0.0025, 0.16), GLAZE);
  decoration.add(new SphereGeometry(0.015, 12, 8).scale(1, 0.72, 1).translate(0, 0.186, 0), GOLD);
  decoration.add(
    stem(
      [
        new Vector3(0, 0.049, 0.076),
        new Vector3(0, 0.063, 0.133),
        new Vector3(0, 0.12, 0.158),
        new Vector3(0, 0.153, 0.193),
      ],
      16,
      0.021,
    ),
    PORCELAIN,
  );
  decoration.add(
    new SphereGeometry(0.014, 10, 7).scale(1, 1, 0.38).rotateX(-0.74).translate(0, 0.154, 0.194),
    GLAZE,
  );
  decoration.add(
    stem(
      [
        new Vector3(0, 0.134, -0.073),
        new Vector3(0, 0.164, -0.148),
        new Vector3(0, 0.118, -0.177),
        new Vector3(0, 0.048, -0.093),
      ],
      18,
      0.014,
    ),
    GLAZE,
  );
  const teapot = decoration.finish();
  teapot.name = "picnic-teapot";
  teapot.rotation.order = "YXZ";
  return teapot;
}

function saucer(radius: number) {
  return lathe([
    [0, 0.001],
    [0.58 * radius, 0.001],
    [0.85 * radius, 0.005],
    [radius, 0.014],
    [radius, 0.017],
    [0.9 * radius, 0.015],
    [0.58 * radius, 0.008],
    [0, 0.008],
  ]);
}

function createCup() {
  const china = piece(0.31);
  china.add(saucer(0.077), PORCELAIN);
  china.add(ring(0.072, 0.0011, 0.015), GLAZE);
  china.add(
    lathe([
      [0, 0.009],
      [0.028, 0.009],
      [0.032, 0.017],
      [0.045, 0.058],
      [0.044, 0.064],
      [0.04, 0.063],
      [0.037, 0.038],
      [0.026, 0.019],
      [0, 0.017],
    ]),
    PORCELAIN,
  );
  china.add(ring(0.043, 0.0015, 0.064), GOLD);
  china.add(ring(0.039, 0.002, 0.043), GLAZE);
  china.add(new CylinderGeometry(0.039, 0.037, 0.002, 24).translate(0, 0.047, 0), TEA);
  china.add(
    stem(
      [
        new Vector3(0.042, 0.052, 0),
        new Vector3(0.06, 0.056, 0),
        new Vector3(0.064, 0.035, 0),
        new Vector3(0.035, 0.025, 0),
      ],
      12,
      0.0055,
    ),
    GLAZE,
  );
  return china.finish();
}

function createBiscuits() {
  const plate = piece(0.51);
  plate.add(saucer(0.116), PORCELAIN);
  plate.add(ring(0.104, 0.0015, 0.014), GLAZE);
  for (let i = 0; i < 6; i++) {
    const angle = (2 * Math.PI * i) / 6;
    const x = 0.054 * Math.cos(angle);
    const z = 0.054 * Math.sin(angle);
    const y = 0.017 + (i % 2) * 0.011;
    plate.add(
      new SphereGeometry(1, 12, 6).scale(0.035, 0.011, 0.028).rotateY(angle).translate(x, y, z),
      caneColor(i),
    );
    for (let chip = 0; chip < 5; chip++) {
      const offset = (2 * Math.PI * chip) / 5 + angle;
      plate.add(
        new SphereGeometry(0.004, 5, 4)
          .scale(1.2, 0.5, 1)
          .translate(x + 0.016 * Math.cos(offset), y + 0.009, z + 0.016 * Math.sin(offset)),
        0x5b3626,
      );
    }
  }
  const biscuits = plate.finish();
  biscuits.name = "picnic-biscuits";
  return biscuits;
}

const TEAPOT_X = 0.18;
const TEAPOT_Z = 0.02;
const CUP_X = -0.17;
const CUP_Z = -0.1;
const POUR_ANGLE = Math.atan2(CUP_X - TEAPOT_X, CUP_Z - TEAPOT_Z);
const CLOTH_LEVEL = 0.026;

export function createPicnicModel() {
  const group = new Group();
  group.name = "picnic";
  const { mesh: blanket, drape } = createBlanket();
  const { basket, lid } = createBasket();
  const teapot = createTeapot();
  const biscuits = createBiscuits();
  const cups = [createCup(), createCup(), createCup()] as const;
  basket.position.set(0.5, 0, -0.45);
  teapot.position.set(TEAPOT_X, 0, TEAPOT_Z);
  teapot.rotation.y = POUR_ANGLE;
  biscuits.position.set(-0.47, 0, -0.14);
  cups[0].position.set(CUP_X, 0, CUP_Z);
  cups[1].position.set(-0.4, 0, 0.22);
  cups[2].position.set(0.4, 0, 0.22);
  cups.forEach((cup, index) => {
    cup.name = `picnic-cup-${index + 1}`;
    cup.rotation.y = index * 1.5;
  });

  const stream = new Mesh(
    new CylinderGeometry(0.004, 0.003, 1, 7),
    new MeshStandardMaterial({ color: TEA, roughness: 0.22 }),
  );
  stream.name = "picnic-tea-stream";
  const props = [basket, teapot, biscuits, ...cups];
  group.add(blanket, ...props, stream);

  const spout = new Vector3();
  const cupCentre = new Vector3();
  const streamAxis = new Vector3();
  let restingPotY = 0;
  let previous: Placement | undefined;
  let previousProgress = -1;

  function update(placement: Placement, progress: number, pour = 0) {
    const { x, z, yaw, ground } = placement;
    if (
      x !== previous?.x ||
      z !== previous.z ||
      yaw !== previous.yaw ||
      ground !== previous.ground ||
      progress !== previousProgress
    ) {
      previous = { x, z, yaw, ground };
      previousProgress = progress;
      const base = ground(x, z);
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      group.position.set(x, base, z);
      group.rotation.y = yaw;
      const open = Math.min(progress / 0.9, 1);
      drape(placement, base, open * open * (3 - 2 * open));
      teapot.position.x = TEAPOT_X;
      teapot.position.z = TEAPOT_Z;
      for (const [index, prop] of props.entries()) {
        const localX = prop.position.x;
        const localZ = prop.position.z;
        prop.position.y =
          ground(x + localX * cos + localZ * sin, z - localX * sin + localZ * cos) -
          base +
          CLOTH_LEVEL;
        const reveal = index === 0 ? 0.69 : 0.75 + index * 0.03;
        const size = Math.min(Math.max((progress - reveal) * 10, 0), 1);
        prop.visible = size > 0;
        prop.scale.setScalar(size);
      }
      restingPotY = teapot.position.y;
      lid.rotation.x = -1.75 * Math.min(Math.max((progress - 0.76) * 5, 0), 1);
    }

    teapot.position.set(
      TEAPOT_X + (CUP_X - TEAPOT_X) * 0.41 * pour,
      restingPotY + 0.26 * pour,
      TEAPOT_Z + (CUP_Z - TEAPOT_Z) * 0.41 * pour,
    );
    teapot.rotation.x = 0.54 * pour;
    stream.visible = progress === 1 && pour > 0.83;
    if (stream.visible) {
      spout.set(0, 0.153, 0.2).applyQuaternion(teapot.quaternion).add(teapot.position);
      cupCentre.copy(cups[0].position);
      cupCentre.y += 0.049;
      streamAxis.subVectors(spout, cupCentre);
      stream.position.lerpVectors(cupCentre, spout, 0.5);
      stream.scale.y = streamAxis.length();
      stream.quaternion.setFromUnitVectors(UP, streamAxis.normalize());
    }
  }

  update({ x: 0, z: 0, yaw: 0, ground: () => 0 }, 0);
  return { group, update, blanket, basket, teapot, cups };
}
