// SPDX-License-Identifier: GPL-3.0-or-later
import { POLICE_HEADS, POLICE_NOTE, policeRows } from "../police/table";
import { CONTROL_ROWS, SETTING_ROWS, TOUCH_ROWS } from "./controls";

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

/** The short paragraph at the top of the help on what the project is (REQ-053). */
export const PROJECT_SUMMARY =
  "Trudering open world is an open-world browser game of Munich-Trudering and Waldtrudering. " +
  "Its buildings, trees, terrain and streets are built from open map data of the Bavarian " +
  "survey office and OpenStreetMap.";

/** REQ-083: where the decals are; the tables above and below are those of the README. */
export const DECAL_NOTE =
  "The vehicle menu (G) and the paint shop (C, at a car repair shop) also put a decal on the " +
  "vehicle: racing stripes, hearts or a number. Each vehicle keeps its own.";

const EMPTY = "–";

/** Single keys side by side, such as "A D ← →", stay on one line; longer entries may break. */
const onOneLine = (keys: string) =>
  /^\S( \S)+$/u.test(keys) ? keys.replaceAll(" ", "\u00a0") : keys;

/**
 * Mount a closed help dialog in its container (REQ-048). Open it with showModal(): the dialog
 * then traps focus, closes on Esc and gives the focus back. The caller owns the listeners
 * for H and the touch "?" button. Who made the game is in the About overlay (REQ-053).
 */
export function renderHelp(container: HTMLElement, model: HelpModel): HTMLDialogElement {
  const document = container.ownerDocument;
  const make = (tag: string, text?: string) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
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
  const button = (text: string, onClick: () => void) => {
    const element = make("button", text);
    element.setAttribute("type", "button");
    element.addEventListener("click", onClick);
    return element;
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

  const about = button("About", () => model.onAbout());
  about.setAttribute("aria-keyshortcuts", "I");
  const options = button("Options", () => model.onOptions());
  options.setAttribute("aria-keyshortcuts", "O");
  const changelog = button("What's new", () => model.onChangelog());
  changelog.setAttribute("aria-keyshortcuts", "L");
  const vehicles = button("Vehicles", () => model.onVehicles());
  vehicles.setAttribute("aria-keyshortcuts", "G");
  const map = button("Map", () => model.onMap());
  map.setAttribute("aria-keyshortcuts", "M");
  const buttons = make("p");
  buttons.append(
    about,
    map,
    vehicles,
    options,
    changelog,
    button("Sources and licences", () => model.onSources()),
  );

  dialog.append(
    form,
    make("p", PROJECT_SUMMARY),
    buttons,
    make("h3", "Keys"),
    table(
      ["Key", "Walking", "Driving", "Flying"],
      CONTROL_ROWS.map(({ keys, does }) => [onOneLine(keys), does.walk, does.car, does.fly]),
    ),
    make("p", DECAL_NOTE),
    make("h3", "Touch"),
    table(
      ["Touch", "What it does"],
      TOUCH_ROWS.map(({ gesture, effect }) => [gesture, effect]),
    ),
    make("h3", "Police chase"),
    table(POLICE_HEADS, policeRows()),
    make("p", POLICE_NOTE),
    make("h3", "Settings"),
    table(
      ["Setting", "What it does"],
      SETTING_ROWS.map(({ setting, effect }) => [setting, effect]),
    ),
  );
  container.replaceChildren(dialog);
  return dialog as HTMLDialogElement;
}
