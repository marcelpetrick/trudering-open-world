// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-099: the race on the page: the box with the gate and the clock, which takes the place of the
 * errand, and the result. The short calls are a note (src/ui/notes.ts). Its look is in race.css.
 */
import { numbers, say, type Texts } from "../text/language";
import type { TrackId } from "./tracks";

/** Tenths of a second as a clock, for example 1:02.3. */
export function raceClock(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  const rest = numbers().num((tenths % 600) / 10, 1);
  return `${Math.floor(tenths / 600)}:${rest.padStart(4, "0")}`;
}

export interface RaceResult {
  readonly track: TrackId;
  readonly vehicle: string;
  /** The time, and the best one before it with this vehicle (s). */
  readonly seconds: number;
  readonly before: number | undefined;
}

/** The time against the best one before, for example "+1.3 s"; a dash without one. */
export function difference({ seconds, before }: RaceResult): string {
  if (before === undefined) return "–";
  const more = Math.round((seconds - before) * 10) / 10;
  const sign = more > 0 ? "+" : more < 0 ? "−" : "±";
  return `${sign}${say().race.seconds({ seconds: Math.abs(more) })}`;
}

export function createRaceHud(header: HTMLElement, onClose: () => void) {
  const document = header.ownerDocument;
  const make = (tag: string, text = "") => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
  const box = make("div");
  box.setAttribute("id", "race");
  const lines = [make("p"), make("p")] as const;
  box.append(...lines);
  const sheet = make("section");
  sheet.setAttribute("id", "race-result");
  sheet.setAttribute("role", "region");
  box.hidden = sheet.hidden = true;
  header.append(box, sheet);

  function build(result: RaceResult) {
    const { close, race } = say();
    const { seconds, before = seconds } = result;
    const button = make("button", close);
    button.setAttribute("type", "button");
    button.addEventListener("click", onClose);
    const bar = make("div");
    bar.append(make("h2", race.result.title), button);
    const facts = make("dl");
    for (const [name, value] of [
      [race.result.time, raceClock(seconds)],
      [race.result.best, raceClock(Math.min(seconds, before))],
      [race.result.difference, difference(result)],
    ] as const) {
      const row = make("div");
      row.append(make("dt", name), make("dd", value));
      facts.append(row);
    }
    // The first time is the best one too.
    const record = result.before === undefined || seconds < before;
    sheet.setAttribute("aria-label", race.result.name);
    const news = record ? [make("p", race.result.record)] : [];
    sheet.replaceChildren(bar, make("h3", race.names[result.track]), facts, ...news);
  }

  let shown: RaceResult | undefined;
  let language: Texts | undefined;
  return {
    /** Once per picture: the two lines of the box, and the result; undefined hides them. */
    show(texts: readonly [line: string, hint: string] | undefined, result: RaceResult | undefined) {
      lines.forEach((line, index) => {
        const text = texts?.[index] ?? "";
        if (line.textContent !== text) line.textContent = text;
      });
      if (box.hidden !== !texts) box.hidden = !texts;
      if (result === shown && say() === language) return;
      shown = result;
      language = say();
      sheet.hidden = !result;
      if (result) build(result);
    },
    remove() {
      box.remove();
      sheet.remove();
    },
  };
}
