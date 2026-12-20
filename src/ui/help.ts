// SPDX-License-Identifier: GPL-3.0-or-later
import { ABOUT } from "./about";
import { CONTROL_ROWS, SETTING_ROWS, TOUCH_ROWS } from "./controls";
import type { Library } from "./libraries";

export interface HelpModel {
  /** The HUD version label, for example "v0.14.0". */
  readonly version: string;
  readonly libraries: readonly Library[];
  /** Build and test tools, shown under "Built with". */
  readonly tools: readonly Library[];
  /** The About part links to the Sources dialog; the caller closes help and opens it. */
  onSources(): void;
}

const EMPTY = "–";

/**
 * Mount a closed help dialog in its container (REQ-048). Open it with showModal(): the dialog
 * then traps focus, closes on Esc and gives the focus back. The caller owns the listeners
 * for H and the touch "?" button.
 */
export function renderHelp(container: HTMLElement, model: HelpModel): HTMLDialogElement {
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
  const table = (heads: readonly string[], rows: readonly (readonly (string | undefined)[])[]) => {
    const head = make("tr");
    head.append(...heads.map((text) => make("th", text)));
    const header = make("thead");
    header.append(head);
    const body = make("tbody");
    for (const row of rows) {
      const line = make("tr");
      line.append(
        ...heads.map((label, index) => {
          const text = row[index];
          const cell = make("td", text ?? EMPTY);
          cell.setAttribute("data-label", label);
          if (text === undefined) cell.setAttribute("data-empty", "true");
          return cell;
        }),
      );
      body.append(line);
    }
    const element = make("table");
    element.append(header, body);
    return element;
  };
  const item = (label: string, value: HTMLElement) => {
    const line = make("li");
    line.append(make("span", label), value);
    return line;
  };

  const dialog = make("dialog");
  dialog.setAttribute("aria-label", "Help");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("class", "help");
  const form = make("form");
  form.setAttribute("method", "dialog");
  const close = make("button", "Close");
  close.setAttribute("type", "submit");
  form.append(make("h2", "Help"), close);

  const about = make("ul");
  about.append(
    item("Made by ", make("span", ABOUT.maker)),
    item("Mail: ", link(ABOUT.mail, `mailto:${ABOUT.mail}`, false)),
    item("Project: ", link(ABOUT.project, ABOUT.project, true)),
    item("Version: ", make("span", model.version)),
    item("Licence: ", make("span", ABOUT.licence)),
  );
  const list = (entries: readonly Library[]) => {
    const element = make("ul");
    element.append(
      ...entries.map(({ name, version, licence }) => make("li", `${name} ${version} — ${licence}`)),
    );
    return element;
  };
  const sources = make("button", "Sources and licences");
  sources.setAttribute("type", "button");
  sources.addEventListener("click", () => model.onSources());
  const sourcesLine = make("p");
  sourcesLine.append(sources);

  dialog.append(
    form,
    make("h3", "Keys"),
    table(
      ["Key", "Walking", "Driving", "Flying"],
      CONTROL_ROWS.map(({ keys, does }) => [keys, does.walk, does.car, does.fly]),
    ),
    make("h3", "Touch"),
    table(
      ["Touch", "What it does"],
      TOUCH_ROWS.map(({ gesture, effect }) => [gesture, effect]),
    ),
    make("h3", "Settings"),
    table(
      ["Setting", "What it does"],
      SETTING_ROWS.map(({ setting, effect }) => [setting, effect]),
    ),
    make("h3", "About"),
    about,
    make("h3", "Libraries"),
    list(model.libraries),
    make("h3", "Built with"),
    list(model.tools),
    sourcesLine,
  );
  container.replaceChildren(dialog);
  return dialog as HTMLDialogElement;
}
