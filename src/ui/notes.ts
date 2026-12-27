// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-084: the short notes over the picture, all in one lane of the page (`#notices`, index.html), so
 * none covers another one. The most important one stands first: the page shows at most three of
 * them, and two in a low window and on a touch screen. The banner of the police (policeBanner.ts)
 * comes before them all.
 *
 * Each note is a status region that stays in the page while it is empty: a screen reader announces a
 * new text only in a region that was there before.
 */
import { onLanguage } from "../text/language";

export type NoteId = "ticket" | "call" | "jump" | "load" | "bus";

/**
 * The words of a note. A function says them again when the player chooses another language; a plain
 * text cannot, so its note goes away then.
 */
export type NoteText = string | (() => string);

export interface Notes {
  /** Shows the text for some time (ms), in place of an older one of the same note. */
  show(id: NoteId, text: NoteText, ms?: number): void;
}

/** So long stays a note that asks the player to do something (REQ-080). */
export const LONG_NOTE_MS = 10_000;

interface Look {
  readonly id: NoteId;
  /** The ID on the page. */
  readonly element: string;
  readonly ms: number;
}
/** In the order of the lane. */
const LOOKS: readonly Look[] = [
  // A speed camera (REQ-022).
  { id: "ticket", element: "ticket", ms: 3000 },
  // Why the called car does not come (REQ-071), and that a newer release is there (REQ-080).
  { id: "call", element: "call-hint", ms: 3000 },
  // The length and the time of a jump (REQ-067).
  { id: "jump", element: "jump-notice", ms: 4000 },
  // What the airplane drops (REQ-096), and the passengers of the bus (REQ-090).
  { id: "load", element: "load-notice", ms: 3000 },
  { id: "bus", element: "bus-notice", ms: 4000 },
];

/** `now` is the clock in ms: the one of the game, which the scenes of the tests turn by hand. */
export function createNotes(lane: HTMLElement, now: () => number) {
  const make = ({ id, element, ms }: Look) => {
    const node = lane.ownerDocument.createElement("div");
    node.setAttribute("id", element);
    node.setAttribute("role", "status");
    lane.append(node);
    return { id, node, ms, until: Infinity, text: "" as NoteText };
  };
  const notes = LOOKS.map(make);
  onLanguage(() => {
    for (const { node, text } of notes) node.textContent = typeof text === "string" ? "" : text();
  });
  const noteOf = (id: NoteId) => notes.find((note) => note.id === id) as (typeof notes)[number];

  return {
    show(id: NoteId, text: NoteText, ms?: number) {
      const note = noteOf(id);
      note.text = text;
      note.node.textContent = typeof text === "string" ? text : text();
      note.until = now() + (ms ?? note.ms);
    },
    /** Takes away what has stood long enough. Call it with each step, in a house and in a scene too. */
    update() {
      const time = now();
      for (const note of notes) {
        if (time < note.until) continue;
        note.until = Infinity;
        note.text = "";
        note.node.textContent = "";
      }
    },
    /** The place of the hint at a door (src/inside/porchView.ts). */
    door: {
      ownerDocument: lane.ownerDocument,
      append: (hint: HTMLElement) => void lane.insertBefore(hint, noteOf("jump").node),
    },
  };
}
