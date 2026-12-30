// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-099: the races in the game: E at a start line, the countdown, the round, and its end. The rules
 * of the round are in run.ts. All of it loads after the first picture (scene.ts). An error stays here
 * (REQ-080): the race ends, and the player drives on.
 */
import { Vector3 } from "three";
import type { RaceSound } from "../audio/raceSound";
import { newCarSession, type CarPose } from "../car/session";
import type { VehicleSpec } from "../car/spec";
import { isMenuSpec } from "../car/takenSpecs";
import { isBlocked } from "../car/collision";
import type { Game } from "../game/features";
import { swapProblem } from "../game/vehicleChoice";
import { STEP } from "../game/walker";
import { soloPlayer } from "../players/player";
import { numbers, say } from "../text/language";
import type { MapPoint } from "../ui/minimap";
import { distance } from "../ui/missionText";
import { soloView } from "../views/view";
import { createBestTimes } from "./best";
import type { MapRace, RaceDesk } from "./desk";
import { buildGates, gateMaterial, inPicture, type Gates } from "./gates";
import { createRaceHud, raceClock, type RaceResult } from "./hud";
import { createRun, type Place, type RaceEvent, type Run } from "./run";
import { TRACKS, type Gate, type Track } from "./tracks";
import "./race.css";

/** E starts a race within this distance of the middle of a start line (m). */
export const START_REACH = 15;
/** The nose of the vehicle stands so far before the line (m). */
const BEFORE_LINE = 1.5;
/** The arrow shows from this distance on, and to a gate that is out of the picture (m). */
const ARROW_FROM = 120;
/** So high above the roof (m), and the middle of a banner above the ground. */
const ARROW_ABOVE = 1.6;
const BANNER_ABOVE = 5.8;
/** The result goes by itself after so many steps. */
export const RESULT_STEPS = Math.round(20 / STEP);
/** So long a word of the countdown and a call stand (ms). */
const COUNT_MS = 1000;
const CALL_MS = 3000;

interface Round {
  readonly track: Track;
  readonly spec: VehicleSpec;
  readonly run: Run;
  readonly gates: Gates;
  /** Where the vehicle was after the last picture. */
  place: Place;
  /** The way of the maps; a new list for each gate. */
  route: readonly MapPoint[];
}

/**
 * A taken car has the ID of the red car, so its type tells its times from those of the red one. One that
 * is as those of the menu (REQ-103) drives for the times of its kind.
 */
const timesOf = (spec: VehicleSpec) => (isMenuSpec(spec) ? spec.id : String(spec.taken));

const startOf = ({ gates }: Track) => gates[0] as Gate;
const STARTS: readonly MapPoint[] = TRACKS.map(startOf);
const NO_STARTS: readonly MapPoint[] = [];

type RaceState = NonNullable<NonNullable<Window["__game"]>["race"]>;
/** What the tests read without the races. */
const NOTHING: RaceState = {
  ...{ ready: false, track: undefined, holds: false, next: undefined },
  ...{ seconds: undefined, offer: undefined, result: undefined },
};

/** Where a vehicle waits for go: before the line, with its nose towards the way through it. */
export function startPose(track: Track, { length }: Pick<VehicleSpec, "length">): CarPose {
  const { x, z, heading } = startOf(track);
  const back = length / 2 + BEFORE_LINE;
  return { x: x - back * Math.sin(heading), z: z - back * Math.cos(heading), heading };
}

export async function openRace(
  game: Game,
  page: Document,
  storage: () => Pick<Storage, "getItem" | "setItem">,
) {
  const player = soloPlayer(game);
  const { play } = player;
  const { camera } = soloView(game);
  const groundAt = (x: number, z: number) => game.groundAt(x, z);
  const best = createBestTimes(storage);
  const material = gateMaterial();
  // The shader is ready before the first race, so its start is smooth.
  const sample = buildGates(TRACKS[0] as Track, groundAt, material);
  await game.compile(sample.group);
  sample.free();

  let state: () => RaceState = () => NOTHING;
  let close: () => unknown = () => undefined;
  const part = game.guard.part("race", {
    off: () => {
      close();
    },
    restart: open,
  });

  function open() {
    const hud = createRaceHud(page.querySelector("header") as HTMLElement, () => {
      result = undefined;
    });
    let round: Round | undefined;
    let result: RaceResult | undefined;
    const eye = new Vector3();
    /** Steps until the result goes. */
    let left = 0;

    const call = (text: () => string, ms = CALL_MS) => {
      player.notes.show("race", text, ms);
    };
    const sound = (kind: RaceSound) => {
      game.audio.race(kind);
    };
    const text = () => say().race;

    /** The track that E starts here: the player sits in a vehicle that drives, and is free. */
    function trackHere(): Track | undefined {
      if (player.seat() !== play.vehicle.spec.id || play.session.wreck !== undefined)
        return undefined;
      if (player.held() || game.police.of(player).patrol?.phase === "chasing") return undefined;
      const { x, z } = play.car;
      return TRACKS.find((track) => {
        const start = startOf(track);
        return Math.hypot(start.x - x, start.z - z) <= START_REACH;
      });
    }

    function aim(now: Round) {
      const { gates } = now.track;
      now.gates.show(now.run.next);
      now.route = [...gates.slice(now.run.next), startOf(now.track)];
    }

    function begin(track: Track) {
      const { spec } = play.vehicle;
      const pose = startPose(track, spec);
      const session = newCarSession(pose);
      const problem = swapProblem(session.car, spec, {
        wrecked: false,
        blocked: () => isBlocked(game.grid(), session.car, spec),
        others: game.bodiesNow({ without: ["vehicle", "walker"] }),
        walkerFits: () => true,
      });
      if (problem) {
        call(() => text().blocked);
        return;
      }
      result = undefined;
      play.session = { ...session, damage: play.session.damage };
      play.chase = undefined;
      const gates = buildGates(track, groundAt, material);
      round = { track, spec, run: createRun(track), gates, place: pose, route: [] };
      aim(round);
      game.scene.add(gates.group);
    }

    function end() {
      round?.gates.free();
      round = undefined;
    }
    function stop() {
      end();
      call(() => text().stopped);
    }

    function hear(now: Round, event: RaceEvent) {
      switch (event.kind) {
        case "count":
          call(() => numbers().num(event.left), COUNT_MS);
          break;
        case "go":
          call(() => text().go, COUNT_MS);
          break;
        case "gate":
          aim(now);
          break;
        case "missed":
        case "back":
          call(() => (event.kind === "back" ? text().back : text().missed)({ gate: event.gate }));
          break;
        case "finish":
          finish(now, event.seconds);
      }
      sound(event.kind === "back" ? "missed" : event.kind);
    }

    function finish({ track, spec }: Round, seconds: number) {
      end();
      const before = best.add(track.id, timesOf(spec), seconds);
      result = { track: track.id, vehicle: spec.id, seconds, before };
      left = RESULT_STEPS;
      call(() => text().done({ time: raceClock(seconds) }));
    }

    function step(steps: number) {
      left -= steps;
      if (left <= 0) result = undefined;
      if (!round) return;
      // The player got out or took off, has another vehicle or a wreck, or the police have them.
      const { spec } = round;
      const gone = player.seat() !== spec.id || play.vehicle.spec !== spec;
      if (gone || play.session.wreck !== undefined || game.police.of(player).busy) {
        stop();
        return;
      }
      const now = round;
      const { x, z } = play.car;
      const from = now.place;
      now.place = { x, z };
      for (const event of now.run.step(steps, from, now.place)) hear(now, event);
    }

    /** The two lines of the box: of the race that runs, or of the one that E starts here. */
    function lines(): readonly [string, string] | undefined {
      const by = page.body.classList.contains("touch-active") ? "touch" : "keys";
      if (round) {
        const { run } = round;
        return [`${gateText(round)} · ${raceClock(run.seconds)}`, text().stop[by]];
      }
      const track = trackHere();
      if (!track) return undefined;
      const { names, gates, start, best: bestText } = text();
      const time = best.get(track.id, timesOf(play.vehicle.spec));
      const facts = [names[track.id], distance(track.metres), gates({ gates: track.gates.length })];
      const hints = [start[by], ...(time ? [bestText({ time: raceClock(time) })] : [])];
      return [facts.join(" · "), hints.join(" · ")];
    }
    const gateText = ({ run, track }: Round) =>
      text().gate({ gate: run.next, gates: track.gates.length });

    function draw() {
      hud.show(lines(), result);
      if (!round) return;
      const { x, z } = round.route[0] as MapPoint;
      const { position } = play.vehicle.root;
      const near = Math.hypot(x - position.x, z - position.z) < ARROW_FROM;
      const seen = near && inPicture(camera, x, groundAt(x, z) + BANNER_ABOVE, z);
      const above = position.y + round.spec.height + ARROW_ABOVE;
      const look = camera.getWorldDirection(eye);
      round.gates.point(
        seen ? undefined : { x: position.x, y: above, z: position.z },
        Math.atan2(x - position.x, z - position.z),
        Math.atan2(look.x, look.z),
      );
    }

    const desk: RaceDesk = {
      get running() {
        return round !== undefined;
      },
      get holds() {
        return round?.run.holds === true;
      },
      get offer() {
        if (round) return "stop";
        return trackHere() && "start";
      },
      press: () =>
        part.run(() => {
          const track = round ? undefined : trackHere();
          if (round) stop();
          else if (track) begin(track);
          else return false;
          return true;
        }, false),
      close() {
        const showed = result !== undefined;
        result = undefined;
        return showed;
      },
      get map(): MapRace {
        if (!round) return { starts: STARTS, round: undefined };
        const { route } = round;
        const goal = route[0] as MapPoint;
        return { starts: NO_STARTS, round: { goal, route, text: gateText(round) } };
      },
    };
    play.race = desk;
    const slots = [
      game.frame.give("step", "race", { guard: part, run: ({ steps }) => step(steps) }),
      game.frame.give("picture", "race", { guard: part, run: draw }),
    ];
    state = () => ({
      ready: true,
      track: round?.track.id,
      holds: desk.holds,
      next: round?.run.next,
      seconds: round?.run.seconds,
      offer: desk.offer,
      result,
    });
    close = () => {
      for (const empty of slots) empty();
      play.race = undefined;
      state = () => NOTHING;
      end();
      hud.remove();
    };
  }

  part.run(open, undefined);
  game.view.add({
    get race() {
      return state();
    },
  });
}
