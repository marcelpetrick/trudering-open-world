// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The box with the frames per second (REQ-029, REQ-072, A-72): a large number, the frame time, a
 * word for its colour and a graph of the last 10 s. Its place and look are in fpsBox.css. It
 * changes only once per second. It is not read out; a screen reader can go to it.
 */
import type { FpsBoxSize } from "../game/options";
import { inLanguage, numbers, say } from "../text/language";
import type { FpsReading } from "./fps";

export type FpsLevel = "smooth" | "fair" | "slow";

/** A shape for each colour, so they differ also without the colour. */
const SIGNS: Readonly<Record<FpsLevel, string>> = { smooth: "●", fair: "▲", slow: "■" };

/** A frame longer than this is a spike in the graph; 35 ms, so a steady 30 fps has none. */
export const SPIKE_MS = 35;
/** The top of the graph in ms; longer frames are cut there, and the label says how long. */
const TOP_MS = 50;
/** From this column on the label of the longest frame stands left of it. */
const LABEL_SIDE = 60;

/** Green from 50 fps, yellow from 30, red below; by the number that shows. */
export function fpsLevel(fps: number): FpsLevel {
  const shown = Math.round(fps);
  if (shown >= 50) return "smooth";
  return shown >= 30 ? "fair" : "slow";
}

/** One column per slice; the units are a slice across and a millisecond up. */
export function graphMarkup(columns: readonly number[]): string {
  let column = "";
  let spike = "";
  columns.forEach((ms, index) => {
    if (ms <= 0) return;
    const height = Number(Math.min(ms, TOP_MS).toFixed(1));
    const bar = `M${index} ${TOP_MS}v-${height}h1v${height}z`;
    if (ms > SPIKE_MS) spike += bar;
    else column += bar;
  });
  // The lines stand for 60 and 30 frames per second.
  const lines = [1000 / 60, 1000 / 30].map((ms) => `M0 ${(TOP_MS - ms).toFixed(1)}H100`).join("");
  return (
    `<svg viewBox="0 0 100 ${TOP_MS}" preserveAspectRatio="none" aria-hidden="true">` +
    `<path class="column" d="${column}"/><path class="spike" d="${spike}"/>` +
    `<path class="line" d="${lines}"/></svg>`
  );
}

/** The length of the longest frame and its place beside the column; undefined without a spike. */
export function spikeLabel(
  columns: readonly number[],
): { readonly text: string; readonly style: string } | undefined {
  const longest = Math.max(...columns);
  if (longest <= SPIKE_MS) return undefined;
  const index = columns.lastIndexOf(longest);
  const style = index < LABEL_SIDE ? `left: ${index + 2}%` : `right: ${101 - index}%`;
  return { text: `${Math.round(longest)} ms`, style };
}

export interface FpsBox {
  /** Shows the reading of the last second and the history, unless it is off; once per second. */
  show(reading: FpsReading, columns: readonly number[]): void;
  setSize(size: FpsBoxSize): void;
}

/** Adds the box to the parent (the HUD layer). */
export function createFpsBox(parent: HTMLElement): FpsBox {
  const document = parent.ownerDocument;
  const make = (tag: string, name = "", text = "") => {
    const element = document.createElement(tag);
    if (name) element.setAttribute("class", name);
    element.textContent = text;
    return element;
  };
  const box = make("div");
  box.setAttribute("id", "fps");
  box.setAttribute("role", "group");
  box.setAttribute("data-size", "large");
  const value = make("p", "fps-value");
  const number = make("b", "", "–");
  const unit = make("span");
  value.append(number, unit);
  const time = make("p", "fps-ms");
  const word = make("p", "fps-word");
  let last: { readonly level: FpsLevel; readonly ms: number } | undefined;
  function write() {
    if (!last) return;
    time.textContent = `${numbers().num(last.ms, 1)} ms`;
    word.textContent = `${SIGNS[last.level]} ${say().fps[last.level]}`;
  }
  inLanguage(() => {
    box.setAttribute("aria-label", say().fps.name);
    unit.textContent = say().fps.unit;
    write();
  });
  const graph = make("div", "fps-graph");
  const picture = make("div");
  const spike = make("span", "fps-spike");
  spike.hidden = true;
  graph.append(picture, spike);
  box.append(value, time, word, graph);
  parent.append(box);

  return {
    show({ fps, ms }, columns) {
      if (box.hidden) return;
      const level = fpsLevel(fps);
      box.setAttribute("data-level", level);
      number.textContent = String(Math.round(fps));
      last = { level, ms };
      write();
      picture.innerHTML = graphMarkup(columns);
      const label = spikeLabel(columns);
      spike.hidden = !label;
      if (!label) return;
      spike.textContent = label.text;
      spike.setAttribute("style", label.style);
    },
    setSize(size) {
      box.hidden = size === "off";
      if (size !== "off") box.setAttribute("data-size", size);
    },
  };
}
