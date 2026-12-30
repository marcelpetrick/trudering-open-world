// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-100: the question after a catch in the game. The world stands still while it waits for the
 * answer. Right: the player goes on. Wrong: they stand at the start, on foot, and the vehicle is
 * impounded. This file and the window load after the first picture; without them the player is free
 * after a catch. An error ends the question for this visit and leaves the player free (REQ-080).
 */
import type { Game } from "../game/features";
import { STEP } from "../game/walker";
import { soloPlayer } from "../players/player";
import { createRng } from "../rng";
import { createQuizWindow } from "../ui/quizWindow";
import { nextQuestion, POUND, QUIZ, readAnswer, resultOf, type Question } from "./quiz";

/** In milliseconds. */
export const SHOWS = {
  praise: 1400,
  correction: 3200,
  /** The world at the start has at least so long, for the people in the streets ... */
  least: 900,
  /** ... and the player waits no longer than this for its files. */
  most: 8000,
} as const;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export function bringQuiz(game: Game, seed: number, first?: Question) {
  const { frame, police } = game;
  // With two players there is no question, so only the first one can get it (REQ-104).
  const who = soloPlayer(game);
  const { play } = who;
  const random = createRng(seed);
  const part = game.guard.part("question", {
    off() {
      detach();
      close();
    },
  });
  const guarded = (work: () => void) => {
    part.run(work, undefined);
  };
  const view = createQuizWindow(window, { run: guarded, onEntry });
  let question: Question | undefined;
  /** Counts the questions: what waits for an older one does nothing any more. */
  let round = 0;
  /** The player is at the start already, and the world goes on behind the dark window. */
  let travels = false;
  /** The step in which the vehicle comes free. */
  let until = 0;

  function close() {
    round += 1;
    travels = false;
    view.close();
  }
  /** Goes on after a time, if the question is still the same. */
  async function then(ms: number, work: () => void) {
    const now = round;
    await wait(ms);
    if (now === round) guarded(work);
  }

  async function arrive() {
    const now = round;
    const { drawn } = frame.load;
    // The camera follows with the next picture, and the files follow the camera.
    while (now === round && frame.load.drawn < drawn + 2) await wait(50);
    // A file that does not come has its own message; the player goes on without it.
    await game.wayHome.settled().catch(() => undefined);
  }
  function goHome() {
    game.wayHome.go();
    until = frame.now.ticks + QUIZ.impound / STEP;
    travels = true;
    const now = round;
    const there = Promise.all([arrive(), wait(SHOWS.least)]);
    void Promise.race([there, wait(SHOWS.most)]).then(() => {
      if (now === round) guarded(close);
    });
  }

  function onEntry(entry: string) {
    // The window hands over an entry only while it asks one.
    const asked = question as Question;
    const answer = readAnswer(entry);
    if (answer === undefined) view.again();
    else if (answer === resultOf(asked)) {
      view.praise();
      void then(SHOWS.praise, close);
    } else {
      view.correct(asked, QUIZ.impound);
      void then(SHOWS.correction, goHome);
    }
  }

  const away = () => {
    // The own vehicle, also while the player rides a borrowed bicycle (REQ-101).
    const { x, z } = play.parked?.car ?? play.car;
    return x === POUND.x && z === POUND.z;
  };
  const quiz = {
    ask() {
      guarded(() => {
        game.letGo();
        question =
          question === undefined && first ? first : nextQuestion((n) => random.int(n), question);
        view.ask(question, (count) => random.int(count));
      });
    },
    get open() {
      return view.open;
    },
    get still() {
      return view.open && !travels;
    },
    get away() {
      return away();
    },
    get impounded() {
      return frame.now.ticks < until;
    },
    reset() {
      if (view.open) guarded(close);
    },
  };
  const detach = police.attachQuiz(quiz, who);
  // The box that says why the picture is gone has a button, which the window would cover. The event
  // does not bubble.
  window.addEventListener(
    "webglcontextlost",
    () => {
      quiz.reset();
    },
    { capture: true },
  );
  game.view.add({
    police: {
      get quiz() {
        const { open, away, impounded } = quiz;
        return { open, away, impounded, question };
      },
    },
  });
}
