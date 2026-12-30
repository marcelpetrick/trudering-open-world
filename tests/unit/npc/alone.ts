// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the city around one player only, as most of the tests have it.
import type { Camera } from "three";
import type { CityPlayer, NpcView } from "../../../src/npc";
import type { People } from "../../../src/npc/scene";

/** The player of these tests. */
export const ONE = { id: 0 };

/** What the city sees when there is one player, in one object. */
export type ViewOfOne = Omit<CityPlayer, "who"> & Omit<NpcView, "players">;

export function alone({ x, z, walker, car, vehicle, picnic, ...city }: ViewOfOne): NpcView {
  return { ...city, players: [{ who: ONE, ...{ x, z, walker, car, vehicle, picnic } }] };
}

type Layer = Pick<People, "step" | "show">;

/** One picture with one step of so many seconds before it. It shows that step itself. */
export function picture(
  layer: Layer,
  seconds: number,
  view: ViewOfOne,
  camera: Camera,
  clear?: number,
): void {
  layer.step(seconds, alone(view), [camera]);
  layer.show({ camera, seconds, share: 1, ...(clear !== undefined && { clear }) });
}
