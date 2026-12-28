// SPDX-License-Identifier: GPL-3.0-or-later
// The What's new overlay (REQ-055, A-52): every release with its date, time and bullets, in the
// language of now (REQ-084). Releases before v0.33.0 have English bullets only, and one line says so.
// L or the What's new button in the help opens it.
import { language, numbers } from "../text/language";
import { sayMenu } from "../text/sayMenu";
import { mountDialog } from "./dialog";
import type { Release } from "./releases";

export interface ChangelogModel {
  /** Newest first; an entry without a time shows "not released yet". */
  readonly releases: readonly Release[];
  /** The time zone of the shown times; the one of the device if missing. */
  readonly timeZone?: string;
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
  const parts = new Intl.DateTimeFormat(numbers().locale, {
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
    String(parts.find((candidate) => candidate.type === type)?.value);
  return sayMenu().news.time({
    ...{ day: part("day"), month: part("month"), year: part("year") },
    ...{ clock: `${part("hour")}:${part("minute")}`, zone: part("timeZoneName") },
  });
}

/** Mounts a closed What's new dialog in its container. Open it with showModal(). */
export function renderChangelog(container: HTMLElement, model: ChangelogModel): HTMLDialogElement {
  return mountDialog(container, "help changelog", (make) => {
    const now = language();
    const ownOf = ({ changes, texts }: Release) => (now === "en" ? changes : texts?.[now]);
    const firstEnglish = model.releases.find((release) => !ownOf(release));
    const content = model.releases.flatMap((release) => {
      const { version, released, changes } = release;
      let when = make("span", sayMenu().news.unreleased);
      if (released !== undefined) {
        when = make("time", releaseTimeText(released, model.timeZone));
        when.setAttribute("datetime", released);
      }
      const heading = make("h3");
      // The space keeps version and date apart for screen readers.
      heading.append(make("span", `v${version} `), when);
      const list = make("ul");
      const own = ownOf(release);
      if (!own) list.setAttribute("lang", "en");
      list.append(...(own ?? changes).map((change) => make("li", change)));
      const note = release === firstEnglish ? [make("p", sayMenu().news.older)] : [];
      return [...note, heading, list];
    });
    return { title: sayMenu().news.title, content };
  });
}
