// SPDX-License-Identifier: GPL-3.0-or-later
/** The sound state in the HUD (REQ-019): muted or on, and the key that toggles it. */

export function soundText(muted: boolean): string {
  return muted ? "Muted (M)" : "Sound on (M)";
}

export interface SoundLabel {
  set(muted: boolean): void;
}

/** Appends " · Muted (M)" to a HUD line (the details line of the header). */
export function createSoundLabel(line: HTMLElement, muted: boolean): SoundLabel {
  const span = line.ownerDocument.createElement("span");
  span.setAttribute("id", "sound");
  span.setAttribute("aria-live", "polite");
  line.append(" · ", span);
  const set = (next: boolean) => {
    span.textContent = soundText(next);
  };
  set(muted);
  return { set };
}
