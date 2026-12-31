// SPDX-License-Identifier: GPL-3.0-or-later
// The search for a free place in a flat, empty world, for the tests of who uses it.
import { createCarCollisionGrid, type CarCollisionGrid } from "../../../src/car/collision";
import { createParking } from "../../../src/game/parking";
import type { Circle } from "../../../src/game/worldArea";
import type { RoadGraph } from "../../../src/npc/graph";
import type { StreetLine } from "../../../src/signs/streetLookup";
import type { NoteId, NoteText } from "../../../src/ui/notes";

export interface FlatField {
  readonly graph?: RoadGraph | undefined;
  readonly grid?: () => CarCollisionGrid;
  readonly circles?: readonly Circle[];
  readonly inHouse?: (x: number, z: number) => boolean;
  readonly heightAt?: (x: number, z: number) => number;
  readonly surfaceAt?: (x: number, z: number) => string;
  readonly streets?: readonly StreetLine[];
  readonly show?: (id: NoteId, text: NoteText, ms?: number) => void;
  /** Without a clock that moves, a search ends in its first part. */
  readonly now?: () => number;
  readonly picture?: () => Promise<unknown>;
}

/** The ponds, the tracks and the garage of the real map hold here too; none is within 200 m of 0, 0. */
export function flatParking(field: FlatField = {}) {
  const empty = createCarCollisionGrid([]);
  const { surfaceAt } = field;
  return createParking(
    {
      world: {
        heightAt: field.heightAt ?? (() => 0),
        area: { circles: field.circles ?? [[0, 0, 20_000]] },
        collider: { insideFootprint: field.inHouse ?? (() => false) },
        roads: surfaceAt && { surfaceAt },
      },
    },
    {
      ...{ graph: field.graph, grid: field.grid ?? (() => empty), streets: field.streets ?? [] },
      ...{ notes: { show: field.show ?? (() => undefined) }, now: field.now ?? (() => 0) },
      picture: field.picture ?? (() => Promise.resolve()),
    },
  );
}

/** A clock that goes on by so many ms with each look. */
export function ticking(ms: number): () => number {
  let time = 0;
  return () => (time += ms);
}
