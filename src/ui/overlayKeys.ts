// SPDX-License-Identifier: GPL-3.0-or-later
// The keys of the dialogs, and which dialog a key opens or closes. The dialogs themselves load after
// the start (REQ-073, dialogs.ts), so nothing here may import them.
import { PAINT_KEY, isHelpToggle } from "../game/input";
import { isBigMapToggle } from "./bigMap";

/** The keys of the dialogs (A-47, A-49, A-52, A-58). They are not game keys: the game never reads them. */
export const ABOUT_KEY = "KeyI";
export const OPTIONS_KEY = "KeyO";
export const CHANGELOG_KEY = "KeyL";
export const VEHICLES_KEY = "KeyG";

interface KeyPress {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}

/** Tells a plain press of the key; Ctrl with it and the other shortcuts stay with the browser. */
const plain =
  (code: string) =>
  (key: KeyPress): boolean =>
    key.code === code && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;

export const isAboutToggle = plain(ABOUT_KEY);
export const isOptionsToggle = plain(OPTIONS_KEY);
export const isChangelogToggle = plain(CHANGELOG_KEY);
export const isPaintToggle = plain(PAINT_KEY);
export const isVehiclesToggle = plain(VEHICLES_KEY);

/** The overlay that is open now, if any. */
export type OpenOverlay =
  "help" | "about" | "options" | "changelog" | "paint" | "vehicles" | "map" | undefined;

const TOGGLES = {
  help: isHelpToggle,
  about: isAboutToggle,
  options: isOptionsToggle,
  changelog: isChangelogToggle,
  paint: isPaintToggle,
  vehicles: isVehiclesToggle,
  map: isBigMapToggle,
} as const;

/**
 * What a key press does while at most one overlay is open: open Help, About, the options
 * (REQ-052), What's new (REQ-055), the vehicles (REQ-058) or the big map (REQ-063), close the open
 * one with its own key, leave the key to the open dialog, or pass it to the game. I, O, L, G and M in the help open
 * their dialogs, as the buttons there do; the caller closes the help first. The game opens the
 * paint shop (REQ-050): C works only near one.
 */
export function overlayStep(
  open: OpenOverlay,
  key: KeyPress,
):
  | "open-help"
  | "open-about"
  | "open-options"
  | "open-changelog"
  | "open-vehicles"
  | "open-map"
  | "close"
  | "dialog"
  | "game" {
  if (open && TOGGLES[open](key)) return "close";
  if (open && open !== "help") return "dialog";
  if (isAboutToggle(key)) return "open-about";
  if (isOptionsToggle(key)) return "open-options";
  if (isChangelogToggle(key)) return "open-changelog";
  if (isVehiclesToggle(key)) return "open-vehicles";
  if (isBigMapToggle(key)) return "open-map";
  if (open) return "dialog";
  return isHelpToggle(key) ? "open-help" : "game";
}
