// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: the other players as solid bodies. It loads with the mode that has more than one player. */
import type { Player } from "../players/player";
import { figureBox, vehicleBox, type Body } from "./bodies";

/** What the other players have in the streets: their vehicles, and those of them on foot. */
export const othersOf = (players: readonly Player[], me: Pick<Player, "play">): Body[] =>
  players
    .filter(({ play }) => play !== me.play)
    .flatMap(({ play: { car, vehicle, walker, mode } }) => [
      vehicleBox({ car, spec: vehicle.spec }),
      ...(mode.ground === "walk" ? [figureBox(walker)] : []),
    ]);
