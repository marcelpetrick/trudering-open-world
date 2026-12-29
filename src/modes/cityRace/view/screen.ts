// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: what the start screen and the result of the city race share: a dialog in front of the game
 * that has the focus itself, fills itself again in another language, and closes only when the game
 * closes it.
 */
import { onLanguage } from "../../../text/language";
import type { Clock, TimeRow } from "./contract";
import { maker, type Make } from "./page";
import { cityTexts } from "./texts";
import "./screens.css";

interface ScreenModel {
  readonly look: string;
  /** The title, and what stands below it. */
  readonly fill: (make: Make) => {
    readonly title: string;
    readonly content: readonly HTMLElement[];
  };
  readonly onEscape: () => void;
}

export function createScreen(container: HTMLElement, { look, fill, onEscape }: ScreenModel) {
  const make = maker(container.ownerDocument);
  const dialog = make("dialog", `race-screen ${look}`);
  dialog.setAttribute("aria-modal", "true");
  // Keys of the race are Space and Enter: they would press a button that has the focus.
  dialog.setAttribute("tabindex", "-1");
  dialog.setAttribute("autofocus", "");
  let shown = false;
  function build() {
    const { title, content } = fill(make);
    dialog.setAttribute("aria-label", title);
    dialog.replaceChildren(make("h2", "", title), ...content);
  }
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    onEscape();
  });
  // A browser may close it all the same, for example after a second Escape.
  dialog.addEventListener("close", () => {
    if (shown) dialog.showModal();
  });
  const silence = onLanguage(build);
  container.append(dialog);
  return {
    dialog,
    /** Makes what it shows anew. */
    fill: build,
    open() {
      build();
      shown = true;
      dialog.showModal();
      dialog.focus();
    },
    close() {
      shown = false;
      dialog.close();
    },
    remove: () => {
      silence();
      dialog.remove();
    },
  };
}

export function button(make: Make, text: string, onClick: () => void, look = "") {
  const made = make("button", look, text);
  made.setAttribute("type", "button");
  made.addEventListener("click", onClick);
  return made;
}

/** The list of best times; the times of now have a mark. */
export function timesList(
  make: Make,
  rows: readonly TimeRow[],
  clock: Clock,
  marks: readonly number[] = [],
) {
  if (rows.length === 0) return make("p", "race-times", cityTexts().start.noTimes);
  const list = make("ol", "race-times");
  rows.forEach(({ place, name, seconds }, index) => {
    const row = make("li");
    row.setAttribute("value", String(place));
    if (marks.includes(index)) row.setAttribute("aria-current", "true");
    // A name keeps its own direction of writing.
    row.append(make("bdi", "", name || "–"), make("b", "", clock(seconds)));
    list.append(row);
  });
  return list;
}
