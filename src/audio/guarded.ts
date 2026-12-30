// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-080, REQ-104: the sound with a guard round it, and round that of each player. An error in one
 * of them is an error of the part "sound". A restart makes a new one.
 */
import type { Part } from "../guard/parts";
import type { GameAudio, PlayerSound } from "./facade";

export function guardAudio(part: Pick<Part, "wrap">, sounds: GameAudio): GameAudio {
  const players = new Map<PlayerSound, PlayerSound>();
  const of: GameAudio["of"] = (player) => {
    const own = sounds.of(player);
    const guarded = players.get(own) ?? part.wrap(own, {});
    players.set(own, guarded);
    return guarded;
  };
  const answers = { toggleMute: () => true, probe: () => undefined, honking: () => false, of };
  // The guard round `of` itself would give away a sound without one.
  return Object.create(part.wrap(sounds, answers), { of: { value: of } }) as GameAudio;
}
