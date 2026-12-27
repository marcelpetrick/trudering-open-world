// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084, REQ-088: the subtitle, one line in the page with the meaning of what somebody says. It
 * loads after the start. The rule is pure; the part for the page is small. subtitlesOpen.ts brings
 * both into the game.
 */
import type { XZ } from "../npc/street/nearMiss";
import { ROUNDING } from "../npc/street/startRules";
import { lineSeconds } from "../npc/street/voices";
import type { Spoken, SpokenLine } from "../text/spoken/en";

/** A short shout shows up to this far (m) from the player, and only in front of the camera. */
export const NEAR = 12;
/** A long line shows up to this far (m), in any direction: a car has soon left the speaker behind. */
export const FAR = 40;
/** A line stays at least this long (s) before another one takes its place. */
export const HOLD = 1;

export interface Sight {
  readonly player: XZ;
  readonly camera: XZ;
  /** The way that the camera looks, across the ground. */
  readonly look: XZ;
}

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
  readonly at: XZ;
  readonly long: Long | undefined;
}

/** The words to show; none without a text, and none when the speaker says the same words. */
function wordsOf({ line, long }: Said, texts: Spoken | undefined): string {
  const words = texts?.[line] ?? "";
  return words === (long ? long.spoken : line) ? "" : words;
}

const distance = ({ at }: Said, { player }: Sight) => Math.hypot(at.x - player.x, at.z - player.z);

function inReach(said: Said, sight: Sight): boolean {
  if (said.long) return distance(said, sight) <= FAR;
  const { camera, look } = sight;
  const ahead = (said.at.x - camera.x) * look.x + (said.at.z - camera.z) * look.z;
  return ahead > 0 && distance(said, sight) <= NEAR;
}

export function createSubtitleRule() {
  /** What was said since the last step, and the line that waits for its place. */
  let fresh: Said[] = [];
  let shown: (Said & { age: number; readonly seconds: number }) | undefined;

  return {
    /** Somebody says a line. The key is the German line, also when a Polish speaker says it. */
    say: (line: SpokenLine, at: XZ, long?: Long): void => void fresh.push({ line, at, long }),
    /** The voices stop: their line ends, and none of them waits. */
    hush: (): void => {
      fresh = fresh.filter(({ long }) => !long);
      if (shown?.long) shown = undefined;
    },
    /** One step. Returns the words that show now, or "". */
    step: (dt: number, sight: Sight, texts: Spoken | undefined): string => {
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
      return shown ? wordsOf(shown, texts) : "";
    },
  };
}

/** `load` gets the texts of one language (src/text/spoken). */
export function createSubtitles<Language extends string>(
  parent: HTMLElement,
  load: (language: Language) => Promise<Spoken>,
) {
  const element = parent.ownerDocument.createElement("div");
  element.setAttribute("id", "subtitle");
  // A screen reader must not read out each shout.
  element.setAttribute("aria-hidden", "true");
  parent.append(element);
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
      const words = step(dt, sight, texts);
      if (element.textContent !== words) element.textContent = words;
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
