// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The offroad buggy (REQ-056), made in code: a cage of bent pipes with a small nose, open wheels
 * with coarse tyres on long arms, coil springs that move, the engine behind the seats, roof
 * lights and the driver in plain sight. It faces +Z with the origin on the ground.
 */
import {
  BoxGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
} from "three";
import { colored, driverFigure, limb, padded, seat, steeringWheel, type Part } from "./cabin";
import { CLEAN_WEAR, WHEEL_NAMES, type PanelName, type WheelName } from "./damage";
import { addDecals, DECAL_PLACES, unfold } from "./decals";
import {
  dentCarModel,
  groundCarModel,
  rideGround,
  newMotion,
  poseWheels,
  restoreCarModel,
  setCarBurn,
  setCarPaint,
  updateCarModel,
  type CarWheel,
  type Chassis,
  type Wear,
} from "./model";
import { block, bothSides, merged, mirrored, pipe, plate, type Spot } from "./parts";
import { createReflectionMap } from "./reflections";
import { buggy } from "./spec";
import { showPanels } from "./surfaceDamage";
import { allSteps, looksOf, showSoot, type VehicleModel } from "./vehicleModel";

const R = buggy.wheelRadius;
const AXLE = buggy.wheelBase / 2;
const HALF_TRACK = buggy.track / 2;
const PIVOT = 0.5;
const STEEL = 0x70777d;
const DARK = 0x1d2023;
const RUBBER = 0x17191b;
const ALLOY = 0xa7adb1;
const SPRING = 0xe0b21f;

/** The pipes of the frame and the cage, for the left side and the ones across. */
function framePipes(): BufferGeometry[] {
  const lower: Spot[] = [
    [0.2, 0.44, 1.5],
    [0.32, 0.36, 1.05],
    [0.56, 0.32, 0.55],
    [0.56, 0.32, -0.72],
    [0.36, 0.4, -1.3],
    [0.33, 0.56, -1.62],
  ];
  const waist: Spot[] = [
    [0.2, 0.6, 1.5],
    [0.36, 0.8, 0.86],
    [0.6, 0.84, 0.42],
    [0.62, 0.82, -0.56],
    [0.42, 0.82, -1.25],
    [0.33, 0.72, -1.62],
  ];
  // Along the windscreen, the roof and down to the engine.
  const cage: Spot[] = [
    [0.5, 0.82, 0.62],
    [0.47, 1.52, 0.12],
    [0.47, 1.57, -0.5],
    [0.4, 0.82, -1.36],
  ];
  const sides = [lower, waist, cage].flatMap(bothSides).map((points) => pipe(points, 0.024));
  const thin: Spot[][] = [
    // Uprights, door bars and the diagonals of the tail.
    [
      [0.56, 0.32, 0.52],
      [0.6, 0.84, 0.42],
    ],
    [
      [0.56, 0.32, -0.7],
      [0.62, 0.82, -0.56],
    ],
    [
      [0.56, 0.34, 0.5],
      [0.62, 0.6, -0.1],
      [0.62, 0.8, -0.52],
    ],
    [
      [0.33, 0.37, 1.02],
      [0.36, 0.8, 0.86],
    ],
    [
      [0.36, 0.41, -1.28],
      [0.42, 0.82, -1.25],
    ],
    [
      [0.62, 0.82, -0.56],
      [0.37, 0.42, -1.22],
    ],
    [
      [0.47, 1.55, -0.52],
      [0.62, 0.84, -0.56],
    ],
    [
      [0.33, 0.56, -1.62],
      [0.33, 0.72, -1.62],
    ],
    [
      [0.2, 0.44, 1.5],
      [0.2, 0.6, 1.5],
    ],
  ];
  const braces = thin.flatMap(bothSides).map((points) => pipe(points, 0.019));
  const across = (y: number, z: number, x: number, radius = 0.021): BufferGeometry =>
    pipe(
      [
        [x, y, z],
        [-x, y, z],
      ],
      radius,
    );
  return [
    ...sides,
    ...braces,
    across(0.44, 1.5, 0.2),
    across(0.6, 1.5, 0.2),
    across(0.8, 0.86, 0.36),
    across(0.86, 0.6, 0.5),
    across(1.52, 0.12, 0.47),
    across(1.57, -0.5, 0.47, 0.024),
    across(0.84, -0.56, 0.62, 0.024),
    across(0.32, 0.5, 0.56),
    across(0.32, -0.7, 0.56),
    across(0.72, -1.62, 0.33),
    across(0.56, -1.62, 0.33),
    // The X in the roof and behind the heads.
    pipe(
      [
        [0.47, 1.53, 0.1],
        [-0.47, 1.57, -0.5],
      ],
      0.016,
    ),
    pipe(
      [
        [-0.47, 1.53, 0.1],
        [0.47, 1.57, -0.5],
      ],
      0.016,
    ),
    pipe(
      [
        [0.47, 1.52, -0.52],
        [-0.6, 0.86, -0.56],
      ],
      0.019,
    ),
    // The bull bar and the hoop that guards the engine.
    pipe(
      [
        [0.24, 0.42, 1.56],
        [0.28, 0.42, 1.69],
        [0.28, 0.78, 1.65],
        [-0.28, 0.78, 1.65],
        [-0.28, 0.42, 1.69],
        [-0.24, 0.42, 1.56],
      ],
      0.024,
    ),
    pipe(
      [
        [0.28, 0.6, 1.67],
        [-0.28, 0.6, 1.67],
      ],
      0.019,
    ),
    pipe(
      [
        [0.4, 0.82, -1.36],
        [0.42, 0.86, -1.72],
        [-0.42, 0.86, -1.72],
        [-0.4, 0.82, -1.36],
      ],
      0.024,
    ),
    pipe(
      [
        [0.33, 0.56, -1.62],
        [0.4, 0.5, -1.73],
        [-0.4, 0.5, -1.73],
        [-0.33, 0.56, -1.62],
      ],
      0.024,
    ),
  ];
}

/** The painted panels: the nose and the low doors, which come off, and the scuttle and the roof. */
function panels() {
  const nose = plate([
    ...bothSides([
      [0.17, 0.47, 1.52],
      [0.17, 0.6, 1.53],
      [0.31, 0.79, 0.9],
      [0.31, 0.46, 0.94],
    ]).flat(),
  ]);
  const scuttle = plate(
    bothSides([
      [0.31, 0.8, 0.92],
      [0.48, 0.85, 0.56],
      [0.42, 0.95, 0.52],
      [0.24, 0.9, 0.84],
      [0.47, 0.8, 0.54],
    ]).flat(),
  );
  const [left, right] = bothSides([
    [0.585, 0.36, 0.5],
    [0.6, 0.36, -0.66],
    [0.64, 0.7, -0.6],
    [0.63, 0.62, 0.0],
    [0.615, 0.77, 0.44],
    [0.56, 0.36, 0.5],
    [0.575, 0.36, -0.66],
    [0.615, 0.7, -0.6],
    [0.605, 0.62, 0.0],
    [0.59, 0.77, 0.44],
  ]).map(plate) as [BufferGeometry, BufferGeometry];
  const roof = plate(
    bothSides([
      [0.43, 1.555, 0.08],
      [0.43, 1.6, -0.48],
      [0.4, 1.57, 0.1],
      [0.4, 1.615, -0.5],
    ]).flat(),
  );
  return { nose, left, right, fixed: [scuttle, roof] };
}

/** A short mudguard on two stays; it turns with its front wheel. The origin is the hub. */
function mudguard(side: number): BufferGeometry {
  const reach = R + 0.055;
  const pieces = [-1.05, -0.7, -0.35, 0, 0.35, 0.7].map((angle) =>
    new BoxGeometry(0.25, 0.012, reach * 0.37).translate(0, reach, 0).rotateX(angle),
  );
  const stay = (angle: number) =>
    pipe(
      [
        [-side * 0.1, 0.06, 0],
        [-side * 0.16, reach * 0.6 * Math.cos(angle), reach * 0.6 * Math.sin(angle)],
        [-side * 0.1, reach * Math.cos(angle), reach * Math.sin(angle)],
      ],
      0.009,
      0.05,
      5,
    );
  return merged([...pieces, stay(-0.7), stay(0.35)]);
}

const cylinder = (radius: number, length: number, at: Spot, axis: "x" | "y" | "z", sides = 12) => {
  const geometry = new CylinderGeometry(radius, radius, length, sides);
  if (axis === "x") geometry.rotateZ(Math.PI / 2);
  if (axis === "z") geometry.rotateX(Math.PI / 2);
  return geometry.translate(...at);
};

/** Everything that is not painted: floor, engine, exhaust, tank, seats, lamps' bodies and levers. */
function machinery(): Part[] {
  const fins = [-1, 1].flatMap((side) =>
    [0, 1, 2, 3, 4, 5].map((index): Part => [
      cylinder(0.105, 0.012, [side * (0.17 + index * 0.027), 0.66, -1.3], "x", 14),
      index % 2 ? ALLOY : STEEL,
    ]),
  );
  const lamps = [-0.33, -0.11, 0.11, 0.33].map((x): Part => [
    new CylinderGeometry(0.075, 0.05, 0.075, 16).rotateX(Math.PI / 2).translate(x, 1.66, 0.13),
    DARK,
  ]);
  const headlights = [-0.2, 0.2].map((x): Part => [
    new CylinderGeometry(0.085, 0.055, 0.1, 16).rotateX(Math.PI / 2).translate(x, 0.71, 1.55),
    DARK,
  ]);
  return [
    // The floor and the skid plate under the nose.
    [
      plate(
        bothSides([
          [0.54, 0.31, 0.52],
          [0.54, 0.31, -0.72],
          [0.34, 0.39, -1.3],
          [0.3, 0.34, 1.05],
          [0.54, 0.295, 0.52],
          [0.54, 0.295, -0.72],
        ]).flat(),
      ),
      0x596066,
    ],
    [
      plate(
        bothSides([
          [0.29, 0.35, 1.05],
          [0.19, 0.45, 1.6],
          [0.29, 0.335, 1.05],
          [0.19, 0.435, 1.62],
        ]).flat(),
      ),
      ALLOY,
    ],
    // The bulkhead behind the seats and the dashboard.
    [
      plate(
        bothSides([
          [0.55, 0.36, -0.72],
          [0.58, 0.8, -0.62],
          [0.55, 0.36, -0.7],
          [0.58, 0.8, -0.6],
        ]).flat(),
      ),
      0x3a4045,
    ],
    [padded(0.92, 0.17, 0.1, 0.04).translate(0, 0.83, 0.5), DARK],
    [cylinder(0.05, 0.02, [0.29, 0.86, 0.445], "z", 18), 0xd8dcdc],
    [cylinder(0.034, 0.02, [0.18, 0.85, 0.445], "z", 14), 0xd8dcdc],
    // Two bucket seats with their belts.
    ...[-0.29, 0.29].flatMap((x): Part[] => [
      ...seat(x, -0.2, 0.44).map(([geometry, colour]): Part => [
        geometry.translate(0, -0.1, 0),
        colour,
      ]),
      [block([0.045, 0.42, 0.012], [x - 0.08, 0.73, -0.25]), 0xb3261e],
      [block([0.045, 0.42, 0.012], [x + 0.08, 0.73, -0.25]), 0xb3261e],
    ]),
    // The gear lever and the handbrake between them.
    [limb([0, 0.36, 0.14], [0, 0.66, 0.08], 0.011), STEEL],
    [new SphereGeometry(0.03, 10, 8).translate(0, 0.68, 0.076), DARK],
    // The engine: case, two finned cylinders, fan housing, gearbox, air filter.
    [padded(0.34, 0.34, 0.46, 0.05).translate(0, 0.62, -1.3), STEEL],
    ...fins,
    [cylinder(0.15, 0.1, [0, 0.86, -1.45], "z", 20), 0x33383c],
    [cylinder(0.045, 0.13, [0, 0.86, -1.46], "z"), ALLOY],
    [cylinder(0.13, 0.28, [0, 0.5, -0.98], "z", 14), ALLOY],
    [cylinder(0.075, 0.2, [0.17, 0.95, -1.14], "x", 16), 0xc8a24a],
    [cylinder(0.032, 0.18, [0.17, 0.84, -1.18], "y"), DARK],
    // The exhaust: two pipes into one silencer across the tail.
    ...bothSides([
      [0.3, 0.62, -1.3],
      [0.36, 0.45, -1.36],
      [0.3, 0.44, -1.56],
    ]).map((points): Part => [pipe(points, 0.021), 0x8b7f73]),
    [cylinder(0.07, 0.56, [0, 0.45, -1.6], "x", 16), 0xb6babd],
    [
      pipe(
        [
          [-0.24, 0.45, -1.62],
          [-0.3, 0.47, -1.72],
          [-0.3, 0.5, -1.8],
        ],
        0.025,
      ),
      0xb6babd,
    ],
    // The fuel tank behind the seats.
    [cylinder(0.12, 0.62, [0, 0.95, -0.78], "x", 18), 0x8d1b1b],
    [cylinder(0.035, 0.04, [0.18, 1.08, -0.78], "y"), ALLOY],
    // The light bar and the brackets of the headlights.
    [block([0.86, 0.022, 0.022], [0, 1.585, 0.11]), DARK],
    ...lamps,
    ...headlights,
    [cylinder(0.05, 0.05, [0.36, 0.79, -1.73], "z"), DARK],
    [cylinder(0.05, 0.05, [-0.36, 0.79, -1.73], "z"), DARK],
    // The towers that hold the upper ends of the springs.
    ...[1, -1].flatMap((side): Part[] => [
      [limb([side * 0.36, 0.82, 1.14], [side * 0.27, 0.62, 1.22], 0.016), STEEL],
      [limb([side * 0.36, 0.82, 1.14], [side * 0.33, 0.8, 0.9], 0.016), STEEL],
      [limb([side * 0.47, 0.94, -1.12], [side * 0.42, 0.82, -1.3], 0.016), STEEL],
    ]),
  ];
}

/** A mirror on a front pillar. */
const mirror = (side: number): Part[] => [
  [limb([side * 0.49, 1.05, 0.45], [side * 0.62, 1.09, 0.46], 0.008), DARK],
  [padded(0.13, 0.09, 0.03, 0.012).translate(side * 0.67, 1.1, 0.46), DARK],
];

/** A coarse tyre: a round carcass with blocks across the tread and on the shoulders. */
function tyre(width: number): BufferGeometry {
  const half = width / 2;
  const carcass: [number, number][] = [
    [0.19, -half * 0.72],
    [0.25, -half * 0.95],
    [0.31, -half * 0.92],
    [0.342, -half * 0.66],
    [0.35, 0],
    [0.342, half * 0.66],
    [0.31, half * 0.92],
    [0.25, half * 0.95],
    [0.19, half * 0.72],
  ];
  const round = new LatheGeometry(
    carcass.map(([radius, along]) => new Vector2(radius, along)),
    28,
  ).rotateZ(-Math.PI / 2);
  const COUNT = 16;
  const blocks = Array.from({ length: COUNT }, (_, index) => index).flatMap((index) => {
    const turn = (index * 2 * Math.PI) / COUNT;
    const half2 = turn + Math.PI / COUNT;
    const knob = (size: Spot, x: number, radius: number, angle: number, lean = 0) =>
      new BoxGeometry(...size).rotateZ(lean).translate(x, radius, 0).rotateX(angle);
    return [
      knob([half * 0.46, 0.036, 0.062], -half * 0.27, R - 0.02, turn),
      knob([half * 0.46, 0.036, 0.062], half * 0.27, R - 0.02, half2),
      knob([half * 0.42, 0.036, 0.07], half * 0.74, R - 0.035, turn, -0.42),
      knob([half * 0.42, 0.036, 0.07], -half * 0.74, R - 0.035, half2, 0.42),
    ];
  });
  return merged([round, ...blocks]);
}

/** A steel rim with a ring of bolts, seen from outside at +x. */
function rim(width: number): BufferGeometry {
  const out = width / 2;
  const dish: [number, number][] = [
    [0, out * 0.42],
    [0.07, out * 0.42],
    [0.085, out * 0.25],
    [0.15, out * 0.2],
    [0.178, out * 0.62],
    [0.2, out * 0.78],
    [0.2, -out * 0.7],
  ];
  const face = new LatheGeometry(
    dish.map(([radius, along]) => new Vector2(radius, along)),
    20,
  ).rotateZ(-Math.PI / 2);
  const ring = new TorusGeometry(0.197, 0.014, 6, 24)
    .rotateY(Math.PI / 2)
    .translate(out * 0.78, 0, 0);
  const bolts = Array.from({ length: 5 }, (_, index) => {
    const angle = (index * 2 * Math.PI) / 5;
    return cylinder(
      0.013,
      0.03,
      [out * 0.45, 0.045 * Math.cos(angle), 0.045 * Math.sin(angle)],
      "x",
      6,
    );
  });
  const holes = Array.from({ length: 8 }, (_, index) => {
    const angle = (index * 2 * Math.PI) / 8;
    return new BoxGeometry(0.02, 0.04, 0.02).translate(out * 0.24, 0.118, 0).rotateX(angle);
  });
  return merged([face, ring, ...bolts, ...holes]);
}

/** A coil around a damper, 1 m long from its lower end up along +y; it is scaled to its length. */
function coil(): Part[] {
  const TURNS = 7;
  const points = Array.from({ length: TURNS * 10 + 1 }, (_, index) => {
    const angle = (index / 10) * 2 * Math.PI;
    return new Vector3(
      0.047 * Math.cos(angle),
      0.3 + (0.62 * index) / (TURNS * 10),
      0.047 * Math.sin(angle),
    );
  });
  return [
    [new TubeGeometry(new CatmullRomCurve3(points), TURNS * 10, 0.0095, 5), SPRING],
    [new CylinderGeometry(0.017, 0.017, 1, 8).translate(0, 0.5, 0), ALLOY],
    [new CylinderGeometry(0.028, 0.028, 0.34, 10).translate(0, 0.17, 0), DARK],
    [new CylinderGeometry(0.056, 0.056, 0.016, 12).translate(0, 0.3, 0), STEEL],
    [new CylinderGeometry(0.056, 0.056, 0.016, 12).translate(0, 0.92, 0), STEEL],
  ];
}

const UP = new Vector3(0, 1, 0);
const span = new Vector3();

/** An arm from the frame to a wheel and the spring above it, for one corner of the buggy. */
interface Corner {
  readonly wheel: CarWheel;
  readonly arm: Group;
  readonly spring: Group;
  /** Inner end of the arm and upper end of the spring in the frame. */
  readonly pivot: Vector3;
  readonly tower: Vector3;
  readonly armLength: number;
}

/** Follows the wheel of a corner with its arm and presses the spring together or lets it out. */
function poseCorner(corner: Corner, body: Group, root: Group) {
  const { wheel, arm, spring, pivot, tower, armLength } = corner;
  // The hub in the frame of the body, which leans on its springs.
  body.worldToLocal(span.copy(wheel.steering.position).applyMatrix4(root.matrixWorld));
  span.y += PIVOT;
  const hub = span.clone();
  arm.position.copy(pivot);
  arm.quaternion.setFromUnitVectors(
    new Vector3(Math.sign(hub.x), 0, 0),
    span.sub(pivot).setZ(0).normalize(),
  );
  arm.updateMatrix();
  const foot = new Vector3(Math.sign(hub.x) * armLength * 0.72, 0.03, 0).applyMatrix4(arm.matrix);
  spring.position.copy(foot);
  span.subVectors(tower, foot);
  spring.scale.y = span.length();
  spring.quaternion.setFromUnitVectors(UP, span.normalize());
}

export interface BuggyModel extends VehicleModel, Omit<Chassis, "spec" | "root" | "motion"> {
  readonly wear: Wear;
  /** The four coil springs; scale.y is the length in m. */
  readonly springs: readonly Group[];
}

export const createBuggyModel = (): BuggyModel => allSteps(buildBuggy());

/** The steps take a few milliseconds each (buildAhead.ts). */
export function* buildBuggy(): Generator<undefined, BuggyModel> {
  const root = new Group();
  root.name = "buggy";
  const body = new Group();
  body.name = "body";
  body.position.y = PIVOT;
  const shell = new Group();
  shell.position.y = -PIVOT;
  body.add(shell);
  root.add(body);

  const envMap = createReflectionMap();
  const paint = new MeshPhysicalMaterial({
    color: 0xb8142c,
    roughness: 0.42,
    metalness: 0.3,
    clearcoat: 0.7,
    clearcoatRoughness: 0.12,
    side: DoubleSide,
    envMap,
    envMapIntensity: 0.6,
  });
  const rubber = new MeshStandardMaterial({ color: RUBBER, roughness: 0.95 });
  const alloy = new MeshStandardMaterial({
    color: ALLOY,
    roughness: 0.38,
    metalness: 0.85,
    side: DoubleSide,
    envMap,
  });
  const lens = new MeshStandardMaterial({
    color: 0xe9edf0,
    emissive: 0xffe9bd,
    emissiveIntensity: 0.35,
    roughness: 0.12,
  });
  const taillight = new MeshStandardMaterial({
    color: 0xa5101f,
    emissive: 0xff1030,
    emissiveIntensity: 0.3,
    roughness: 0.25,
  });

  function add(
    parent: Group,
    name: string,
    geometry: BufferGeometry,
    material: Material,
    shadow = false,
  ) {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  yield;
  const pipes = framePipes();
  yield;
  // The decals lie on the panels, not on the pipes (REQ-083).
  const { nose, left, right, fixed } = panels();
  const count = fixed.reduce((sum, plate) => sum + plate.getAttribute("position").count, 0);
  const cage = unfold(merged([...fixed, ...pipes]), { count });
  const frame = add(shell, "paint", cage, paint, true);
  /** What a crash can tear off, by the names of the panels of the red car (REQ-036). */
  const hinges: Partial<Record<PanelName, Group>> = {};
  /** The hinge of a part is where it hangs on the frame; the part keeps its place on the vehicle. */
  const hang = (name: PanelName, at: Spot, part: Mesh) => {
    const hinge = new Group();
    hinge.name = name;
    hinge.position.set(...at);
    const skin = new Group();
    skin.position.copy(hinge.position).negate();
    part.castShadow = true;
    hinge.add(skin.add(part));
    shell.add(hinge);
    hinges[name] = hinge;
    return part;
  };
  const panel = (name: PanelName, at: Spot, geometry: BufferGeometry) =>
    hang(name, at, add(new Group(), "panel", unfold(merged([geometry])), paint));
  const loose = [
    panel("bonnet", [0, 0.79, 0.9], nose),
    panel("frontLeft", [0.6, 0.77, 0.44], left),
    panel("frontRight", [-0.6, 0.77, 0.44], right),
    hang("mirrorLeft", [0.49, 1.05, 0.45], colored(mirror(1), "mirror")),
    hang("mirrorRight", [-0.49, 1.05, 0.45], colored(mirror(-1), "mirror")),
  ];
  yield;
  const machineParts = machinery();
  yield;
  const machine = colored(machineParts, "machinery");
  machine.castShadow = true;
  yield;
  const wheel = steeringWheel();
  wheel.position.set(0.29, 0.93, 0.37);
  wheel.rotation.x = 0.4;
  const driver = driverFigure();
  driver.position.set(-0.06, -0.11, -0.07);
  driver.castShadow = true;
  // A helmet for the open cage.
  driver.add(
    add(
      new Group(),
      "helmet",
      merged([
        new SphereGeometry(0.145, 18, 12, 0, 2 * Math.PI, 0, 1.75)
          .scale(0.95, 1.05, 1.06)
          .rotateX(-0.25)
          .translate(0.35, 1.2, -0.245),
        new BoxGeometry(0.17, 0.014, 0.08).rotateX(0.25).translate(0.35, 1.265, -0.09),
      ]),
      alloy,
    ),
  );
  shell.add(machine, wheel, driver);
  yield;
  const lenses = add(
    shell,
    "lenses",
    merged([
      ...[-0.33, -0.11, 0.11, 0.33].map((x) => cylinder(0.066, 0.012, [x, 1.66, 0.17], "z", 16)),
      ...[-0.2, 0.2].map((x) => cylinder(0.076, 0.014, [x, 0.71, 1.603], "z", 18)),
    ]),
    lens,
  );
  const rearLights = add(
    shell,
    "taillight",
    merged([-0.36, 0.36].map((x) => cylinder(0.042, 0.02, [x, 0.79, -1.758], "z", 14))),
    taillight,
  );

  yield;
  const frontTyre = tyre(0.25);
  yield;
  const rearTyre = tyre(0.32);
  yield;
  const rims = [0.25, 0.32].map((width) => {
    const left = rim(width);
    return { left, right: left.clone().rotateY(Math.PI) };
  }) as [Record<"left" | "right", BufferGeometry>, Record<"left" | "right", BufferGeometry>];
  const springParts = coil();
  const corners: Corner[] = [];
  const addWheel = (name: WheelName): CarWheel => {
    const front = name.startsWith("front");
    const side = name.endsWith("Left") ? 1 : -1;
    const steering = new Group();
    steering.name = `wheel-${front ? "front" : "rear"}-${side > 0 ? "left" : "right"}`;
    steering.position.set(side * HALF_TRACK, R, front ? AXLE : -AXLE);
    const rolling = new Group();
    steering.add(rolling);
    root.add(steering);
    add(rolling, "tire", front ? frontTyre : rearTyre, rubber, true);
    add(rolling, "rim", rims[front ? 0 : 1][side > 0 ? "left" : "right"], alloy);
    if (front) {
      const guard = new Group();
      guard.name = side > 0 ? "wingLeft" : "wingRight";
      hinges[guard.name as PanelName] = guard;
      add(guard, "mudguard", mudguard(side), paint);
      steering.add(guard);
    }
    const spec: CarWheel = { name, steering, rolling, front };

    const z = front ? AXLE : -AXLE;
    const pivot = new Vector3(side * (front ? 0.27 : 0.34), front ? 0.42 : 0.44, z);
    const armLength = HALF_TRACK - 0.1 - Math.abs(pivot.x);
    const arm = new Group();
    const reach = side * armLength;
    const out = side * (armLength - 0.02);
    // Two wishbones, the upright with its hub, and the track rod or the drive shaft.
    const bones: Part[] = [
      [limb([0, -0.04, 0.17], [out, -0.07, 0], 0.017), STEEL],
      [limb([0, -0.04, -0.17], [out, -0.07, 0], 0.017), STEEL],
      [limb([0, 0.12, 0.13], [out, 0.09, 0], 0.014), STEEL],
      [limb([0, 0.12, -0.13], [out, 0.09, 0], 0.014), STEEL],
      [block([0.05, 0.22, 0.07], [reach, 0.01, 0]), DARK],
      [cylinder(0.024, armLength, [reach / 2, 0.01, 0], "x", 8), ALLOY],
      [cylinder(0.09, 0.025, [reach + side * 0.03, 0.0, 0], "x", 16), 0x8b8f92],
    ];
    const bone = colored(bones, "arm");
    arm.add(bone);
    const spring = new Group();
    spring.add(colored(springParts, "spring"));
    shell.add(arm, spring);
    corners.push({
      wheel: spec,
      arm,
      spring,
      pivot,
      tower: new Vector3(
        ...(side > 0 ? (p: Spot) => p : mirrored)(front ? [0.36, 0.82, 1.14] : [0.47, 0.94, -1.12]),
      ),
      armLength,
    });
    return spec;
  };
  const wheels: CarWheel[] = [];
  for (const name of WHEEL_NAMES) {
    yield;
    wheels.push(addWheel(name));
  }

  const materials = [paint, rubber, alloy, lens, taillight];
  root.traverse((part) => {
    if (part instanceof Mesh && !materials.includes(part.material as MeshStandardMaterial))
      materials.push(part.material as MeshStandardMaterial);
  });
  const wear: Wear = {
    // What is on the frame moves with a dent there; else it would hang in the air.
    shell: [frame, ...loose, machine, lenses, rearLights],
    ...{ originals: new Map(), looks: looksOf(materials), burn: 0 },
    decals: addDecals(paint, DECAL_PLACES.buggy),
  };
  const chassis: Chassis = {
    spec: buggy,
    pivotHeight: PIVOT,
    steeringWheel: wheel,
    root,
    body,
    wheels,
    taillight,
    motion: newMotion(),
  };
  const model: BuggyModel = {
    ...chassis,
    wear,
    panelsComeOff: false,
    springs: corners.map(({ spring }) => spring),
    ride: (car, groundAt) => rideGround(chassis, car, groundAt),
    place(car, groundAt, dt) {
      updateCarModel(chassis, car, dt);
      groundCarModel(chassis, groundAt, dt);
      root.updateMatrixWorld(true);
      for (const corner of corners) poseCorner(corner, body, root);
    },
    showDamage(damage, dt, separation) {
      const wear = damage.wear ?? CLEAN_WEAR;
      const { motion } = chassis;
      motion.seconds += dt;
      showSoot(model, damage.health);
      const { steering } = wheels.find(({ front }) => front) as CarWheel;
      showPanels(hinges, wear, motion.seconds, motion.speed, steering.rotation.y, separation);
      poseWheels(chassis, wear);
    },
    dent: (car, crash) => void dentCarModel(model, car, crash),
    restore: (share) => restoreCarModel(model, share),
    repair() {
      restoreCarModel(model, 1);
      showPanels(hinges, CLEAN_WEAR, 0, 0, 0);
      poseWheels(chassis, CLEAN_WEAR);
      setCarBurn(model, 0);
    },
    burn: () => setCarBurn(model, 1),
    paint: (hex) => setCarPaint(model, hex),
    seat(visible) {
      driver.visible = visible;
    },
  };
  return model;
}
