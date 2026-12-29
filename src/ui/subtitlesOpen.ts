// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: the subtitles in the game. They hear the long lines of the street (speech.ts), the short
 * shouts of people and drivers (the events of the traffic), the arrest scene and the people in the
 * houses. An error stays here (REQ-080): the subtitles go away and come back empty.
 */
import type { Camera } from "three";
import type { Game } from "../game/features";
import { STEP } from "../game/walker";
import { messageOf } from "../guard/parts";
import type { NpcEvent } from "../npc/simulation";
import { soloPlayer } from "../players/player";
import { numbers, onLanguage } from "../text/language";
import type { Spoken, SpokenLine } from "../text/spoken/en";
import type { Words } from "../text/words";
import { soloView } from "../views/view";
import { showSpeech } from "./speech";
import { createSubtitles, NEAR, type Sight } from "./subtitles";
import "./subtitles.css";

type Locale = Words["locale"];
/** Each language is a file of its own. */
const TABLES: Readonly<Record<Locale, () => Promise<{ readonly spoken: Spoken }>>> = {
  "en-GB": () => import("../text/spoken/en"),
  hr: () => import("../text/spoken/hr"),
  "zh-Hans": () => import("../text/spoken/zh"),
  de: () => import("../text/spoken/de"),
};

/** In a house everybody is in the room: right before the eyes. */
const ROOM: Sight = { player: { x: 0, z: 0 }, camera: { x: 0, z: 0 }, look: { x: 0, z: 1 } };

/** Which way a camera looks, across the ground. */
function lookOf({ matrixWorld }: Pick<Camera, "matrixWorld">) {
  const to = matrixWorld.elements;
  return { x: -to[8], z: -to[10] };
}

/** Half the width of its picture, 1 m before it. */
const wideOf = ({ projectionMatrix }: Pick<Camera, "projectionMatrix">) =>
  1 / projectionMatrix.elements[0];

type SubtitleGame = Pick<Game, "guard" | "frame" | "people" | "players" | "views" | "speakers">;

export function openSubtitles(game: SubtitleGame, page: Document, tables = TABLES): void {
  let close: () => unknown = () => undefined;
  const part = game.guard.part("subtitles", { off: () => close(), restart: open });

  function open() {
    const lane = page.querySelector("#notices") as HTMLElement;
    // The key hint is not there on every page.
    const foot = page.querySelector("#key-hint, footer") as HTMLElement;
    const subtitles = createSubtitles(
      lane,
      async (locale: Locale) => (await tables[locale]()).spoken,
    );
    const { element } = subtitles;
    let inLane = true;
    /** A tablet with a keyboard changes between fingers and keys at any time. */
    function put() {
      const touch = page.body.classList.contains("touch-active");
      if (touch === inLane) return;
      inLane = touch;
      if (touch) lane.append(element);
      else foot.before(element);
    }

    const speak = () =>
      subtitles.speak(numbers().locale).catch((error: unknown) => {
        game.guard.missing(`The subtitles stay in the old language: ${messageOf(error)}`);
      });
    void speak();
    const deafen = onLanguage(() => void speak());

    /** The last event that was there, and what each bubble said. */
    let heard: NpcEvent | undefined;
    let before: readonly (string | undefined)[] = [];
    /** The lines from before the subtitles were there do not come later. */
    let began = false;
    let ticks = 0;

    function hearStreet(high: boolean) {
      const events = game.people()?.events ?? [];
      const from = heard ? events.lastIndexOf(heard) + 1 : 0;
      heard = events.at(-1);
      if (!began || high) return;
      for (let i = from; i < events.length; i++) {
        const { line, x, z } = events[i] as NpcEvent;
        if (line) subtitles.say(line, { x, z });
      }
    }
    function hearBubbles() {
      const speakers = game.speakers();
      speakers.forEach(({ line, at }, index) => {
        // Every line of these lists has a subtitle (tests/unit/text/spoken.test.ts).
        if (began && line !== undefined && line !== before[index])
          subtitles.say(line as SpokenLine, at);
      });
      before = speakers.map(({ line }) => line);
    }

    const empty = game.frame.give("picture", "subtitles", {
      guard: part,
      run(now) {
        put();
        const player = soloPlayer(game).place();
        // Nobody reads a shout from far below.
        hearStreet(player.height > NEAR);
        hearBubbles();
        const { camera } = soloView(game);
        const sight = now.indoors
          ? ROOM
          : { player, camera: camera.position, look: lookOf(camera), wide: wideOf(camera) };
        subtitles.step(began ? (now.ticks - ticks) * STEP : 0, sight);
        ticks = now.ticks;
        began = true;
      },
    });
    showSpeech(subtitles);
    close = () => {
      showSpeech(undefined);
      empty();
      deafen();
      element.remove();
    };
  }
  part.run(open, undefined);
}
