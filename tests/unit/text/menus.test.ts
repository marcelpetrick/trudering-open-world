// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: every dialog has its words from src/text, and an open one fills itself in another
// language. The texts of the test language stand in ⟦ ⟧ (marked.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { VEHICLES } from "../../../src/car/spec";
import { DEFAULT_DISPLAY, DEFAULT_OPTIONS } from "../../../src/game/options";
import { CAR_COLOURS } from "../../../src/missions/paint";
import { policeMarkdown } from "../../../src/police/table";
import { LANGUAGE_NAMES } from "../../../src/text/choice";
import { enMenus } from "../../../src/text/enMenus";
import { setLanguage } from "../../../src/text/language";
import { sayMenu } from "../../../src/text/sayMenu";
import { ABOUT } from "../../../src/ui/about";
import { renderAbout } from "../../../src/ui/aboutOverlay";
import { renderChangelog } from "../../../src/ui/changelogOverlay";
import { mountDialog } from "../../../src/ui/dialog";
import { renderHelp } from "../../../src/ui/help";
import { controlsMarkdown } from "../../../src/ui/helpTables";
import { renderOptions } from "../../../src/ui/optionsOverlay";
import { renderPaint } from "../../../src/ui/paintOverlay";
import { renderSources } from "../../../src/ui/sources";
import { renderVehicles } from "../../../src/ui/vehicleOverlay";
import { TestElement, all, button, textOf } from "../ui/testDom";
import { MARKED, strays } from "./marked";

const html = (element: TestElement) => element as unknown as HTMLElement;
afterEach(() => setLanguage());

/** The dialog in the test language, and what in it is not of that language. */
function inMarked(mount: (container: HTMLElement) => HTMLDialogElement, known: string[] = []) {
  const container = new TestElement("div");
  const dialog = mount(html(container)) as unknown as TestElement;
  const english = textOf(dialog);
  setLanguage(MARKED);
  // The same dialog, so an open one stays open.
  expect(container.children).toEqual([dialog]);
  expect(textOf(dialog)).not.toBe(english);
  return { dialog, others: strays(dialog, known) };
}

it("asks for the English texts until the language has its own (REQ-084)", () => {
  expect(sayMenu()).toBe(enMenus);
  setLanguage(MARKED);
  expect(sayMenu().help.title).toBe("⟦Help⟧");
});

it("keeps the tables of the README in English (REQ-084)", () => {
  const before = controlsMarkdown() + policeMarkdown();
  setLanguage(MARKED);
  expect(controlsMarkdown() + policeMarkdown()).toBe(before);
});

describe("a dialog in another language (REQ-084)", () => {
  it("has its title, its name and Close, and what stands beside them", () => {
    const { dialog, others } = inMarked((container) =>
      mountDialog(container, "help", (make) => ({
        title: sayMenu().help.title,
        bar: [make("p", sayMenu().help.keys)],
        content: [make("p")],
      })),
    );
    expect(dialog.children.map(({ tag }) => tag)).toEqual(["form", "p"]);
    expect(dialog.children[0]?.children.map(textOf)).toEqual(["⟦Help⟧", "⟦Close⟧", "⟦Keys⟧"]);
    expect(dialog.attributes.get("aria-label")).toBe("⟦Help⟧");
    expect(others).toEqual([]);
  });

  it("Help, with its buttons at work", () => {
    const onAbout = vi.fn();
    const model = { onAbout } as unknown as Parameters<typeof renderHelp>[1];
    const { dialog, others } = inMarked(
      (container) => renderHelp(container, model),
      ["?quality=low", "?quality=high"],
    );
    expect(others).toEqual([]);
    expect(all(dialog, "table")).toHaveLength(4);
    button(dialog, "⟦About⟧").listeners.get("click")?.();
    expect(onAbout).toHaveBeenCalledOnce();
  });

  it("About, apart from names and licences", () => {
    const three = { name: "three", version: "0.188.0", licence: "MIT" };
    const { others } = inMarked(
      (container) =>
        renderAbout(container, { version: "v1.2.3", libraries: [three], tools: [three] }),
      [...Object.values(ABOUT), "v1.2.3", "three", "MIT"],
    );
    expect(others).toEqual([]);
  });

  it("What's new, with the dates of the language; the changes of older releases stay English", () => {
    const releases = [
      {
        ...{ version: "0.33.0", changes: ["A bus"] },
        texts: { hr: ["⟦Autobus⟧"], zh: ["⟦校车⟧"], de: ["⟦Ein Bus⟧"] },
      },
      { version: "0.2.0", changes: ["A paint shop"] },
      { version: "0.1.0", released: "2026-12-22T14:49:32Z", changes: ["Police chases"] },
    ];
    const { dialog, others } = inMarked(
      (container) => renderChangelog(container, { releases, timeZone: "Europe/Berlin" }),
      ["v0.1.0", "v0.2.0", "v0.33.0", "A paint shop", "Police chases"],
    );
    expect(others).toEqual([]);
    expect(all(dialog, "ul").map(({ attributes }) => attributes.get("lang"))).toEqual([
      undefined,
      "en",
      "en",
    ]);
    // "Dez." is what the browser writes in German.
    expect(textOf(all(dialog, "time")[0] as TestElement)).toBe("⟦22 Dez. 2026, 15:49 MEZ⟧");
  });

  it("Sources, apart from the credits", () => {
    const entry = { what: "Trees", text: "City", licence: "CC0", url: "https://example.org" };
    const { dialog, others } = inMarked(
      (container) => renderSources(container, [entry]),
      ["Trees", "City", "CC0"],
    );
    expect(others).toEqual([]);
    expect(dialog.attributes.get("aria-label")).toBe("⟦Sources and licences⟧");
    expect(all(dialog, "ul").map(({ attributes }) => attributes.get("lang"))).toEqual(["en"]);
  });
});

describe("a dialog with choices in another language (REQ-084)", () => {
  const inputs = (dialog: TestElement, name: string) =>
    all(dialog, "input").filter(({ attributes }) => attributes.get("name") === name);
  const marked = (dialog: TestElement, name: string) =>
    inputs(dialog, name)
      .filter(({ checked }) => checked)
      .map(({ attributes }) => attributes.get("value"));
  /** Chooses as the browser does: it marks the radio button and sends the event. */
  const choose = (dialog: TestElement, name: string, value: string) => {
    for (const input of inputs(dialog, name)) {
      input.checked = input.attributes.get("value") === value;
      if (input.checked) input.listeners.get("change")?.();
    }
  };
  const colour = { colours: CAR_COLOURS, chosen: "red", onChoose: vi.fn() };
  const decal = { chosen: "none", onChoose: vi.fn() };

  it("Options keeps what the player chose since the start, and the note on the size", () => {
    const onChange = vi.fn();
    const { dialog, others } = inMarked((container) => {
      const mounted = renderOptions(container, {
        ...{ version: "1.2.3", options: DEFAULT_OPTIONS, onChange: vi.fn() },
        display: {
          current: DEFAULT_DISPLAY,
          onChange,
          watchNote: (show) => show({ choice: 200, shown: 125, largest: 125 }),
        },
      });
      const now = mounted as unknown as TestElement;
      const [damage] = inputs(now, "carDamage") as [TestElement];
      damage.checked = false;
      damage.listeners.get("change")?.();
      choose(now, "textSize", "200");
      return mounted;
    }, Object.values(LANGUAGE_NAMES));
    expect(others).toEqual([]);
    expect(inputs(dialog, "carDamage")[0]?.checked).toBe(false);
    expect(inputs(dialog, "policeChases")[0]?.checked).toBe(true);
    expect([marked(dialog, "textSize"), marked(dialog, "fpsBox")]).toEqual([["200"], ["off"]]);
    expect(textOf(dialog)).toContain("⟦200 % does not fit this window. It shows 125 %");
    // The new buttons work too.
    choose(dialog, "fpsBox", "large");
    expect(onChange).toHaveBeenLastCalledWith("fpsBox", "large");
  });

  it("the paint shop keeps its colour and its decal, chosen here or elsewhere", () => {
    let paint: ReturnType<typeof renderPaint> | undefined;
    const { dialog, others } = inMarked((container) => {
      paint = renderPaint(container, colour, decal);
      choose(paint as unknown as TestElement, "car-colour", "blue");
      paint.showDecal("hearts", true);
      return paint;
    });
    expect(others).toEqual([]);
    expect([marked(dialog, "car-colour"), marked(dialog, "car-decal")]).toEqual([
      ["blue"],
      ["hearts"],
    ]);
    // The picture of the blue finish (CR-11) stays with the new words, too.
    const swatch = () => {
      const [line] = all(dialog, "label").filter((one) =>
        all(one, "input").some(({ attributes }) => attributes.get("value") === "blue"),
      );
      return line && all(line, "span")[0]?.attributes.get("style");
    };
    expect(swatch()).toMatch(/^background: url\("data:image/);
    paint?.showDecal("hearts", false);
    expect(swatch()).toBe("background: #1746c8");
    paint?.showColour("green");
    expect(marked(dialog, "car-colour")).toEqual(["green"]);
  });

  it("the vehicle menu keeps its vehicle and the reason why it could not change", () => {
    const { dialog, others } = inMarked((container) => {
      const menu = renderVehicles(container, {
        ...{ vehicles: VEHICLES, chosen: "hatchback", colour, decal },
        onVehicle: (id) => (id === "tank" ? "crowded" : undefined),
      });
      choose(menu as unknown as TestElement, "vehicle", "buggy");
      choose(menu as unknown as TestElement, "vehicle", "tank");
      return menu;
    });
    expect(others).toEqual([]);
    expect(marked(dialog, "vehicle")).toEqual(["buggy"]);
    expect(textOf(dialog.children[0] as TestElement)).toContain("⟦No room here for the tank.");
    dialog.listeners.get("close")?.();
    setLanguage();
    expect(textOf(dialog.children[0] as TestElement)).toBe("VehiclesClose");
  });
});
