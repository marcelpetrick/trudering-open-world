// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: one step of the streets. It runs once for everybody, however many play, and gets the list of
 * the players. The names of the streets can follow one player only: the one who is nearest to the eye.
 * The people and the traffic are in crowd.ts.
 */
import { nearestPlayer, type Player } from "../players/player";
import type { installStreetSigns } from "../signs/wire";
import type { StreetLife } from "../street";

type Signs = Awaited<ReturnType<typeof installStreetSigns>>;

export interface StreetsNow {
  readonly players: readonly Player[];
  /** The place of the camera. */
  readonly eye: Parameters<Signs["update"]>[0];
  /** The simulated seconds, and the clock of the lights (ms), which a scene turns by hand. */
  readonly seconds: number;
  readonly now: number;
  /** The clock of the browser (ms). */
  readonly clock: number;
}

/** The posts with the names of the streets, and the lights at the junctions. */
export function stepStreets(
  { signs, streetLife }: { signs: Pick<Signs, "update">; streetLife: StreetLights | undefined },
  { players, eye, seconds, now, clock }: StreetsNow,
) {
  const { mode, walker, car, flight } = nearestPlayer(players, eye).play;
  signs.update(eye, mode.ground, walker, car, flight?.plane, clock);
  streetLife?.update(seconds, now);
}
type StreetLights = Pick<StreetLife, "update">;
