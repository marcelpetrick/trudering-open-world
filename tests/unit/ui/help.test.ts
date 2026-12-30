// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { ABOUT } from "../../../src/ui/about";
import { policeRows } from "../../../src/police/table";
import { sayMenu } from "../../../src/text/sayMenu";
import { renderHelp } from "../../../src/ui/help";
import { controlRows, settingRows, touchRows } from "../../../src/ui/helpTables";
import { TestElement, all, button, section, textOf } from "./testDom";

const { summary: PROJECT_SUMMARY, decals: DECAL_NOTE } = sayMenu().help;
const { heads: POLICE_HEADS, note: POLICE_NOTE } = sayMenu().police;
const CONTROL_ROWS = controlRows();

const rowsOf = (table: TestElement) =>
  all(table, "tbody")[0]?.children.map((row) => row.children.map((cell) => cell.textContent));

/** The keys of a row as the help shows them: single keys never break into two lines. */
const inOneLine = (keys: string) =>
  ["W S ↑ ↓", "A D ← →"].includes(keys) ? keys.replaceAll(" ", "\u00a0") : keys;

function render(calls: string[] = []) {
  const container = new TestElement("div");
  container.append(new TestElement("p"));
  const dialog = renderHelp(container as unknown as HTMLElement, {
    onSources: () => calls.push("sources"),
    onAbout: () => calls.push("about"),
    onOptions: () => calls.push("options"),
    onChangelog: () => calls.push("changelog"),
    onVehicles: () => calls.push("vehicles"),
    onMap: () => calls.push("map"),
  });
  const [element] = container.children;
  if (!element) throw new Error("no dialog");
  return { container, dialog, element };
}

describe("renderHelp", () => {
  it("mounts one named modal dialog with a heading bar and a close button, replacing old content", () => {
    const { container, dialog, element } = render();
    expect(container.children).toEqual([dialog]);
    expect(element.tag).toBe("dialog");
    expect(Object.fromEntries(element.attributes)).toEqual({
      "aria-label": "Help",
      "aria-modal": "true",
      class: "help",
    });
    // The heading and the close button share one bar that stays in view while the list scrolls.
    const [form] = element.children;
    const [heading, close] = form?.children ?? [];
    expect([heading?.tag, heading?.textContent]).toEqual(["h2", "Help"]);
    expect([form?.tag, form?.attributes.get("method")]).toEqual(["form", "dialog"]);
    expect([close?.tag, close?.textContent, close?.attributes.get("type")]).toEqual([
      "button",
      "Close",
      "submit",
    ]);
  });

  it("says in a short paragraph first what the project is (REQ-053)", () => {
    const { element } = render();
    const [, summary, buttons] = element.children;
    expect([summary?.tag, summary?.textContent]).toEqual(["p", PROJECT_SUMMARY]);
    expect(PROJECT_SUMMARY).toBe(
      "Trudering open world is an open-world browser game of Munich-Trudering and Waldtrudering. " +
        "Its buildings, trees, terrain and streets are built from open map data of the Bavarian " +
        "survey office and OpenStreetMap.",
    );
    expect(PROJECT_SUMMARY.split(". ")).toHaveLength(2);
    expect(buttons?.children.map((child) => child.textContent)).toEqual([
      "About",
      "Map",
      "Vehicles",
      "Options",
      "What's new",
      "Sources and licences",
    ]);
  });

  it("lists every row of the shared table with one cell per mode", () => {
    const { element } = render();
    const keys = section(element, "Keys");
    expect(all(keys, "th").map((cell) => cell.textContent)).toEqual([
      "Key",
      "Walking",
      "Driving",
      "Flying",
    ]);
    const dash = "–";
    expect(rowsOf(keys)).toEqual(
      CONTROL_ROWS.map((row) => [
        inOneLine(row.keys),
        row.does.walk ?? dash,
        row.does.car ?? dash,
        row.does.fly ?? dash,
      ]),
    );
    const first = all(keys, "tbody")[0]?.children[0]?.children;
    expect(first?.map((cell) => cell.attributes.get("data-label"))).toEqual([
      "Key",
      "Walking",
      "Driving",
      "Flying",
    ]);
    const pogo = CONTROL_ROWS.findIndex((row) => row.keys === "J");
    const emptyCell = all(keys, "tbody")[0]?.children[pogo]?.children[2];
    expect(emptyCell?.attributes.get("data-empty")).toBe("true");
    expect(first?.[1]?.attributes.has("data-empty")).toBe(false);
  });

  it("explains the touch gestures and the settings, and ends there", () => {
    const { element } = render();
    expect(rowsOf(section(element, "Touch"))).toEqual(
      touchRows().map(({ gesture, effect }) => [gesture, effect]),
    );
    expect(rowsOf(section(element, "Settings"))).toEqual(
      settingRows().map(({ setting, effect }) => [setting, effect]),
    );
    expect(all(element, "h3").map((heading) => heading.textContent)).toEqual([
      "Keys",
      "Touch",
      "Police chase",
      "Settings",
    ]);
    expect(element.children.at(-1)?.tag).toBe("table");
  });

  it("says where to put on a decal (REQ-083)", () => {
    const { element } = render();
    const keys = section(element, "Keys");
    const note = element.children[element.children.indexOf(keys) + 1];
    expect([note?.tag, note?.textContent]).toEqual(["p", DECAL_NOTE]);
    for (const word of ["stripes", "hearts", "number", "G", "C"])
      expect(DECAL_NOTE).toContain(word);
  });

  it("explains the police chase with the rows of the README and how to turn it off (REQ-051)", () => {
    const { element } = render();
    const rules = section(element, "Police chase");
    expect(all(rules, "th").map((cell) => cell.textContent)).toEqual(POLICE_HEADS);
    expect(rowsOf(rules)).toEqual(policeRows());
    const note = element.children[element.children.indexOf(rules) + 1];
    expect([note?.tag, note?.textContent]).toEqual(["p", POLICE_NOTE]);
  });

  it("leaves the maker, the mail and the libraries to the About overlay (REQ-053)", () => {
    const { element } = render();
    expect(all(element, "a")).toEqual([]);
    expect(all(element, "ul")).toEqual([]);
    // The text of every descendant counts, also the nested Close button and table cells.
    const text = textOf(element);
    expect(text).toContain("Close");
    expect(text).toContain(PROJECT_SUMMARY);
    expect(text).not.toContain(ABOUT.maker);
    expect(text).not.toContain(ABOUT.mail);
  });

  it("opens About, the options, What's new, the vehicles, the big map and the Sources dialog from their buttons", () => {
    const calls: string[] = [];
    const { element } = render(calls);
    const about = button(element, "About");
    const options = button(element, "Options");
    const sources = button(element, "Sources and licences");
    expect(Object.fromEntries(about.attributes)).toEqual({
      type: "button",
      "aria-keyshortcuts": "I",
    });
    expect(Object.fromEntries(options.attributes)).toEqual({
      type: "button",
      "aria-keyshortcuts": "O",
    });
    expect(Object.fromEntries(sources.attributes)).toEqual({ type: "button" });
    about.listeners.get("click")?.();
    expect(calls).toEqual(["about"]);
    sources.listeners.get("click")?.();
    expect(calls).toEqual(["about", "sources"]);
    options.listeners.get("click")?.();
    expect(calls).toEqual(["about", "sources", "options"]);
    const news = button(element, "What's new");
    expect(Object.fromEntries(news.attributes)).toEqual({
      type: "button",
      "aria-keyshortcuts": "L",
    });
    news.listeners.get("click")?.();
    expect(calls).toEqual(["about", "sources", "options", "changelog"]);
    const vehicles = button(element, "Vehicles");
    expect(vehicles.attributes.get("aria-keyshortcuts")).toBe("G");
    vehicles.listeners.get("click")?.();
    expect(calls.at(-1)).toBe("vehicles");
    const map = button(element, "Map");
    expect(map.attributes.get("aria-keyshortcuts")).toBe("M");
    map.listeners.get("click")?.();
    expect(calls.at(-1)).toBe("map");
  });
});
