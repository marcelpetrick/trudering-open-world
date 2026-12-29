// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-105: the picture of the tank garage, an own design: bright walls on a dark base, a flat roof with
 * a sign, a rolling door and a paved forecourt. Two draw calls, the house and its door. In the parts x
 * goes across the house, y up from its floor and z out of its door.
 */
import { Group, PlaneGeometry, type BufferGeometry } from "three";
import { colored, type Part } from "../../car/cabin";
import { block, pipe } from "../../car/parts";
import { MOVER_LAYER } from "../../shadows";
import { LENS_HEIGHT } from "../../street/furniture";
import { takeAway } from "../../takeAway";
import { DOOR, FORECOURT, GARAGE, HOUSE, placeAt, THIN_WALL } from "./site";

type HeightAt = (x: number, z: number) => number;

const RENDER = 0xcfc3a8;
const BASE = 0x6d6a63;
const ROOF = 0x3f454a;
const STEEL = 0x59626a;
const SLATS = [0x4f6b57, 0x486350] as const;
const GLASS = 0x26343d;
const FRAME = 0xe4e1d6;
const YELLOW = 0xe0ad1c;
const BLACK = 0x1c1d1e;
const BOARD = 0x24404f;
const PAVING = 0x9a9890;
const LAMP_GLASS = 0xfff0cf;

const { length, width, height, wall } = HOUSE;
const FRONT = length / 2;
const SIDE = width / 2;
/** The walls reach so far (m) below the lowest ground at the house. */
const DEEP = 0.4;
/** The pavement lies so far (m) above the ground, in pieces of this length. */
const ABOVE = 0.04;
const PIECE = 0.5;
/** The slats of the door, and the corners of one; one of them still shows when the door is open. */
const COUNT = 15;
const CORNERS = 36;
const SHOWS = 0.05;
/** The glass of the lamp hangs so far (m) before the wall. */
const LAMP_OUT = 1.4;

/** From `low` to `high` (m). */
const upright = (wide: number, long: number, low: number, high: number, x: number, z: number) =>
  block([wide, high - low, long], [x, (low + high) / 2, z]);

/** The small sign on the roof: a tank from the side, in light plates on a board. */
function sign(): Part[] {
  const [y, z] = [height + 0.66, FRONT + 0.1];
  const light = (size: readonly [number, number], x: number, up: number): Part => [
    block([size[0], size[1], 0.03], [x, y + up, z + 0.055]),
    FRAME,
  ];
  return [
    [block([2.7, 0.95, 0.08], [0, y, z]), BOARD],
    light([1.5, 0.17], 0, -0.06),
    light([1.24, 0.12], 0, -0.24),
    light([0.66, 0.17], 0.08, 0.13),
    // The gun points to the right of who stands before the house.
    light([0.75, 0.05], 0.75, 0.14),
  ];
}

function walls(low: number): Part[] {
  const beside = (width - DOOR.width) / 2;
  const sides = [-1, 1].flatMap((side): Part[] => [
    [upright(wall, length, low, height, side * (SIDE - wall / 2), 0), RENDER],
    [
      upright(beside, THIN_WALL, low, height, side * (SIDE - beside / 2), FRONT - THIN_WALL / 2),
      RENDER,
    ],
    // The dark base and the piers of the long sides.
    [upright(0.05, length + 0.06, low, 0.5, side * (SIDE + 0.02), 0), BASE],
    ...[-5.2, -1.75, 1.75, 5.2].map((z): Part => [
      upright(0.1, 0.4, low, height, side * (SIDE + 0.04), z),
      BASE,
    ]),
    // High windows, so nobody sees the tank from outside.
    ...[-3.5, 0, 3.5].flatMap((z): Part[] => [
      [block([0.05, 0.86, 2.1], [side * (SIDE + 0.01), 3.9, z]), FRAME],
      [block([0.05, 0.66, 0.9], [side * (SIDE + 0.025), 3.9, z - 0.5]), GLASS],
      [block([0.05, 0.66, 0.9], [side * (SIDE + 0.025), 3.9, z + 0.5]), GLASS],
    ]),
    // The rails of the door, and yellow and black marks beside them.
    [upright(0.12, 0.14, low, DOOR.height, side * (DOOR.width / 2 + 0.07), FRONT + 0.06), STEEL],
    ...Array.from({ length: 8 }, (_, index): Part => [
      upright(0.36, 0.02, index * 0.2, (index + 1) * 0.2, side * (SIDE - 0.29), FRONT + 0.01),
      index % 2 ? BLACK : YELLOW,
    ]),
  ]);
  return [
    ...sides,
    [upright(width, THIN_WALL, low, height, 0, THIN_WALL / 2 - FRONT), RENDER],
    [upright(DOOR.width, THIN_WALL, DOOR.height, height, 0, FRONT - THIN_WALL / 2), RENDER],
    [block([width + 0.5, 0.18, length + 0.5], [0, height + 0.09, 0]), ROOF],
    // The box that the door rolls into.
    [block([DOOR.width + 0.3, 0.55, 0.4], [0, DOOR.height + 0.24, FRONT + 0.2]), STEEL],
  ];
}

/** The street lamp of the house: its arm comes over the roof, and its glass has the usual height. */
function lamp(glass: number): Part[] {
  const [y, z] = [glass + 0.1, FRONT + LAMP_OUT];
  const arm = pipe(
    [
      [0, height, FRONT - 0.2],
      [0, y, FRONT - 0.2],
      [0, y, z],
    ],
    0.05,
    0.3,
  );
  return [
    [arm, STEEL],
    [block([0.26, 0.1, 0.56], [0, y, z]), STEEL],
    [block([0.2, 0.06, 0.44], [0, glass + 0.03, z]), LAMP_GLASS],
  ];
}

/** `groundAt` is the ground of the world (m). The door is closed until `lift` opens it. */
export function createGarageModel(groundAt: HeightAt) {
  /** The ground at a place of the house, before its floor is known. */
  const worldGround = (across: number, along: number) => {
    const { x, z } = placeAt(along, across);
    return groundAt(x, z);
  };
  const under = [-SIDE, 0, SIDE].flatMap((across) =>
    [-FRONT, 0, FRONT].map((along) => worldGround(across, along)),
  );
  const floor = Math.max(...under);
  const ground = (across: number, along: number) => worldGround(across, along) - floor;
  const low = Math.min(...under) - floor;

  /** A strip of the pavement between two lines, as the ground goes. */
  function strip(from: number, to: number): BufferGeometry {
    const long = length + FORECOURT - 2 * THIN_WALL;
    const pieces = [Math.ceil((to - from) / PIECE), Math.ceil(long / PIECE)] as const;
    const geometry = new PlaneGeometry(to - from, long, ...pieces)
      .rotateX(-Math.PI / 2)
      .translate((from + to) / 2, 0, FORECOURT / 2);
    const position = geometry.getAttribute("position");
    for (let index = 0; index < position.count; index++)
      position.setY(index, ground(position.getX(index), position.getZ(index)) + ABOVE);
    geometry.computeVertexNormals();
    return geometry;
  }

  const glass = ground(0, FRONT + LAMP_OUT) + LENS_HEIGHT;
  const half = SIDE - 0.05;
  const house = colored(
    [
      ...walls(low - DEEP),
      ...sign(),
      ...lamp(glass),
      // Yellow lines lead the tank out.
      [strip(-half, -2.2), PAVING],
      [strip(-2.2, -2.05), YELLOW],
      [strip(-2.05, 2.05), PAVING],
      [strip(2.05, 2.2), YELLOW],
      [strip(2.2, half), PAVING],
    ],
    "tank garage",
  );
  const whole = DOOR.height - low;
  const slat = whole / COUNT;
  const door = colored(
    Array.from({ length: COUNT }, (_, index): Part => [
      upright(
        DOOR.width,
        DOOR.thick * (index % 2 ? 0.7 : 1),
        index * slat,
        (index + 1) * slat,
        0,
        FRONT + DOOR.thick / 2,
      ),
      SLATS[index % 2] as number,
    ]),
    "door of the tank garage",
  );
  // One material for both, so one shader.
  door.material.dispose();
  door.material = house.material;
  house.castShadow = door.castShadow = true;
  door.layers.set(MOVER_LAYER);

  const group = new Group();
  group.name = "tank garage";
  group.position.set(GARAGE.x, floor, GARAGE.z);
  group.rotation.y = GARAGE.heading;
  group.add(house, door);

  /** Opens the door by a share, from 0 to 1. The slats that have rolled up are not drawn. */
  function lift(share: number) {
    const up = share * (whole - SHOWS);
    door.position.y = low + up;
    door.geometry.setDrawRange(0, CORNERS * Math.ceil((whole - up) / slat));
  }
  lift(0);

  return {
    group,
    lift,
    /** The place of the glass, for the light of the night. */
    lamp: { ...placeAt(FRONT + LAMP_OUT, 0), y: floor + glass },
    free: () => {
      takeAway(group);
    },
  };
}
export type GarageModel = ReturnType<typeof createGarageModel>;
