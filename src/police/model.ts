// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police car of the chase (REQ-051): the low-poly hatchback of the traffic in silver with
 * blue stripes, the word POLIZEI and two blue lights that flash in turn. The word is made of
 * flat faces, so there is no picture to load. The car carries no coat of arms. All police cars of a
 * chase (REQ-061) are instances of the same three meshes, so four cost no more calls than one.
 */
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
} from "three";
import { CAR_SHAPES } from "../npc/carShapes";
import { createCarGeometry } from "../npc/look";
import type { PolicePose } from "./drive";
import { POLICE } from "./rules";

/** The body shape: the hatchback fits into the collision box of drive.ts. */
const VARIANT = 0;
export const POLICE_SHAPE = CAR_SHAPES[VARIANT];
/** sRGB colours. */
export const LIVERY = { silver: 0xb9bdc1, blue: 0x0b4fa8, white: 0xffffff, bar: 0x23262b } as const;
/** Each light is on for this long while the other one is off. */
export const FLASH_SECONDS = 0.35;

type Point = readonly [number, number];
type Quad = readonly [Point, Point, Point, Point];

export interface PoliceModel {
  readonly group: Group;
  /**
   * Places a car at each pose; without one the group is hidden. `flashing` runs the blue lights by
   * `seconds`.
   */
  update(poses: readonly (PolicePose | undefined)[], flashing: boolean, seconds: number): void;
}

/** An upright rectangle of a letter: left, right, bottom, top. */
const bar = (u0: number, u1: number, v0: number, v1: number): Quad => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];
const LEFT = bar(0, 0.25, 0, 1);
const TOP = bar(0.25, 1, 0.82, 1);
const BOTTOM = bar(0.25, 1, 0, 0.18);
const MIDDLE = bar(0.25, 0.85, 0.41, 0.59);

const LETTERS: Readonly<Record<string, readonly Quad[]>> = {
  P: [LEFT, TOP, bar(0.25, 1, 0.38, 0.56), bar(0.75, 1, 0.56, 0.82)],
  O: [LEFT, bar(0.25, 0.75, 0.82, 1), bar(0.25, 0.75, 0, 0.18), bar(0.75, 1, 0, 1)],
  L: [LEFT, BOTTOM],
  I: [bar(0.35, 0.6, 0, 1)],
  Z: [
    bar(0, 1, 0.82, 1),
    bar(0, 1, 0, 0.18),
    [
      [0, 0.18],
      [0.3, 0.18],
      [1, 0.82],
      [0.7, 0.82],
    ],
  ],
  E: [LEFT, TOP, MIDDLE, BOTTOM],
};

/** The strokes of a letter in a cell from 0 to 1, or nothing for a letter not in the word. */
export function letterQuads(letter: string): readonly Quad[] {
  return LETTERS[letter] ?? [];
}

const WORD = ["P", "O", "L", "I", "Z", "E", "I"];
/** Distance between the starts of two letters, in letter widths. */
const PITCH = 1.3;
const WORD_CELLS = (WORD.length - 1) * PITCH + 1;

/** The strokes of the whole word in a cell from 0 to 1. */
export function wordQuads(): readonly Quad[] {
  return WORD.flatMap((letter, i) =>
    letterQuads(letter).map((quad) => {
      const place = ([u, v]: Point): Point => [(i * PITCH + u) / WORD_CELLS, v];
      return [place(quad[0]), place(quad[1]), place(quad[2]), place(quad[3])] as const;
    }),
  );
}

type Vec3 = readonly [number, number, number];

/** A flat panel seen from outside: its middle and its directions to the right and up. */
interface Panel {
  readonly middle: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
}

/** The linear RGB of an sRGB hex colour. */
const rgb = (hex: number): Vec3 => {
  const { r, g, b } = new Color(hex);
  return [r, g, b];
};

/** Collects coloured triangles without an index, like the car geometry. */
class Shell {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];

  vertex(place: Vec3, normal: Vec3, colour: Vec3) {
    this.positions.push(...place);
    this.normals.push(...normal);
    this.colours.push(...colour);
  }

  /** Paints quads given from 0 to 1 over `width` x `height` metres, `lift` above the panel. */
  paint(
    { middle, right, up }: Panel,
    quads: readonly Quad[],
    [width, height, lift]: Vec3,
    hex: number,
  ) {
    const out: Vec3 = [
      right[1] * up[2] - right[2] * up[1],
      right[2] * up[0] - right[0] * up[2],
      right[0] * up[1] - right[1] * up[0],
    ];
    const colour = rgb(hex);
    const place = ([u, v]: Point): Vec3 => {
      const [a, b] = [(u - 0.5) * width, (v - 0.5) * height];
      const at = (k: 0 | 1 | 2) => middle[k] + right[k] * a + up[k] * b + out[k] * lift;
      return [at(0), at(1), at(2)];
    };
    for (const [a, b, c, d] of quads)
      for (const corner of [a, b, c, a, c, d]) this.vertex(place(corner), out, colour);
  }

  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colours, 3));
    return geometry;
  }
}

/** Copies one shape out of the shared car geometry, its paint in silver. */
function addBody(shell: Shell) {
  const cars = createCarGeometry();
  const silver = rgb(LIVERY.silver);
  const [position, normal, colour, variant, paint] = [
    cars.getAttribute("position"),
    cars.getAttribute("normal"),
    cars.getAttribute("color"),
    cars.getAttribute("variant"),
    cars.getAttribute("paint"),
  ];
  for (let i = 0; i < variant.count; i++) {
    if (variant.getX(i) !== VARIANT) continue;
    shell.vertex(
      [position.getX(i), position.getY(i), position.getZ(i)],
      [normal.getX(i), normal.getY(i), normal.getZ(i)],
      paint.getX(i) === 1 ? silver : [colour.getX(i), colour.getY(i), colour.getZ(i)],
    );
  }
}

const FULL = [bar(0, 1, 0, 1)];
/** Panels stand 1 cm proud of the body and the letters 1 cm more, so that nothing flickers. */
const PROUD = 0.01;
/** Middle of the light bar on the roof, and the size of one light: width, height, length (m). */
const BAR_Z = (POLICE_SHAPE.roofRear + POLICE_SHAPE.roofFront) / 2 + 0.3;
const LIGHT = [0.38, 0.12, 0.2] as const;
/** The foot of the light bar between the roof and the lights. */
const FOOT_HEIGHT = 0.05;

function addLivery(shell: Shell) {
  const { belt, length, width } = POLICE_SHAPE;
  const word = wordQuads();
  const sides: readonly Panel[] = [
    { middle: [width / 2, 0.58, 0], right: [0, 0, -1], up: [0, 1, 0] },
    { middle: [-width / 2, 0.58, 0], right: [0, 0, 1], up: [0, 1, 0] },
  ];
  for (const side of sides) {
    shell.paint(side, FULL, [length - 0.42, 0.32, PROUD], LIVERY.blue);
    shell.paint(side, word, [1.5, 0.22, 2 * PROUD], LIVERY.white);
  }
  // The bonnet is read by who stands in front of the car.
  const bonnet: Panel = { middle: [0, belt, 1.16], right: [1, 0, 0], up: [0, 0, -1] };
  shell.paint(bonnet, FULL, [1.5, 0.6, PROUD], LIVERY.blue);
  shell.paint(bonnet, word, [1.3, 0.36, 2 * PROUD], LIVERY.white);
}

/** The dark foot of the light bar: its four sides; the lights cover the top. */
function addFoot(shell: Shell) {
  const [halfWidth, halfLength] = [LIGHT[0], LIGHT[2] / 2];
  const y = POLICE_SHAPE.height + FOOT_HEIGHT / 2;
  const up: Vec3 = [0, 1, 0];
  for (const s of [1, -1]) {
    const front: Panel = { middle: [0, y, BAR_Z + s * halfLength], right: [s, 0, 0], up };
    const side: Panel = { middle: [s * halfWidth, y, BAR_Z], right: [0, 0, -s], up };
    shell.paint(front, FULL, [2 * halfWidth, FOOT_HEIGHT, 0], LIVERY.bar);
    shell.paint(side, FULL, [2 * halfLength, FOOT_HEIGHT, 0], LIVERY.bar);
  }
}

/** Strength of a light that is on: bright by day without turning white in the tone mapping. */
const LIGHT_ON = 2;

function createLight(side: number) {
  const material = new MeshStandardMaterial({
    color: 0x0a2f8f,
    emissive: 0x0a3cff,
    emissiveIntensity: 0,
    roughness: 0.3,
  });
  const geometry = new BoxGeometry(...LIGHT).translate(
    (side * LIGHT[0]) / 2,
    POLICE_SHAPE.height + FOOT_HEIGHT + LIGHT[1] / 2,
    BAR_Z,
  );
  return { mesh: new InstancedMesh(geometry, material, POLICE.cars.length), material };
}

/** Builds the cars once; they stay hidden and cost no draw call until `update` places one. */
export function createPoliceModel(): PoliceModel {
  const shell = new Shell();
  addBody(shell);
  addLivery(shell);
  addFoot(shell);
  const body = new InstancedMesh(
    shell.geometry(),
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 }),
    POLICE.cars.length,
  );
  body.castShadow = true;
  body.receiveShadow = true;
  const lights = [createLight(1), createLight(-1)] as const;
  const meshes = [body, ...lights.map(({ mesh }) => mesh)];
  for (const mesh of meshes) {
    // The cars move in every frame, so cached bounds would be stale.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  }
  const group = new Group();
  group.name = "police cars";
  group.visible = false;
  group.add(...meshes);
  const matrix = new Matrix4();
  return {
    group,
    update(poses, flashing, seconds) {
      const cars = poses.filter((pose) => pose !== undefined);
      group.visible = cars.length > 0;
      if (cars.length === 0) return;
      cars.forEach(({ x, y, z, heading }, index) => {
        matrix.makeRotationY(heading).setPosition(x, y, z);
        for (const mesh of meshes) mesh.setMatrixAt(index, matrix);
      });
      for (const mesh of meshes) {
        mesh.count = cars.length;
        mesh.instanceMatrix.needsUpdate = true;
      }
      const turn = Math.floor(seconds / FLASH_SECONDS) % 2;
      lights.forEach(({ material }, i) => {
        material.emissiveIntensity = flashing && i === turn ? LIGHT_ON : 0;
      });
    },
  };
}
