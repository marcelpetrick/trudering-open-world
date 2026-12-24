// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-065: the furniture. Each thing is drawn from a few boxes and tubes in its own frame: its back
 * is at z = 0, its front looks along +z, x runs along the wall with 0 in the middle, y is up.
 */
import type { Rng } from "../npc/rng";
import type { Brush } from "./brush";
import type { Rect } from "./plan";
import { PICTURES } from "./textures";

/** The colours of one house. */
export interface Look {
  readonly wood: number;
  readonly dark: number;
  readonly cloth: number;
  readonly accent: number;
  readonly front: number;
}

export interface Seat {
  readonly x: number;
  readonly z: number;
  /** Height of the seat; 0 for a place to stand. */
  readonly y: number;
}

export interface Thing {
  readonly name: string;
  /** Width along the wall, depth into the room, upper edge. */
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** Lower edge: above 0 for what hangs on the wall. */
  readonly y?: number;
  /** What the player walks into, in the frame of the thing. Without it: all of it, when it stands. */
  readonly solids?: readonly Rect[];
  /** Where a person sits or stands, looking along +z. */
  readonly seat?: Seat;
  readonly draw: (b: Brush, look: Look, rng: Rng) => void;
}

const WHITE = 0xf1efe9;
const STEEL = 0xb9bdc0;
const BLACK = 0x26282b;
const LEAF = 0x4d7a3a;
const POT = 0xb5623f;
const SCREEN = 0x1b2630;
const BOOKS = [0x8c2f2b, 0x2f4d73, 0xc79a3b, 0x3f6b4a, 0xd9d2c0, 0x5b3a57, 0x27323b, 0xc9663a];
const GOODS = [0xd8402f, 0xf0b72f, 0x3d7fc1, 0x5aa646, 0xf3f0e6, 0xe57f2a, 0x8a4f9e, 0x2f9c95];

const box = (x: number, z: number, w: number, d: number): Rect => ({
  x0: x - w / 2,
  x1: x + w / 2,
  z0: z,
  z1: z + d,
});
const pickOf = <T>(rng: Rng, list: readonly T[]) => list[rng.int(list.length)] as T;

/** Four legs under a plate of w by d. */
function legs(
  b: Brush,
  w: number,
  d: number,
  h: number,
  colour: number,
  size = 0.05,
  x = 0,
  z = 0,
) {
  for (const sx of [-1, 1])
    for (const sz of [0, 1])
      b.box(
        x + sx * (w / 2 - size),
        0,
        z + (sz ? d - 1.5 * size : size / 2),
        size,
        h,
        size,
        colour,
        "wood",
      );
}

function table(b: Brush, w: number, d: number, h: number, colour: number, x = 0, z = 0) {
  b.box(x, h - 0.04, z, w, 0.04, d, colour, "wood", 0.008);
  b.box(x, h - 0.11, z + 0.06, w - 0.12, 0.07, d - 0.12, colour, "wood");
  legs(b, w - 0.04, d - 0.04, h - 0.04, colour, 0.06, x, z + 0.02);
}

/** A chair at x, z whose person looks along +z, or along -z when it is turned. */
function chair(b: Brush, x: number, z: number, colour: number, seat: number, turned = false) {
  const s = turned ? -1 : 1;
  const at = (from: number, depth: number) => (turned ? z - from - depth : z + from);
  b.box(x, 0.43, at(0, 0.42), 0.42, 0.04, 0.42, seat, "cloth", 0.015);
  for (const sx of [-1, 1]) {
    b.beam([x + sx * 0.18, 0, z + s * 0.02], [x + sx * 0.18, 0.9, z - s * 0.03], 0.018, colour, {
      stuff: "wood",
      sides: 6,
    });
    b.beam([x + sx * 0.18, 0, z + s * 0.4], [x + sx * 0.18, 0.44, z + s * 0.38], 0.018, colour, {
      stuff: "wood",
      sides: 6,
    });
  }
  b.box(x, 0.68, at(-0.05, 0.03), 0.4, 0.2, 0.03, colour, "wood", 0.01);
}

/** A row of books or boxes on a board from x0 to x1. */
function row(
  b: Brush,
  x0: number,
  x1: number,
  y: number,
  z: number,
  high: number,
  deep: number,
  colours: readonly number[],
  rng: Rng,
  thick: readonly [number, number],
) {
  let x = x0;
  while (x < x1 - thick[1]) {
    const w = rng.range(...thick);
    if (rng.next() < 0.9)
      b.box(
        x + w / 2,
        y,
        z,
        w * 0.94,
        high * rng.range(0.72, 1),
        deep * rng.range(0.8, 1),
        pickOf(rng, colours),
      );
    x += w;
  }
}

/** An open case with boards and something on them. */
function shelf(
  name: string,
  w: number,
  h: number,
  d: number,
  boards: number,
  fill: "books" | "goods" | "boxes" | "bread" | "drawers",
): Thing {
  return {
    name,
    w,
    d,
    h,
    draw(b, look, rng) {
      const colour =
        fill === "goods"
          ? 0xd9dadb
          : fill === "drawers"
            ? WHITE
            : fill === "boxes"
              ? 0x9aa1a6
              : look.wood;
      const stuff = colour === look.wood ? "wood" : "plain";
      for (const side of [-1, 1]) b.box(side * (w / 2 - 0.015), 0, 0, 0.03, h, d, colour, stuff);
      b.box(0, 0, 0, w - 0.06, h, 0.02, colour, stuff);
      const gap = (h - 0.1) / boards;
      for (let i = 0; i <= boards; i++)
        b.box(0, 0.06 + i * gap, 0.02, w - 0.06, 0.028, d - 0.02, colour, stuff);
      b.box(0, 0, 0.03, w - 0.06, 0.06, d - 0.05, look.dark);
      for (let i = 0; i < boards; i++) {
        const [y, from, to] = [0.09 + i * gap, -w / 2 + 0.05, w / 2 - 0.05];
        const high = gap - 0.09;
        if (fill === "books") {
          const end = rng.next() < 0.7 ? to : from + (to - from) * rng.range(0.4, 0.8);
          row(
            b,
            from,
            end,
            y,
            0.04,
            Math.min(high, 0.27),
            Math.min(d - 0.08, 0.2),
            BOOKS,
            rng,
            [0.025, 0.06],
          );
          if (end < to - 0.2)
            b.tube((end + to) / 2, y, d / 2, 0.05, 0.03, Math.min(high, 0.2), look.accent);
        } else if (fill === "goods") {
          // Each kind of goods stands in a group with its price below.
          for (let x = from; x < to - 0.2; x += 0.3) {
            const [colour, tall, n] = [
              pickOf(rng, GOODS),
              high * rng.range(0.55, 0.92),
              2 + rng.int(3),
            ];
            for (let k = 0; k < n; k++) {
              const at = x + ((k + 0.5) * 0.28) / n;
              if (colour === GOODS[2] || colour === GOODS[5])
                b.tube(at, y, d * 0.6, 0.11 / n, 0.11 / n, tall, colour, "plain", 8);
              else b.box(at, y, d * 0.35, 0.25 / n, tall, d * 0.5, colour);
            }
            b.box(x + 0.14, y - 0.035, d, 0.07, 0.035, 0.004, 0xfff3b0);
          }
        } else if (fill === "boxes") {
          row(
            b,
            from,
            to,
            y,
            0.05,
            high * 0.9,
            d - 0.12,
            [0xb98d5c, 0xa67c4e, 0x3f6d8c, 0xb23b33, 0x5b6167],
            rng,
            [0.22, 0.42],
          );
        } else if (fill === "bread") {
          for (let x = from + 0.13; x < to - 0.1; x += 0.27) {
            b.box(
              x,
              y,
              0.08,
              0.23,
              0.12,
              d - 0.14,
              pickOf(rng, [0xb87332, 0x8a4f24, 0xc98a45, 0xa8642c]),
              "cloth",
              0.055,
            );
          }
        } else {
          for (let x = from + 0.1; x < to - 0.05; x += 0.21) {
            b.box(x, y, 0.02, 0.19, high, d - 0.02, WHITE);
            b.box(x, y + high * 0.55, d, 0.07, 0.02, 0.012, STEEL);
            b.box(
              x,
              y + high * 0.2,
              d,
              0.1,
              high * 0.2,
              0.003,
              pickOf(rng, [0x5aa646, 0x3d7fc1, 0xd8402f]),
            );
          }
        }
      }
    },
  };
}

const plant = (tall: number): Thing => ({
  name: "plant",
  w: 0.5,
  d: 0.5,
  h: tall,
  solids: [box(0, 0.1, 0.32, 0.32)],
  draw(b, _look, rng) {
    b.tube(0, 0, 0.25, 0.11, 0.16, 0.28, pickOf(rng, [POT, WHITE, 0x4a5a63]));
    b.tube(0, 0.24, 0.25, 0.14, 0.14, 0.01, 0x3a2a1e);
    const stems = 11;
    for (let i = 0; i < stems; i++) {
      const angle = (i * 2.4) % (2 * Math.PI);
      const [reach, up] = [rng.range(0.1, 0.22), tall * rng.range(0.55, 0.98)];
      const [x, z] = [Math.sin(angle) * reach, 0.25 + Math.cos(angle) * reach];
      b.beam([0, 0.24, 0.25], [x * 0.7, up * 0.8, 0.25 + (z - 0.25) * 0.7], 0.008, 0x55702f, {
        sides: 5,
      });
      // A leaf is a folded pair of faces, seen from both sides.
      const [ax, az] = [Math.cos(angle) * 0.07, -Math.sin(angle) * 0.07];
      const [low, tip] = [
        [x * 0.5, up * 0.72, 0.25 + (z - 0.25) * 0.5],
        [x * 1.15, up, 0.25 + (z - 0.25) * 1.15],
      ] as const;
      const mid = [
        (low[0] + tip[0]) / 2,
        (low[1] + tip[1]) / 2 + 0.03,
        (low[2] + tip[2]) / 2,
      ] as const;
      const green = i % 3 === 0 ? 0x66944a : LEAF;
      b.face(
        [low, [mid[0] + ax, mid[1], mid[2] + az], tip, [mid[0] - ax, mid[1], mid[2] - az]],
        green,
        { stuff: "leaf" },
      );
    }
  },
});

const picture = (index: number, w: number, h: number): Thing => ({
  name: "picture",
  // With a free edge, so that no two pictures touch.
  ...{ w: w + 0.24, d: 0.04, y: 1.62 - h / 2, h: 1.62 + h / 2 },
  draw(b, look) {
    const y = 1.62 - h / 2;
    b.box(0, y, 0, w, h, 0.03, look.dark, "wood", 0.006);
    const [x, m] = [w / 2 - 0.045, 0.045];
    const [u0, u1] = [(index + 0.02) / PICTURES, (index + 0.98) / PICTURES];
    b.face(
      [
        [-x, y + m, 0.032],
        [x, y + m, 0.032],
        [x, y + h - m, 0.032],
        [-x, y + h - m, 0.032],
      ],
      0xffffff,
      {
        stuff: "art",
        uv: [
          [u0, 0.01],
          [u1, 0.01],
          [u1, 0.99],
          [u0, 0.99],
        ],
      },
    );
  },
});

const cupboard = (name: string, w: number, h: number, d: number, doors: number): Thing => ({
  name,
  w,
  d,
  h,
  draw(b, look) {
    b.box(0, 0.06, 0, w, h - 0.06, d - 0.02, look.wood, "wood", 0.008);
    b.box(0, 0, 0.02, w - 0.04, 0.06, d - 0.08, look.dark);
    const each = w / doors;
    for (let i = 0; i < doors; i++) {
      const x = -w / 2 + (i + 0.5) * each;
      b.box(
        x,
        0.08,
        d - 0.02,
        each - 0.012,
        h - 0.1,
        0.02,
        h > 1.3 ? look.front : look.wood,
        h > 1.3 ? "plain" : "wood",
      );
      b.box(x + (i % 2 ? -1 : 1) * (each / 2 - 0.05), h * 0.45, d, 0.015, 0.14, 0.02, STEEL);
    }
  },
});

/** Kitchen units: a sink, a stove with an oven, and cupboards above when the wall has room. */
const kitchen = (w: number, high: boolean): Thing => ({
  name: "kitchen",
  ...{ w, d: 0.62, h: high ? 2.15 : 0.9 },
  draw(b, look, rng) {
    const count = Math.max(3, Math.round(w / 0.6));
    const each = w / count;
    const stove = 1 + rng.int(count - 2);
    const sink = stove === 1 ? count - 1 : 0;
    b.box(0, 0, 0, w, 0.09, 0.54, BLACK);
    b.box(0, 0.86, 0, w, 0.04, 0.62, look.dark, "wood", 0.006);
    b.face(
      [
        [-w / 2, 0.9, 0.004],
        [w / 2, 0.9, 0.004],
        [w / 2, high ? 1.45 : 1, 0.004],
        [-w / 2, high ? 1.45 : 1, 0.004],
      ],
      WHITE,
      { stuff: "tile" },
    );
    for (let i = 0; i < count; i++) {
      const x = -w / 2 + (i + 0.5) * each;
      b.box(x, 0.09, 0, each, 0.77, 0.56, look.front);
      b.box(x, 0.1, 0.56, each - 0.012, 0.75, 0.02, i === stove ? STEEL : look.front);
      if (i === stove) {
        b.box(x, 0.22, 0.58, each * 0.76, 0.34, 0.004, SCREEN);
        b.box(x, 0.62, 0.58, each * 0.8, 0.02, 0.03, STEEL);
        for (const k of [-1.5, -0.5, 0.5, 1.5])
          b.beam([x + k * 0.1, 0.76, 0.58], [x + k * 0.1, 0.76, 0.605], 0.018, BLACK);
        b.box(x, 0.9, 0.06, each * 0.94, 0.006, 0.5, BLACK);
        for (const [k, z] of [
          [-1, 0.18],
          [1, 0.18],
          [-1, 0.44],
          [1, 0.44],
        ] as const)
          b.tube(x + k * 0.13, 0.905, z, 0.085, 0.085, 0.004, 0x55585c);
        b.tube(x - 0.13, 0.91, 0.18, 0.09, 0.09, 0.12, look.accent);
        b.tube(x - 0.13, 1.03, 0.18, 0.092, 0.02, 0.02, STEEL);
        if (high) {
          b.box(x, 1.5, 0, each, 0.1, 0.42, STEEL);
          b.box(x, 1.6, 0, 0.22, 0.55, 0.24, STEEL);
        }
        continue;
      }
      b.box(x, 0.77, 0.58, each * 0.5, 0.015, 0.025, STEEL);
      if (i === sink) {
        b.box(x, 0.895, 0.1, each * 0.86, 0.01, 0.42, STEEL);
        b.box(x, 0.9, 0.14, each * 0.7, 0.007, 0.34, 0x6e7478);
        b.beam([x, 0.9, 0.08], [x, 1.16, 0.08], 0.014, STEEL);
        b.beam([x, 1.16, 0.08], [x, 1.12, 0.25], 0.012, STEEL);
      } else if (rng.next() < 0.6) {
        const what = rng.int(3);
        if (what === 0) b.box(x, 0.9, 0.12, 0.26, 0.2, 0.16, STEEL, "plain", 0.05);
        else if (what === 1) {
          b.tube(x, 0.9, 0.3, 0.1, 0.15, 0.08, look.accent);
          for (let k = 0; k < 5; k++)
            b.box(
              x + 0.06 * Math.sin(k * 2.5),
              0.93,
              0.26 + 0.06 * Math.cos(k * 2.5),
              0.08,
              0.08,
              0.08,
              pickOf(rng, [0xc8322b, 0xe9b233, 0x7fae3c]),
              "plain",
              0.035,
            );
        } else
          for (let k = 0; k < 3; k++)
            b.tube(x - 0.12 + k * 0.12, 0.9, 0.12, 0.045, 0.045, 0.16 - k * 0.03, WHITE);
      }
      if (high) {
        b.box(x, 1.45, 0, each, 0.7, 0.33, look.front);
        b.box(x, 1.46, 0.33, each - 0.012, 0.68, 0.018, look.front);
        b.box(x, 1.5, 0.348, each * 0.4, 0.015, 0.02, STEEL);
      }
    }
  },
});

/** A sofa with a low table and a carpet in front of it. */
const sofa = (w: number, set: boolean): Thing => ({
  name: "sofa",
  ...{ w, d: set ? 1.95 : 0.9, h: 0.85 },
  solids: [box(0, 0, w, 0.9), ...(set ? [box(0, 1.3, w * 0.5, 0.55)] : [])],
  seat: { x: w * 0.22, z: 0.42, y: 0.42 },
  draw(b, look, rng) {
    const seats = w > 1.9 ? 3 : 2;
    const inner = w - 0.36;
    b.box(0, 0.08, 0.02, w - 0.04, 0.2, 0.84, look.cloth, "cloth", 0.03);
    b.box(0, 0.26, 0, w - 0.3, 0.56, 0.24, look.cloth, "cloth", 0.08);
    for (const side of [-1, 1])
      b.box(side * (w / 2 - 0.1), 0.12, 0, 0.2, 0.48, 0.88, look.cloth, "cloth", 0.07);
    for (let i = 0; i < seats; i++) {
      const x = -inner / 2 + ((i + 0.5) * inner) / seats;
      b.box(x, 0.27, 0.2, inner / seats - 0.01, 0.17, 0.68, look.cloth, "cloth", 0.05);
    }
    for (const side of [-1, 1])
      if (rng.next() < 0.8)
        b.box(
          side * (inner / 2 - 0.2),
          0.43,
          0.22,
          0.4,
          0.36,
          0.15,
          side > 0 ? look.accent : WHITE,
          "cloth",
          0.07,
        );
    for (const x of [-1, 1])
      for (const z of [0.08, 0.76]) b.tube(x * (w / 2 - 0.12), 0, z, 0.02, 0.025, 0.09, look.dark);
    if (!set) return;
    b.box(0, 0.001, 0.75, w * 0.92, 0.012, 1.2, look.accent, "cloth");
    b.box(0, 0.002, 0.83, w * 0.92 - 0.16, 0.013, 1.04, WHITE, "cloth");
    b.box(0, 0.003, 0.9, w * 0.92 - 0.3, 0.014, 0.9, look.accent, "cloth");
    table(b, w * 0.5, 0.55, 0.42, look.wood, 0, 1.3);
    b.box(w * 0.1, 0.42, 1.42, 0.22, 0.02, 0.3, pickOf(rng, BOOKS));
    b.box(w * 0.1, 0.44, 1.43, 0.2, 0.02, 0.27, pickOf(rng, BOOKS));
    b.tube(-w * 0.12, 0.42, 1.58, 0.035, 0.045, 0.09, WHITE);
  },
});

const armchair: Thing = {
  name: "armchair",
  ...{ w: 0.85, d: 0.85, h: 0.95 },
  seat: { x: 0, z: 0.4, y: 0.42 },
  draw(b, look) {
    b.box(0, 0.12, 0.05, 0.8, 0.18, 0.76, look.accent, "cloth", 0.05);
    b.box(0, 0.27, 0.18, 0.54, 0.16, 0.62, look.accent, "cloth", 0.06);
    b.box(0, 0.25, 0, 0.7, 0.7, 0.22, look.accent, "cloth", 0.09);
    for (const x of [-1, 1]) {
      b.box(x * 0.34, 0.2, 0.05, 0.15, 0.4, 0.74, look.accent, "cloth", 0.06);
      for (const z of [0.12, 0.74]) b.tube(x * 0.32, 0, z, 0.015, 0.025, 0.13, look.dark);
    }
  },
};

const television = (w: number): Thing => ({
  name: "television",
  ...{ w, d: 0.42, h: 1.2 },
  draw(b, look, rng) {
    b.box(0, 0.1, 0, w, 0.36, 0.42, look.wood, "wood", 0.008);
    legs(b, w - 0.1, 0.38, 0.1, look.dark, 0.04);
    for (const x of [-1, 1]) b.box((x * w) / 4, 0.13, 0.42, w / 2 - 0.02, 0.3, 0.012, look.front);
    b.box(0, 0.46, 0.14, 0.4, 0.015, 0.2, BLACK);
    b.box(0, 0.47, 0.2, 0.06, 0.08, 0.04, BLACK);
    b.box(0, 0.54, 0.19, 1.1, 0.64, 0.035, BLACK, "plain", 0.008);
    b.box(0, 0.56, 0.225, 1.06, 0.6, 0.003, SCREEN);
    b.box(w / 2 - 0.16, 0.46, 0.12, 0.12, rng.range(0.15, 0.25), 0.12, look.accent, "plain", 0.05);
  },
});

/** A table with chairs on two sides. */
const dining = (chairs: number): Thing => {
  const w = 0.6 * chairs + 0.2;
  return {
    name: "dining table",
    ...{ w, d: 1.66, h: 0.95 },
    solids: [box(0, 0.12, w, 1.42)],
    seat: { x: -w / 2 + 0.4, z: 0.28, y: 0.46 },
    draw(b, look, rng) {
      table(b, w, 0.85, 0.75, look.wood, 0, 0.4);
      for (let i = 0; i < chairs; i++) {
        const x = -w / 2 + 0.4 + i * 0.6;
        chair(b, x, 0.12, look.dark, look.cloth);
        chair(b, x, 1.54, look.dark, look.cloth, true);
      }
      b.tube(0, 0.75, 0.82, 0.04, 0.06, 0.17, look.accent);
      for (let i = 0; i < 6; i++) {
        const [x, z] = [Math.sin(i * 1.05) * 0.08, Math.cos(i * 1.05) * 0.08];
        b.beam([0, 0.88, 0.82], [x, 1.06, 0.82 + z], 0.004, LEAF, { sides: 4 });
        b.box(
          x,
          1.04,
          0.79 + z,
          0.06,
          0.05,
          0.06,
          pickOf(rng, [0xe8c03a, 0xd9483b, 0xf2efe4]),
          "plain",
          0.025,
        );
      }
      for (const side of [-1, 1]) b.tube((side * w) / 3.2, 0.75, 0.62, 0.11, 0.12, 0.012, WHITE);
    },
  };
};

const bed = (w: number): Thing => ({
  name: "bed",
  // The head of a small bed fits below a window.
  ...{ w: w + (w > 1.2 ? 0.96 : 0), d: 2.1, h: w > 1.2 ? 1 : 0.86 },
  solids: [
    box(0, 0, w, 2.1),
    ...(w > 1.2 ? [-1, 1].map((side) => box(side * (w / 2 + 0.25), 0, 0.42, 0.4)) : []),
  ],
  seat: { x: w / 2 - 0.3, z: 1.72, y: 0.5 },
  draw(b, look, rng) {
    const double = w > 1.2;
    b.box(0, 0.1, 0.02, w, 0.22, 2.06, look.wood, "wood", 0.01);
    b.box(0, 0, 0.1, w - 0.2, 0.1, 1.9, look.dark);
    b.box(0, 0.1, 0, w, double ? 0.86 : 0.75, 0.05, look.wood, "wood", 0.015);
    b.box(0, 0.3, 0.06, w - 0.06, 0.2, 1.98, WHITE, "cloth", 0.05);
    b.box(0, 0.36, 0.72, w + 0.02, 0.2, 1.35, look.cloth, "cloth", 0.07);
    b.box(0, 0.47, 0.6, w, 0.1, 0.3, WHITE, "cloth", 0.045);
    for (const x of double ? [-w / 4, w / 4] : [0])
      b.box(x, 0.48, 0.1, 0.66, 0.15, 0.42, WHITE, "cloth", 0.07);
    if (!double) return;
    for (const side of [-1, 1]) {
      const x = side * (w / 2 + 0.25);
      b.box(x, 0.05, 0, 0.42, 0.42, 0.38, look.wood, "wood", 0.008);
      b.box(x, 0.12, 0.38, 0.38, 0.28, 0.012, look.front);
      b.box(x, 0.25, 0.392, 0.08, 0.015, 0.015, STEEL);
      b.tube(x, 0.47, 0.18, 0.05, 0.02, 0.18, look.accent);
      b.tube(x, 0.63, 0.18, 0.12, 0.07, 0.17, 0xffe9c4, "glow");
      if (side > 0) b.box(x - 0.02, 0.47, 0.27, 0.13, 0.03, 0.09, pickOf(rng, BOOKS));
    }
  },
});

/** A desk with a chair; with a screen for work, with paper and pens for homework. */
const desk = (w: number, screen: boolean): Thing => ({
  name: "desk",
  ...{ w, d: 1.15, h: 0.85 },
  solids: [box(0, 0, w, 0.65), box(0, 0.65, 0.5, 0.35)],
  draw(b, look, rng) {
    b.box(0, 0.71, 0, w, 0.03, 0.65, look.wood, "wood", 0.006);
    legs(b, w, 0.65, 0.71, look.dark, 0.05);
    b.box(w / 2 - 0.26, 0.12, 0.06, 0.4, 0.58, 0.52, look.front);
    for (const y of [0.3, 0.49]) b.box(w / 2 - 0.26, y, 0.58, 0.38, 0.006, 0.006, look.dark);
    if (screen) {
      b.box(-0.05, 0.74, 0.12, 0.22, 0.012, 0.16, BLACK);
      b.box(-0.05, 0.75, 0.18, 0.04, 0.1, 0.03, BLACK);
      b.box(-0.05, 0.84, 0.17, 0.54, 0.32, 0.025, BLACK, "plain", 0.006);
      b.box(-0.05, 0.855, 0.196, 0.51, 0.29, 0.003, 0x3c6b8f);
      b.box(-0.05, 0.74, 0.4, 0.42, 0.018, 0.13, 0x3a3d41);
    } else {
      b.box(-0.05, 0.74, 0.28, 0.3, 0.004, 0.22, WHITE);
      b.box(0.02, 0.744, 0.3, 0.2, 0.012, 0.15, pickOf(rng, BOOKS));
    }
    b.tube(-w / 2 + 0.14, 0.74, 0.16, 0.035, 0.035, 0.1, look.accent);
    b.tube(-w / 2 + 0.3, 0.74, 0.14, 0.07, 0.07, 0.015, BLACK);
    b.beam([-w / 2 + 0.3, 0.75, 0.14], [-w / 2 + 0.24, 1.08, 0.12], 0.01, BLACK);
    b.beam([-w / 2 + 0.24, 1.1, 0.12], [-w / 2 + 0.33, 1.02, 0.28], 0.025, look.accent, {
      end: 0.06,
    });
    // An office chair on a cross with rolls.
    b.tube(0, 0.08, 0.75, 0.025, 0.025, 0.36, STEEL);
    for (let i = 0; i < 5; i++) {
      const [s, c] = [Math.sin(i * 1.2566), Math.cos(i * 1.2566)];
      b.beam([0, 0.1, 0.75], [s * 0.26, 0.06, 0.75 + c * 0.26], 0.018, BLACK, { sides: 5 });
    }
    b.box(0, 0.43, 0.53, 0.46, 0.07, 0.44, look.cloth, "cloth", 0.03);
    b.box(0, 0.55, 0.97, 0.42, 0.42, 0.06, look.cloth, "cloth", 0.03);
    b.box(0, 0.44, 0.98, 0.05, 0.2, 0.03, BLACK);
  },
});

const bath: Thing = {
  name: "bath",
  ...{ w: 1.7, d: 0.75, h: 0.6 },
  draw(b) {
    b.box(0, 0, 0, 1.7, 0.5, 0.75, WHITE, "tile");
    // The rim, and inside it the water.
    for (const z of [0, 0.67]) b.box(0, 0.5, z, 1.7, 0.06, 0.08, WHITE, "plain", 0.02);
    for (const x of [-1, 1]) b.box(x * 0.8, 0.5, 0.07, 0.1, 0.06, 0.61, WHITE, "plain", 0.02);
    b.box(0, 0.5, 0.08, 1.5, 0.012, 0.59, 0x9fd0d8);
    b.beam([-0.6, 0.72, 0], [-0.6, 0.72, 0.16], 0.02, STEEL);
    for (const x of [-0.72, -0.48]) b.beam([x, 0.72, 0], [x, 0.72, 0.06], 0.028, STEEL);
    b.box(0.5, 0.512, 0.3, 0.1, 0.07, 0.13, 0xf5cf33, "plain", 0.03);
    b.box(0.5, 0.57, 0.38, 0.06, 0.06, 0.06, 0xf5cf33, "plain", 0.028);
  },
};

const shower: Thing = {
  name: "shower",
  ...{ w: 0.85, d: 0.85, h: 2.1 },
  draw(b) {
    b.box(0, 0, 0, 0.85, 0.08, 0.85, WHITE, "plain", 0.02);
    b.box(0, 0.08, 0.002, 0.85, 2, 0.01, 0xcfe0e3, "tile");
    b.beam([0.2, 1, 0.05], [0.2, 2, 0.05], 0.012, STEEL);
    b.beam([0.2, 2, 0.05], [0.2, 2, 0.3], 0.012, STEEL);
    b.tube(0.2, 1.95, 0.3, 0.09, 0.03, 0.05, STEEL);
    for (const [x, z] of [
      [-0.42, 0.84],
      [0.42, 0.84],
    ] as const)
      b.beam([x, 0.08, z], [x, 2.05, z], 0.014, STEEL, { sides: 6 });
    b.beam([-0.42, 2.05, 0.84], [0.42, 2.05, 0.84], 0.014, STEEL, { sides: 6 });
    // A curtain, half open.
    for (let i = 0; i < 6; i++)
      b.box(-0.39 + i * 0.07, 0.2, 0.82 + 0.02 * (i % 2), 0.065, 1.84, 0.02, 0x7fb2c4, "cloth");
  },
};

const toilet: Thing = {
  name: "toilet",
  ...{ w: 0.5, d: 0.68, h: 0.95 },
  draw(b) {
    b.box(0, 0.42, 0, 0.42, 0.42, 0.17, WHITE, "plain", 0.03);
    b.box(0, 0.84, 0.05, 0.08, 0.015, 0.05, STEEL);
    b.box(0, 0, 0.12, 0.24, 0.32, 0.36, WHITE, "plain", 0.05);
    b.box(0, 0.28, 0.12, 0.37, 0.12, 0.54, WHITE, "plain", 0.055);
    b.box(0, 0.4, 0.15, 0.37, 0.035, 0.5, 0xdfe4e6, "plain", 0.015);
    b.tube(0.23, 0.6, 0.06, 0.05, 0.05, 0.1, 0xfafafa);
  },
};

const basin: Thing = {
  name: "basin",
  ...{ w: 0.65, d: 0.5, h: 1.93 },
  draw(b, look) {
    b.box(0, 0.25, 0, 0.6, 0.5, 0.44, look.front, "plain", 0.01);
    b.box(0, 0.5, 0.44, 0.58, 0.006, 0.006, look.dark);
    b.box(0, 0.75, 0, 0.65, 0.12, 0.5, WHITE, "plain", 0.035);
    b.box(0, 0.868, 0.12, 0.46, 0.004, 0.31, 0xc9d3d6);
    b.beam([0, 0.87, 0.07], [0, 1, 0.07], 0.014, STEEL);
    b.beam([0, 1, 0.07], [0, 0.97, 0.2], 0.012, STEEL);
    b.box(0, 1.15, 0, 0.58, 0.7, 0.015, STEEL);
    b.box(0, 1.17, 0.015, 0.54, 0.66, 0.003, 0xcfe2ea);
    b.tube(0.22, 0.87, 0.08, 0.03, 0.03, 0.09, look.accent);
    b.box(0, 1.88, 0, 0.4, 0.05, 0.08, 0xfff1d6, "glow");
  },
};

const washer: Thing = {
  name: "washing machine",
  ...{ w: 0.6, d: 0.6, h: 0.87 },
  draw(b, look) {
    b.box(0, 0.01, 0, 0.6, 0.84, 0.58, WHITE, "plain", 0.012);
    b.beam([0, 0.42, 0.57], [0, 0.42, 0.6], 0.19, STEEL, { sides: 18 });
    b.beam([0, 0.42, 0.59], [0, 0.42, 0.606], 0.14, SCREEN, { sides: 18 });
    b.box(0.12, 0.74, 0.58, 0.16, 0.05, 0.004, BLACK);
    b.box(-0.1, 0.85, 0.16, 0.3, 0.14, 0.26, look.accent, "cloth", 0.05);
  },
};

const towels: Thing = {
  name: "towels",
  ...{ w: 0.6, d: 0.1, y: 0.9, h: 1.5 },
  draw(b, look) {
    b.beam([-0.28, 1.48, 0.06], [0.28, 1.48, 0.06], 0.01, STEEL, { sides: 6 });
    b.box(-0.12, 0.98, 0.04, 0.26, 0.51, 0.04, look.accent, "cloth", 0.015);
    b.box(0.15, 1.1, 0.04, 0.22, 0.39, 0.04, WHITE, "cloth", 0.015);
  },
};

const fridge: Thing = {
  name: "fridge",
  ...{ w: 0.62, d: 0.66, h: 1.8 },
  draw(b, _look, rng) {
    const colour = pickOf(rng, [WHITE, 0xd2d6d8, 0xb8423a, 0x9ec3b5]);
    b.box(0, 0.03, 0, 0.6, 1.76, 0.6, colour, "plain", 0.02);
    b.box(0, 0.05, 0.6, 0.59, 0.6, 0.04, colour, "plain", 0.018);
    b.box(0, 0.67, 0.6, 0.59, 1.11, 0.04, colour, "plain", 0.018);
    for (const [y, h] of [
      [0.42, 0.18],
      [0.78, 0.3],
    ] as const)
      b.box(-0.24, y, 0.64, 0.02, h, 0.025, STEEL);
    for (let i = 0; i < 4; i++)
      b.box(rng.range(-0.1, 0.2), rng.range(1.1, 1.6), 0.64, 0.08, 0.1, 0.003, pickOf(rng, GOODS));
  },
};

const lamp: Thing = {
  name: "floor lamp",
  ...{ w: 0.4, d: 0.4, h: 1.65 },
  solids: [box(0, 0.08, 0.26, 0.26)],
  draw(b, look) {
    b.tube(0, 0, 0.2, 0.13, 0.12, 0.025, look.dark);
    b.tube(0, 0.02, 0.2, 0.012, 0.012, 1.35, look.dark);
    b.tube(0, 1.33, 0.2, 0.19, 0.12, 0.28, 0xffe6bd, "glow");
  },
};

/** Coats on hooks, with shoes below. */
const coats = (w: number, small: boolean): Thing => ({
  name: "coat hooks",
  ...{ w, d: small ? 0.36 : 0.32, h: small ? 1.45 : 1.8 },
  draw(b, look, rng) {
    const top = small ? 1.3 : 1.66;
    b.box(0, top, 0, w, 0.1, 0.025, look.wood, "wood");
    b.box(0, 0.3, 0.02, w, 0.035, 0.3, look.wood, "wood", 0.006);
    for (const x of [-1, 1]) b.box(x * (w / 2 - 0.04), 0, 0.04, 0.04, 0.3, 0.26, look.dark);
    const count = Math.floor(w / 0.24);
    for (let i = 0; i < count; i++) {
      const x = -w / 2 + ((i + 0.5) * w) / count;
      b.beam([x, top + 0.04, 0.02], [x, top + 0.06, 0.08], 0.01, STEEL, { sides: 5 });
      if (rng.next() < 0.62) {
        const [colour, long] = [
          pickOf(rng, [0x2f4d73, 0xb23b33, 0x4a5a3a, 0x6b5745, 0xd9a13a, 0x5b6167, 0x7a4c7d]),
          (small ? 0.55 : 0.85) * rng.range(0.8, 1),
        ];
        b.box(x, top + 0.02 - long, 0.04, 0.24, long, 0.13, colour, "cloth", 0.05);
        b.box(x, top - 0.12, 0.03, 0.16, 0.16, 0.12, colour, "cloth", 0.05);
      }
      if (rng.next() < 0.6)
        for (const s of [-1, 1])
          b.box(
            x + s * 0.05,
            0.001,
            0.06,
            0.08,
            0.09,
            0.24,
            pickOf(rng, [BLACK, 0x7a4b2c, WHITE]),
            "plain",
            0.03,
          );
    }
  },
});

const mirror: Thing = {
  name: "mirror",
  ...{ w: 0.5, d: 0.03, y: 0.7, h: 1.9 },
  draw(b, look) {
    b.box(0, 0.7, 0, 0.5, 1.2, 0.025, look.wood, "wood", 0.006);
    b.box(0, 0.74, 0.025, 0.42, 1.12, 0.003, 0xbfd3dc);
  },
};

const clock: Thing = {
  name: "clock",
  ...{ w: 0.34, d: 0.05, y: 1.9, h: 2.24 },
  draw(b, look) {
    b.beam([0, 2.07, 0], [0, 2.07, 0.035], 0.16, look.dark, { sides: 20 });
    b.beam([0, 2.07, 0.03], [0, 2.07, 0.038], 0.14, WHITE, { sides: 20 });
    b.beam([0, 2.07, 0.042], [0, 2.17, 0.042], 0.006, BLACK, { sides: 4 });
    b.beam([0, 2.07, 0.042], [0.06, 2.04, 0.042], 0.008, BLACK, { sides: 4 });
  },
};

const carpet = (w: number, d: number): Thing => ({
  name: "carpet",
  ...{ w, d, h: 0.014, solids: [] },
  draw(b, look) {
    b.box(0, 0.001, 0, w, 0.01, d, look.accent, "cloth");
    b.box(0, 0.002, 0.08, w - 0.16, 0.011, d - 0.16, 0xe6ddc8, "cloth");
    b.box(0, 0.003, 0.14, w - 0.28, 0.012, d - 0.28, look.cloth, "cloth");
  },
});

/** A long red carpet. */
const runner = (w: number, d: number): Thing => ({
  name: "carpet",
  ...{ w, d, h: 0.014, solids: [] },
  draw(b) {
    b.box(0, 0.001, 0, w, 0.01, d, 0x8c2f2b, "cloth");
    for (const x of [-1, 1])
      b.box(x * (w / 2 - 0.09), 0.002, 0, 0.05, 0.0105, d, 0xc9a24a, "cloth");
  },
});

/** A bicycle along the wall. */
const bicycle: Thing = {
  name: "bicycle",
  ...{ w: 1.75, d: 0.5, h: 1.05 },
  draw(b, look, rng) {
    const [z, r, colour] = [0.24, 0.33, pickOf(rng, [0xc23b30, 0x2f6aa0, 0x3c7a53, look.accent])];
    const wheel = (x: number) => {
      const n = 18;
      for (let i = 0; i < n; i++) {
        const [a, c] = [(i / n) * 2 * Math.PI, ((i + 1) / n) * 2 * Math.PI];
        const on = (t: number, q: number) =>
          [x + Math.cos(t) * q, 0.34 + Math.sin(t) * q, z] as const;
        b.beam(on(a, r), on(c, r), 0.02, BLACK, { sides: 6 });
        if (i % 2 === 0) b.beam(on(a, 0.03), on(a, r), 0.003, STEEL, { sides: 3 });
      }
      b.beam([x, 0.34, z - 0.05], [x, 0.34, z + 0.05], 0.025, STEEL);
    };
    wheel(-0.53);
    wheel(0.53);
    const [back, front, crank, seat, head] = [
      [-0.53, 0.34, z],
      [0.53, 0.34, z],
      [-0.08, 0.3, z],
      [-0.22, 0.82, z],
      [0.38, 0.86, z],
    ] as const;
    for (const [p, q] of [
      [back, crank],
      [back, seat],
      [crank, seat],
      [crank, head],
      [seat, head],
      [head, front],
    ] as const)
      b.beam(p, q, 0.017, colour);
    b.beam(seat, [-0.25, 0.94, z], 0.013, STEEL);
    b.box(-0.26, 0.93, z - 0.07, 0.26, 0.05, 0.14, BLACK, "cloth", 0.024);
    b.beam(head, [0.35, 1.02, z], 0.013, STEEL);
    b.beam([0.33, 1.02, z - 0.23], [0.33, 1.02, z + 0.23], 0.013, STEEL);
    b.beam([-0.08, 0.3, z - 0.02], [-0.08, 0.3, z + 0.02], 0.09, STEEL, { sides: 14 });
    b.beam([-0.08, 0.3, z + 0.04], [0.02, 0.16, z + 0.04], 0.01, BLACK);
    b.box(0.04, 0.14, z + 0.04, 0.09, 0.02, 0.08, BLACK);
  },
};

const workbench: Thing = {
  name: "workbench",
  ...{ w: 1.7, d: 0.65, h: 1.9 },
  draw(b, _look, rng) {
    b.box(0, 0.82, 0, 1.7, 0.07, 0.65, 0xb98452, "wood", 0.006);
    legs(b, 1.66, 0.6, 0.82, 0x6d4526, 0.08);
    b.box(0, 0.25, 0.05, 1.5, 0.03, 0.5, 0xb98452, "wood");
    row(b, -0.7, 0.7, 0.28, 0.12, 0.3, 0.36, [0xb23b33, 0x3f6d8c, 0xb98d5c], rng, [0.25, 0.4]);
    // Tools on a board.
    b.box(0, 1.05, 0, 1.6, 0.85, 0.02, 0xcfae7a, "wood");
    for (let i = 0; i < 7; i++) {
      const [x, y] = [-0.66 + i * 0.22, 1.7];
      b.beam(
        [x, y, 0.035],
        [x, y - rng.range(0.25, 0.45), 0.035],
        0.012,
        i % 2 ? 0xb23b33 : 0x8a5a2f,
        { sides: 6 },
      );
      if (i % 3 === 0) b.box(x, y, 0.02, 0.13, 0.05, 0.035, STEEL);
      else if (i % 3 === 1) b.box(x, y - 0.02, 0.02, 0.06, 0.09, 0.02, STEEL);
      else b.tube(x, y, 0.035, 0.03, 0.03, 0.05, STEEL, "plain", 6);
    }
    b.box(0.6, 0.89, 0.38, 0.14, 0.13, 0.22, 0x3f6d8c, "plain", 0.02);
    b.box(-0.45, 0.89, 0.2, 0.42, 0.18, 0.22, 0xb23b33, "plain", 0.02);
  },
};

const tyres: Thing = {
  name: "tyres",
  ...{ w: 0.7, d: 0.7, h: 0.85 },
  draw(b) {
    for (let i = 0; i < 4; i++) {
      b.tube(0, i * 0.2, 0.35, 0.29, 0.32, 0.1, BLACK, "plain", 18);
      b.tube(0, i * 0.2 + 0.1, 0.35, 0.32, 0.29, 0.09, BLACK, "plain", 18);
      b.tube(0, i * 0.2 + 0.185, 0.35, 0.18, 0.18, 0.007, STEEL, "plain", 18);
    }
  },
};

const mower: Thing = {
  name: "lawn mower",
  ...{ w: 0.55, d: 1.1, h: 0.95 },
  draw(b) {
    b.box(0, 0.12, 0.45, 0.46, 0.14, 0.6, 0x3f8a46, "plain", 0.05);
    b.box(0, 0.24, 0.6, 0.26, 0.16, 0.3, BLACK, "plain", 0.05);
    for (const x of [-1, 1]) {
      for (const z of [0.52, 0.96])
        b.beam([x * 0.22, 0.11, z], [x * 0.27, 0.11, z], 0.11, BLACK, { sides: 12 });
      b.beam([x * 0.18, 0.2, 0.48], [x * 0.18, 0.92, 0.06], 0.012, STEEL, { sides: 6 });
    }
    b.beam([-0.2, 0.92, 0.06], [0.2, 0.92, 0.06], 0.016, BLACK, { sides: 6 });
  },
};

const ladder: Thing = {
  name: "ladder",
  ...{ w: 0.45, d: 0.35, h: 2.1 },
  draw(b) {
    for (const x of [-1, 1])
      b.beam([x * 0.19, 0, 0.32], [x * 0.17, 2.1, 0.04], 0.018, STEEL, { sides: 6 });
    for (let i = 1; i < 8; i++)
      b.beam(
        [-0.19, i * 0.26, 0.32 - i * 0.035],
        [0.19, i * 0.26, 0.32 - i * 0.035],
        0.012,
        STEEL,
        { sides: 6 },
      );
  },
};

const letterboxes: Thing = {
  name: "letter boxes",
  ...{ w: 1.2, d: 0.26, y: 0.95, h: 1.65 },
  draw(b, _look, rng) {
    for (let i = 0; i < 8; i++) {
      const [x, y] = [-0.45 + (i % 4) * 0.3, 0.97 + (i > 3 ? 0.34 : 0)];
      b.box(x, y, 0, 0.29, 0.33, 0.18, 0xc7cbcd);
      b.box(x, y + 0.24, 0.18, 0.2, 0.03, 0.004, BLACK);
      b.box(x, y + 0.13, 0.18, 0.12, 0.035, 0.004, WHITE);
      if (rng.next() < 0.3) b.box(x, y + 0.22, 0.16, 0.16, 0.05, 0.1, pickOf(rng, GOODS));
    }
  },
};

/** A counter in front of a case with a place for the person who sells. */
const counter = (w: number, goods: "bakery" | "supermarket" | "pharmacy" | "workshop"): Thing => {
  const back = shelf(
    "",
    w,
    2,
    0.38,
    5,
    { bakery: "bread", pharmacy: "drawers", supermarket: "goods", workshop: "boxes" }[
      goods
    ] as "bread",
  );
  return {
    name: "counter",
    ...{ w, d: 1.95, h: 2 },
    solids: [box(0, 0, w, 0.38), box(0, 1.25, w, 0.7)],
    seat: { x: -w * 0.18, z: 0.8, y: 0 },
    draw(b, look, rng) {
      back.draw(b, look, rng);
      b.box(0, 0, 1.3, w, 0.9, 0.6, look.wood, "wood");
      b.box(0, 0.12, 1.9, w - 0.1, 0.66, 0.015, look.front);
      b.box(0, 0.9, 1.25, w, 0.045, 0.7, look.dark, "wood", 0.01);
      const till = -w * 0.38;
      b.box(till, 0.945, 1.42, 0.34, 0.1, 0.36, BLACK, "plain", 0.02);
      b.box(till, 1.04, 1.52, 0.28, 0.2, 0.03, BLACK);
      if (goods === "bakery") {
        // Cakes and pretzels under glass bars.
        const [from, to] = [-w * 0.05, w / 2 - 0.05];
        for (const x of [from, to])
          for (const z of [1.3, 1.88]) b.beam([x, 0.94, z], [x, 1.3, z], 0.01, STEEL, { sides: 5 });
        b.box((from + to) / 2, 1.3, 1.28, to - from + 0.04, 0.025, 0.62, STEEL);
        for (let x = from + 0.13; x < to - 0.1; x += 0.24)
          for (const z of [1.36, 1.62]) {
            b.box(x, 0.945, z, 0.2, 0.012, 0.2, WHITE);
            b.box(
              x,
              0.957,
              z + 0.02,
              0.15,
              rng.range(0.05, 0.1),
              0.15,
              pickOf(rng, [0xd99a4e, 0xf3dfd0, 0x5a3020, 0xc4585f, 0xc98a45]),
              "plain",
              0.03,
            );
          }
      } else {
        row(b, w * 0.05, w * 0.42, 0.945, 1.5, 0.16, 0.2, GOODS, rng, [0.1, 0.16]);
      }
    },
  };
};

/** A shelf with goods on both sides. */
const gondola = (w: number): Thing => {
  const half = shelf("", w, 1.45, 0.42, 4, "goods");
  return {
    name: "goods shelf",
    ...{ w, d: 0.84, h: 1.45 },
    draw(b, look, rng) {
      half.draw(b.shift(0, 0.42), look, rng);
      half.draw(b.shift(0, 0.42, true), look, rng);
      b.shift(0, 0);
    },
  };
};

const cooler: Thing = {
  name: "cooler",
  ...{ w: 1.3, d: 0.7, h: 2 },
  draw(b, look) {
    b.box(0, 0, 0, 1.3, 0.3, 0.68, 0x3a4147);
    b.box(0, 1.85, 0, 1.3, 0.15, 0.68, look.accent);
    b.box(0, 0.3, 0, 1.3, 1.55, 0.05, WHITE);
    for (const x of [-1, 0, 1]) b.box(x * 0.63, 0.3, 0.05, 0.04, 1.55, 0.6, 0x3a4147);
    for (let i = 0; i < 4; i++) {
      b.box(0, 0.32 + i * 0.38, 0.05, 1.24, 0.02, 0.5, STEEL);
      for (let x = -0.56; x < 0.6; x += 0.093)
        if (Math.abs(x) > 0.05)
          b.tube(
            x,
            0.34 + i * 0.38,
            0.42,
            0.034,
            0.028,
            0.24,
            GOODS[(i * 3 + Math.floor((x + 1) * 4)) % 8] as number,
            "plain",
            8,
          );
    }
    b.box(0, 1.8, 0.4, 1.2, 0.03, 0.05, 0xf4fbff, "glow");
  },
};

/** A desk for two pupils with their chairs; they look along -z to the board. */
const schoolDesk: Thing = {
  name: "school desk",
  ...{ w: 1.3, d: 1.05, h: 0.85 },
  solids: [box(0, 0, 1.3, 0.55), box(0, 0.55, 1.05, 0.3)],
  draw(b, look, rng) {
    b.box(0, 0.68, 0, 1.3, 0.03, 0.55, 0xd9b787, "wood", 0.006);
    for (const x of [-1, 1]) {
      b.beam([x * 0.58, 0, 0.06], [x * 0.58, 0.68, 0.1], 0.016, STEEL, { sides: 6 });
      b.beam([x * 0.58, 0, 0.5], [x * 0.58, 0.68, 0.45], 0.016, STEEL, { sides: 6 });
      chair(b, x * 0.32, 0.9, STEEL, look.accent, true);
      if (rng.next() < 0.6) b.box(x * 0.32, 0.71, 0.18, 0.2, 0.012, 0.27, pickOf(rng, BOOKS));
      if (rng.next() < 0.35)
        b.box(x * 0.52, 0.02, 0.62, 0.16, 0.36, 0.28, pickOf(rng, GOODS), "cloth", 0.06);
    }
  },
};

const board: Thing = {
  name: "blackboard",
  ...{ w: 3, d: 0.09, y: 0.85, h: 2.15 },
  draw(b) {
    b.box(0, 0.85, 0, 3, 1.25, 0.04, 0x8f969b);
    const [u0, u1] = [(PICTURES - 0.98) / PICTURES, (PICTURES - 0.02) / PICTURES];
    b.face(
      [
        [-1.46, 0.89, 0.042],
        [1.46, 0.89, 0.042],
        [1.46, 2.06, 0.042],
        [-1.46, 2.06, 0.042],
      ],
      0xffffff,
      {
        stuff: "art",
        uv: [
          [u0, 0.02],
          [u1, 0.02],
          [u1, 0.98],
          [u0, 0.98],
        ],
      },
    );
    b.box(0, 0.84, 0.03, 3, 0.02, 0.07, STEEL);
    for (const x of [-0.5, -0.42, 0.7]) b.box(x, 0.86, 0.05, 0.06, 0.015, 0.015, WHITE);
    b.box(0.9, 0.86, 0.045, 0.14, 0.05, 0.05, 0xe5c04a, "cloth", 0.02);
  },
};

const teacherDesk: Thing = {
  name: "teacher's desk",
  ...{ w: 1.5, d: 0.7, h: 0.85 },
  draw(b, look, rng) {
    table(b, 1.5, 0.7, 0.75, look.wood);
    b.box(0, 0.25, 0.62, 1.36, 0.45, 0.02, look.wood, "wood");
    row(b, -0.6, -0.2, 0.75, 0.2, 0.26, 0.2, BOOKS, rng, [0.03, 0.05]);
    b.tube(0.55, 0.75, 0.3, 0.05, 0.04, 0.09, look.accent);
    b.box(0.35, 0.75, 0.25, 0.07, 0.07, 0.07, 0xc8322b, "plain", 0.03);
    b.box(0.05, 0.75, 0.2, 0.3, 0.01, 0.22, WHITE);
  },
};

const conference = (chairs: number): Thing => ({ ...dining(chairs), name: "meeting table" });

const pew = (w: number): Thing => ({
  name: "pew",
  ...{ w, d: 0.75, h: 0.95 },
  draw(b, look) {
    b.box(0, 0.42, 0.22, w - 0.06, 0.04, 0.4, look.wood, "wood", 0.008);
    b.box(0, 0.42, 0.62, w - 0.06, 0.5, 0.04, look.wood, "wood", 0.008);
    b.box(0, 0.12, 0.7, w - 0.06, 0.04, 0.05, look.wood, "wood");
    for (const x of [-1, 1])
      b.box(x * (w / 2 - 0.03), 0, 0.2, 0.06, 0.95, 0.48, look.dark, "wood", 0.012);
  },
});

const altar: Thing = {
  name: "altar",
  ...{ w: 4.2, d: 2.3, h: 4.4 },
  draw(b, look) {
    b.box(0, 0, 0, 4.2, 0.15, 2.3, 0xcfc8ba, "tile");
    b.box(0, 0.15, 0, 3.6, 0.15, 1.9, 0xd8d2c4, "tile");
    b.box(0, 0.3, 0.75, 1.9, 0.85, 0.7, 0xb8ad9a, "plain", 0.02);
    b.box(0, 1.15, 0.7, 2.1, 0.07, 0.8, 0xe8e2d4, "plain", 0.015);
    b.box(0, 0.75, 0.68, 0.7, 0.48, 0.84, WHITE, "cloth", 0.01);
    for (const x of [-0.8, 0.8]) {
      b.tube(x, 1.22, 1.05, 0.07, 0.03, 0.12, 0xc9a227);
      b.tube(x, 1.34, 1.05, 0.03, 0.03, 0.3, WHITE);
      b.tube(x, 1.64, 1.05, 0.016, 0.001, 0.06, 0xffc85a, "glow", 8);
    }
    // The cross on the wall in front of a golden panel.
    b.box(0, 1.7, 0.02, 1.8, 2.6, 0.05, 0xc9a24a, "plain", 0.02);
    b.box(0, 1.95, 0.08, 0.16, 2.1, 0.08, look.dark, "wood", 0.01);
    b.box(0, 3.2, 0.08, 1.1, 0.16, 0.08, look.dark, "wood", 0.01);
    for (const x of [-1.5, 1.5]) {
      b.tube(x, 0.3, 1.2, 0.11, 0.16, 0.3, POT);
      for (let i = 0; i < 9; i++)
        b.box(
          x + 0.13 * Math.sin(i * 2.4),
          0.6 + 0.05 * (i % 4),
          1.15 + 0.13 * Math.cos(i * 2.4),
          0.1,
          0.1,
          0.1,
          i % 3 ? LEAF : 0xf3efe2,
          "plain",
          0.04,
        );
    }
  },
};

/** A picture of the way of the cross. */
const station: Thing = {
  name: "station of the cross",
  ...{ w: 0.9, d: 0.06, y: 1.2, h: 2.1 },
  draw(b, look) {
    b.box(0, 1.2, 0, 0.56, 0.8, 0.03, look.dark, "wood", 0.006);
    b.box(0, 1.24, 0.025, 0.48, 0.72, 0.01, 0xc9a24a);
    b.box(0, 1.3, 0.03, 0.06, 0.58, 0.02, look.dark, "wood");
    b.box(0, 1.66, 0.03, 0.32, 0.06, 0.02, look.dark, "wood");
    b.box(0, 2.0, 0, 0.18, 0.08, 0.03, look.dark, "wood", 0.006);
  },
};

const lectern: Thing = {
  name: "lectern",
  ...{ w: 0.6, d: 0.5, h: 1.25 },
  draw(b, look) {
    b.box(0, 0, 0.05, 0.5, 0.06, 0.4, look.dark, "wood");
    b.box(0, 0.06, 0.15, 0.2, 0.98, 0.18, look.wood, "wood", 0.01);
    b.box(0, 1.04, 0, 0.55, 0.05, 0.42, look.wood, "wood", 0.01);
    b.box(0, 1.09, 0.08, 0.38, 0.035, 0.26, WHITE);
  },
};

const toys: Thing = {
  name: "toys",
  ...{ w: 0.8, d: 0.45, h: 0.6 },
  draw(b, _look, rng) {
    b.box(-0.12, 0, 0.02, 0.52, 0.32, 0.38, 0xd9b787, "wood", 0.01);
    for (let i = 0; i < 7; i++)
      b.box(
        -0.3 + (i % 4) * 0.12,
        0.3 + 0.05 * (i % 2),
        0.08 + 0.13 * (i % 3),
        0.1,
        0.1,
        0.1,
        pickOf(rng, GOODS),
        "plain",
        i % 2 ? 0.045 : 0.008,
      );
    // A teddy bear beside the box.
    const fur = 0xa9713d;
    b.box(0.28, 0.02, 0.08, 0.2, 0.22, 0.17, fur, "cloth", 0.08);
    b.box(0.28, 0.21, 0.09, 0.17, 0.16, 0.15, fur, "cloth", 0.07);
    for (const x of [-1, 1]) {
      b.box(0.28 + x * 0.07, 0.33, 0.13, 0.06, 0.06, 0.04, fur, "cloth", 0.02);
      b.box(0.28 + x * 0.08, 0.01, 0.2, 0.08, 0.08, 0.16, fur, "cloth", 0.035);
      b.box(0.28 + x * 0.035, 0.3, 0.238, 0.018, 0.018, 0.006, BLACK);
    }
  },
};

const bin: Thing = {
  name: "bin",
  ...{ w: 0.32, d: 0.32, h: 0.4 },
  draw: (b) => b.tube(0, 0, 0.16, 0.11, 0.14, 0.38, 0x6d7478),
};

const pram: Thing = {
  name: "pram",
  ...{ w: 0.95, d: 0.6, h: 1.05 },
  draw(b, look) {
    for (const x of [-0.3, 0.3])
      for (const z of [0.1, 0.5])
        b.beam([x, 0.13, z - 0.02], [x, 0.13, z + 0.02], 0.13, BLACK, { sides: 12 });
    b.beam([-0.3, 0.13, 0.1], [0.3, 0.5, 0.1], 0.012, STEEL);
    b.beam([0.3, 0.13, 0.5], [-0.3, 0.5, 0.5], 0.012, STEEL);
    b.box(-0.02, 0.45, 0.1, 0.76, 0.26, 0.4, look.cloth, "cloth", 0.09);
    b.box(-0.22, 0.6, 0.1, 0.36, 0.34, 0.4, look.accent, "cloth", 0.12);
    for (const z of [0.12, 0.48]) b.beam([0.3, 0.5, z], [0.46, 1, z], 0.011, STEEL);
    b.beam([0.46, 1, 0.1], [0.46, 1, 0.5], 0.015, BLACK);
  },
};

export const THINGS = {
  altar,
  armchair,
  basin,
  bath,
  bed,
  bicycle,
  bin,
  board,
  bookcase: (w: number) => shelf("bookcase", w, 2, 0.3, 6, "books"),
  carpet,
  chest: cupboard("chest", 1, 0.85, 0.42, 2),
  clock,
  coats,
  conference,
  cooler,
  counter,
  desk,
  dining,
  fridge,
  gondola,
  kitchen,
  ladder,
  lamp,
  lectern,
  letterboxes,
  lowcase: (w: number) => shelf("low bookcase", w, 0.88, 0.3, 2, "books"),
  mirror,
  mower,
  pew,
  picture,
  plant,
  pram,
  runner,
  schoolDesk,
  station,
  shoes: cupboard("shoe cupboard", 0.8, 0.85, 0.28, 2),
  shower,
  sofa,
  store: (w: number) => shelf("store shelf", w, 1.95, 0.45, 4, "boxes"),
  teacherDesk,
  television,
  toilet,
  towels,
  toys,
  tyres,
  wallshelf: (w: number) => shelf("goods shelf", w, 2, 0.42, 5, "goods"),
  wardrobe: (w: number) => cupboard("wardrobe", w, 2.1, 0.6, Math.round(w / 0.5)),
  washer,
  workbench,
} as const;
