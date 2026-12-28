// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The kids' bicycle (REQ-093), made in code: a frame with a low step, wheels with spokes, a woven
 * basket and a bell at the handlebar, and a rack behind the saddle. It faces +Z with the origin on the
 * ground, and +X is its left side. Its numbers are in bicycleSpec.ts.
 *
 * The rider is the figure of the player and the cat has a model of its own (src/cats). Both find
 * their places here: `saddle`, `grips`, `pedals` and `cat` move with the parts that they belong to.
 */
import {
  CylinderGeometry,
  DoubleSide,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";
import { bicycle } from "./bicycleSpec";
import {
  restingBody,
  stepAirMotion,
  stepGroundMotion,
  type BodyMotion,
  type GroundMotion,
} from "./bodyMotion";
import { colored, limb, type Part } from "./cabin";
import { addDecals, unfold, type DecalPlaces } from "./decals";
import { setCarBurn, setCarPaint } from "./model";
import { block, bothSides, merged, pipe, plate, type Spot } from "./parts";
import { BICYCLE } from "./pedal";
import { createReflectionMap } from "./reflections";
import type { Suspension } from "./spec";
import { allSteps, looksOf, type VehicleModel } from "./vehicleModel";

const R = bicycle.wheelRadius;
const AXLE = bicycle.rearAxleOffset;
const DARK = 0x22252a;
const RUBBER = 0x1c1c1e;
const CHROME = 0xc9ced2;
const STEEL = 0x3b4046;
const LEATHER = 0x3a2a20;
const BRASS = 0xe8c64a;
const WICKER = [0xb98a50, 0x9a6f3c] as const;
const AMBER = 0xf08a18;

/** The middle of the crank and the length of its arms. */
const CRANK: Spot = [0, 0.27, 0.02];
const CRANK_ARM = 0.13;
/** The handlebar turns about the head tube, which leans back. */
const HEAD: Spot = [0, BICYCLE.head.y, BICYCLE.head.z];
/** Farther than this (rad) the arms of the rider are too short, so the picture stops there. */
export const MOST_STEER = 0.45;
/** Radius of the mudguards, above the tyres. */
const GUARD = R + 0.022;
/** The top of the saddle. */
const SADDLE: Spot = [0, 0.74, -0.2];
/** Height of the rack, where the cat sits, the place of the cat along it and its size. */
const RACK = 0.58;
const CAT_Z = -0.55;
const CAT_SCALE = 0.6;

/** The lever of the bell turns this far (rad) and is back after this time (s). */
const LEVER_TURN = MathUtils.degToRad(25);
const LEVER_SECONDS = 0.25;

/** How the frame comes to a new height: it has no springs, only soft tyres and a rider. */
const TYRES: Suspension = { ...bicycle.suspension, frequency: 5, damping: 0.8 };
/** In the air it turns its nose along its way as at this speed (m/s) at least: no nosedive. */
const NOSE_SPEED = 8;

const cylinder = (radius: number, length: number, at: Spot, sides = 10) =>
  new CylinderGeometry(radius, radius, length, sides).rotateZ(Math.PI / 2).translate(...at);

/** A mudguard over the wheel at z: the angles run from the front over the top to the rear. */
const mudguard = (z: number, from: number, to: number) =>
  new CylinderGeometry(GUARD, GUARD, 0.056, 16, 1, true, from, to - from)
    .rotateZ(Math.PI / 2)
    .translate(0, R, z);

/** The painted plates come first: only they have decals. */
function paintedParts(plates: readonly BufferGeometry[], pipes: readonly BufferGeometry[]) {
  const count = merged(plates).getAttribute("position").count;
  return unfold(merged([...plates, ...pipes]), { count });
}

/** The painted frame with the chain guard on the right and the rear mudguard. */
function frame(): BufferGeometry {
  const disc = (y: number, z: number, radius: number) =>
    Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6).flatMap((angle) =>
      [-0.052, -0.064].map((x): Spot => [
        x,
        y + radius * Math.cos(angle),
        z + radius * Math.sin(angle),
      ]),
    );
  const chainGuard = plate([...disc(CRANK[1], CRANK[2], 0.085), ...disc(R, -0.4, 0.045)]);
  const stays = bothSides([
    [0.03, 0.27, -0.01],
    [0.045, 0.258, -0.22],
    [0.045, R, -AXLE],
    [0.045, 0.43, -0.29],
    [0.018, 0.585, -0.13],
  ]);
  return paintedParts(
    [chainGuard, mudguard(-AXLE, 0.3, 3.35)],
    [
      // The head tube, the two bent tubes of the low step and the seat tube.
      pipe([HEAD, [0, 0.76, 0.285]], 0.025, 0.05, 10),
      pipe([[0, 0.61, 0.33], [0, 0.36, 0.22], CRANK], 0.021, 0.16, 9),
      pipe(
        [
          [0, 0.71, 0.3],
          [0, 0.45, 0.17],
          [0, 0.41, -0.045],
        ],
        0.0155,
        0.16,
        8,
      ),
      pipe([CRANK, [0, 0.65, -0.158]], 0.0185, 0.05, 9),
      ...stays.map((points) => pipe(points, 0.0085, 0.02, 6)),
    ],
  );
}

/** The painted parts that turn with the handlebar: fork, front mudguard and a plate at the basket. */
function fork(): BufferGeometry {
  const plateAtBasket = block([0.13, 0.1, 0.008], [0, 0.8, 0.532]);
  const legs = bothSides([
    [0.043, R, AXLE],
    [0.043, 0.46, 0.392],
    [0.03, 0.535, 0.353],
    [0, 0.545, 0.349],
  ]);
  return paintedParts(
    [plateAtBasket, mudguard(AXLE, 0.75, 3.3)],
    legs.map((points) => pipe(points, 0.0115, 0.03, 7)),
  );
}

/** Everything on the frame without paint: saddle, rack, hub nuts and the rear reflector. */
function fittings(): Part[] {
  const saddle: Part[] = [
    [new SphereGeometry(1, 14, 8).scale(0.088, 0.034, 0.075).translate(0, 0.712, -0.25), LEATHER],
    [limb([0, 0, -0.03], [0, 0, 0.09], 0.034).scale(1, 0.62, 1).translate(0, 0.719, -0.2), LEATHER],
    [limb([0, 0.63, -0.15], [0, 0.7, -0.183], 0.0125), CHROME],
  ];
  const y = RACK - 0.007;
  const rack = [
    pipe(
      [
        [0.03, y, -0.35],
        [0.09, y, -0.38],
        [0.09, y, -0.7],
        [-0.09, y, -0.7],
        [-0.09, y, -0.38],
        [-0.03, y, -0.35],
      ],
      0.007,
      0.03,
      6,
    ),
    ...[-0.045, 0, 0.045].map((x) => block([0.018, 0.006, 0.34], [x, y, -0.53])),
    ...[-0.42, -0.62].map((z) => block([0.18, 0.008, 0.012], [0, y - 0.006, z])),
    ...bothSides([
      [0.088, y, -0.62],
      [0.052, R, -AXLE],
    ]).map((points) => pipe(points, 0.005, 0.05, 5)),
    pipe(
      [
        [0, y, -0.35],
        [0, 0.55, -0.12],
      ],
      0.006,
      0.05,
      5,
    ),
  ];
  return [
    ...saddle,
    ...rack.map((part): Part => [part, STEEL]),
    [block([0.075, 0.034, 0.014], [0, 0.548, -0.708]), 0xb3121f],
    [cylinder(0.011, 0.125, [0, R, -AXLE], 8), CHROME],
    [cylinder(0.026, 0.075, CRANK, 12), CHROME],
    // The stand, folded up along the left side.
    [limb([0.06, 0.225, -0.3], [0.07, 0.2, -0.06], 0.007), STEEL],
  ];
}

/** The basket: strips that go over and under each other, a thick rim and a floor. */
function basket(): Part[] {
  const [width, height, depth] = [0.3, 0.22, 0.2];
  const middle: Spot = [0, 0.8, 0.42];
  const ROWS = 6;
  const wall = (length: number, columns: number, out: number, turn: number): Part[] =>
    Array.from({ length: ROWS * columns }, (_, index): Part => {
      const [row, column] = [Math.floor(index / columns), index % columns];
      const over = (row + column) % 2;
      const size: Spot = over
        ? [length / columns, (height / ROWS) * 0.72, 0.006]
        : [(length / columns) * 0.62, height / ROWS, 0.006];
      const strip = block(size, [
        ((column + 0.5) / columns - 0.5) * length,
        ((row + 0.5) / ROWS - 0.5) * height,
        out + over * 0.004,
      ]);
      return [strip.rotateY(turn).translate(...middle), WICKER[over] as number];
    });
  const edge = (y: number, radius: number) => {
    const [x, near, far] = [width / 2 + 0.004, 0.42 - depth / 2 - 0.004, 0.42 + depth / 2 + 0.004];
    const points: Spot[] = [
      [0, y, near],
      [x, y, near],
      [x, y, far],
      [-x, y, far],
      [-x, y, near],
      [0, y, near],
    ];
    return pipe(points, radius, 0.03, 6);
  };
  return [
    ...[0, Math.PI].flatMap((turn) => wall(width, 7, depth / 2, turn)),
    ...[Math.PI / 2, -Math.PI / 2].flatMap((turn) => wall(depth, 5, width / 2, turn)),
    [edge(middle[1] + height / 2, 0.009), WICKER[1]],
    [edge(middle[1] - height / 2, 0.007), WICKER[1]],
    [block([width, 0.006, depth], [0, middle[1] - height / 2 + 0.004, middle[2]]), WICKER[1]],
  ];
}

const GRIP: Spot = [BICYCLE.grip.x, BICYCLE.grip.y, BICYCLE.grip.z];
const BELL: Spot = [0.158, 0.948, 0.25];

/** The handlebar with its grips, the basket, the lamp below it and the bell on the left. */
function handlebar(): Part[] {
  const bar: Spot[] = [
    [0.28, GRIP[1], GRIP[2]],
    [0.13, GRIP[1], GRIP[2]],
    [0.06, 0.89, 0.247],
  ];
  return [
    [
      pipe([...bar, ...bar.map(([x, y, z]): Spot => [-x, y, z]).toReversed()], 0.0105, 0.05, 8),
      CHROME,
    ],
    [
      pipe(
        [
          [0, 0.74, 0.291],
          [0, 0.893, 0.246],
        ],
        0.0135,
        0.05,
        9,
      ),
      CHROME,
    ],
    ...[1, -1].map((side): Part => [
      cylinder(0.0175, 0.08, [side * GRIP[0], GRIP[1], GRIP[2]], 10),
      DARK,
    ]),
    ...bothSides([
      [0.05, 0.89, 0.25],
      [0.06, 0.86, 0.325],
    ]).map((points): Part => [pipe(points, 0.006, 0.05, 5), STEEL]),
    ...basket(),
    [
      new CylinderGeometry(0.03, 0.02, 0.045, 14).rotateX(Math.PI / 2).translate(0, 0.625, 0.4),
      DARK,
    ],
    [
      new SphereGeometry(0.028, 12, 6, 0, Math.PI).scale(1, 1, 0.5).translate(0, 0.625, 0.421),
      0xf4f1e2,
    ],
    [block([0.02, 0.02, 0.075], [0, 0.625, 0.352]), STEEL],
    [cylinder(0.011, 0.05, [0, R, AXLE], 8).scale(2, 1, 1), CHROME],
    // The bell: a dome on a flat foot.
    [new CylinderGeometry(0.026, 0.02, 0.012, 14).translate(...BELL), DARK],
    [
      new SphereGeometry(0.03, 16, 7, 0, 2 * Math.PI, 0, Math.PI / 2)
        .scale(1, 0.92, 1)
        .translate(BELL[0], BELL[1] + 0.006, BELL[2]),
      BRASS,
    ],
    [new SphereGeometry(0.0055, 8, 6).translate(BELL[0], BELL[1] + 0.035, BELL[2]), CHROME],
  ];
}

/** A wheel with 16 spokes, two reflectors and its hub. */
function wheel(): Part[] {
  const ring = (radius: number, tube: number, sides: number) =>
    new TorusGeometry(radius, tube, sides, 30).rotateY(Math.PI / 2);
  return [
    [ring(R - 0.0195, 0.0195, 8), RUBBER],
    [ring(R - 0.041, 0.0085, 5), CHROME],
    [cylinder(0.018, 0.062, [0, 0, 0], 12), CHROME],
    ...Array.from({ length: 16 }, (_, index): Part => {
      const angle = (index * Math.PI) / 8;
      const side = index % 2 ? 0.024 : -0.024;
      // Each spoke leaves the hub a little beside its way to the rim.
      const from = angle + (index % 4 < 2 ? 0.7 : -0.7);
      const start: Spot = [side, 0.017 * Math.cos(from), 0.017 * Math.sin(from)];
      const rim = R - 0.045;
      return [
        pipe([start, [0, rim * Math.cos(angle), rim * Math.sin(angle)]], 0.0021, 0.05, 4),
        CHROME,
      ];
    }),
    ...[1, -1].map((side): Part => [block([0.012, 0.022, 0.06], [0, side * 0.145, 0]), AMBER]),
  ];
}

/** The crank with its chain ring; at the angle 0 the right arm points ahead. */
function crankset(): Part[] {
  const arm = (side: number): Part => [
    limb([side * 0.072, 0, 0], [side * 0.078, 0, -side * CRANK_ARM], 0.0095),
    STEEL,
  ];
  return [
    arm(1),
    arm(-1),
    [cylinder(0.009, 0.14, [0, 0, 0], 8), STEEL],
    [new TorusGeometry(0.062, 0.005, 5, 24).rotateY(Math.PI / 2).translate(-0.044, 0, 0), CHROME],
    ...[0, 1, 2].map((index): Part => [
      block([0.005, 0.12, 0.014], [-0.044, 0, 0]).rotateX((index * Math.PI) / 3),
      STEEL,
    ]),
  ];
}

const pedal = (): Part[] => [
  [block([0.085, 0.02, 0.066], [0, 0, 0]), DARK],
  ...[1, -1].map((side): Part => [block([0.05, 0.012, 0.004], [0, 0, side * 0.034]), AMBER]),
];

/** Where the decals lie (REQ-083): on the chain guard, on the mudguards and at the basket. */
export const BICYCLE_DECALS: DecalPlaces = {
  stripe: [0.0135, 0.0065],
  hearts: [
    ["right", 0.02, 0.272, 0.11, -0.1],
    ["right", -0.13, 0.262, 0.085, 0.12],
    ["right", -0.27, 0.256, 0.075, -0.1],
    ["front", 0, 0.8, 0.075],
  ],
  number: [
    ["right", 0.01, 0.27, 0.058],
    ["front", 0, 0.8, 0.042],
  ],
};

/** What the rider does with it. */
export interface Pedalling {
  /** The angle of the crank in radians (pedal.ts): the right pedal is up at 0 and ahead at π / 2. */
  readonly crank: number;
  /** The lean in radians, positive to the left. */
  readonly lean: number;
  /** The height (m) of a hop at a bump (bumpHop in pedal.ts); 0 without one. */
  readonly hop?: number;
  /**
   * The turn of the bar and the front wheel in radians, to the left (barTurn in pedal.ts). It has the
   * steering in it. Without one, the bar follows the steering of the car state.
   */
  readonly bar?: number;
}

export interface BicycleModel extends VehicleModel {
  readonly motion: { readonly body: BodyMotion & Partial<Pick<GroundMotion, "heaveRate">> };
  /** Leans and hops with everything on it; the pose of the rider is in its axes. */
  readonly frame: Object3D;
  readonly wheels: { readonly front: Object3D; readonly rear: Object3D };
  /** Turns with the handlebar. */
  readonly bars: Object3D;
  /** The top of the saddle, in the leaning frame. */
  readonly saddle: Object3D;
  /**
   * The middle of each grip and of each pedal; the left one is the first, as in the figure. A grip has
   * the axes of the bicycle while the bar is straight.
   */
  readonly grips: readonly [Object3D, Object3D];
  readonly pedals: readonly [Object3D, Object3D];
  /**
   * The seat of the cat on the rack. The cat of src/cats/rider.ts that is added here has the right
   * size, sits on the rack, looks ahead and leans with the bicycle.
   */
  readonly cat: Object3D;
  /**
   * Turns the crank with its pedals, leans the bicycle about the line where its tyres stand, lifts
   * it in a hop and turns the bar. place keeps all of it.
   */
  pose(pedalling: Pedalling): void;
  /** Pushes the lever of the bell; place moves it back. */
  ring(): void;
}

export const createBicycleModel = (): BicycleModel => allSteps(buildBicycle());

/** The steps take a few milliseconds each (buildAhead.ts). */
export function* buildBicycle(): Generator<undefined, BicycleModel> {
  const root = new Group();
  root.name = "bicycle";
  const body = new Group();
  body.name = "body";
  root.add(body);
  // The head tube leans back, and the handlebar turns about it. Its parts are described at their
  // places on the bicycle; toBars takes them into the turning group.
  const head = new Group();
  head.position.set(...HEAD);
  head.rotation.x = -BICYCLE.head.lean;
  body.add(head);
  const bars = new Group();
  bars.name = "bars";
  head.add(bars);
  head.updateMatrix();
  const toBars = new Matrix4().copy(head.matrix).invert();

  const envMap = createReflectionMap();
  const paint = new MeshPhysicalMaterial({
    color: 0x1f9e9a,
    roughness: 0.4,
    metalness: 0.2,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
    side: DoubleSide,
    envMap,
    envMapIntensity: 0.6,
  });
  const decals = addDecals(paint, BICYCLE_DECALS);

  const add = (parent: Object3D, name: string, geometry: BufferGeometry, material: Material) => {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  /** An empty place that moves with a part. */
  const spot = (parent: Object3D, name: string, [x, y, z]: Spot) => {
    const place = new Object3D();
    place.name = name;
    place.position.set(x, y, z);
    parent.add(place);
    return place;
  };

  yield;
  add(body, "paint", frame(), paint);
  yield;
  add(bars, "fork", fork().applyMatrix4(toBars), paint);
  yield;
  const own = colored(fittings(), "fittings");
  own.castShadow = true;
  body.add(own);
  yield;
  add(bars, "handlebar", colored(handlebar(), "").geometry.applyMatrix4(toBars), own.material);
  yield;
  const lever = add(
    spot(bars, "bell", new Vector3(...BELL).applyMatrix4(toBars).toArray()),
    "bell lever",
    colored([[limb([0.012, 0, -0.012], [0.052, 0.004, -0.034], 0.0045), CHROME]], "").geometry,
    own.material,
  );

  const spokes = colored(wheel(), "").geometry;
  const front = spot(bars, "front wheel", new Vector3(0, R, AXLE).applyMatrix4(toBars).toArray());
  const rear = spot(body, "rear wheel", [0, R, -AXLE]);
  for (const hub of [front, rear]) add(hub, "wheel", spokes, own.material);

  const crank = spot(body, "crank", CRANK);
  add(crank, "crankset", colored(crankset(), "").geometry, own.material);
  const tread = colored(pedal(), "").geometry;
  const pedalAt = (side: number, name: string) => {
    const place = spot(crank, name, [side * 0.125, 0, -side * CRANK_ARM]);
    add(place, "pedal", tread, own.material);
    return place;
  };
  const pedals = [pedalAt(1, "left pedal"), pedalAt(-1, "right pedal")] as const;
  const gripAt = (side: number, name: string) => {
    const place = new Vector3(side * GRIP[0], GRIP[1], GRIP[2]).applyMatrix4(toBars).toArray();
    const grip = spot(bars, name, place);
    // It looks ahead while the bar is straight.
    grip.rotation.x = BICYCLE.head.lean;
    return grip;
  };
  const cat = spot(body, "cat seat", [0, RACK, CAT_Z]);
  cat.scale.setScalar(CAT_SCALE);

  // The one motion of the frame: its height, its pitch on a slope and its way through the air.
  let ground: GroundMotion | undefined;
  const motion: { body: BicycleModel["motion"]["body"] } = { body: restingBody };
  let rung = 0;
  // The steering of the last place, and the turn of the last pose, which wins.
  let steering = 0;
  let turned: number | undefined;
  const turnBars = () => {
    bars.rotation.y = MathUtils.clamp(turned ?? steering, -MOST_STEER, MOST_STEER);
  };
  const model: BicycleModel = {
    spec: bicycle,
    root,
    motion,
    wear: {
      ...{ shell: [], originals: new Map(), burn: 0, decals },
      looks: looksOf([paint, own.material]),
    },
    panelsComeOff: false,
    frame: body,
    wheels: { front, rear },
    bars,
    saddle: spot(body, "saddle", SADDLE),
    grips: [gripAt(1, "left grip"), gripAt(-1, "right grip")],
    pedals,
    cat,
    place(car, groundAt, dt) {
      const { x, z, heading, speed, flight } = car;
      const ahead = [Math.sin(heading) * AXLE, Math.cos(heading) * AXLE] as const;
      const [fore, aft] = [1, -1].map((end) =>
        groundAt(x + end * ahead[0], z + end * ahead[1]),
      ) as [number, number];
      if (flight) {
        const pitch =
          (speed < 0 ? -1 : 1) * Math.atan2(flight.climb, Math.max(NOSE_SPEED, Math.abs(speed)));
        const path = { y: flight.y, climb: flight.climb, pitch };
        ground = stepAirMotion(ground, path, dt, bicycle.air.droop, TYRES);
      } else {
        const target = {
          heave: (fore + aft) / 2,
          pitch: Math.atan2(fore - aft, 2 * AXLE),
          roll: 0,
        };
        ground = stepGroundMotion(ground, target, dt, TYRES);
      }
      // It has no springs, so this is the pitch of the ground, not that of a body on them.
      motion.body = ground;
      root.position.set(x, ground.heave, z);
      root.rotation.y = heading;
      // Nose up is a negative turn about x.
      body.rotation.x = 0 - ground.pitch;
      steering = car.tyres?.roadSteer ?? car.steerAngle;
      turnBars();
      for (const hub of [front, rear])
        hub.rotation.x = (hub.rotation.x + (speed * dt) / R) % (2 * Math.PI);
      rung = Math.max(0, rung - dt);
      lever.rotation.y = LEVER_TURN * Math.sin((Math.PI * rung) / LEVER_SECONDS);
    },
    pose({ crank: angle, lean, hop = 0, bar }) {
      // The part points ahead when it is not turned, so the angle of the rules is a quarter more.
      const turn = angle - Math.PI / 2;
      crank.rotation.x = turn;
      // The pedals stay level under the feet.
      for (const pedal of pedals) pedal.rotation.x = -turn;
      // A turn about z takes the top to the right.
      body.rotation.z = 0 - lean;
      body.position.y = hop;
      turned = bar;
      turnBars();
    },
    ring() {
      rung = LEVER_SECONDS;
    },
    // Nothing hurts it: its damageShare is 0.
    showDamage: () => undefined,
    dent: () => undefined,
    restore: () => undefined,
    repair: () => setCarBurn(model, 0),
    burn: () => setCarBurn(model, 1),
    paint: (hex) => setCarPaint(model, hex),
    // The figure of the player rides it; there is no other driver.
    seat: () => undefined,
  };
  return model;
}
