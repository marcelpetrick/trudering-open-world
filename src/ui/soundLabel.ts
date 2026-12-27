// SPDX-License-Identifier: GPL-3.0-or-later
/** The sound state in the HUD (REQ-019): muted or on, and the key that toggles it. */

import { MUTE_KEY } from "../audio/settings";

export function soundText(muted: boolean): string {
  return `${muted ? "Muted" : "Sound on"} (${MUTE_KEY.slice("Key".length)})`;
}

export interface SoundLabel {
  set: (muted: boolean) => void;
}

/** Appends "Muted (U)" to the quiet line at the foot; the page shows it only while it is muted. */
export function createSoundLabel(line: HTMLElement, muted: boolean): SoundLabel {
  const span = line.ownerDocument.createElement("span");
  span.setAttribute("id", "sound");
  span.setAttribute("aria-live", "polite");
  line.append(span);
  const set = (next: boolean) => {
    span.textContent = soundText(next);
    span.setAttribute("data-muted", String(next));
  };
  set(muted);
  return { set };
}

export interface MuteViews {
  /** Adds a view and shows it the current state. */
  add(view: (muted: boolean) => void): void;
  /** Shows a new state in every view. */
  set(muted: boolean): void;
}

/** Every view of the mute state (the HUD label, the touch Sound checkbox) shows the same state. */
export function createMuteViews(muted: boolean): MuteViews {
  const views: ((muted: boolean) => void)[] = [];
  let current = muted;
  return {
    add(view) {
      views.push(view);
      view(current);
    },
    set(next) {
      current = next;
      for (const view of views) view(next);
    },
  };
}
