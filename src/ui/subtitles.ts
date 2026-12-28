// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084, REQ-088: the subtitle, one line in the page with the meaning of what somebody says. It
 * loads after the start. The rule is pure; the part for the page is small. subtitlesOpen.ts brings
 * both into the game.
 */
import type { XZ } from "../npc/street/nearMiss";
import { ROUNDING } from "../npc/street/startRules";
import { lineSeconds } from "../npc/street/voices";
import { say as text } from "../text/language";
import type { Spoken, SpokenLine } from "../text/spoken/en";

/** A short shout shows up to this far (m) from the player, and only in front of the camera. */
export const NEAR = 12;
/**
 * A long line shows up to this far (m), in any direction: a car has soon left the speaker behind. The
 * sound reaches farther (honkGain in src/audio/bridge.ts).
 */
export const FAR = 40;
/** A line stays at least this long (s) before another one takes its place. */
export const HOLD = 1;

export interface Sight {
  readonly player: XZ;
  readonly camera: XZ;
  /** The way that the camera looks, across the ground. */
  readonly look: XZ;
  /** Half the width of the picture 1 m before the camera. Without it everybody is in the room. */
  readonly wide?: number;
}

/** Where somebody out of the picture is, as the camera sees it. */
export type Side = "left" | "right" | "behind";
/** What stands on the page: the words or "", and where a speaker out of the picture is. */
interface Shown {
  readonly words: string;
  readonly from: Side | undefined;
}
const NOTHING: Shown = { words: "", from: undefined };

/** A line of the voices (src/npc/street/voices.ts), and not a short shout. */
export interface Long {
  readonly seconds: number;
  /**
   * The words that sound, German or Polish: a subtitle with the same words is hidden. Without them it
   * always shows, as that of the cigarette must (CR-08).
   */
  readonly spoken?: string | undefined;
}

interface Said {
  readonly line: SpokenLine;
  /** Undefined in a house: the speaker is in the room of the player. */
  readonly at: XZ | undefined;
  readonly long: Long | undefined;
}

/** The words to show; none without a text, and none when the speaker says the same words. */
function wordsOf({ line, long }: Said, texts: Spoken | undefined): string {
  const words = texts?.[line] ?? "";
  return words === (long ? long.spoken : line) ? "" : words;
}

const distance = ({ at }: Said, { player }: Sight) =>
  at ? Math.hypot(at.x - player.x, at.z - player.z) : 0;

/** How far somebody is before the camera, and to its right. */
function seen({ x, z }: XZ, { camera, look }: Sight) {
  const [dx, dz] = [x - camera.x, z - camera.z];
  return { ahead: dx * look.x + dz * look.z, right: dz * look.x - dx * look.z };
}

function inReach(said: Said, sight: Sight): boolean {
  if (said.long) return distance(said, sight) <= FAR;
  return (!said.at || seen(said.at, sight).ahead > 0) && distance(said, sight) <= NEAR;
}

/** Undefined for somebody in the picture. A wall or a car before them does not count. */
function sideOf({ at }: Said, sight: Sight): Side | undefined {
  if (!at || sight.wide === undefined) return undefined;
  const { ahead, right } = seen(at, sight);
  if (ahead > 0 && Math.abs(right) <= ahead * sight.wide) return undefined;
  if (Math.abs(right) < -ahead) return "behind";
  return right < 0 ? "left" : "right";
}

export function createSubtitleRule() {
  /** What was said since the last step, and the line that waits for its place. */
  let fresh: Said[] = [];
  let shown: (Said & { age: number; readonly seconds: number }) | undefined;

  return {
    /** Somebody says a line. The key is the German line, also when a Polish speaker says it. */
    say: (line: SpokenLine, at: XZ | undefined, long?: Long): void =>
      void fresh.push({ line, at, long }),
    /** The voices stop: their line ends, and none of them waits. */
    hush: (): void => {
      fresh = fresh.filter(({ long }) => !long);
      if (shown?.long) shown = undefined;
    },
    /** One step. Returns what shows now. */
    step: (dt: number, sight: Sight, texts: Spoken | undefined): Shown => {
      if (shown && (shown.age += dt) >= shown.seconds - ROUNDING) shown = undefined;
      // A long line goes first, then the nearest speaker.
      const [next] = fresh
        .filter((said) => wordsOf(said, texts) !== "" && inReach(said, sight))
        .sort(
          (a, b) =>
            Number(b.long !== undefined) - Number(a.long !== undefined) ||
            distance(a, sight) - distance(b, sight),
        );
      fresh = [];
      // A shout never takes the place of a long line, and does not wait for it.
      if (next && !(shown?.long && !next.long)) {
        if (shown && shown.age < HOLD - ROUNDING) fresh.push(next);
        else {
          const seconds = next.long?.seconds ?? lineSeconds(wordsOf(next, texts));
          shown = { ...next, age: 0, seconds };
        }
      }
      const words = shown ? wordsOf(shown, texts) : "";
      return shown && words ? { words, from: sideOf(shown, sight) } : NOTHING;
    },
  };
}

const ARROWS = { left: "←", right: "→" } as const;

/** `load` gets the texts of one language (src/text/spoken). */
export function createSubtitles<Language extends string>(
  parent: HTMLElement,
  load: (language: Language) => Promise<Spoken>,
) {
  const element = parent.ownerDocument.createElement("div");
  element.setAttribute("id", "subtitle");
  // It has no role, so a screen reader finds the line, but does not read out each shout.
  parent.append(element);
  const sign = parent.ownerDocument.createElement("span");
  sign.setAttribute("role", "img");
  /** What stands on the page. */
  let [written, named] = ["", ""];
  const { say, hush, step } = createSubtitleRule();
  let texts: Spoken | undefined;
  let chosen: Language | undefined;
  return {
    /** For who puts it into another place of the page. */
    element,
    say,
    hush,
    /** Call it once for each picture. */
    step(dt: number, sight: Sight) {
      const { words, from } = step(dt, sight, texts);
      const name = from ? text().voice[from] : "";
      if (words === written && name === named) return;
      [written, named] = [words, name];
      // This takes the sign away, too.
      element.textContent = words;
      if (!from) return;
      sign.setAttribute("aria-label", name);
      sign.textContent = from === "behind" ? name : ARROWS[from];
      element.prepend(sign);
    },
    /** The language changes once it is there. If it does not load, the old one stays, and this fails. */
    async speak(language: Language): Promise<void> {
      chosen = language;
      const table = await load(language);
      if (chosen === language) texts = table;
    },
  };
}
export type Subtitles = ReturnType<typeof createSubtitles>;
