// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The school bus (REQ-090), made in code: a low yellow city bus with a dark band of windows, two
 * doors on the right that swing out, 12 seats and a plain orange sign with two children at both
 * ends. It carries no writing, no logo and no operator. It faces +Z with the origin on the ground, and
 * +X is its left side. The game does not offer it yet; its numbers are in busSpec.ts.
 *
 * The body is one skin around a rounded box. A place on it has two numbers: the metres along the
 * outline seen from above, and the metres up the side. So windows, doors, stripes and bumpers are
 * fields on the same skin, and they follow its corners.
 */
import {
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Color,
  Group,
  LatheGeometry,
  MathUtils,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  Triangle,
  Vector2,
  Vector3,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { bus, type BusSpec } from "./busSpec";
import { colored, driverFigure, seat, steeringWheel, type Part } from "./cabin";
import { CLEAN_WEAR, WHEEL_NAMES, type WheelName } from "./damage";
import { addDecals, unfold, type DecalPlaces } from "./decals";
import {
  dentCarModel,
  groundCarModel,
  newMotion,
  poseWheels,
  restoreCarModel,
  setCarBurn,
  setCarPaint,
  updateCarModel,
  type CarWheel,
  type Chassis,
} from "./model";
import { block, merged, pipe, type Spot } from "./parts";
import { createReflectionMap } from "./reflections";
import { allSteps, looksOf, showSoot, type VehicleModel } from "./vehicleModel";

const R = bus.wheelRadius;
const FRONT_AXLE = bus.wheelBase - bus.rearAxleOffset;
const REAR_AXLE = -bus.rearAxleOffset;
/** Height of the point about which the body pitches and rolls. */
const PIVOT = 0.9;

const DARK = 0x22252a;
const BLACK = 0x111111;
const RUBBER = 0x191b1d;
const STEEL = 0x8b9196;
const LINING = 0xcfd3cd;
const FLOOR = 0x5b6066;
const SEAT = 0x2d6fb5;
const POLE = 0xe9b51c;
const SIGN = 0xf28c1a;
const AMBER = 0xf08a18;
const WHITE = 0xe6eaec;

/** Half the width, the front and the rear end, and the radius of the four corners from above. */
const HALF_WIDTH = bus.width / 2;
const END = bus.length / 2 - 0.03;
const CORNER = 0.22;
/** Half of the straight part of a side and of an end. */
const SIDE = END - CORNER;
const FACE = HALF_WIDTH - CORNER;
const ARC = (CORNER * Math.PI) / 2;
const AROUND = 4 * (SIDE + FACE + ARC);

/** The side is upright up to here; then it bends into the roof with this radius. */
const CANT = 2.78;
const ROUND = 0.2;
const TOP = CANT + (ROUND * Math.PI) / 2;
/** From the waist on the sides lean in by this share, and the front leans back this far (m). */
const WAIST = 1.2;
const LEAN = 0.024;
const RAKE = 0.12;
/** The lower edge of the body and the floor. */
const SILL = 0.28;
const FLOOR_Y = 0.35;
/** The floor under the seats above the rear axle and beside the front one. */
const PODIUM = 0.55;
/** Longest edge (m) of the painted skin: a dent has a radius of 1.5 m (dents.ts). */
const GRID = 0.3;
/** The lining stands this far inside the paint. */
const WALL = 0.045;

/** A part of the skin: along the outline, and up the side (m). */
interface Field {
  readonly from: number;
  readonly to: number;
  readonly low: number;
  readonly high: number;
}

/** The place along the outline of a place on the left side, the front, the right side and the rear. */
const onLeft = (z: number) => z + SIDE;
const onFront = (x: number) => 2 * SIDE + ARC + FACE - x;
const onRight = (z: number) => 3 * SIDE + 2 * ARC + 2 * FACE - z;
const onRear = (x: number) => 4 * SIDE + 3 * ARC + 3 * FACE + x;

/** The point of the outline without its corner radius, and the way outwards there. */
function outline(s: number) {
  let rest = MathUtils.euclideanModulo(s, AROUND);
  for (let side = 0; ; side++) {
    const [along, out] = side % 2 ? [FACE, SIDE] : [SIDE, FACE];
    const turn = (side * Math.PI) / 2;
    const way = Math.min(rest, 2 * along) - along;
    const x = Math.cos(turn) * out - Math.sin(turn) * way;
    const z = Math.sin(turn) * out + Math.cos(turn) * way;
    rest -= 2 * along;
    if (rest < ARC) {
      const angle = turn + Math.max(0, rest) / CORNER;
      return { x, z, nx: Math.cos(angle), nz: Math.sin(angle), corner: rest > 0 };
    }
    rest -= ARC;
  }
}

/** A point `out` metres outside the paint. */
function place(s: number, up: number, out: number): Vector3 {
  const { x, z, nx, nz } = outline(s);
  const bend = Math.max(0, up - CANT) / ROUND;
  const reach = CORNER - ROUND + (ROUND + out) * Math.cos(bend);
  const point = new Vector3(
    x + nx * reach,
    Math.min(up, CANT) + (ROUND + out) * Math.sin(bend),
    z + nz * reach,
  );
  const share = Math.max(0, point.y - WAIST) / (CANT - WAIST);
  point.x *= 1 - LEAN * share ** 2;
  point.z -= RAKE * share * MathUtils.clamp((point.z - SIDE) / CORNER, 0, 1);
  return point;
}

/** Where the straight sides and the corners meet; the second round serves fields over the start. */
const SEAMS = [0, AROUND].flatMap((round) =>
  [onLeft(-SIDE), onLeft(SIDE), onFront(FACE), onFront(-FACE)]
    .concat([onRight(SIDE), onRight(-SIDE), onRear(-FACE), onRear(FACE)])
    .map((s) => s + round),
);

const ARCH = 0.58;
/** The four wheel arches: their middle and their edges along the outline. */
const ARCHES = [onLeft, onRight].flatMap((side) =>
  [FRONT_AXLE, REAR_AXLE].map((z) => ({
    middle: side(z),
    from: side(z) - ARCH,
    to: side(z) + ARCH,
  })),
);

const within = (value: number, from: number, to: number) => value > from && value < to;

/** The marks in order, and more lines between them where they are farther apart than the step. */
function lines(marks: readonly number[], step: (middle: number) => number): number[] {
  const sorted = marks.toSorted((a, b) => a - b);
  return sorted.flatMap((from, index) => {
    const to = sorted[index + 1];
    if (to === undefined) return [from];
    const count = Math.ceil((to - from) / step((from + to) / 2) - 1e-6);
    return Array.from({ length: count }, (_, i) => from + ((to - from) * i) / count);
  });
}

const pairs = (values: readonly number[]) =>
  values.slice(1).map((to, index) => [values[index] as number, to] as const);

/** Separate triangles from corners in a row; a triangle without an area is left out. */
function triangles(corners: readonly (readonly [Vector3, Vector3, Vector3])[]): BufferGeometry {
  const points = corners
    .filter((triangle) => new Triangle(...triangle).getArea() > 1e-7)
    .flatMap((triangle) => triangle.flatMap((point) => point.toArray()));
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  return toCreasedNormals(geometry, 0.6);
}

interface SkinOptions {
  /** Metres outside the paint. */
  readonly out?: number;
  readonly holes?: readonly Field[];
  readonly step?: number;
  /** Looks into the bus. */
  readonly inwards?: boolean;
}

/** The skin of a field without its holes and the wheel arches. */
function skin(
  { from, to, low, high }: Field,
  { out = 0, holes = [], step = GRID, inwards = false }: SkinOptions = {},
): BufferGeometry {
  const archAt = (s: number) => ARCHES.find((arch) => within(s, arch.from, arch.to));
  const edges = [...SEAMS, ...[...ARCHES, ...holes].flatMap((field) => [field.from, field.to])];
  const across = lines([from, to, ...edges.filter((s) => within(s, from, to))], (s) => {
    if (outline(s).corner) return ARC / 5;
    return archAt(s) ? 0.12 : step;
  });
  const rows = lines(
    [low, high, ...[CANT, ...holes.flatMap((hole) => [hole.low, hole.high])]].filter(
      (up) => up >= low && up <= high,
    ),
    (up) => (up > CANT ? ROUND * 0.4 : step),
  );
  return triangles(
    pairs(across).flatMap(([s0, s1]) => {
      const arch = archAt((s0 + s1) / 2);
      const bottom = (s: number) =>
        arch ? R + Math.sqrt(Math.max(0, ARCH ** 2 - (s - arch.middle) ** 2)) : 0;
      const at = (s: number, up: number) => place(s, Math.max(up, bottom(s)), out);
      return pairs(rows)
        .filter(([up0, up1]) => {
          const [s, up] = [(s0 + s1) / 2, (up0 + up1) / 2];
          return !holes.some(
            (hole) => within(s, hole.from, hole.to) && within(up, hole.low, hole.high),
          );
        })
        .flatMap(([up0, up1]) => {
          const [a, b, c, d] = [at(s0, up0), at(s0, up1), at(s1, up1), at(s1, up0)];
          const faces = inwards
            ? ([
                [a, c, b],
                [a, d, c],
              ] as const)
            : ([
                [a, b, c],
                [a, c, d],
              ] as const);
          return faces.map((face) => [...face] as [Vector3, Vector3, Vector3]);
        });
    }),
  );
}

/** The narrow faces around a field, from one depth to another: the edge of a hole or of a bumper. */
function rim({ from, to, low, high }: Field, inner: number, outer: number): BufferGeometry {
  const step = (s: number) => (outline(s).corner ? ARC / 5 : 0.6);
  const across = pairs(lines([from, to, ...SEAMS.filter((s) => within(s, from, to))], step));
  const rows = pairs(lines([low, high], () => 0.6));
  const runs = [low, high]
    .flatMap((up) => across.map(([s0, s1]) => [s0, up, s1, up] as const))
    .concat([from, to].flatMap((s) => rows.map(([up0, up1]) => [s, up0, s, up1] as const)));
  return triangles(
    runs.flatMap(([s0, up0, s1, up1]) => {
      const [a, b] = [place(s0, up0, inner), place(s0, up0, outer)];
      const [c, d] = [place(s1, up1, outer), place(s1, up1, inner)];
      return [
        [a, b, c],
        [a, c, d],
      ] as const;
    }),
  );
}

const LEFT_WINDOWS = [
  [3.4, 4.6],
  [1.55, 3.2],
  [-0.3, 1.35],
  [-2.15, -0.5],
  [-4.4, -2.35],
] as const;
const RIGHT_WINDOWS = [
  [2.2, 3.7],
  [0.5, 2],
  [-2.7, -1.1],
  [-4.4, -2.9],
] as const;
const GLASS = { low: 1.35, high: 2.35 };
const leftField = (rear: number, front: number, low: number, high: number): Field => ({
  ...{ from: onLeft(rear), to: onLeft(front) },
  ...{ low, high },
});
const rightField = (rear: number, front: number, low: number, high: number): Field => ({
  ...{ from: onRight(front), to: onRight(rear) },
  ...{ low, high },
});

/** The windscreen reaches round into both corners. */
const WINDSCREEN: Field = {
  ...{ from: onFront(FACE) - 0.15, to: onFront(-FACE) + 0.15 },
  ...{ low: 1.22, high: 2.3 },
};
const REAR_WINDOW: Field = { from: onRear(-0.85), to: onRear(0.85), low: 1.45, high: 2.25 };
const WINDOWS: readonly Field[] = [
  WINDSCREEN,
  REAR_WINDOW,
  ...LEFT_WINDOWS.map(([rear, front]) => leftField(rear, front, GLASS.low, GLASS.high)),
  ...RIGHT_WINDOWS.map(([rear, front]) => rightField(rear, front, GLASS.low, GLASS.high)),
];
/**
 * The two doors on the right: the middle of the front one is where the driver gets out
 * (busSpec.ts). It ends where the corner begins.
 */
const FRONT_DOOR = { rear: 2 * bus.exit.along - SIDE, front: SIDE };
const MIDDLE_DOOR = { rear: -0.9, front: 0.3 };
const DOORS = [FRONT_DOOR, MIDDLE_DOOR].map(({ rear, front }) =>
  rightField(rear, front, FLOOR_Y, GLASS.high),
);
const HOLES = [...WINDOWS, ...DOORS];
const ALL_ROUND = { from: 0, to: AROUND };

/** The painted body: the skin with its holes, and the flat middle of the roof. */
function shell(): BufferGeometry {
  const edge = lines(SEAMS.slice(0, 8).concat(AROUND), (s) => (outline(s).corner ? ARC / 5 : 1));
  const middle = new Vector3(0, CANT + ROUND, 0);
  const roof = pairs(edge).map(
    ([s0, s1]) => [middle, place(s1, TOP, 0), place(s0, TOP, 0)] as const,
  );
  return merged([skin({ ...ALL_ROUND, low: SILL, high: TOP }, { holes: HOLES }), triangles(roof)]);
}

const cylinder = (radius: number, length: number, at: Spot, axis: "x" | "y" | "z", sides = 10) => {
  const geometry = new CylinderGeometry(radius, radius, length, sides);
  if (axis === "x") geometry.rotateZ(Math.PI / 2);
  if (axis === "z") geometry.rotateX(Math.PI / 2);
  return geometry.translate(...at);
};
const soft = (size: Spot, at: Spot, radius = 0.03) =>
  new RoundedBoxGeometry(...size, 1, radius).translate(...at);

/** Everything dark or shiny on the outside. */
function outside(): Part[] {
  const over = (field: Field, options: SkinOptions = {}) =>
    skin(field, { out: 0.01, holes: HOLES, ...options });
  const bumper = (from: number, to: number): Part[] => {
    const field = { from, to, low: SILL, high: 0.6 };
    return [
      [skin(field, { out: 0.03 }), DARK],
      [rim(field, 0, 0.03), DARK],
    ];
  };
  const plate = (z: number): Part => [block([0.5, 0.11, 0.012], [0, 0.45, z]), WHITE];
  const both = [1, -1];
  return [
    // The dark band between the windows, and the board above the windscreen.
    [over(leftField(-4.5, 4.7, 1.3, 2.4)), DARK],
    [over(rightField(-4.5, 3.8, 1.3, 2.4)), DARK],
    [over({ ...WINDSCREEN, low: 2.3, high: 2.76 }), DARK],
    // The stripe at the waist runs round the bus; the doors have none.
    [over({ ...ALL_ROUND, low: 1.09, high: 1.21 }), DARK],
    ...bumper(onLeft(4.2), onRight(SIDE)),
    ...bumper(onRight(-4.2), AROUND + onLeft(-4.2)),
    ...HOLES.map((hole): Part => [rim(hole, -WALL, 0.012), RUBBER]),
    // The lips of the wheel arches.
    ...both.flatMap((side) =>
      [FRONT_AXLE, REAR_AXLE].map((z): Part => [
        new TorusGeometry(ARCH, 0.02, 5, 18, Math.PI)
          .rotateY(Math.PI / 2)
          .translate(side * HALF_WIDTH, R, z),
        DARK,
      ]),
    ),
    // The air intake in front and the one of the engine.
    ...[0.78, 0.86, 0.94].map((y): Part => [block([1, 0.035, 0.02], [0, y, END + 0.004]), DARK]),
    ...[0.72, 0.8, 0.88, 0.96, 1.04].map((y): Part => [
      block([1.3, 0.035, 0.02], [0, y, -END - 0.004]),
      DARK,
    ]),
    plate(END + 0.036),
    plate(-END - 0.036),
    ...both.flatMap((side): Part[] => [
      [cylinder(0.135, 0.03, [side * 0.83, 0.82, END], "z", 20), DARK],
      [block([0.1, 0.1, 0.03], [side * 0.62, 0.82, END]), AMBER],
      [block([0.15, 0.11, 0.03], [side * 0.9, 0.99, -END]), AMBER],
      [block([0.15, 0.09, 0.03], [side * 0.9, 0.69, -END]), WHITE],
      // The marker lamps along the side.
      ...[1.2, -1.6].map((z): Part => [
        block([0.012, 0.045, 0.1], [side * (HALF_WIDTH + 0.004), 0.4, z]),
        AMBER,
      ]),
      ...mirrorArm(side),
      [
        pipe(
          [0.1, 0.42].map((share): Spot => {
            const x = side * (0.72 - share);
            return place(onFront(x), 1.26 + share * 1.7, 0.02).toArray() as unknown as Spot;
          }),
          0.009,
          0.05,
          4,
        ),
        BLACK,
      ],
    ]),
    // Two hatches in the roof, and what hangs below the floor.
    ...[2.4, -2.2].map((z): Part => [block([0.8, 0.04, 0.8], [0, 2.98, z]), 0xb9bdb8]),
    [block([1.1, 0.12, 9.2], [0, 0.29, 0]), BLACK],
    [cylinder(0.07, 1.9, [0, R, FRONT_AXLE], "x"), BLACK],
    [cylinder(0.09, 1.9, [0, R, REAR_AXLE], "x"), BLACK],
  ];
}

/** A big mirror that hangs in front of the corner. It stays inside the width of the mirrors of a car. */
function mirrorArm(side: number): Part[] {
  return [
    [
      pipe(
        [
          [side * 1.06, 2.62, 4.84],
          [side * 1.27, 2.62, 5.02],
          [side * 1.27, 2.1, 5.02],
        ],
        0.016,
        0.08,
        5,
      ),
      DARK,
    ],
    [soft([0.2, 0.38, 0.09], [side * 1.27, 1.93, 5.02]), DARK],
    [block([0.165, 0.33, 0.006], [side * 1.27, 1.93, 4.973]), 0xaebcc6],
  ];
}

/** The sign of a school bus: orange with a black border and two children, without a word. */
function schoolSign(): Part[] {
  const stick = (from: readonly [number, number], to: readonly [number, number], width: number) => {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    return block([width, Math.hypot(dx, dy), 0.006], [0, 0, 0])
      .rotateZ(-Math.atan2(dx, dy))
      .translate((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 0.016);
  };
  const child = (x: number, size: number): Part[] => {
    const at = (dx: number, dy: number) => [x + dx * size, -0.135 + dy * size] as const;
    const [headX, headY] = at(0, 0.235);
    return [
      [new CircleGeometry(0.036 * size, 14).translate(headX, headY, 0.019), BLACK],
      ...(
        [
          [at(0, 0.09), at(0, 0.195), 0.07],
          [at(0.018, 0), at(0.012, 0.1), 0.024],
          [at(-0.05, 0.012), at(-0.012, 0.1), 0.024],
          [at(0.02, 0.18), at(0.09, 0.125), 0.02],
          [at(-0.02, 0.18), at(-0.09, 0.125), 0.02],
        ] as const
      ).map(([from, to, width]): Part => [stick(from, to, width * size), BLACK]),
    ];
  };
  return [
    [block([0.5, 0.35, 0.02], [0, 0, 0]), BLACK],
    [block([0.47, 0.32, 0.006], [0, 0, 0.01]), SIGN],
    ...child(-0.085, 1.08),
    ...child(0.095, 0.86),
  ];
}

function signs(): Part[] {
  const front = place(onFront(0), 2.53, 0.022);
  const rear = place(onRear(0), 2.52, 0.012);
  return [
    ...schoolSign().map(([part, colour]): Part => [
      part.rotateX(-Math.atan(RAKE / (CANT - WAIST))).translate(...front.toArray()),
      colour,
    ]),
    ...schoolSign().map(([part, colour]): Part => [
      part.rotateY(Math.PI).translate(...rear.toArray()),
      colour,
    ]),
  ];
}

const ROWS = [1.6, -1.6, -3.4];
const PLACES = [0.9, 0.45, -0.45, -0.9];
const CUSHION = 0.95;
/** The 12 seats: the middle of each cushion on its upper side. */
export const BUS_SEATS: readonly Spot[] = ROWS.flatMap((z) =>
  PLACES.map((x): Spot => [x, CUSHION, z]),
);
/** The driver of the cabin of the car (cabin.ts) sits this far to the left, up and ahead. */
const DRIVER: Spot = [0.3, 0.5, 3.92];

/** The lining, the floor, the seats, the poles and the place of the driver. */
function inside(): Part[] {
  const both = [1, -1];
  const housing = (side: number, z: number, inner: number): Part[] => {
    // Out to the paint, so that nobody looks between it and the lining.
    const width = HALF_WIDTH - 0.004 - inner;
    const x = side * (inner + width / 2);
    return [
      [
        new CylinderGeometry(ARCH, ARCH, width, 16, 1, true, 0, Math.PI)
          .rotateZ(Math.PI / 2)
          .translate(x, R, z),
        BLACK,
      ],
      [
        new CircleGeometry(ARCH, 16, 0, Math.PI).rotateY(Math.PI / 2).translate(side * inner, R, z),
        BLACK,
      ],
      [block([0.01, R - SILL, 2 * ARCH], [side * inner, (R + SILL) / 2, z]), BLACK],
      ...[1, -1].map((end): Part => [
        block([width, R - SILL, 0.01], [x, (R + SILL) / 2, z + end * (ARCH + 0.004)]),
        BLACK,
      ]),
    ];
  };
  /** A slab from the floor plate or a podium: between two z, from the middle out to `half`. */
  const slab = (rear: number, front: number, half: number, top: number, low = top - 0.03): Part => [
    block([2 * half, top - low, front - rear], [0, (top + low) / 2, (front + rear) / 2]),
    FLOOR,
  ];
  const wide = HALF_WIDTH - WALL;
  const pole = (x: number, z: number, low = FLOOR_Y): Part => [
    cylinder(0.017, CANT + 0.12 - low, [x, (CANT + 0.12 + low) / 2, z], "y", 7),
    POLE,
  ];
  return [
    [
      skin(
        { ...ALL_ROUND, low: FLOOR_Y, high: TOP },
        { out: -WALL, holes: HOLES, step: 0.6, inwards: true },
      ),
      LINING,
    ],
    [block([2.1, 0.02, 9.5], [0, CANT + ROUND - WALL - 0.01, 0]), LINING],
    ...[0.5, -0.5].map((x): Part => [block([0.12, 0.012, 8.4], [x, 2.915, -0.2]), WHITE]),
    slab(FRONT_AXLE + ARCH, SIDE, wide, FLOOR_Y),
    // At both ends the floor stays inside the round corners.
    slab(SIDE, END - WALL, FACE, FLOOR_Y),
    slab(FRONT_AXLE - ARCH, FRONT_AXLE + ARCH, 0.7, FLOOR_Y),
    slab(REAR_AXLE + ARCH, FRONT_AXLE - ARCH, wide, FLOOR_Y),
    slab(REAR_AXLE - ARCH, REAR_AXLE + ARCH, 0.5, FLOOR_Y),
    slab(REAR_AXLE + ARCH, -1.15, wide, PODIUM, FLOOR_Y),
    slab(REAR_AXLE - ARCH, REAR_AXLE + ARCH, 0.5, PODIUM, FLOOR_Y),
    slab(-SIDE, REAR_AXLE - ARCH, wide, PODIUM, FLOOR_Y),
    // The engine is below a shelf behind the last row.
    [block([2 * FACE, 0.75, 0.95], [0, PODIUM + 0.375, -4.45]), 0xa9aea9],
    ...both.flatMap((side) => [
      ...housing(side, FRONT_AXLE, 0.7),
      ...housing(side, REAR_AXLE, 0.5),
      [block([0.95, PODIUM - FLOOR_Y, 0.95], [side * 0.7, 0.45, 1.62]), FLOOR] satisfies Part,
    ]),
    ...BUS_SEATS.flatMap(([x, y, z]): Part[] => [
      [soft([0.42, 0.1, 0.44], [x, y - 0.05, z]), SEAT],
      [
        new RoundedBoxGeometry(0.42, 0.66, 0.08, 1, 0.03)
          .rotateX(-0.14)
          .translate(x, y + 0.3, z - 0.25),
        SEAT,
      ],
      [block([0.07, y - 0.1 - PODIUM, 0.24], [x, (y - 0.1 + PODIUM) / 2, z - 0.04]), DARK],
    ]),
    ...ROWS.flatMap((z) => [pole(0.24, z - 0.22), pole(-0.24, z - 0.22)]),
    ...[FRONT_DOOR.rear - 0.06, MIDDLE_DOOR.front + 0.06, MIDDLE_DOOR.rear - 0.06].map((z) =>
      pole(-1.05, z),
    ),
    // The driver: a raised seat, the wall behind it and the dashboard.
    ...seat(0.35, -0.22, 0.44).map(([part, colour]): Part => [part.translate(...DRIVER), colour]),
    [block([0.4, 0.62, 0.4], [0.65, 0.66, 3.7]), DARK],
    [block([0.95, 1.1, 0.03], [0.72, 0.9, 3.34]), 0xa9aea9],
    [soft([1.25, 0.2, 0.3], [0.56, 1.13, 4.68], 0.06), DARK],
    [soft([0.5, 0.12, 0.12], [0.65, 1.24, 4.62], 0.04), DARK],
    [block([0.4, 0.07, 0.01], [0.65, 1.245, 4.555]), 0x334a60],
    [cylinder(0.03, 0.5, [0.65, 1.08, 4.4], "y", 8), DARK],
  ];
}

/** A wide tyre on a steel wheel with its nuts, the outside at +x. The rear wheels are double. */
function wheel(double: boolean): Part[] {
  const turned = (points: readonly (readonly [radius: number, along: number])[], x = 0) =>
    new LatheGeometry(
      points.map(([radius, along]) => new Vector2(radius, along)),
      28,
    )
      .rotateZ(-Math.PI / 2)
      .translate(x, 0, 0);
  const tyre = (x: number): Part => [
    turned(
      [
        [0.27, -0.13],
        [0.34, -0.14],
        [0.45, -0.13],
        [R, -0.1],
        [R, 0.1],
        [0.45, 0.13],
        [0.34, 0.14],
        [0.27, 0.13],
      ],
      x,
    ),
    RUBBER,
  ];
  // The front hub stands out of its wheel; the rear one lies deep in it.
  const [face, hub] = double ? [-0.02, 0.07] : [0.1, 0.15];
  const nuts = Array.from({ length: 8 }, (_, index): Part => {
    const angle = (index * Math.PI) / 4;
    const at: Spot = [face + 0.012, 0.17 * Math.cos(angle), 0.17 * Math.sin(angle)];
    return [cylinder(0.018, 0.03, at, "x", 6), 0x5f666b];
  });
  return [
    tyre(0),
    ...(double ? [tyre(-0.31)] : []),
    [
      turned([
        [0, face],
        [0.2, face],
        [0.255, 0.1],
        [0.275, 0.13],
        [0.275, -0.13],
      ]),
      STEEL,
    ],
    [cylinder(0.1, hub - face, [(hub + face) / 2, 0, 0], "x", 16), 0x6d747a],
    ...nuts,
  ];
}

/** The colours of one passenger. */
export interface RiderColours {
  readonly skin: number;
  readonly hair: number;
  readonly top: number;
  readonly legs: number;
}

/** A sitting person, facing ahead, with the middle of the cushion below at the origin. */
function person(): (readonly [BufferGeometry, keyof RiderColours])[] {
  const bone = (from: Spot, to: Spot, radius: number) => pipe([from, to], radius, 0.05, 5);
  return [
    [new SphereGeometry(0.1, 8, 6).scale(0.86, 1.15, 0.95).translate(0, 0.68, -0.06), "skin"],
    [
      new SphereGeometry(0.108, 8, 4, 0, 2 * Math.PI, 0, 1.6)
        .scale(0.9, 1.1, 1)
        .rotateX(-0.45)
        .translate(0, 0.7, -0.075),
      "hair",
    ],
    [bone([0, 0.5, -0.07], [0, 0.6, -0.07], 0.045), "skin"],
    [new CylinderGeometry(0.175, 0.15, 0.5, 8).scale(1, 1, 0.62).translate(0, 0.28, -0.09), "top"],
    ...[1, -1].flatMap((side) => [
      [bone([side * 0.21, 0.48, -0.08], [side * 0.22, 0.24, 0.02], 0.045), "top"] as const,
      [bone([side * 0.22, 0.24, 0.02], [side * 0.1, 0.16, 0.24], 0.036), "top"] as const,
      [bone([side * 0.09, 0.07, -0.1], [side * 0.1, 0.07, 0.34], 0.07), "legs"] as const,
      [bone([side * 0.1, 0.09, 0.33], [side * 0.1, -0.36, 0.38], 0.05), "legs"] as const,
    ]),
  ];
}

/** Room for a passenger on each seat, written again only when somebody gets on or off. */
function createRiders() {
  const parts = person().map(([part, colour]) => ({ geometry: merged([part]), colour }));
  const one = merged(parts.map(({ geometry }) => geometry));
  const count = one.getAttribute("position").count;
  const places = one.getAttribute("position");
  const normals = one.getAttribute("normal");
  const geometry = new BufferGeometry();
  for (const name of ["position", "normal", "color"])
    geometry.setAttribute(
      name,
      new Float32BufferAttribute(new Float32Array(count * BUS_SEATS.length * 3), 3),
    );
  const [position, normal, colours] = [
    geometry.getAttribute("position"),
    geometry.getAttribute("normal"),
    geometry.getAttribute("color"),
  ];
  const mesh = new Mesh(
    geometry,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
  );
  mesh.name = "riders";
  mesh.receiveShadow = true;
  mesh.visible = false;
  const colour = new Color();
  function show(people: readonly (RiderColours | undefined)[]): void {
    let next = 0;
    BUS_SEATS.forEach(([x, y, z], index) => {
      const rider = people[index];
      if (!rider) return;
      let vertex = 0;
      for (const part of parts) {
        colour.setHex(rider[part.colour]);
        const end = vertex + part.geometry.getAttribute("position").count;
        for (; vertex < end; vertex++, next++) {
          position.setXYZ(
            next,
            places.getX(vertex) + x,
            places.getY(vertex) + y,
            places.getZ(vertex) + z,
          );
          normal.setXYZ(next, normals.getX(vertex), normals.getY(vertex), normals.getZ(vertex));
          colours.setXYZ(next, colour.r, colour.g, colour.b);
        }
      }
    });
    geometry.setDrawRange(0, next);
    for (const attribute of [position, normal, colours]) attribute.needsUpdate = true;
    geometry.computeBoundingSphere();
    // An empty mesh would still cost a draw call.
    mesh.visible = next > 0;
  }
  return { mesh, show };
}

/** Where the decals lie (REQ-083): on the sides below the windows, on the roof and at the ends. */
export const BUS_DECALS: DecalPlaces = {
  stripe: [0.42, 0.2],
  hearts: [
    ["left", 1.5, 0.74, 0.5, 0.12],
    ["left", 0.7, 0.68, 0.3, -0.2],
    ["left", -0.2, 0.75, 0.52, -0.08],
    ["left", -1.2, 0.72, 0.4, 0.15],
    ["left", 3.8, 0.8, 0.36, -0.1],
    ["left", -3.7, 0.8, 0.42, 0.1],
    ["right", 1.5, 0.74, 0.5, -0.12],
    ["right", 0.75, 0.7, 0.32, 0.2],
    ["right", -1.4, 0.72, 0.42, 0.1],
    ["right", -3.7, 0.8, 0.42, -0.1],
    ["top", 0, 0.4, 1.3],
    ["top", 0.6, -3.6, 0.6, 0.25],
    ["top", -0.55, 3.7, 0.6, -0.2],
  ],
  number: [
    ["left", 0.6, 0.76, 0.28],
    ["right", 1.2, 0.76, 0.28],
    ["top", 0, 0.2, 0.8],
  ],
};

/** The angle of an open leaf. */
const SWING = MathUtils.degToRad(85);

export interface BusModel
  extends Omit<VehicleModel, "spec">, Omit<Chassis, "spec" | "root" | "motion"> {
  readonly spec: BusSpec;
  /** Opens both doors: 0 is shut and 1 is open. They start and end gently. */
  doors(open: number): void;
  /** Who sits on which place of BUS_SEATS. */
  riders(people: readonly (RiderColours | undefined)[]): void;
}

export const createBusModel = (): BusModel => allSteps(buildBus());

/** The steps take a few milliseconds each (buildAhead.ts). */
export function* buildBus(): Generator<undefined, BusModel> {
  const root = new Group();
  root.name = "bus";
  const body = new Group();
  body.name = "body";
  body.position.y = PIVOT;
  const frame = new Group();
  frame.position.y = -PIVOT;
  body.add(frame);
  root.add(body);

  const envMap = createReflectionMap();
  const paint = new MeshPhysicalMaterial({
    color: 0xf2c014,
    roughness: 0.42,
    metalness: 0.15,
    clearcoat: 0.7,
    clearcoatRoughness: 0.12,
    side: DoubleSide,
    envMap,
    envMapIntensity: 0.6,
  });
  const decals = addDecals(paint, BUS_DECALS);
  const glass = new MeshPhysicalMaterial({
    color: 0x24303a,
    roughness: 0.08,
    metalness: 0.2,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    envMap,
    envMapIntensity: 1.2,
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

  const add = (parent: Group, name: string, geometry: BufferGeometry, material: Material) => {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = material !== glass && material !== lens && material !== taillight;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  yield;
  const painted = shell();
  yield;
  const dentable = [add(frame, "paint", unfold(painted), paint)];
  yield;
  const trim = outside();
  yield;
  const cabin = inside();
  yield;
  const own = colored([...trim, ...signs(), ...cabin], "trim");
  own.castShadow = true;
  frame.add(own);
  yield;
  const panes = WINDOWS.map((window) => skin(window, { out: -0.012 }));
  dentable.push(own, add(frame, "glass", merged(panes), glass));
  yield;
  dentable.push(
    add(
      frame,
      "lenses",
      merged(
        [1, -1].map((side) => cylinder(0.11, 0.02, [side * 0.83, 0.82, END + 0.014], "z", 20)),
      ),
      lens,
    ),
    add(
      frame,
      "taillight",
      merged([1, -1].map((side) => block([0.15, 0.17, 0.03], [side * 0.9, 0.835, -END]))),
      taillight,
    ),
  );

  // Two leaves for each door. Their corners keep the places of the shut door in the body, so a dent
  // finds them, too.
  const leaves = DOORS.flatMap((door) => {
    const middle = (door.from + door.to) / 2;
    return [
      { hinge: door.from, field: { ...door, to: middle - 0.004 }, turn: SWING },
      { hinge: door.to, field: { ...door, from: middle + 0.004 }, turn: -SWING },
    ].map(({ hinge, field, turn }) => {
      const { x, z } = place(hinge, FLOOR_Y, 0);
      const group = new Group();
      group.name = "door";
      group.position.set(x, 0, z);
      frame.add(group);
      const pane = {
        ...{ from: field.from + 0.055, to: field.to - 0.055 },
        ...{ low: field.low + 0.14, high: field.high - 0.09 },
      };
      const parts = [
        add(group, "leaf", unfold(skin(field, { holes: [pane] })), paint),
        add(group, "door glass", skin(pane, { out: -0.006 }), glass),
      ];
      for (const part of parts) part.position.set(-x, 0, -z);
      dentable.push(...parts);
      return { group, turn };
    });
  });
  yield;
  const steering = steeringWheel();
  steering.scale.setScalar(1.4);
  steering.position.set(0.645, 1.326, 4.272);
  steering.rotation.x = 0.6;
  const driver = driverFigure();
  driver.position.set(...DRIVER);
  driver.castShadow = true;
  const riders = createRiders();
  frame.add(steering, driver, riders.mesh);
  yield;

  const wheels = WHEEL_NAMES.map((name: WheelName): CarWheel => {
    const front = name.startsWith("front");
    const side = name.endsWith("Left") ? 1 : -1;
    const steeringGroup = new Group();
    steeringGroup.name = `wheel-${front ? "front" : "rear"}-${side > 0 ? "left" : "right"}`;
    steeringGroup.position.set((side * bus.track) / 2, R, front ? FRONT_AXLE : REAR_AXLE);
    const rolling = new Group();
    steeringGroup.add(rolling);
    root.add(steeringGroup);
    const { geometry } = colored(wheel(!front), "");
    if (side < 0) geometry.rotateY(Math.PI);
    add(rolling, "wheel", geometry, own.material);
    return { name, steering: steeringGroup, rolling, front };
  });

  const materials = new Set<MeshStandardMaterial>([paint]);
  root.traverse((part) => {
    if (part instanceof Mesh) materials.add(part.material as MeshStandardMaterial);
  });
  const chassis = {
    pivotHeight: PIVOT,
    steeringWheel: steering,
    root,
    body,
    wheels,
    taillight,
    motion: newMotion(),
  };
  // Only the id is no VehicleId yet, and the functions below do not read it.
  const moving: Chassis = { ...chassis, spec: bus as Chassis["spec"] };
  const model: BusModel = {
    ...chassis,
    spec: bus,
    wear: {
      shell: dentable,
      originals: new Map(),
      looks: looksOf([...materials]),
      burn: 0,
      decals,
    },
    panelsComeOff: false,
    place(car, groundAt, dt) {
      updateCarModel(moving, car, dt);
      groundCarModel(moving, groundAt, dt);
    },
    showDamage(damage) {
      showSoot(model, damage.health);
      poseWheels(moving, damage.wear ?? CLEAN_WEAR);
    },
    dent: (car, crash) => void dentCarModel(model, car, crash),
    restore: (share) => restoreCarModel(model, share),
    repair() {
      restoreCarModel(model, 1);
      poseWheels(moving, CLEAN_WEAR);
      setCarBurn(model, 0);
    },
    burn: () => setCarBurn(model, 1),
    paint: (hex) => setCarPaint(model, hex),
    seat(visible) {
      driver.visible = visible;
    },
    doors(open) {
      const share = MathUtils.smoothstep(open, 0, 1);
      for (const { group, turn } of leaves) group.rotation.y = turn * share;
    },
    riders: riders.show,
  };
  return model;
}
