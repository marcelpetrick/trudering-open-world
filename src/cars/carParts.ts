// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What is on and in the body of a car (REQ-077): wheels, lamps, grille, mirrors, handles, plates, the
 * seats and the driver. Each part has the same triangles in every type; a part that a type does not
 * have shrinks to a point.
 */
import type { CarDesign } from "./carDesigns";
import { FINISH, PIECE, pack, type Finish, type Look, type Mold } from "./carMold";
import type { CarShape } from "./carShapes";
import type { Glasshouse } from "./carShell";
import type { Skin, Vec3 } from "./carSkin";

export interface PartDetail {
  /** Corners of a wheel. */
  readonly wheel: number;
  /** Spokes, seats, driver, mirrors with glass, handles, wipers: what only shows close by. */
  readonly near: boolean;
  /** How far (m) lamps, grille and plates stand off the skin, and their cells. */
  readonly lift: number;
  readonly cells: readonly [along: number, up: number];
}

/** Half the width (m) of a tyre, and how far its face is inside the flank. */
const TYRE = 0.1;
const SUNK = 0.042;
/** The most a mirror stands out, as a share of half the width: the outline stays within 5 %. */
const MIRROR_REACH = 1.045;

const range = (count: number) => Array.from({ length: count + 1 }, (_, i) => i / count);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Distance of the middle of a wheel from the middle of the car. */
export const hubOf = ({ width }: CarShape): number => width / 2 - SUNK - TYRE;

/** A box from its lowest to its highest corner. */
function box(mold: Mold, [x0, y0, z0]: Vec3, [x1, y1, z1]: Vec3, look: Look): void {
  const face = (a: Vec3, b: Vec3, c: Vec3, d: Vec3) => {
    mold.grid(
      [
        [a, b],
        [c, d],
      ],
      look,
    );
  };
  face([x0, y0, z1], [x1, y0, z1], [x0, y1, z1], [x1, y1, z1]);
  face([x1, y0, z0], [x0, y0, z0], [x1, y1, z0], [x0, y1, z0]);
  face([x1, y0, z1], [x1, y0, z0], [x1, y1, z1], [x1, y1, z0]);
  face([x0, y0, z0], [x0, y0, z1], [x0, y1, z0], [x0, y1, z1]);
  face([x0, y1, z1], [x1, y1, z1], [x0, y1, z0], [x1, y1, z0]);
  face([x0, y0, z0], [x1, y0, z0], [x0, y0, z1], [x1, y0, z1]);
}

/** A round body; the higher `square`, the more it is a box with round edges. */
function blob(
  mold: Mold,
  [x, y, z]: Vec3,
  [rx, ry, rz]: Vec3,
  [around, up]: readonly [number, number],
  square: number,
  look: Look,
): void {
  const power = (value: number) => Math.sign(value) * Math.abs(value) ** (1 / square);
  const rows = range(up).map((v) => {
    const [s, c] = [Math.sin(Math.PI * v), Math.cos(Math.PI * v)];
    return range(around).map((u): Vec3 => {
      const turn = 2 * Math.PI * (u % 1);
      const [a, b] = [power(Math.sin(turn)), power(Math.cos(turn))];
      const ring = v === 0 || v === 1 ? 0 : power(s);
      return [x + rx * ring * a, y - ry * power(c), z + rz * ring * b];
    });
  });
  mold.grid(rows, { ...look, tip: "both" });
}

/** An arm or a bar: a tube with four sides through the points. */
function limb(mold: Mold, points: readonly Vec3[], radius: number, look: Look): void {
  const rows = points.map(([x, y, z]) =>
    [0, 1, 2, 3, 0].map((k): Vec3 => {
      const angle = (k * Math.PI) / 2 + Math.PI / 4;
      return [x + radius * Math.cos(angle), y + radius * Math.sin(angle), z];
    }),
  );
  mold.grid(rows, look);
}

/** The wheels of the left side. */
export function addWheels(
  mold: Mold,
  shape: CarShape,
  design: CarDesign,
  detail: PartDetail,
): void {
  const { wheel: r } = design;
  const hub = hubOf(shape);
  const ring = (profile: readonly (readonly [number, number])[], z: number) =>
    profile.map(([radius, out]) =>
      range(detail.wheel).map((t): Vec3 => {
        const angle = 2 * Math.PI * (t % 1);
        return [hub + out, r + radius * Math.cos(angle), z + radius * Math.sin(angle)];
      }),
    );
  const rim = 0.71 * r;
  const tread: [number, number][] = detail.near
    ? [
        [0.95 * r, -TYRE],
        [r, -0.075],
        [r, 0.075],
        [0.955 * r, 0.097],
        [rim, 0.09],
      ]
    : [
        [0, -TYRE],
        [r, -TYRE],
        [r, 0.085],
      ];
  for (const [z, piece] of [
    [design.front, PIECE.wheel],
    [design.rear, PIECE.wheel + 2],
  ] as const) {
    mold.grid(ring(tread, z), {
      ...{ finish: FINISH.tyre, piece },
      ...(!detail.near && { tip: "first" }),
    });
    if (!detail.near) {
      // The shader draws the side of the tyre and the spokes on one disc.
      mold.grid(
        ring(
          [
            [r, 0.085],
            [0, 0.07],
          ],
          z,
        ),
        { finish: FINISH.wheel, piece, tip: "last" },
      );
      continue;
    }
    const lip: [number, number][] = [
      [rim, 0.09],
      [0.95 * rim, 0.088],
      [0.9 * rim, 0.03],
    ];
    mold.grid(ring(lip, z), { finish: FINISH.alloy, piece });
    mold.grid(
      ring(
        [
          [0.9 * rim, 0.03],
          [0, 0.03],
        ],
        z,
      ),
      {
        ...{ finish: FINISH.under, piece, tip: "last" },
      },
    );
    mold.grid(
      ring(
        [
          [0.62 * rim, 0.038],
          [0.3 * rim, 0.038],
        ],
        z,
      ),
      { finish: FINISH.chrome, piece },
    );
    mold.grid(
      ring(
        [
          [0.24 * rim, 0.03],
          [0.21 * rim, 0.068],
          [0, 0.076],
        ],
        z,
      ),
      {
        ...{ finish: FINISH.alloy, piece, tip: "last" },
      },
    );
    for (let k = 0; k < 10; k++) {
      // Five pairs of spokes that spread to the outside.
      const angle = (Math.floor(k / 2) * 2 * Math.PI) / 5;
      const lean = k % 2 === 0 ? -1 : 1;
      const rows = [0.12, 0.93].map((share, end) => {
        const [half, side] = [end === 0 ? 0.02 : 0.017, lean * (end === 0 ? 0.026 : 0.058)];
        const [face, foot] = [end === 0 ? 0.071 : 0.083, 0.032];
        return (
          [
            [-1.5, foot],
            [-1, face],
            [1, face],
            [1.5, foot],
          ] as const
        ).map(([s, out]): Vec3 => {
          const [along, across] = [share * rim, side + s * half];
          const [c, d] = [Math.cos(angle), Math.sin(angle)];
          return [hub + out, r + along * c - across * d, z + along * d + across * c];
        });
      });
      mold.grid(
        rows.map((row) => [...row].reverse()),
        { finish: FINISH.alloy, piece },
      );
    }
  }
}

/** A part on the skin of the left half, between two u and two heights that may change along it. */
function patch(
  mold: Mold,
  skin: Skin,
  {
    from,
    to,
    low,
    high,
  }: { from: number; to: number } & Record<"low" | "high", readonly [number, number]>,
  { lift, cells: [along, up] }: PartDetail,
  look: Look,
): void {
  const rows = range(up).map((v) =>
    range(along).map((t) => {
      const y = mix(mix(low[0], low[1], t), mix(high[0], high[1], t), v);
      return skin.at(mix(from, to, t), y, lift);
    }),
  );
  mold.grid(rows, { ...look, light: (_, r, c) => pack(c / along, r / up) });
}

/** Lamps, grille and air intake. Seen from outside, u runs to the left at the nose. */
export function addFace(mold: Mold, design: CarDesign, skin: Skin, detail: PartDetail): void {
  const { headlamp, taillamp, grille, intake } = design;
  patch(mold, skin, headlamp, detail, { finish: FINISH.headlamp, piece: PIECE.lamp });
  // The tail lamp runs on from its outer end to the middle of the tail; its u is turned round.
  const rows = { low: taillamp.low, high: taillamp.high };
  patch(mold, skin, { ...taillamp, ...rows }, detail, {
    ...{ finish: FINISH.taillamp, piece: PIECE.lamp + 2 },
  });
  for (const [[to, low, high], piece] of [
    [grille, PIECE.body],
    [intake, PIECE.bumper],
  ] as const) {
    const area = { from: 0, to, low: [low, low], high: [high, high - 0.012] } as const;
    patch(mold, skin, area, detail, { finish: FINISH.grille, piece });
  }
}

/** Number plates over the whole width: they are not mirrored. */
export function addPlates(mold: Mold, design: CarDesign, skin: Skin, { lift }: PartDetail): void {
  const [front, rear] = design.plates;
  for (const [sign, middle, piece] of [
    [1, front, PIECE.bumper],
    [-1, rear, PIECE.body],
  ] as const) {
    const u = sign > 0 ? 0 : 5;
    const [half, up] = [0.26, 0.055];
    const at = (v: number) => skin.at(u, middle + v * up)[2] + sign * (0.008 + lift);
    const rows = [-1, 1].map((v) =>
      [-1, 1].map((s): Vec3 => [sign * s * half, middle + v * up, at(v)]),
    );
    const light = (_: Vec3, r: number, c: number) => pack(c, r);
    mold.grid(rows, { finish: FINISH.plate, piece, light });
  }
}

/** Mirrors, handles, roof rails and what is behind the bumpers, on the left side. */
export function addTrim(
  mold: Mold,
  shape: CarShape,
  design: CarDesign,
  skin: Skin,
  house: Glasshouse,
  detail: PartDetail,
): void {
  const [halfWidth, halfLength] = [shape.width / 2, shape.length / 2];
  const { doors, posts, sill } = design;
  const tall = shape.height > 1.8 ? 1.7 : shape.height > 1.6 ? 1.25 : 1;
  const z = (posts[0] as readonly [number, number])[0] - 0.02;
  const y = skin.shoulder(z) + 0.075 * tall;
  const x = halfWidth * MIRROR_REACH - 0.085;
  if (detail.near) {
    const size: Vec3 = [0.085, 0.058 * tall, 0.055];
    blob(mold, [x, y, z], size, [10, 6], 1.6, { finish: FINISH.paint });
    const back = [-1, 1].map((v) =>
      [1, -1].map((s): Vec3 => [x + s * 0.064, y + v * 0.04 * tall, z - 0.0575]),
    );
    mold.grid(back, { finish: FINISH.chrome });
    box(mold, [x - 0.14, y - 0.06 * tall, z - 0.03], [x, y - 0.03 * tall, z + 0.03], {
      finish: FINISH.trim,
    });
    // One handle for each door; a small car has one door on each side.
    const [, middle, rear] = doors;
    for (const end of [middle, rear]) {
      const height = skin.shoulder(end) - 0.115;
      const rows = (
        [
          [-1, 0],
          [-1, 0.022],
          [1, 0.022],
          [1, 0],
        ] as const
      ).map(([v, lift]) =>
        [0.26, 0.09].map((ahead) => skin.at(skin.alongside(end + ahead), height + v * 0.012, lift)),
      );
      mold.grid(rows, { finish: FINISH.paint, light: () => 0.92 });
    }
    // Behind the bumpers and under the floor (REQ-068, REQ-039).
    for (const s of [1, -1]) {
      const deep = s > 0 ? halfLength - 0.5 : -halfLength + 0.22;
      box(mold, [0, sill + 0.03, deep], [halfWidth * 0.6, 0.5, deep + 0.24], {
        ...{ finish: FINISH.under, light: () => 0.5 },
      });
      const beam = s > 0 ? halfLength - 0.24 : -halfLength + 0.17;
      box(mold, [0, 0.36, beam], [halfWidth * 0.6, 0.46, beam + 0.04], { finish: FINISH.alloy });
    }
    box(mold, [0, sill - 0.045, -1.1], [0.1, sill + 0.01, 0.9], { finish: FINISH.under });
    box(mold, [0.2, sill - 0.05, -0.95], [0.55, sill + 0.01, -0.45], { finish: FINISH.under });
  } else {
    box(mold, [x - 0.08, y - 0.05 * tall, z - 0.045], [x + 0.08, y + 0.05 * tall, z + 0.045], {
      finish: FINISH.paint,
    });
  }
  const [from, to] = [design.roofFront - 0.25, design.roofRear + 0.2];
  const rail = range(3).map((t): Vec3 => {
    const place = mix(from, to, t);
    if (!design.rails) return [0, 1, 0];
    const [edge, top] = house.side(place, place, 1);
    return [edge - 0.045, top + (t === 0 || t === 1 ? 0.018 : 0.05), place];
  });
  limb(mold, rail, design.rails ? 0.014 : 0, { finish: FINISH.trim });
}

/** The lamp over the rear window, the wipers and the sign of a taxi, over the middle of the car. */
export function addTop(mold: Mold, design: CarDesign, house: Glasshouse, detail: PartDetail): void {
  const [x, y, z] = house.screen(1, 0.16, 0.955);
  const stop = [0, 1].map((v) =>
    [1, -1].map((s): Vec3 => [s * x, y + (v - 0.5) * 0.022, z - 0.012 - detail.lift]),
  );
  const shown = design.closed.back ? stop.map((row) => row.map((): Vec3 => [0, 1, 0])) : stop;
  mold.grid(shown, { finish: FINISH.stoplamp, piece: PIECE.stoplamp });
  if (detail.near)
    for (const [foot, tip] of [
      [0.12, 0.84],
      [-0.72, 0.04],
    ] as const) {
      const at = (s: number, v: number): Vec3 => {
        const [px, py, pz] = house.screen(0, Math.abs(s), v);
        return [Math.sign(s) * px, py + 0.012, pz + 0.012];
      };
      mold.grid(
        [
          [at(foot, 0.03), at(tip, 0.13)],
          [at(foot, 0.052), at(tip, 0.155)],
        ],
        {
          ...{ finish: FINISH.trim },
        },
      );
    }
  const middle = (design.roofFront + design.roofRear) / 2 + 0.2;
  const roof = house.roof(middle) + 0.05;
  const [half, high, deep] = design.sign ? [0.23, 0.12, 0.06] : [0, 0, 0];
  const base = design.sign ? roof : 1;
  for (const s of [1, -1]) {
    const rows = [0, 1].map((v) =>
      [1, -1].map((side): Vec3 => [
        s * -side * half,
        base + v * high,
        (design.sign ? middle : 0) + s * deep * (1 - 0.4 * v),
      ]),
    );
    const light = (_: Vec3, r: number, c: number) => pack(1 - c, r);
    mold.grid(rows, { finish: FINISH.sign, piece: PIECE.sign, light });
    const [front, rear] = [rows[0], rows[1]] as [Vec3[], Vec3[]];
    const flip = ([px, py, pz]: Vec3): Vec3 => [px, py, 2 * (design.sign ? middle : 0) - pz];
    const [low, up] = [front[1] as Vec3, rear[1] as Vec3];
    mold.grid(
      [
        [low, flip(low)],
        [up, flip(up)],
      ],
      { finish: FINISH.sign, piece: PIECE.sign, light: () => 0 },
    );
  }
  const lid = [1, -1].map((s) =>
    [-1, 1].map((side): Vec3 => [
      side * half,
      base + high,
      (design.sign ? middle : 0) + s * deep * 0.6,
    ]),
  );
  mold.grid(lid, { finish: FINISH.sign, piece: PIECE.sign, light: () => 0 });
}

/** How much higher (m) people sit than in the hatchback. */
const lifted = ({ height }: CarShape) => Math.min(0.5, 0.55 * Math.max(0, height - 1.48));

/** Seats, dashboard and shelf: the left half. */
export function addSeats(mold: Mold, shape: CarShape, design: CarDesign, skin: Skin): void {
  const up = lifted(shape);
  const side = 0.21 * shape.width;
  const [, middle, , , rear] = design.posts as readonly (readonly [number, number])[];
  const seat = (middle as readonly [number, number])[0] - 0.2;
  const cloth: Look = { finish: FINISH.cloth };
  blob(mold, [side, 0.83 + up, seat], [0.24, 0.33, 0.075], [8, 5], 1.9, cloth);
  blob(mold, [side, 1.165 + up, seat - 0.04], [0.12, 0.075, 0.045], [8, 4], 1.7, cloth);
  blob(mold, [side, 0.52 + up, seat + 0.27], [0.25, 0.1, 0.27], [8, 4], 1.9, cloth);
  const bench = design.closed.side ? seat : (rear as readonly [number, number])[0] + 0.02;
  blob(mold, [0.31, 0.78 + up, bench], [0.32, 0.3, 0.08], [8, 5], 2.4, cloth);
  blob(mold, [side, 1.08 + up, bench - 0.03], [0.12, 0.07, 0.04], [8, 4], 1.7, cloth);
  const [half, belt] = [0.4 * shape.width, skin.shoulder(design.cowl)];
  const dash: Look = { finish: FINISH.cabin, light: () => 0.8 };
  box(mold, [0, 0.4, design.cowl - 0.42], [half, belt - 0.03, design.cowl + 0.02], dash);
}

/** The driver on the left seat and the steering wheel. */
export function addDriver(mold: Mold, shape: CarShape, design: CarDesign): void {
  const up = lifted(shape);
  const x = 0.21 * shape.width;
  const seat = (design.posts[1] as readonly [number, number])[0] - 0.2;
  const piece = PIECE.driver;
  const part = (finish: Finish): Look => ({ finish, piece });
  blob(mold, [x, 1.17 + up, seat + 0.1], [0.08, 0.115, 0.098], [10, 7], 1.1, part(FINISH.skin));
  blob(mold, [x, 1.225 + up, seat + 0.083], [0.087, 0.08, 0.1], [10, 5], 1.1, part(FINISH.hair));
  blob(mold, [x, 1.05 + up, seat + 0.085], [0.05, 0.06, 0.05], [6, 3], 1, part(FINISH.skin));
  blob(mold, [x, 0.84 + up, seat + 0.1], [0.2, 0.22, 0.11], [10, 5], 1.4, part(FINISH.shirt));
  const [height, ahead] = [0.9 + up, seat + 0.52];
  for (const s of [1, -1]) {
    const shoulder: Vec3 = [x + s * 0.18, 0.96 + up, seat + 0.12];
    const elbow: Vec3 = [x + s * 0.215, 0.8 + up, seat + 0.32];
    limb(mold, [shoulder, elbow], 0.05, part(FINISH.shirt));
    limb(mold, [elbow, [x + s * 0.15, height + 0.02, ahead]], 0.036, part(FINISH.skin));
  }
  // The wheel leans to the driver.
  const rows = [0.165, 0.19, 0.165, 0.165].map((radius, k) =>
    range(12).map((t): Vec3 => {
      const angle = 2 * Math.PI * (t % 1);
      const [across, tall] = [radius * Math.sin(angle), radius * Math.cos(angle)];
      const thick = k === 0 || k === 3 ? 0.012 : -0.012;
      return [x + across, height + tall * 0.93, ahead + 0.03 + tall * 0.36 - (k === 1 ? 0 : thick)];
    }),
  );
  mold.grid(rows, { finish: FINISH.trim });
  box(mold, [x - 0.15, height - 0.02, ahead], [x + 0.15, height + 0.02, ahead + 0.05], {
    finish: FINISH.trim,
  });
}

/** The dark ground under the car, darkest in its middle. */
export function addGround(mold: Mold, shape: CarShape, height: number): void {
  const [x, z] = [shape.width / 2, shape.length / 2];
  const line = (half: number) => [half + 0.12, half - 0.24, 0.24 - half, -half - 0.12];
  const rows = line(z).map((ahead) => line(x).map((side): Vec3 => [0 - side, height, ahead]));
  const light = (_: Vec3, r: number, c: number) => (r % 3 === 0 || c % 3 === 0 ? 0 : 1);
  mold.grid(rows, { finish: FINISH.shade, piece: PIECE.ground, light, last: true });
}
