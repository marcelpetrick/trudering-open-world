// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * What the police add to the game beside the chase itself (scene.ts): the speed checks (REQ-094), the
 * officer who gets the player out of a tank (REQ-095), the question after a catch (REQ-100), and the
 * values of a chase with many cars (REQ-061) for the browser tests.
 */
import type { Feature } from "../game/features";
import { nearestPlayer } from "../players/player";
import { speedChecks } from "./checks/feature";
import type { Patrol } from "./patrol";
import type { Question } from "./quiz";

/** A hit at this speed (m/s) is an incident and leaves the car on the road. */
const RAM = 5;
/** The view of a game without a chase is as it was before. */
const some = (count: number) => (count > 0 ? count : undefined);

/**
 * Whether the police ask after a catch, and what first. `?quiz=6x7` in the address gives the first
 * question. A browser test without it has none, so that it does not stand in its way.
 */
export function quizOf(
  address: string,
  webdriver: boolean,
): { readonly first?: Question } | undefined {
  const given = new URLSearchParams(address).get("quiz");
  const [, a, b] = /^(\d{1,2})x(\d{1,2})$/.exec(given ?? "") ?? [];
  if (a && b) return { first: { a: Number(a), b: Number(b) } };
  return webdriver ? undefined : {};
}
const anyNumber = () => crypto.getRandomValues(new Uint32Array(1))[0] as number;

export const policeFeature: Feature = (game) => {
  if (game.scenes || !game.lanes) return;
  /** The values of all chases of the city together. */
  const sum = (of: (patrol: Patrol) => number) =>
    game.players.reduce((all, who) => {
      const { patrol } = game.police.of(who);
      return all + (patrol ? of(patrol) : 0);
    }, 0);
  const hooks = new URLSearchParams(location.search).has("teleport") && {
    /** Only with ?teleport: as if the player had rammed the car with this place among all bodies. */
    ram: (id: number) => {
      const car = game.police.boxes[id];
      if (car) game.police.of(nearestPlayer(game.players, car)).land(id, RAM);
    },
  };
  game.view.add({
    police: {
      get incidents() {
        return some(sum(({ incidents }) => incidents));
      },
      get wanted() {
        return some(sum(({ wanted }) => wanted));
      },
      get slots() {
        const { places } = game.police;
        if (!places.some(Boolean)) return undefined;
        return places.map((pose) => (pose ? (pose.dead ? "dead" : "car") : "empty"));
      },
      get tank() {
        return game.players.map((who) => game.police.of(who).atTank).find(Boolean);
      },
      ...hooks,
    },
  });
  game.late.add("officer at the tank", async () => {
    const { bringTankOfficer } = await import("./tankOfficer");
    bringTankOfficer(game);
  });
  const quiz = quizOf(location.search, navigator.webdriver);
  if (quiz)
    game.late.add("question after a catch", async () => {
      const { bringQuiz } = await import("./quizScene");
      bringQuiz(game, anyNumber(), quiz.first);
    });
  speedChecks(game);
};
