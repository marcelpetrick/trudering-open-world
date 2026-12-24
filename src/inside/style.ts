// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-065: the colours, floors and wallpapers of a house, from its seed. */
import { createRng, mixSeed, type Rng } from "../npc/rng";
import type { Stuff } from "./brush";
import type { Look } from "./catalogue";
import type { Plan, Room, RoomKind } from "./plan";
import { PAPERS } from "./textures";

/** Wall colours for rooms to live in, and the quiet ones for all the others. */
export const WALLS = [
  0xf4e6c8, 0xcfdcb8, 0xbcd3e0, 0xeec9a6, 0xe0cbdb, 0xf2da86, 0xaecbb8, 0xe0ab94, 0xf5f2ea,
  0x9dbace,
] as const;
export const FLOORS: readonly { readonly stuff: Stuff; readonly colour: number }[] = [
  { stuff: "planks", colour: 0xcf9f68 },
  { stuff: "planks", colour: 0x8f5f3a },
  { stuff: "planks", colour: 0xe0c49a },
  { stuff: "planks", colour: 0xa97a52 },
  { stuff: "cloth", colour: 0xa9a094 },
  { stuff: "cloth", colour: 0x7d8f99 },
  { stuff: "tile", colour: 0xd9d3c6 },
  { stuff: "tile", colour: 0xb7694a },
  { stuff: "tile", colour: 0x9fa6a8 },
];

export interface RoomStyle {
  readonly wall: number;
  readonly paper: Stuff;
  readonly floor: { readonly stuff: Stuff; readonly colour: number };
  readonly ceiling: number;
  /** A painted or tiled lower part of the walls. */
  readonly band?: { readonly high: number; readonly colour: number; readonly stuff: Stuff };
}

const pick = <T>(rng: Rng, list: readonly T[]) => list[rng.int(list.length)] as T;
const WET: readonly RoomKind[] = ["bath", "kitchen"];
const PUBLIC: readonly RoomKind[] = ["corridor", "classroom", "office", "meeting", "stairwell"];

export function createStyle({ facts }: Plan) {
  const rng = createRng(mixSeed(facts.seed, 3));
  const woods = pick(
    rng,
    (
      [
        [0x8a5a38, 0x4d3020],
        [0xb98452, 0x6d4526],
        [0x9a6b44, 0x3b3330],
        [0xd8b68a, 0x8c6a47],
        [0xe9e4da, 0x8b8578],
      ] as const
    ).slice(0, facts.kind === "church" ? 3 : 5),
  );
  const look: Look = {
    wood: woods[0],
    dark: woods[1],
    cloth: pick(
      rng,
      [0x5f7f8c, 0x8c9a6b, 0xb98a5e, 0x6b7285, 0xa65d50, 0x8d8a83, 0x4f6d63, 0xc7b492],
    ),
    accent: pick(rng, [0xc4513b, 0xd99a2b, 0x3e7f8c, 0x7a9a4a, 0x9c5a7c, 0x35506e, 0xd97f4f]),
    front: pick(rng, [0xf3f1ec, 0xe9e2d0, 0xc9d6cf, 0xb8c4cc, 0xdcc6a4]),
  };
  const main = pick(rng, FLOORS.slice(0, 4));
  const rooms = new Map<Room, RoomStyle>();
  return {
    look,
    pattern: rng.int(PAPERS),
    /** The style of a room; the same for each call with the same room. */
    of(room: Room): RoomStyle {
      const known = rooms.get(room);
      if (known) return known;
      const { kind } = room;
      const plain: RoomStyle = {
        wall: pick(rng, WALLS),
        paper: rng.next() < 0.55 ? "paper" : "plain",
        floor: rng.next() < 0.75 ? main : pick(rng, FLOORS.slice(4, 6)),
        ceiling: 0xfbfaf6,
      };
      let style = plain;
      if (WET.includes(kind)) {
        const tiles = pick(rng, [0xf4f6f5, 0xcfe3e6, 0xe9e1cd, 0xbfd6c8]);
        style = { ...plain, paper: "plain", floor: pick(rng, FLOORS.slice(6)) };
        if (kind === "bath")
          style = { ...style, band: { high: 1.95, colour: tiles, stuff: "tile" } };
      } else if (PUBLIC.includes(kind) || (kind === "landing" && facts.kind === "flats")) {
        const colour = pick(rng, [0x9fc0c9, 0xb9cf9b, 0xe3c07a, 0xd9a48c]);
        style = {
          ...{ ...plain, wall: 0xf5f2ea, paper: "plain" },
          floor: pick(
            rng,
            kind === "office" ? FLOORS.slice(4, 6) : ([FLOORS[6], FLOORS[8]] as typeof FLOORS),
          ),
          band: { high: 1.2, colour, stuff: "plain" },
        };
      } else if (kind === "shop") {
        style = {
          ...plain,
          wall: 0xf7f3e8,
          paper: "plain",
          floor: pick(rng, facts.goods === "workshop" ? FLOORS.slice(8) : FLOORS.slice(6)),
        };
        if (rng.next() < 0.7)
          style = {
            ...style,
            band: { high: 1.2, colour: pick(rng, WALLS.slice(1, 8)), stuff: "plain" },
          };
      } else if (kind === "nave") {
        style = {
          ...{ wall: 0xf1ead9, paper: "plain", ceiling: 0xb58a5c },
          floor: { stuff: "tile", colour: 0xc9bfae },
        };
      } else if (kind === "shed") {
        style = {
          ...{ wall: 0xd9d7d0, paper: "plain", ceiling: 0xcfc9bd },
          floor: { stuff: "plain", colour: 0xa3a29c },
        };
      }
      rooms.set(room, style);
      return style;
    },
  };
}
export type Style = ReturnType<typeof createStyle>;
