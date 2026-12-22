// SPDX-License-Identifier: GPL-3.0-or-later
// The What's new overlay (REQ-055, A-52): every release with its date, time and bullets.
// L or the What's new button in the help opens it.
import type { Release } from "./releases";

/** The key that shows or hides What's new (A-52). It is not a game key: the game never reads it. */
export const CHANGELOG_KEY = "KeyL";

export interface ChangelogModel {
  /** Newest first; an entry without a time shows "not released yet". */
  readonly releases: readonly Release[];
  /** The time zone of the shown times; the one of the device if missing. */
  readonly timeZone?: string;
}

/** True for a plain press of L; Ctrl+L and the other shortcuts stay with the browser. */
export function isChangelogToggle(key: {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return key.code === CHANGELOG_KEY && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;
}

/** The releases, with the time of the release build at the entry of the built version. */
export function withBuildTime(
  releases: readonly Release[],
  version: string,
  time: string | null,
): readonly Release[] {
  if (time === null) return releases;
  return releases.map((release) =>
    release.version === version ? { released: time, ...release } : release,
  );
}

/** A UTC time in the time zone of the player, for example "22 Dec 2026, 15:49 CET". */
export function releaseTimeText(iso: string, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
    ...(timeZone === undefined ? {} : { timeZone }),
  }).formatToParts(new Date(iso));
  // The text between the parts differs between browsers, so only the parts count.
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value;
  return `${part("day")} ${part("month")} ${part("year")}, ${part("hour")}:${part("minute")} ${part("timeZoneName")}`;
}

/**
 * Mount a closed What's new dialog in its container. Open it with showModal(): the dialog then
 * traps focus, closes on Esc and gives the focus back.
 */
export function renderChangelog(container: HTMLElement, model: ChangelogModel): HTMLDialogElement {
  const document = container.ownerDocument;
  const make = (tag: string, text = "") => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };

  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "What's new");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("class", "help changelog");
  const form = make("form");
  form.setAttribute("method", "dialog");
  const close = make("button", "Close");
  close.setAttribute("type", "submit");
  form.append(make("h2", "What's new"), close);

  const entries = model.releases.flatMap(({ version, released, changes }) => {
    let when = make("span", "not released yet");
    if (released !== undefined) {
      when = make("time", releaseTimeText(released, model.timeZone));
      when.setAttribute("datetime", released);
    }
    const heading = make("h3");
    // The space keeps version and date apart for screen readers.
    heading.append(make("span", `v${version} `), when);
    const list = make("ul");
    list.append(...changes.map((change) => make("li", change)));
    return [heading, list];
  });

  dialog.append(form, ...entries);
  container.replaceChildren(dialog);
  return dialog;
}
