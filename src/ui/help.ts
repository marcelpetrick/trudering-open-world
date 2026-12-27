// SPDX-License-Identifier: GPL-3.0-or-later
import { policeRows } from "../police/table";
import { sayMenu } from "../text/sayMenu";
import { mountDialog, type Make } from "./dialog";
import { controlRows, settingRows, touchRows } from "./helpTables";

export interface HelpModel {
  /** The caller closes help and opens the Sources dialog. */
  onSources(): void;
  /** The caller closes help and opens the About overlay (REQ-053). */
  onAbout(): void;
  /** The caller closes help and opens the Options overlay (REQ-052). */
  onOptions(): void;
  /** The caller closes help and opens the What's new overlay (REQ-055). */
  onChangelog(): void;
  /** The caller closes help and opens the vehicle menu (REQ-058). */
  onVehicles(): void;
  /** The caller closes help and opens the big map (REQ-063). */
  onMap(): void;
}

const EMPTY = "–";

/** Single keys side by side, such as "A D ← →", stay on one line; longer entries may break. */
const onOneLine = (keys: string) =>
  /^\S( \S)+$/u.test(keys) ? keys.replaceAll(" ", "\u00a0") : keys;

/** A table; a missing value shows as a dash. */
function table(
  make: Make,
  heads: readonly string[],
  rows: readonly (readonly (string | undefined)[])[],
) {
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
}

/**
 * Mount a closed help dialog in its container (REQ-048). The caller owns the listeners for H and
 * the touch "?" button. Who made the game is in the About overlay (REQ-053).
 */
export function renderHelp(container: HTMLElement, model: HelpModel): HTMLDialogElement {
  return mountDialog(container, "help", (make) => {
    const { help, police } = sayMenu();
    const button = (text: string, onClick: () => void, key?: string) => {
      const element = make("button", text);
      element.setAttribute("type", "button");
      if (key) element.setAttribute("aria-keyshortcuts", key);
      element.addEventListener("click", onClick);
      return element;
    };
    const { about, map, vehicles, options, news, sources } = help.buttons;
    const buttons = make("p");
    buttons.append(
      button(about, () => model.onAbout(), "I"),
      button(map, () => model.onMap(), "M"),
      button(vehicles, () => model.onVehicles(), "G"),
      button(options, () => model.onOptions(), "O"),
      button(news, () => model.onChangelog(), "L"),
      button(sources, () => model.onSources()),
    );
    const keys = controlRows().map(({ keys, does }) => [
      onOneLine(keys),
      ...[does.walk, does.car, does.fly],
    ]);
    return {
      title: help.title,
      content: [
        make("p", help.summary),
        buttons,
        make("h3", help.keys),
        table(make, help.keyHeads, keys),
        make("p", help.decals),
        make("h3", help.touch),
        table(
          make,
          help.touchHeads,
          touchRows().map(({ gesture, effect }) => [gesture, effect]),
        ),
        make("h3", police.title),
        table(make, police.heads, policeRows()),
        make("p", police.note),
        make("h3", help.settings),
        table(
          make,
          help.settingHeads,
          settingRows().map(({ setting, effect }) => [setting, effect]),
        ),
      ],
    };
  });
}
