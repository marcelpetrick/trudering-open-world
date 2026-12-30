// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The banner of a police chase (REQ-051), in the style of the speed trap notice. Its place and
 * colours are in index.html. It is a status region that stays in the page: a screen reader
 * announces a new text only in a region that was there before.
 */
import type { ChasePhase } from "../police/chase";
import { say } from "../text/language";

/** What the player reads for a moment in place of the text of the phase. */
export type PoliceNotice = "more" | "tank";

export function bannerText(phase: ChasePhase, notice?: PoliceNotice): string {
  const { stop, caught, ...notices } = say().police;
  if (notice) return notices[notice];
  if (phase === "chasing") return stop;
  return phase === "caught" ? caught : "";
}

/** Adds the empty banner to the page. Without a text it shows nothing. A second one has another id. */
export function createPoliceBanner(parent: HTMLElement, id = "police-banner") {
  const banner = parent.ownerDocument.createElement("div");
  banner.setAttribute("id", id);
  banner.setAttribute("role", "status");
  // The first of all notices, so a low window always shows it (index.html).
  parent.prepend(banner);
  let shown = "";
  return {
    /** Call it once per frame. */
    show(phase: ChasePhase, notice?: PoliceNotice): void {
      const text = bannerText(phase, notice);
      if (text === shown) return;
      shown = text;
      banner.textContent = text;
    },
  };
}
