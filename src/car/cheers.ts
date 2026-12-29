// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-067: brings the crowd at the ramps into the game. Its rule loads late (rampCheers.ts); the sound
 * is in src/audio/applause.ts. After an error it stays away, and the jumps go on.
 */
import type { Feature } from "../game/features";
import { currentMode } from "../game/mode";

export const installRampCheers: Feature = (game) => {
  if (game.scenes) return;
  game.late.add("ramp cheers", async () => {
    const { createRampCheers } = await import("./rampCheers");
    const cheers = createRampCheers({
      ramps: game.ramps,
      calm: () => game.calm(),
      drives: () => game.players.some(({ play }) => currentMode(play.mode) === "car"),
      cheer: (level) => {
        game.audio.cheer(level);
      },
    });
    const hear = ({ detail }: WindowEventMap["take-off"]) => {
      part.run(() => {
        cheers.takeOff(detail);
      }, undefined);
    };
    const part = game.guard.part("ramp cheers", {
      off: () => {
        window.removeEventListener("take-off", hear);
      },
    });
    window.addEventListener("take-off", hear);
  });
};
