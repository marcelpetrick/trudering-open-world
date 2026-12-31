// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: the driving of the police cars (squad.ts, drive.ts, detour.ts, ahead.ts) is not in the code of
 * the start, as only a chase needs it. It loads beside the world, which takes much longer, so it is there
 * before the first picture. When it did not load, a chase asks for it again: the police cars come as soon
 * as it is there (REQ-080).
 */
import { createLater } from "../guard/later";
import { messageOf } from "../guard/parts";
import type { PoliceWorld } from "./drive";
import type { ChaseSquad } from "./patrol";
import { steps } from "./rules";
import type { Squad } from "./squad";

type SquadCode = Pick<typeof import("./squad"), "createSquad">;

/** A chase without police cars asks for the file at its start, and again after so many seconds. */
export const ASK_AGAIN = 10;

/** Loads the file. The result comes also without it. */
export async function loadSquad(
  missing: (text: string) => void,
  load: () => Promise<SquadCode> = () => import("./squad"),
) {
  const code = createLater<SquadCode>({
    load,
    failed: (error) => {
      missing(`The police cars do not load: ${messageOf(error)}`);
    },
  });
  await code.ahead();
  return code;
}
export type LateCode = Awaited<ReturnType<typeof loadSquad>>;

/** The squad of a chase (squad.ts). Without its file it has no car. */
export function createLateSquad(
  world: PoliceWorld,
  code: LateCode,
): ChaseSquad & Pick<Squad, "warmUp"> {
  let squad: Squad | undefined;
  const now = () => (squad ??= code.now?.createSquad(world));
  /** Steps of this chase without the file. */
  let waited = 0;
  return {
    get ready() {
      return code.now !== undefined;
    },
    step(phase, ...view) {
      const cars = now();
      if (cars) return cars.step(phase, ...view);
      if (phase !== "chasing") waited = 0;
      else if (waited++ % steps(ASK_AGAIN) === 0) void code.ahead();
      return [];
    },
    begin: (car) => now()?.begin(car),
    leave: (slot) => now()?.leave(slot),
    stall: (slot) => now()?.stall(slot),
    get wanted() {
      return now()?.wanted ?? 0;
    },
    warmUp: (player) => now()?.warmUp(player),
  };
}
