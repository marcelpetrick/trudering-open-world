// SPDX-License-Identifier: GPL-3.0-or-later
// The About overlay (REQ-053, A-47): who made the game, the project link and the libraries.
// It is a dialog of its own; I or the About button opens it, also from the open help.
import { isHelpToggle } from "../game/input";
import { ABOUT } from "./about";
import { isBigMapToggle } from "./bigMap";
import { isChangelogToggle } from "./changelogOverlay";
import type { Library } from "./libraries";
import { isOptionsToggle } from "./optionsOverlay";
import { isPaintToggle } from "./paintOverlay";
import { isVehiclesToggle } from "./vehicleOverlay";

/** The key that shows or hides About (A-47). It is not a game key: the game never reads it. */
export const ABOUT_KEY = "KeyI";

export interface AboutModel {
  /** The HUD version label, for example "v0.16.0". */
  readonly version: string;
  readonly libraries: readonly Library[];
  /** Build and test tools, shown under "Built with". */
  readonly tools: readonly Library[];
}

interface KeyPress {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}

/** True for a plain press of I; Ctrl+I and the other shortcuts stay with the browser. */
export function isAboutToggle(key: KeyPress): boolean {
  return key.code === ABOUT_KEY && !key.repeat && !key.ctrlKey && !key.metaKey && !key.altKey;
}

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

/**
 * Mount a closed About dialog in its container. Open it with showModal(): the dialog then
 * traps focus, closes on Esc and gives the focus back.
 */
export function renderAbout(container: HTMLElement, model: AboutModel): HTMLDialogElement {
  const document = container.ownerDocument;
  const make = (tag: string, text?: string) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const link = (text: string, href: string, external: boolean) => {
    const anchor = make("a", text);
    anchor.setAttribute("href", href);
    if (external) {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener");
    }
    return anchor;
  };
  const item = (label: string, value: HTMLElement) => {
    const line = make("li");
    line.append(make("span", label), value);
    return line;
  };
  const list = (entries: readonly Library[]) => {
    const element = make("ul");
    element.append(
      ...entries.map(({ name, version, licence }) => make("li", `${name} ${version} — ${licence}`)),
    );
    return element;
  };

  const dialog = make("dialog");
  dialog.setAttribute("aria-label", "About");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("class", "help about");
  const form = make("form");
  form.setAttribute("method", "dialog");
  const close = make("button", "Close");
  close.setAttribute("type", "submit");
  form.append(make("h2", "About"), close);

  const who = make("ul");
  who.append(
    item("Made by ", make("span", ABOUT.maker)),
    item("Mail: ", link(ABOUT.mail, `mailto:${ABOUT.mail}`, false)),
    item("Project: ", link(ABOUT.project, ABOUT.project, true)),
    item("Version: ", make("span", model.version)),
    item("Licence: ", make("span", ABOUT.licence)),
  );

  dialog.append(
    form,
    make("h3", "Who made it"),
    who,
    make("h3", "Libraries"),
    list(model.libraries),
    make("h3", "Built with"),
    list(model.tools),
  );
  container.replaceChildren(dialog);
  return dialog as HTMLDialogElement;
}
