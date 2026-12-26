// SPDX-License-Identifier: GPL-3.0-or-later
// The About overlay (REQ-053, A-47): who made the game, the project link and the libraries.
// It is a dialog of its own; I or the About button opens it, also from the open help.
import { ABOUT } from "./about";
import type { Library } from "./libraries";

export interface AboutModel {
  /** The HUD version label, for example "v0.16.0". */
  readonly version: string;
  readonly libraries: readonly Library[];
  /** Build and test tools, shown under "Built with". */
  readonly tools: readonly Library[];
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
