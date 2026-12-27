// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The tank (REQ-058), made in code: the proportions of a modern main battle tank with a flat nose,
 * side skirts, a wedge turret and a long gun, without any marking. The links run around seven
 * road wheels on each side. It faces +Z with the origin on the ground.
 */
import {
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  FrontSide,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Color,
  type Material,
} from "three";
import { UNSEEN } from "../cars/carFleet";
import { beltAround } from "./belt";
import { stepGroundMotion, type GroundMotion } from "./bodyMotion";
import { colored, limb, padded, type Part } from "./cabin";
import { WHEEL_NAMES } from "./damage";
import { addDecals, DECAL_PLACES, unfold } from "./decals";
import {
  groundCarModel,
  newMotion,
  setCarBurn,
  setCarPaint,
  updateCarModel,
  type CarWheel,
  type Chassis,
  type Wear,
} from "./model";
import { block, bothSides, merged, pipe, plate, type Spot } from "./parts";
import { tank } from "./spec";
import { GUN_REACH, createTurret } from "./turret";
import { allSteps, looksOf, showSoot, type VehicleModel } from "./vehicleModel";

const PIVOT = 1.1;
const SIDE = tank.track / 2;
const STEEL = 0x4c5154;
const DARK = 0x1c1f20;
const RUBBER = 0x202122;
const GLASS = 0x26343d;

/** The gun lies so high (m) above the ground. */
const GUN_Y = 2.12;
/** The black hole in the muzzle of the gun: how far ahead it is. */
const HOLE = 6.62;

/** The running gear of one side: the middle of the links is LINK_OUT away from the wheels. */
const ROAD_RADIUS = 0.35;
const LINK_OUT = 0.025;
const SHOE_DEPTH = 0.06;
const TRACK_WIDTH = 0.635;
const ROAD_Y = ROAD_RADIUS + LINK_OUT + SHOE_DEPTH;
const ROAD_WHEELS = Array.from({ length: 7 }, (_, index) => 2.45 - (index * 4.9) / 6);
const END_WHEEL = { y: 0.72, radius: 0.33 };
const IDLER_Z = 3.28;
const SPROCKET_Z = -3.3;
const LINKS = 82;

export const TRACK_BELT = beltAround([
  { z: SPROCKET_Z, y: END_WHEEL.y, radius: END_WHEEL.radius + LINK_OUT },
  { z: IDLER_Z, y: END_WHEEL.y, radius: END_WHEEL.radius + LINK_OUT },
  { z: 2.45, y: ROAD_Y, radius: ROAD_RADIUS + LINK_OUT },
  { z: -2.45, y: ROAD_Y, radius: ROAD_RADIUS + LINK_OUT },
]);
const PITCH = TRACK_BELT.length / LINKS;

const cylinder = (radius: number, length: number, at: Spot, axis: "x" | "y" | "z", sides = 14) => {
  const geometry = new CylinderGeometry(radius, radius, length, sides);
  if (axis === "x") geometry.rotateZ(Math.PI / 2);
  if (axis === "z") geometry.rotateX(Math.PI / 2);
  return geometry.translate(...at);
};
const both = (part: (side: number) => BufferGeometry[]) => [1, -1].flatMap(part);

/** A turned part about the gun (along +z): pairs of radius and distance. */
const turned = (profile: readonly (readonly [number, number])[], sides = 18) =>
  new LatheGeometry(
    profile.map(([radius, along]) => new Vector2(radius, along)),
    sides,
  ).rotateX(Math.PI / 2);

function hull(): BufferGeometry[] {
  const lower = plate(
    bothSides([
      [1.05, 0.5, 2.9],
      [1.05, 1.0, 3.74],
      [1.05, 1.3, 3.5],
      [1.05, 1.3, -3.6],
      [1.05, 0.85, -3.72],
      [1.05, 0.5, -3.3],
    ]).flat(),
  );
  // The flat nose plate runs up to the driver; the sponsons reach over the tracks.
  const upper = plate(
    bothSides([
      [1.05, 1.0, 3.76],
      [1.05, 1.16, 3.8],
      [1.72, 1.2, 3.42],
      [1.72, 1.32, 3.05],
      [1.72, 1.66, 1.75],
      [1.66, 1.72, 1.55],
      [1.66, 1.72, -2.0],
      [1.72, 1.66, -2.0],
      [1.72, 1.66, -3.55],
      [1.72, 1.2, -3.62],
      [1.05, 1.2, -3.72],
    ]).flat(),
  );
  const engineDeck = plate(
    bothSides([
      [1.55, 1.7, -1.95],
      [1.5, 1.79, -2.1],
      [1.5, 1.79, -3.45],
      [1.55, 1.66, -3.58],
    ]).flat(),
  );
  return [
    lower,
    upper,
    engineDeck,
    ...both((side) => [
      // Mudguards in front of and behind the tracks.
      plate([
        [side * 1.06, 1.2, 3.42],
        [side * 1.74, 1.2, 3.42],
        [side * 1.06, 1.23, 3.42],
        [side * 1.74, 1.23, 3.42],
        [side * 1.06, 1.12, 3.83],
        [side * 1.74, 1.12, 3.83],
        [side * 1.06, 1.15, 3.84],
        [side * 1.74, 1.15, 3.84],
      ]),
      block([0.68, 0.36, 0.02], [side * 1.4, 1.02, -3.8]),
      block([0.68, 0.03, 0.24], [side * 1.4, 1.2, -3.7]),
      // Three heavy skirt blocks in front, thin plates behind them.
      ...[2.72, 1.92, 1.12].map((z) =>
        plate(
          [0.37, -0.37].flatMap((along): Spot[] => [
            [side * 1.73, 0.76, z + along],
            [side * 1.83, 0.8, z + along],
            [side * 1.85, 0.86, z + along],
            [side * 1.85, 1.5, z + along],
            [side * 1.8, 1.56, z + along],
            [side * 1.73, 1.56, z + along],
          ]),
        ),
      ),
      ...[0.3, -0.5, -1.3, -2.1, -2.9].map((z) =>
        block([0.03, 0.62, 0.77], [side * 1.76, 1.22, z]),
      ),
      // Stowage boxes along the deck.
      padded(0.3, 0.14, 0.9, 0.02).translate(side * 1.52, 1.78, -1.4),
      padded(0.3, 0.14, 0.62, 0.02).translate(side * 1.52, 1.78, -0.5),
    ]),
    // The driver's hatch on the right.
    cylinder(0.3, 0.05, [-0.62, 1.73, 1.42], "y", 20),
  ];
}

function turret(): BufferGeometry[] {
  const body = plate(
    bothSides([
      [1.12, 1.84, 1.05],
      [1.3, 2.1, 1.05],
      [1.2, 2.5, 0.95],
      [1.34, 2.1, -0.9],
      [1.24, 1.84, -0.9],
      [1.24, 2.54, -0.9],
      [1.26, 2.02, -2.45],
      [1.3, 2.12, -2.45],
      [1.2, 2.5, -2.42],
    ]).flat(),
  );
  return [
    cylinder(1.12, 0.14, [0, 1.79, 0], "y", 36),
    body,
    // The arrow-shaped armour on both sides of the gun.
    ...both((side) => [
      plate([
        [side * 0.3, 1.86, 1.0],
        [side * 0.3, 2.46, 0.98],
        [side * 0.3, 2.1, 2.22],
        [side * 1.18, 1.86, 1.0],
        [side * 1.16, 2.46, 0.9],
        [side * 1.27, 2.1, 1.58],
        [side * 1.36, 2.12, 0.7],
        [side * 1.26, 2.46, 0.55],
        [side * 1.28, 1.88, 0.6],
      ]),
      // Boxes at the sides of the rear.
      padded(0.17, 0.4, 0.95, 0.025).translate(side * 1.36, 2.26, -1.72),
    ]),
    // The mantlet; the gun slides in it.
    padded(0.5, 0.42, 0.75, 0.05).translate(0, 2.12, 1.28),
    // The gunner's sight, the round sight of the commander and the two hatches.
    padded(0.36, 0.24, 0.52, 0.03).translate(-0.62, 2.58, 0.62),
    cylinder(0.15, 0.2, [-0.62, 2.64, 0.08], "y", 20),
    padded(0.24, 0.26, 0.26, 0.05).translate(-0.62, 2.84, 0.08),
    cylinder(0.4, 0.1, [-0.58, 2.56, -0.58], "y", 26),
    cylinder(0.31, 0.06, [-0.58, 2.63, -0.6], "y", 22),
    cylinder(0.36, 0.07, [0.55, 2.55, -0.5], "y", 26),
    cylinder(0.28, 0.05, [0.55, 2.6, -0.5], "y", 22),
    padded(0.46, 0.05, 0.6, 0.02).translate(0, 2.56, -1.75),
  ];
}

/** The gun, with its muzzle at GUN_REACH (turret.ts). */
function gun(): BufferGeometry[] {
  const barrel = turned([
    [0.17, 1.2],
    [0.17, 1.85],
    [0.115, 1.95],
    [0.105, 3.95],
    [0.15, 4.0],
    [0.15, 4.72],
    [0.1, 4.8],
    [0.092, 6.72],
    [0.112, 6.74],
    [0.112, 6.98],
    [0.062, 6.98],
    [0.062, 6.6],
    [0, 6.6],
  ]).translate(0, GUN_Y, 0);
  return [barrel, cylinder(0.06, 0.01, [0, GUN_Y, HOLE], "z", 14)];
}

/** What keeps its own colour on the hull: steel, rubber, ropes and tools. */
function hullDetails(): Part[] {
  // Two round fans on the engine deck, as rings with blades.
  const fans = [0.72, -0.72].flatMap((x): Part[] => [
    [cylinder(0.5, 0.03, [x, 1.8, -2.98], "y", 30), STEEL],
    [cylinder(0.45, 0.032, [x, 1.802, -2.98], "y", 30), DARK],
    ...[0.36, 0.24, 0.12].map((radius): Part => [
      new LatheGeometry(
        [
          [radius, 1.815],
          [radius, 1.83],
          [radius + 0.02, 1.83],
          [radius + 0.02, 1.815],
        ].map(([r, y]) => new Vector2(r, y)),
        16,
      ).translate(x, 0, -2.98),
      STEEL,
    ]),
    [block([0.9, 0.018, 0.03], [x, 1.824, -2.98]), STEEL],
    [block([0.03, 0.018, 0.9], [x, 1.824, -2.98]), STEEL],
  ]);
  const louvres = [0, 1, 2, 3, 4, 5].map((index): Part => [
    new BoxGeometry(2.0, 0.018, 0.09).rotateX(0.6).translate(0, 1.02 + index * 0.085, -3.72),
    STEEL,
  ]);
  const slats = Array.from({ length: 9 }, (_, index): Part => [
    block([0.92, 0.02, 0.045], [0, 1.8, -2.15 - index * 0.05]),
    index % 2 ? STEEL : DARK,
  ]);
  const cables = [1, -1].map((side): Part => [
    pipe(
      [
        [side * 1.08, 1.75, -1.9],
        [side * 1.3, 1.75, -1.2],
        [side * 1.3, 1.75, 0.9],
        [side * 0.95, 1.74, 1.4],
        [side * 0.55, 1.56, 2.3],
      ],
      0.018,
      0.2,
      6,
    ),
    0x34383a,
  ]);
  const hooks = [1, -1].flatMap((side): Part[] => [
    [padded(0.1, 0.16, 0.16, 0.03).translate(side * 0.7, 0.9, 3.72), STEEL],
    [padded(0.1, 0.16, 0.16, 0.03).translate(side * 0.75, 0.8, -3.74), STEEL],
    // The headlight behind its guard.
    [cylinder(0.075, 0.1, [side * 1.2, 1.32, 3.36], "z", 16), DARK],
    [
      pipe(
        [
          [side * 1.06, 1.2, 3.46],
          [side * 1.06, 1.46, 3.4],
          [side * 1.34, 1.46, 3.4],
          [side * 1.34, 1.2, 3.46],
        ],
        0.013,
        0.05,
        5,
      ),
      STEEL,
    ],
    // The tail light and a mirror on a stalk.
    [block([0.2, 0.09, 0.06], [side * 1.45, 1.5, -3.6]), DARK],
    [limb([side * 1.5, 1.42, 2.75], [side * 1.66, 1.82, 2.78], 0.01), DARK],
    [block([0.17, 0.12, 0.03], [side * 1.68, 1.86, 2.78]), DARK],
  ]);
  return [
    ...fans,
    ...louvres,
    ...slats,
    ...cables,
    ...hooks,
    [block([2.1, 0.55, 0.03], [0, 1.22, -3.715]), DARK],
    // Tools on the deck, and the periscopes of the driver.
    [limb([1.2, 1.76, -0.15], [1.2, 1.76, 0.95], 0.017), 0x76593a],
    [block([0.16, 0.02, 0.24], [1.2, 1.765, 1.02]), STEEL],
    [limb([-1.2, 1.76, -0.1], [-1.2, 1.76, 0.9], 0.017), STEEL],
    ...[-0.86, -0.62, -0.38].map((x): Part => [block([0.17, 0.08, 0.09], [x, 1.76, 1.72]), GLASS]),
  ];
}

/** What keeps its own colour on the turret: steel, glass, the basket and its load. */
function turretDetails(): Part[] {
  const smoke = [1, -1].flatMap((side) =>
    [0, 1, 2, 3].flatMap((index): Part[] => {
      const from: Spot = [
        side * 1.33,
        2.2 + (index % 2) * 0.13,
        -0.35 - Math.floor(index / 2) * 0.2 - 0.05 * (index % 2),
      ];
      const to: Spot = [from[0] + side * 0.17, from[1] + 0.13, from[2] + 0.17];
      return [[limb(from, to, 0.045), DARK]];
    }),
  );
  const basket = [2.14, 2.32, 2.48].map((y): Part => [
    pipe(
      [
        [1.16, y, -2.45],
        [1.14, y, -2.98],
        [-1.14, y, -2.98],
        [-1.16, y, -2.45],
      ],
      0.014,
      0.08,
      5,
    ),
    STEEL,
  ]);
  const posts = [-1.05, -0.63, -0.21, 0.21, 0.63, 1.05].map((x): Part => [
    limb([x, 2.14, -2.98], [x, 2.48, -2.98], 0.011),
    STEEL,
  ]);
  return [
    ...smoke,
    ...basket,
    ...posts,
    // A rolled cover and two cans in the basket.
    [cylinder(0.13, 1.1, [0.45, 2.26, -2.74], "x", 14), 0x5b5a43],
    [padded(0.17, 0.32, 0.3, 0.03).translate(-0.45, 2.3, -2.72), 0x3f4637],
    [padded(0.17, 0.32, 0.3, 0.03).translate(-0.66, 2.3, -2.72), 0x3f4637],
    // Spare links on the sides.
    ...[1, -1].flatMap((side) =>
      [-0.5, -0.68, -0.86].map((z): Part => [
        new BoxGeometry(0.05, 0.3, 0.15).translate(side * 1.35, 2.24, z - 0.12),
        0x35393a,
      ]),
    ),
    // Glass: the sights and the periscopes of the commander.
    [block([0.24, 0.13, 0.01], [-0.62, 2.6, 0.885]), GLASS],
    [block([0.16, 0.14, 0.01], [-0.62, 2.85, 0.215]), GLASS],
    ...Array.from({ length: 6 }, (_, index): Part => {
      const angle = (index * Math.PI) / 3;
      return [
        block([0.17, 0.1, 0.08], [0, 2.63, 0.37]).rotateY(angle).translate(-0.58, 0, -0.58),
        GLASS,
      ];
    }),
    // Two aerials and a wind mast.
    [cylinder(0.04, 0.12, [1.0, 2.57, -2.15], "y", 10), DARK],
    [cylinder(0.04, 0.12, [-1.0, 2.57, -2.15], "y", 10), DARK],
    [limb([1.0, 2.6, -2.15], [1.04, 4.3, -2.42], 0.008), DARK],
    [limb([-1.0, 2.6, -2.15], [-1.04, 4.3, -2.42], 0.008), DARK],
    [limb([0.15, 2.5, -1.95], [0.15, 2.95, -1.95], 0.014), DARK],
    [new SphereGeometry(0.035, 8, 6).translate(0.15, 2.96, -1.95), DARK],
  ];
}

/**
 * A pair of rubber-tyred discs with a gap for the guide teeth. The dish with its bolts is on the
 * outside (+x), the inner disc is plain.
 */
function roadWheel(): BufferGeometry {
  const profile: [number, number][] = [
    [0.1, -0.26],
    [0.296, -0.26],
    [0.345, -0.25],
    [0.35, -0.07],
    [0.296, -0.06],
    [0.12, -0.05],
    [0.12, 0.05],
    [0.296, 0.06],
    [0.35, 0.07],
    [0.345, 0.255],
    [0.296, 0.265],
    [0.295, 0.265],
    [0.265, 0.25],
    [0.2, 0.18],
    [0.1, 0.215],
    [0.09, 0.29],
  ];
  const disc = new LatheGeometry(
    profile.map(([radius, along]) => new Vector2(radius, along)),
    18,
  ).rotateZ(-Math.PI / 2);
  const bolts = Array.from({ length: 6 }, (_, index) =>
    cylinder(0.016, 0.03, [0.21, 0.15, 0], "x", 5).rotateX((index * Math.PI) / 3),
  );
  return merged(
    [disc, ...bolts, cylinder(0.09, 0.03, [0.28, 0, 0], "x", 12)],
    (point, _normal, colour) => {
      if (Math.hypot(point.y, point.z) > 0.2955) colour.setHex(RUBBER);
    },
  );
}

/** The toothed wheel at the rear that drives the links. */
function sprocket(): BufferGeometry {
  const TEETH = 11;
  const rings = [0.25, -0.25].flatMap((x) => [
    cylinder(0.3, 0.05, [x, 0, 0], "x", 22),
    ...Array.from({ length: TEETH }, (_, index) =>
      new BoxGeometry(0.05, 0.1, 0.075)
        .translate(x, 0.32, 0)
        .rotateX((index * 2 * Math.PI) / TEETH),
    ),
  ]);
  const holes = Array.from({ length: 8 }, (_, index) =>
    cylinder(0.035, 0.01, [0.28, 0.2, 0], "x", 8).rotateX((index * Math.PI) / 4),
  );
  const inner = holes.map((hole) => hole.clone().translate(-0.56, 0, 0));
  return merged(
    [...rings, cylinder(0.14, 0.6, [0, 0, 0], "x", 16), ...holes, ...inner],
    (point, _normal, colour) => {
      const from = Math.hypot(point.y, point.z);
      if (from > 0.305 || Math.abs(Math.abs(point.x) - 0.28) < 0.0051) colour.setHex(STEEL);
    },
  );
}

/** One link: +y is the outside of the belt, z the way it runs. */
function link() {
  const HALF = TRACK_WIDTH / 2;
  return colored(
    [
      [block([TRACK_WIDTH, 0.045, PITCH * 0.72], [0, 0, 0]), 0x43474a],
      [block([0.255, SHOE_DEPTH - 0.02, PITCH * 0.66], [0.15, 0.04, 0]), 0x232425],
      [block([0.255, SHOE_DEPTH - 0.02, PITCH * 0.66], [-0.15, 0.04, 0]), 0x232425],
      // The joints between the links and the tooth that keeps the belt on its wheels.
      [block([0.09, 0.05, PITCH * 0.6], [HALF - 0.02, 0, PITCH / 2]), 0x575c5f],
      [block([0.09, 0.05, PITCH * 0.6], [0.02 - HALF, 0, PITCH / 2]), 0x575c5f],
      [block([0.05, 0.09, PITCH * 0.4], [0, -0.06, 0]), 0x575c5f],
    ],
    "links",
  );
}

/** Dust on the lower hull, soot at the back; the paint colour is multiplied by it. */
function weather(point: Vector3, normal: Vector3, colour: Color) {
  const low = Math.max(0, Math.min(1, (1.5 - point.y) / 0.9));
  const flat = Math.max(0, normal.y) * 0.05;
  const tone = 1 - 0.32 * low - flat;
  colour.setRGB(tone, tone * (1 - 0.05 * low), tone * (1 - 0.14 * low));
}

/** The gun is as clean as the turret, but its hole is black. */
function weatherGun(point: Vector3, normal: Vector3, colour: Color) {
  weather(point, normal, colour);
  if (Math.abs(point.z - HOLE) < 0.006) colour.setHex(0x050505);
}

export interface TankModel extends VehicleModel {
  /** How far (m) the left and the right track have run; below 0 it ran backwards. */
  readonly travel: [left: number, right: number];
  readonly links: InstancedMesh;
  readonly roadWheels: InstancedMesh;
}

/** The running gear follows the ground at once, only its jumps are smoothed. */
const GEAR = { ...tank.suspension, frequency: 3.5, damping: 1 };

export const createTankModel = (): TankModel => allSteps(buildTank());

/** Armour paint with its decals. No other thing has its shader, so the start draws a sample of it. */
function armour() {
  const paint = new MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.08,
    // The shadow uses the shaders that the red car and the traffic have compiled (REQ-073).
    shadowSide: DoubleSide,
  });
  return { paint, decals: addDecals(paint, DECAL_PLACES.tank) };
}

let sample: Group | undefined;
/**
 * REQ-073: puts a small piece of the paint, one alone and one as in the rows of wheels, deep below
 * the ground, until the returned function runs. The sample is kept, and with it its two shaders.
 */
export function rehearseTank(scene: Object3D): () => void {
  if (!sample) {
    const { paint } = armour();
    const piece = unfold(merged([block([0.1, 0.1, 0.1], [0, UNSEEN, 0])], weather));
    const row = new InstancedMesh(piece, paint, 1);
    row.setMatrixAt(0, new Matrix4());
    const parts = [new Mesh(piece, paint), row];
    for (const part of parts) Object.assign(part, { receiveShadow: true, frustumCulled: false });
    sample = new Group().add(...parts);
  }
  const group = sample;
  scene.add(group);
  return () => void scene.remove(group);
}

/** The steps take a few milliseconds each (buildAhead.ts). */
export function* buildTank(): Generator<undefined, TankModel> {
  const root = new Group();
  root.name = "tank";
  const body = new Group();
  body.name = "body";
  body.position.y = PIVOT;
  const shell = new Group();
  shell.position.y = -PIVOT;
  body.add(shell);
  const gear = new Group();
  gear.name = "gear";
  root.add(body, gear);

  const { paint, decals } = armour();
  const taillight = new MeshStandardMaterial({
    color: 0xa5101f,
    emissive: 0xff1030,
    emissiveIntensity: 0.3,
  });
  const lens = new MeshStandardMaterial({
    color: 0xdfe5e8,
    emissive: 0xffe9bd,
    emissiveIntensity: 0.3,
  });

  function add(
    name: string,
    geometry: BufferGeometry,
    material: Material,
    { shadow = false, to = shell } = {},
  ) {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    to.add(mesh);
    return mesh;
  }
  // The turret turns about the middle of its ring, and the gun slides in it.
  const turning = new Group();
  turning.name = "turret-group";
  shell.add(turning);
  const onTurret = { shadow: true, to: turning };
  yield;
  add("paint", unfold(merged(hull(), weather)), paint, { shadow: true });
  yield;
  add("turret", unfold(merged(turret(), weather), { roof: 0 }), paint, onTurret);
  const barrel = add("gun", merged(gun(), weatherGun), paint, onTurret);
  yield;
  const own = colored(hullDetails(), "details");
  own.castShadow = true;
  shell.add(own);
  yield;
  add("turret-details", colored(turretDetails(), "").geometry, own.material, onTurret);
  yield;
  const turretState = createTurret();
  add(
    "taillight",
    merged([1, -1].map((side) => block([0.13, 0.05, 0.01], [side * 1.45, 1.5, -3.634]))),
    taillight,
  );
  add(
    "lenses",
    merged([1, -1].map((side) => cylinder(0.062, 0.012, [side * 1.2, 1.32, 3.412], "z", 16))),
    lens,
  );

  function instanced(name: string, geometry: BufferGeometry, material: Material, count: number) {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.name = name;
    mesh.receiveShadow = true;
    gear.add(mesh);
    return mesh;
  }
  const one = link();
  // Solid blocks: so the links need no shader of their own (REQ-073).
  one.material.side = FrontSide;
  const links = instanced("links", one.geometry, one.material, 2 * LINKS);
  links.castShadow = true;
  // The idler in front is one more road wheel.
  const axles = [
    ...ROAD_WHEELS.map((z) => ({ z, y: ROAD_Y, size: 1 })),
    { z: IDLER_Z, y: END_WHEEL.y, size: END_WHEEL.radius / ROAD_RADIUS },
  ];
  yield;
  const roadWheels = instanced("roadWheels", roadWheel(), paint, 2 * axles.length);
  yield;
  const sprockets = instanced("sprockets", sprocket(), paint, 2);

  // Four places on the ground carry the tank as wheels carry a car; nothing is drawn there.
  const wheels = WHEEL_NAMES.map((name): CarWheel => {
    const front = name.startsWith("front");
    const steering = new Group();
    steering.position.set(
      name.endsWith("Left") ? SIDE : -SIDE,
      0,
      (front ? 1 : -1) * (tank.wheelBase / 2),
    );
    return { name, steering, rolling: new Group(), front };
  });
  const materials = [paint, own.material, one.material, taillight, lens];
  const wear: Wear = {
    ...{ shell: [], originals: new Map(), looks: looksOf(materials), burn: 0 },
    decals,
  };
  const chassis: Chassis = {
    spec: tank,
    pivotHeight: PIVOT,
    steeringWheel: new Object3D(),
    root,
    body,
    wheels,
    taillight,
    motion: newMotion(),
  };
  const travel: [number, number] = [0, 0];
  let heading: number | undefined;
  let lie: GroundMotion | undefined;

  function slideGun() {
    barrel.position.z = 0 - turretState.back;
  }

  const matrix = new Matrix4();
  const turn = new Matrix4();
  function runTracks() {
    travel.forEach((way, index) => {
      const x = index === 0 ? SIDE : -SIDE;
      for (let i = 0; i < LINKS; i++) {
        const spot = TRACK_BELT.at(way + i * PITCH);
        matrix.makeRotationX(-spot.angle).setPosition(x, spot.y, spot.z);
        links.setMatrixAt(index * LINKS + i, matrix);
      }
      axles.forEach(({ z, y, size }, i) => {
        // The dish looks outwards: the wheels on the right are turned round and roll the other way.
        const outwards = index === 0 ? 0 : Math.PI;
        const roll = Math.cos(outwards) * (way / (ROAD_RADIUS * size));
        matrix
          .makeScale(1, size, size)
          .premultiply(turn.makeRotationX(roll))
          .premultiply(turn.makeRotationY(outwards));
        roadWheels.setMatrixAt(index * axles.length + i, matrix.setPosition(x, y, z));
      });
      matrix.makeRotationX(way / END_WHEEL.radius).setPosition(x, END_WHEEL.y, SPROCKET_Z);
      sprockets.setMatrixAt(index, matrix);
    });
    for (const mesh of [links, roadWheels, sprockets]) mesh.instanceMatrix.needsUpdate = true;
  }
  runTracks();

  const model: TankModel = {
    spec: tank,
    root,
    motion: chassis.motion,
    wear,
    panelsComeOff: false,
    travel,
    links,
    roadWheels,
    place(car, groundAt, dt) {
      updateCarModel(chassis, car, dt);
      groundCarModel(chassis, groundAt, dt);
      // The outer track runs further in a turn, and on the spot they run against each other.
      const change = car.heading - (heading ?? car.heading);
      const turned = Math.atan2(Math.sin(change), Math.cos(change)) * SIDE;
      heading = car.heading;
      travel[0] += car.speed * dt - turned;
      travel[1] += car.speed * dt + turned;
      runTracks();
      const height = ({ front, left }: { front?: boolean; left?: boolean }) =>
        wheels
          .filter((wheel) => (front ?? wheel.front) === wheel.front)
          .filter(({ steering }) => (left ?? steering.position.x > 0) === steering.position.x > 0)
          .reduce((sum, { steering }) => sum + (steering.position.y - tank.wheelRadius) / 2, 0);
      const target = {
        heave: height({}) / 2 + root.position.y,
        pitch: Math.atan2(height({ front: true }) - height({ front: false }), tank.wheelBase),
        roll: Math.atan2(height({ left: true }) - height({ left: false }), tank.track),
      };
      lie = stepGroundMotion(lie, target, dt, GEAR);
      gear.position.y = lie.heave - root.position.y;
      gear.rotation.set(0 - lie.pitch, 0, lie.roll);
    },
    aim(car, grid, dt) {
      turretState.aim(car, grid, dt);
      turning.rotation.y = turretState.angle;
      slideGun();
    },
    muzzle() {
      barrel.updateWorldMatrix(true, false);
      const { x, y, z } = new Vector3(0, GUN_Y, GUN_REACH).applyMatrix4(barrel.matrixWorld);
      const way = new Vector3(0, 0, 1).transformDirection(barrel.matrixWorld);
      return { x, y, z, heading: Math.atan2(way.x, way.z) };
    },
    kick() {
      turretState.kick();
      slideGun();
    },
    showDamage: (damage) => showSoot(model, damage.health),
    // Its armour does not dent.
    dent: () => undefined,
    restore: () => undefined,
    repair: () => setCarBurn(model, 0),
    burn: () => setCarBurn(model, 1),
    paint: (hex) => setCarPaint(model, hex),
    // The driver sits inside.
    seat: () => undefined,
  };
  return model;
}
