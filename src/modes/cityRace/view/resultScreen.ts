// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the end of the city race: both times, who won, a name for each racer who finished, the best
 * times, and the way on. The game opens it when nobody races any more, so nobody types while the other
 * one still drives.
 */
import { SIDES, type Clock, type RaceLine, type Side, type TimeRow } from "./contract";
import type { Make } from "./page";
import { button, createScreen, timesList } from "./screen";
import { cityTexts } from "./texts";

/** So long (ms) the first field waits for the focus: the hands still play the race. */
export const SETTLE_MS = 1200;

/** Who won: the racer in the first place, or nobody alone. */
export type Outcome = Side | "draw" | "nobody";
export function outcomeOf(lines: readonly RaceLine[]): Outcome {
  const [first, ...more] = lines.filter(({ place }) => place === 1);
  if (!first) return "nobody";
  return more.length > 0 ? "draw" : (SIDES[first.racer] as Side);
}

export interface ResultModel {
  readonly clock: Clock;
  /** Cuts a name to its longest length while somebody types. */
  readonly cutName: (text: string) => string;
  /** The best times of now, the fastest first. */
  readonly times: () => readonly TimeRow[];
  /** The browser keeps all times of now; false when they hold only until the page closes. */
  readonly stored: () => boolean;
  /** Keeps the time of a finisher (s) with this name, which is empty when nobody typed one. */
  readonly onName: (name: string, seconds: number, side: Side) => void;
  readonly onAgain: () => void;
  readonly onBack: () => void;
}

/** What a racer has typed, and whether it is kept. */
interface Entry {
  text: string;
  saved: boolean;
}
const newEntries = (): Record<Side, Entry> => ({
  red: { text: "", saved: false },
  blue: { text: "", saved: false },
});

export function createResultScreen(container: HTMLElement, model: ResultModel) {
  const { clock, cutName, times, stored, onName, onAgain, onBack } = model;
  let lines: readonly RaceLine[] = [];
  let entries = newEntries();
  const fields = new Map<Side, HTMLInputElement>();
  let settle: ReturnType<typeof setTimeout> | undefined;

  /** The time of a finisher. */
  const secondsOf = (side: Side) =>
    lines.find(({ racer }) => racer === SIDES.indexOf(side))?.seconds;

  function outcomeText(outcome: Outcome): string {
    const { results, sides } = cityTexts();
    if (outcome === "draw" || outcome === "nobody") return results[outcome];
    return results.wins({ name: sides[outcome] });
  }

  function save(side: Side) {
    const entry = entries[side];
    const seconds = secondsOf(side);
    if (entry.saved || seconds === undefined) return;
    entry.saved = true;
    entry.text = entry.text.trim();
    onName(entry.text, seconds, side);
  }
  /** The rows of the times that were kept now: of equal times the last ones are the new ones. */
  function marksIn(rows: readonly TimeRow[]): number[] {
    const kept = SIDES.filter((side) => entries[side].saved).map(secondsOf);
    return [...new Set(kept)].flatMap((time) => {
      const same = rows.flatMap(({ seconds }, index) => (seconds === time ? [index] : []));
      return same.slice(-kept.filter((seconds) => seconds === time).length);
    });
  }

  function field(make: Make, side: Side) {
    const { results, sides } = cityTexts();
    const entry = entries[side];
    const form = make("form");
    const input = make("input");
    for (const [name, value] of Object.entries({
      ...{ type: "text", autocomplete: "off", spellcheck: "false", placeholder: sides[side] },
      "aria-label": results.nameOf({ name: sides[side] }),
    }))
      input.setAttribute(name, value);
    input.value = entry.text;
    input.disabled = entry.saved;
    const read = () => {
      const kept = cutName(input.value);
      if (kept !== input.value) input.value = kept;
      entry.text = kept;
    };
    input.addEventListener("input", (event) => {
      // An input method builds one character from many letters: it is not cut before it is ready.
      if (!event.isComposing) read();
    });
    input.addEventListener("compositionend", read);
    // A key that is down since the race repeats; it writes only after a fresh press.
    let fresh = false;
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      fresh ||= !event.repeat;
      if (!fresh) event.preventDefault();
    });
    fields.set(side, input);
    const submit = make("button", "", results.save);
    submit.setAttribute("type", "submit");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      save(side);
      screen.fill();
      focusNext();
    });
    const said = stored() ? results.saved : results.notKept;
    form.append(input, entry.saved ? make("strong", "race-saved", said) : submit);
    return form;
  }

  function racer(make: Make, side: Side) {
    const { results, sides } = cityTexts();
    const seconds = secondsOf(side);
    const box = make("section", `race-one ${side}`);
    box.append(
      make("h3", "", sides[side]),
      make("p", "race-time", seconds === undefined ? results.gaveUp : clock(seconds)),
      ...(seconds === undefined ? [] : [field(make, side)]),
    );
    return box;
  }

  /** To the next name that is missing, else to the dialog: Enter is still down on a button. */
  function focusNext() {
    const next = SIDES.map((side) => fields.get(side)).find((input) => input?.disabled === false);
    (next ?? screen.dialog).focus();
  }

  /** Keeps the times whose names are not sent, so no finisher loses a best time, and goes on. */
  const leave = (go: () => void) => () => {
    SIDES.forEach(save);
    go();
  };

  const screen = createScreen(container, {
    look: "race-result",
    onEscape: () => undefined,
    fill(make) {
      const { results, course } = cityTexts();
      fields.clear();
      const [won, rows] = [outcomeOf(lines), times()];
      const outcome = make("p", "race-outcome", outcomeText(won));
      outcome.setAttribute("data-outcome", won);
      const both = make("div", "race-both");
      both.append(...SIDES.map((side) => racer(make, side)));
      const best = make("section", "race-best");
      best.append(
        make("h3", "", results.best),
        make("p", "race-course", course),
        timesList(make, rows, clock, marksIn(rows)),
      );
      const foot = make("div", "race-buttons");
      foot.append(
        button(make, results.back, leave(onBack)),
        button(make, results.again, leave(onAgain), "race-go"),
      );
      return { title: results.title, content: [outcome, both, best, foot] };
    },
  });

  return {
    /** When both racers have finished or given up: the lines of the event `results`. */
    open(next: readonly RaceLine[]) {
      lines = next;
      entries = newEntries();
      screen.open();
      settle = setTimeout(() => {
        if (container.ownerDocument.activeElement === screen.dialog) focusNext();
      }, SETTLE_MS);
    },
    close() {
      clearTimeout(settle);
      screen.close();
    },
    remove() {
      clearTimeout(settle);
      screen.remove();
    },
  };
}
export type ResultScreen = ReturnType<typeof createResultScreen>;
