// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: the search for a free place (parking.ts) and the drive of a called car (call.ts) are not in
 * the code of the start. They load beside it, as the player can ask for them with the first key. After a
 * failed load the next wish loads again.
 */
import { createLater } from "../guard/later";
import { messageOf } from "../guard/parts";
import type { RoadGraph } from "../npc/graph";
import { createRoads } from "../police/route";
import { createStreetLookup } from "../signs/streetLookup";
import type { Parking, ParkingGame, ParkingOptions } from "./parking";

/** The code that comes later. */
type PlacesCode = typeof import("./places");
export type Places = Parking & Pick<PlacesCode, "createCarCaller">;

export interface LateParkingOptions extends Omit<ParkingOptions, "roads" | "streetAt"> {
  readonly missing: (text: string) => void;
  /** The tests bring code of their own. */
  readonly code?: () => Promise<PlacesCode>;
}

export function createLateParking(game: ParkingGame, options: LateParkingOptions) {
  const { missing, code = () => import("./places"), ...rest } = options;
  // Made while the world loads: together they take longer than a picture has.
  const made = {
    roads: createRoads((rest.graph ?? { lanes: [] }) as RoadGraph),
    streetAt: createStreetLookup(rest.streets),
  };
  const later = createLater<Places>({
    async load() {
      const { createParking, createCarCaller } = await code();
      return { ...createParking(game, { ...rest, ...made }), createCarCaller };
    },
    failed: (error) => {
      missing(`The search for a free place does not load: ${messageOf(error)}`);
    },
  });
  void later.ahead();
  return {
    /** The search, once it has loaded. */
    get now() {
      return later.now;
    },
    /** Waits for the search; false when it did not load. The next call tries again. */
    async load(): Promise<boolean> {
      await later.ahead();
      return later.now !== undefined;
    },
  };
}
export type LateParking = ReturnType<typeof createLateParking>;
