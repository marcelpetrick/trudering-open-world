// SPDX-License-Identifier: GPL-3.0-or-later
// The keys of the dialogs, and which dialog a key opens or closes. The dialogs themselves and the big map
// are not in the code of the start (REQ-073, dialogs.ts, maps.ts), so nothing here may import them.
import { isHelpToggle } from "../game/input";
import { ABOUT_KEY, BIG_MAP_KEY, CHANGELOG_KEY, OPTIONS_KEY, VEHICLES_KEY } from "../input/keys";
import { ownKeys } from "../input/keyStore";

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
/** The player may choose this one (REQ-106). */
export const isPaintToggle = (key: KeyPress) =>
  ownKeys()
    .keysOf("alone", "paint")
    .some((code) => plain(code)(key));
export const isVehiclesToggle = plain(VEHICLES_KEY);
export const isBigMapToggle = plain(BIG_MAP_KEY);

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
