// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The officer who gets the player out of a tank that stands (REQ-095), in the game: the rules of
 * grab.ts and standstill.ts in the chase of scene.ts, which shows the officer with the figures of the
 * arrest scene. Each player has one of their own (REQ-104). An error stays here (REQ-080): the chases go
 * on by their plain rule until new officers come.
 */
import type { Game } from "../game/features";
import { createGrab } from "./grab";
import type { TankOfficer } from "./scene";
import { createStandstill } from "./standstill";

export function bringTankOfficer(game: Game): void {
  const { guard, police } = game;
  let detach: (() => void) | undefined;
  const part = guard.part("officer at the tank", {
    off() {
      detach?.();
      detach = undefined;
    },
    restart: add,
  });

  function make(): TankOfficer {
    const standstill = createStandstill();
    const grab = part.wrap(
      createGrab({ free: police.free, heightAt: (x, z) => game.groundAt(x, z) }),
      {
        step: () => undefined,
        drawOfficer: () => undefined,
      },
    );
    return {
      get state() {
        return grab.state;
      },
      get from() {
        return grab.from;
      },
      get holds() {
        return grab.holds;
      },
      drawOfficer: (t) => grab.drawOfficer(t),
      release() {
        grab.release();
      },
      reset() {
        standstill.reset();
        grab.reset();
      },
      step(view, chased) {
        // A tank that nobody chases counts as one that drives on: the officer goes back.
        if (!chased) standstill.reset();
        const still = chased ? standstill.step(view.tank) : 0;
        return grab.step({ ...view, still });
      },
    };
  }
  function add() {
    detach = police.attachOfficer(make);
  }
  part.run(add, undefined);
}
