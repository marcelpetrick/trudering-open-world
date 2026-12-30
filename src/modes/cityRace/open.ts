// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the city race from its start screen to its results. It loads when somebody chooses the race, on
 * a page that has just loaded, so the city is new. Everything that draws comes with `import()`.
 */
import type { Game } from "../../game/features";
import { createRaceKeys } from "../../input/raceKeys";
import type { OwnId } from "../../input/keyTable";
import { ownKeys } from "../../input/keyStore";
import { NO_KEY, namesNow, numbers } from "../../text/language";
import type { Player } from "../../players/player";
import { goTo } from "../goTo";
import { createCityTimes } from "./bestTimes";
import { CITY_COURSE } from "./course";
import { cutName } from "./name";
import { CITY_RACE_RULES } from "./rules";
import { createRun, type Run } from "./run";
import { raceTime } from "./time";
import type { Cast } from "./view/cast";
import { RACE_KEYS, SIDES, type Both, type KeyName, type RaceKey } from "./view/contract";
import { createHalves } from "./view/halves";
import { createResultScreen } from "./view/resultScreen";
import { createStartScreen, problemOf } from "./view/startScreen";

/** The countdown goes on for so many steps after a picture: nobody misses a number on a slow machine. */
const UNSEEN = 30;

/** The screens call the key of the garage by what it does there. */
const idOf = (key: RaceKey | "pause") => (key === "garage" ? "use" : key);
const keyOf = (id: OwnId) => RACE_KEYS.find((key) => idOf(key) === id);
const keyNames = Object.fromEntries(
  SIDES.map((side) => [
    side,
    (key: Parameters<KeyName>[0]) => namesNow(ownKeys().keysOf(side, idOf(key)))[0] ?? NO_KEY,
  ]),
) as unknown as Both<KeyName>;

/** The race wants keys: then src/touch/dom.ts keeps the touch controls off. */
const KEYS_ONLY = "keys-only";
/** The browser asks before it closes the page: with Ctrl for blue and W for red, a slip closes it. */
const ask = (event: Event) => {
  event.preventDefault();
};

const tenths = (seconds: number) => raceTime(seconds, 1, numbers());
const exact = (seconds: number) => raceTime(seconds, 3, numbers());

export function openCityRace(game: Game, page: Window) {
  game.mode.enter(CITY_RACE_RULES);
  const again = () => {
    goTo(page, true);
  };
  const back = () => {
    goTo(page, false);
  };
  const { body } = page.document;
  const times = createCityTimes(() => page.localStorage);
  const rows = () => times.list(CITY_COURSE.id);
  const halves = createHalves(body, keyNames, tenths);
  let run: Run | undefined;
  let starts = false;
  let broken = false;
  let cast: Cast | undefined;

  const startScreen = createStartScreen(body, {
    ...{ keyNames, times: rows, clock: exact, onBack: back },
    problem: () =>
      broken
        ? "load"
        : problemOf({
            touch: body.classList.contains("touch-active"),
            ...{ width: page.innerWidth, height: page.innerHeight },
          }),
    onStart() {
      if (starts) return;
      starts = true;
      keysOnly();
      page.addEventListener("beforeunload", ask);
      startScreen.close();
      game.audio.unlock();
    },
  });
  const results = createResultScreen(body, {
    ...{ clock: exact, cutName, times: rows, onAgain: again, onBack: back },
    stored: () => times.stored,
    onName(name, seconds) {
      times.add({ course: CITY_COURSE.id, name, seconds });
    },
  });
  /** There is a keyboard: a finger only presses the buttons of the race from now on. */
  function keysOnly() {
    if (body.classList.contains(KEYS_ONLY)) return;
    body.classList.add(KEYS_ONLY);
    // The touch controls look again, and then the start screen.
    page.dispatchEvent(new Event("resize"));
  }
  const keys = createRaceKeys(page, {
    key(set, id, isDown) {
      if (starts) {
        run?.key(set, id, isDown);
        return;
      }
      keysOnly();
      const key = keyOf(id);
      if (key) startScreen.key(set, key, isDown);
    },
    pause: () => starts && (run?.pause() ?? false),
    lost() {
      if (starts) run?.lost();
      else startScreen.letGo();
    },
  });
  page.addEventListener("resize", startScreen.refresh);
  // A finger or a mouse switches the touch controls on or off: a class of the page tells.
  new MutationObserver(startScreen.refresh).observe(body, { attributeFilter: ["class"] });
  startScreen.open();

  async function load() {
    const { castRace } = await import("./view/cast");
    cast = await castRace(game, halves.boxes);
    const { people, scene, leaveRoad, endChase, nearOwn } = cast;
    const racers = people.map(({ person, taking }, at) => ({
      ...{ set: SIDES[at] as (typeof SIDES)[number], player: person, taking },
      nearOwn: () => nearOwn(at),
    }));
    const now = createRun(CITY_COURSE, racers, {
      ...{ keys, traffic: game.people },
      garage: () => game.tankGarage.desk,
      sound: (sound) => {
        game.audio.race(sound);
      },
      freeze: (still) => {
        game.mode.paused = still;
      },
      ...{ leaveRoad, endChase },
      done: (standings) => {
        page.removeEventListener("beforeunload", ask);
        // The last picture may be some steps old.
        people.forEach((_, at) => {
          halves.show(at, now.hud(at));
        });
        results.open(standings);
      },
    });
    run = now;
    /** The steps since the last picture. */
    let unseen = 0;
    game.frame.give("step", "mode", {
      run: ({ steps }) => {
        if (steps === 0) return;
        unseen += 1;
        if (now.phase !== "countdown" || unseen <= UNSEEN) now.step();
      },
    });
    game.frame.give("picture", "mode", {
      run(_, view) {
        unseen = 0;
        // Not before both cars are there and the first picture shows them, and somebody is there.
        if (starts && page.document.hasFocus()) now.start();
        const at = people.findIndex(({ person }) => person === view.player);
        const state = now.hud(at);
        halves.show(at, state);
        const { person: racer } = people[at] as (typeof people)[number];
        // Nothing covers the numbers of the countdown: the arrow comes with START. Nor does it cover what
        // is said to a racer whom the police hold.
        const next = state.seconds > 0 && !racer.held() ? state.racer.next : undefined;
        scene.point(at, racer, view, next);
      },
    });
  }
  game.view.add({
    twoPlayers: {
      put(at, pose, speed = 0, health = 100) {
        const { driving, person } = cast?.people[at] as Cast["people"][number];
        driving.reset(pose, speed);
        const { session } = person.play;
        person.play.session = { ...session, damage: { ...session.damage, health } };
        person.play.chase = undefined;
      },
      /** An officer has seen this racer take a car. */
      alarm(at) {
        game.police.of(game.players[at] as Player).alarm();
      },
      get phase() {
        return run?.phase;
      },
      get racers() {
        return run?.racers;
      },
      get seconds() {
        return run?.seconds;
      },
      get cars() {
        return game.players.map(
          ({ play, play: { car, session, vehicle, mode, walker, boost } }) => ({
            ...caseOf(play),
            ...{ x: car.x, z: car.z, heading: car.heading, speed: car.speed },
            ...{ health: session.damage.health, wreck: session.wreck !== undefined },
            ...{
              vehicle: vehicle.spec.id,
              seat: mode.ground,
              walker: { x: walker.x, z: walker.z },
            },
            ...{ boost: boost !== undefined, onStreet: cast?.onStreet(car) ?? false },
          }),
        );
      },
    },
  });
  /** What the police do with a racer. */
  function caseOf(play: Player["play"]) {
    const { patrol, arrest, busy } = game.police.of({ play });
    return { chase: patrol?.phase ?? "idle", act: busy ? arrest?.act : undefined };
  }
  /** The start screen says so, also after Start, and has the way back to the city. */
  function giveUp(error: unknown): never {
    broken = true;
    page.removeEventListener("beforeunload", ask);
    if (starts) {
      starts = false;
      startScreen.open();
    } else startScreen.refresh();
    throw error;
  }
  return load().catch(giveUp);
}
