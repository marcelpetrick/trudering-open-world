// SPDX-License-Identifier: GPL-3.0-or-later
// The About overlay (REQ-053, A-47): who made the game, the project link and the libraries.
// It is a dialog of its own; I or the About button opens it, also from the open help.
import { sayMenu } from "../text/sayMenu";
import { ABOUT } from "./about";
import { mountDialog } from "./dialog";
import type { Library } from "./libraries";

export interface AboutModel {
  /** The HUD version label, for example "v0.16.0". */
  readonly version: string;
  readonly libraries: readonly Library[];
  /** Build and test tools, shown under "Built with". */
  readonly tools: readonly Library[];
}

/** Mounts a closed About dialog in its container. Open it with showModal(). */
export function renderAbout(container: HTMLElement, model: AboutModel): HTMLDialogElement {
  return mountDialog(container, "help about", (make) => {
    const text = sayMenu().about;
    const link = (value: string, href: string, external: boolean) => {
      const anchor = make("a", value);
      anchor.setAttribute("href", href);
      if (external) {
        anchor.setAttribute("target", "_blank");
        anchor.setAttribute("rel", "noopener");
      }
      return anchor;
    };
    const list = (items: readonly HTMLElement[]) => {
      const element = make("ul");
      element.append(...items);
      return element;
    };
    const item = (label: string, value: HTMLElement) => {
      const line = make("li");
      line.append(make("span", label), value);
      return line;
    };
    const libraries = (entries: readonly Library[]) =>
      list(
        entries.map(({ name, version, licence }) => make("li", `${name} ${version} — ${licence}`)),
      );
    return {
      title: text.title,
      content: [
        make("h3", text.who),
        list([
          item(text.maker, make("span", ABOUT.maker)),
          item(text.mail, link(ABOUT.mail, `mailto:${ABOUT.mail}`, false)),
          item(text.project, link(ABOUT.project, ABOUT.project, true)),
          item(text.version, make("span", model.version)),
          item(text.licence, make("span", ABOUT.licence)),
        ]),
        make("p", text.corrections),
        make("h3", text.libraries),
        libraries(model.libraries),
        make("h3", text.tools),
        libraries(model.tools),
      ],
    };
  });
}
