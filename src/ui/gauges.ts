// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The bars beside the dial (REQ-084): the charge of the boost (REQ-085) and the reload of the tank
 * (REQ-097). A feature adds its bar with `game.gauges.add` and says what it shows now. The bars stand
 * left of the dial, as high as it; above it where only the number has room; and in its place while
 * the player has switched it off. speedoLayout.ts keeps the room for them.
 */
import { onLanguage, say } from "../text/language";
import type { DialRoom } from "./speedometer";

export type GaugeId = "boost" | "reload";
export interface GaugeReading {
  /** From 0 to 1. */
  readonly share: number;
  readonly state: "ready" | "active" | "empty" | "busy";
}
export interface Gauges {
  /** `read` runs in each picture; undefined while the bar has nothing to show. */
  add(id: GaugeId, read: () => GaugeReading | undefined): void;
  /** What this bar shows now, for a page with bars of its own (REQ-104). */
  read(id: GaugeId): GaugeReading | undefined;
}

/** The readings of a player whose bars stand somewhere else (REQ-104). */
export function createReadings(): Gauges {
  const readings = new Map<GaugeId, () => GaugeReading | undefined>();
  return {
    add: (id, read) => void readings.set(id, read),
    read: (id) => readings.get(id)?.(),
  };
}

/** The smallest step that shows, in percent. */
const STEP = 2;
const percentOf = (share: number) =>
  Math.round((Math.min(Math.max(share, 0), 1) * 100) / STEP) * STEP;

const nameOf = (id: GaugeId) => (id === "boost" ? say().boost.charge : say().reload.name);
function wordOf(state: GaugeReading["state"]): string {
  const { boost, reload } = say();
  return { ready: reload.ready, active: boost.active, empty: boost.empty, busy: reload.busy }[
    state
  ];
}

export function createGauges(document: Document) {
  const make = (tag: string) => document.createElement(tag);
  const box = make("div");
  box.setAttribute("id", "gauges");
  const bars: {
    readonly id: GaugeId;
    readonly read: () => GaugeReading | undefined;
    readonly element: HTMLElement;
    readonly word: HTMLElement;
    /** What stands on the page. */
    shown: string;
  }[] = [];
  let stands = "";
  onLanguage(() => {
    for (const bar of bars) bar.shown = "";
  });

  function add(id: GaugeId, read: () => GaugeReading | undefined) {
    const element = make("div");
    for (const [name, value] of [
      ["data-gauge", id],
      ["role", "meter"],
      ["aria-valuemin", "0"],
      ["aria-valuemax", "100"],
    ] as const)
      element.setAttribute(name, value);
    const word = make("b");
    element.append(make("span"), word);
    box.append(element);
    if (bars.length === 0) document.body.append(box);
    bars.push({ id, read, element, word, shown: "" });
  }

  function write(bar: (typeof bars)[number], { share, state }: GaugeReading) {
    const percent = percentOf(share);
    const next = `${percent} ${state}`;
    if (next === bar.shown) return;
    bar.shown = next;
    const word = wordOf(state);
    for (const [name, value] of [
      ["aria-label", nameOf(bar.id)],
      ["aria-valuenow", String(percent)],
      ["aria-valuetext", word],
      ["data-state", state],
      ["style", `--share:${percent}%`],
    ] as const)
      bar.element.setAttribute(name, value);
    // A bar that is ready says so by its full height; the word would only draw the eye.
    bar.word.textContent = state === "ready" ? "" : word;
  }

  /** Puts the bars beside the place of the dial, or into it while the dial does not show. */
  function put({ place, shown }: DialRoom) {
    if (!place) return;
    const { left, top, width, height } = place;
    const flat = place.kind === "compact";
    const look = [flat && "flat", !shown && "alone"].filter(Boolean).join(" ");
    const style = flat
      ? `left:${left}px;top:${shown ? top : top + height}px;width:${width}px`
      : `left:${shown ? left : left + width}px;top:${top}px;--dial:${height}px`;
    if (style + look === stands) return;
    stands = style + look;
    box.setAttribute("class", look);
    box.setAttribute("style", style);
  }

  return {
    add,
    read: (id: GaugeId) => bars.find((bar) => bar.id === id)?.read(),
    /** So many bars have something to show now. */
    count: () => bars.filter(({ read }) => read()).length,
    /** Call it once per picture, after the dial. */
    draw: (room: DialRoom) => {
      let some = false;
      for (const bar of bars) {
        const reading = bar.read();
        if (bar.element.hidden === Boolean(reading)) bar.element.hidden = !reading;
        if (!reading) continue;
        some = true;
        write(bar, reading);
      }
      const hidden = !some || !room.place;
      if (box.hidden !== hidden) box.hidden = hidden;
      put(room);
    },
  };
}
