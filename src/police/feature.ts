// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the police add to the game beside the chase itself (scene.ts): the speed checks (REQ-094), the
 * officer who gets the player out of a tank (REQ-095), and the values of a chase with many cars
 * (REQ-061) for the browser tests.
 */
import type { Feature } from "../game/features";
import { speedChecks } from "./checks/feature";

/** A hit at this speed (m/s) is an incident and leaves the car on the road. */
const RAM = 5;
/** The view of a game without a chase is as it was before. */
const some = (count = 0) => (count > 0 ? count : undefined);

export const policeFeature: Feature = (game) => {
  if (game.scenes || !game.lanes) return;
  const patrol = () => game.police.patrol;
  const hooks = new URLSearchParams(location.search).has("teleport") && {
    /** Only with ?teleport: as if the player had rammed the car with this place among all bodies. */
    ram: (id: number) => patrol()?.land(id, RAM),
  };
  game.view.add({
    police: {
      get incidents() {
        return some(patrol()?.incidents);
      },
      get wanted() {
        return some(patrol()?.wanted);
      },
      get slots() {
        const places = patrol()?.places ?? [];
        if (!places.some(Boolean)) return undefined;
        return places.map((pose) => (pose ? (pose.dead ? "dead" : "car") : "empty"));
      },
      get tank() {
        return game.police.atTank;
      },
      ...hooks,
    },
  });
  game.late.add("officer at the tank", async () => {
    const { bringTankOfficer } = await import("./tankOfficer");
    bringTankOfficer(game);
  });
  speedChecks(game);
};
