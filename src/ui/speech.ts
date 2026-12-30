// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: the way of a spoken line to its subtitle. Whoever speaks calls `speech`; the subtitles
 * (subtitlesOpen.ts) load late and put themselves behind it. Before that, and without them, a line has
 * no subtitle. The police and the houses are not asked to call: `speakersOf` reads what they say.
 */
import type { XZ } from "../npc/street/nearMiss";
import type { SpokenLine } from "../text/spoken/en";
import type { Long } from "./subtitles";

export interface Speech {
  /** Somebody says a line. The key is the German line, also when a Polish speaker says it. */
  say(line: SpokenLine, at: XZ, long?: Long): void;
  /** The long lines stop. */
  hush(): void;
}

let page: Speech | undefined;

export const speech: Speech = {
  say: (line, at, long) => page?.say(line, at, long),
  hush: () => page?.hush(),
};

/** The subtitles are there, or gone again. */
export const showSpeech = (target: Speech | undefined): void => void (page = target);

/** Somebody with a speech bubble, and what stands in it now. */
export interface Speaker {
  readonly line: string | undefined;
  /** Undefined in a house: the speaker is in the room of the player. */
  readonly at: XZ | undefined;
}

type Bubble = XZ & { readonly line: string | undefined };
export interface Speakers {
  /** The arrest scene (REQ-061): the officers, and the player's figure while it runs. */
  readonly arrest: { readonly officers: readonly Bubble[] };
  readonly arrested: Bubble | undefined;
}

/** Who has a bubble of their own now. Each keeps the place in the list as long as they are there. */
export const speakersOf = (
  arrests: readonly Speakers[],
  house: { says(): string | undefined } | undefined,
): Speaker[] => [
  { line: house?.says(), at: undefined },
  ...arrests.flatMap(({ arrest, arrested }) => [
    { line: arrested?.line, at: arrested },
    ...arrest.officers.map((officer) => ({ line: officer.line, at: officer })),
  ]),
];
