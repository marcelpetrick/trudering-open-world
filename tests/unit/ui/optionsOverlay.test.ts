// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-052, REQ-062, REQ-064, A-49: the Options overlay and its key.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DISPLAY,
  DEFAULT_OPTIONS,
  type DisplayOptions,
  type GameOptions,
} from "../../../src/game/options";
import { POLICE } from "../../../src/police/rules";
import { startLanguage } from "../../../src/text/choice";
import { setLanguage } from "../../../src/text/language";
import { renderOptions } from "../../../src/ui/optionsOverlay";
import { OPTIONS_KEY } from "../../../src/input/keys";
import { isOptionsToggle } from "../../../src/ui/overlayKeys";
import type { SizeNote } from "../../../src/ui/textSize";
import { MARKED } from "../text/marked";
import { TestElement, all, textOf } from "./testDom";

/** The dialog of the keys comes in a file of its own, which may not load. */
const keysPart = vi.hoisted(() => ({
  fails: false,
  open: vi.fn(),
  closed: undefined as (() => void) | undefined,
}));
vi.mock("../../../src/ui/keysDialog", () => ({
  createKeysDialog: (_page: Window, onClose: () => void) => {
    if (keysPart.fails) throw new Error("offline");
    keysPart.closed = onClose;
    return { open: keysPart.open };
  },
}));

afterEach(() => setLanguage());

const checkboxes = (element: TestElement) =>
  all(element, "input").filter((input) => input.attributes.get("type") === "checkbox");

function render(
  options: GameOptions = DEFAULT_OPTIONS,
  display = DEFAULT_DISPLAY,
  time?: NonNullable<Parameters<typeof renderOptions>[1]["time"]>,
) {
  const container = new TestElement("div");
  container.append(new TestElement("p"));
  const calls: [keyof GameOptions, boolean][] = [];
  const looks: [keyof DisplayOptions, unknown][] = [];
  let note: ((size: SizeNote) => void) | undefined;
  const dialog = renderOptions(container as unknown as HTMLElement, {
    version: "1.2.3",
    options,
    onChange: (name, on) => calls.push([name, on]),
    display: {
      current: display,
      onChange: (name, value) => looks.push([name, value]),
      watchNote: (show) => (note = show),
    },
    ...(time && { time }),
  });
  const [element] = container.children;
  if (!element) throw new Error("no dialog");
  const [damage, police, arrest, map, speedometer, smooth] = checkboxes(element);
  if (!damage || !police || !arrest || !map || !speedometer || !smooth)
    throw new Error("no checkboxes");
  if (!note) throw new Error("nobody watches the note");
  return {
    container,
    dialog,
    element,
    calls,
    looks,
    note,
    damage,
    police,
    arrest,
    map,
    speedometer,
    smooth,
  };
}

/** The group of radio buttons with this legend. */
function group(element: TestElement, legend: string) {
  const found = all(element, "fieldset").find((set) => set.children[0]?.textContent === legend);
  if (!found) throw new Error(`no group ${legend}`);
  return found;
}

const press = (code: string, over: Partial<Parameters<typeof isOptionsToggle>[0]> = {}) => ({
  code,
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...over,
});

describe("renderOptions (REQ-052)", () => {
  it("mounts one named modal dialog with a heading bar and a close button", () => {
    const { container, dialog, element } = render();
    expect(container.children).toEqual([dialog]);
    expect(element.tag).toBe("dialog");
    expect(Object.fromEntries(element.attributes)).toEqual({
      "aria-label": "Options",
      "aria-modal": "true",
      class: "help options",
    });
    const [form] = element.children;
    const [heading, close] = form?.children ?? [];
    expect([form?.tag, form?.attributes.get("method")]).toEqual(["form", "dialog"]);
    expect([heading?.tag, heading?.textContent]).toEqual(["h2", "Options"]);
    expect([close?.tag, close?.textContent, close?.attributes.get("type")]).toEqual([
      "button",
      "Close",
      "submit",
    ]);
    // Enter on a checkbox must not submit the form and close the dialog.
    expect(form && all(form, "input")).toEqual([]);
  });

  // The note reads the numbers of the rules, so it stays true when a rule changes.
  it("has a native checkbox inside its label for each option, with a note", () => {
    const { element } = render();
    const labels = all(element, "label").filter((label) => checkboxes(label).length > 0);
    expect(labels.map(textOf)).toEqual([
      "Car damage",
      "Police chases",
      "Arrest scene",
      "Map turns with me",
      "Speedometer",
      "Smooth picture",
    ]);
    expect(labels.map((label) => label.children.map(({ tag }) => tag))).toEqual([
      ["input", "span"],
      ["input", "span"],
      ["input", "span"],
      ["input", "span"],
      ["input", "span"],
      ["input", "span"],
    ]);
    expect(checkboxes(element).map((input) => Object.fromEntries(input.attributes))).toEqual([
      { type: "checkbox", name: "carDamage", "aria-describedby": "option-carDamage" },
      { type: "checkbox", name: "policeChases", "aria-describedby": "option-policeChases" },
      { type: "checkbox", name: "arrestScene", "aria-describedby": "option-arrestScene" },
      { type: "checkbox", name: "mapTurns", "aria-describedby": "option-mapTurns" },
      { type: "checkbox", name: "speedometer", "aria-describedby": "option-speedometer" },
      { type: "checkbox", name: "smoothPicture", "aria-describedby": "option-smoothPicture" },
    ]);
    const notes = all(element, "p").filter((note) =>
      note.attributes.get("id")?.startsWith("option-"),
    );
    expect(notes.map((note) => [note.attributes.get("id"), note.textContent])).toEqual([
      [
        "option-carDamage",
        "Off: crashes no longer harm your car. Damage it already has stays until you repair it.",
      ],
      [
        "option-policeChases",
        `${POLICE.hitsToStart} crashes into cars, signs, lamps or traffic lights within ${POLICE.hitWindow} s start a police chase; off, no chase starts and a running one ends.`,
      ],
      [
        "option-arrestScene",
        `After a catch, officers get out and beat you up as in a cartoon. Off: the catch only holds you for ${POLICE.holdTime} s.`,
      ],
      [
        "option-mapTurns",
        "The way ahead is at the top of the small map. Off: north stays at the top.",
      ],
      [
        "option-speedometer",
        "A dial while you drive or fly. Off: the speed stands in the text at the top.",
      ],
      [
        "option-smoothPicture",
        "On a slow graphics card the picture gets less sharp while you move. When you stand still, it is always sharp. Off: it is sharp all the time.",
      ],
    ]);
  });

  it("shows the current choices", () => {
    const both = render();
    expect([both.damage.checked, both.police.checked]).toEqual([true, true]);
    expect([both.arrest.checked, both.map.checked]).toEqual([true, true]);
    expect(both.speedometer.checked).toBe(true);
    const damageOff = render({ ...DEFAULT_OPTIONS, carDamage: false });
    expect([damageOff.damage.checked, damageOff.police.checked]).toEqual([false, true]);
    const policeOff = render({ ...DEFAULT_OPTIONS, policeChases: false });
    expect([policeOff.damage.checked, policeOff.police.checked]).toEqual([true, false]);
    const sceneOff = render({ ...DEFAULT_OPTIONS, arrestScene: false });
    expect([sceneOff.police.checked, sceneOff.arrest.checked, sceneOff.map.checked]).toEqual([
      true,
      false,
      true,
    ]);
    const northUp = render({ ...DEFAULT_OPTIONS, mapTurns: false });
    expect([northUp.arrest.checked, northUp.map.checked]).toEqual([true, false]);
    expect(northUp.speedometer.checked).toBe(true);
    const dialOff = render({ ...DEFAULT_OPTIONS, speedometer: false });
    expect([dialOff.map.checked, dialOff.speedometer.checked]).toEqual([true, false]);
    expect([both.smooth.checked, dialOff.smooth.checked]).toEqual([true, true]);
    const sharp = render({ ...DEFAULT_OPTIONS, smoothPicture: false });
    expect([sharp.speedometer.checked, sharp.smooth.checked]).toEqual([true, false]);
  });

  it("reports each change of a checkbox at once", () => {
    const { damage, police, arrest, map, speedometer, smooth, calls } = render();
    damage.checked = false;
    damage.listeners.get("change")?.();
    police.checked = false;
    police.listeners.get("change")?.();
    damage.checked = true;
    damage.listeners.get("change")?.();
    arrest.checked = false;
    arrest.listeners.get("change")?.();
    map.checked = false;
    map.listeners.get("change")?.();
    speedometer.checked = false;
    speedometer.listeners.get("change")?.();
    smooth.checked = false;
    smooth.listeners.get("change")?.();
    expect(calls).toEqual([
      ["carDamage", false],
      ["policeChases", false],
      ["carDamage", true],
      ["arrestScene", false],
      ["mapTurns", false],
      ["speedometer", false],
      ["smoothPicture", false],
    ]);
  });
});

describe("the Options key (REQ-052, A-49)", () => {
  it("is O and toggles on a plain press only", () => {
    expect(OPTIONS_KEY).toBe("KeyO");
    expect(isOptionsToggle(press("KeyO"))).toBe(true);
    expect(isOptionsToggle(press("KeyI"))).toBe(false);
    expect(isOptionsToggle(press("KeyO", { repeat: true }))).toBe(false);
    expect(isOptionsToggle(press("KeyO", { ctrlKey: true }))).toBe(false);
    expect(isOptionsToggle(press("KeyO", { metaKey: true }))).toBe(false);
    expect(isOptionsToggle(press("KeyO", { altKey: true }))).toBe(false);
  });
});

describe("the choices about the looks (REQ-072)", () => {
  const radios = (set: TestElement) =>
    set.children
      .filter((child) => child.tag === "label")
      .map((label) => {
        const [input, text] = label.children;
        return [input?.attributes.get("value"), text?.textContent, input?.checked];
      });

  it("offers the text sizes first, with Automatic checked", () => {
    const { element } = render();
    const [, , , first] = element.children;
    const set = group(element, "Text size");
    expect(first).toBe(set);
    expect(set.attributes.get("class")).toBe("segments");
    expect(radios(set)).toEqual([
      ["auto", "Automatic", true],
      ["80", "80 %", false],
      ["90", "90 %", false],
      ["100", "100 %", false],
      ["125", "125 %", false],
      ["150", "150 %", false],
      ["175", "175 %", false],
      ["200", "200 %", false],
    ]);
    expect(all(set, "input").map((input) => Object.fromEntries(input.attributes))[1]).toEqual({
      type: "radio",
      name: "textSize",
      value: "80",
      "aria-describedby": "note-textSize",
    });
  });

  it("offers the technical details off, small or large after the checkboxes, small at first, and names the version (REQ-029, REQ-079)", () => {
    const { element } = render();
    const set = group(element, "Show technical details");
    expect(element.children.at(-1)).toBe(set);
    expect(radios(set)).toEqual([
      ["off", "Off", false],
      ["small", "Small", true],
      ["large", "Large", false],
    ]);
    expect(all(set, "p").map((note) => note.textContent)).toEqual([
      "Frames per second at the top right, with a graph of the last 10 s. “Large” also shows the title of the game. A narrow or low window shows the frame rate small. A low window and a touch screen leave out the title. This is version 1.2.3.",
    ]);
  });

  it("shows the stored choices and reports a new one with its value", () => {
    const { element, looks } = render(DEFAULT_OPTIONS, {
      ...{ textSize: 150, fpsBox: "large", time: "day" },
    });
    const size = group(element, "Text size");
    const box = group(element, "Show technical details");
    expect(radios(size).filter(([, , checked]) => checked)).toEqual([["150", "150 %", true]]);
    expect(radios(box).filter(([, , checked]) => checked)).toEqual([["large", "Large", true]]);
    const inputs = all(size, "input");
    inputs[0]?.listeners.get("change")?.();
    inputs[7]?.listeners.get("change")?.();
    all(box, "input")[1]?.listeners.get("change")?.();
    expect(looks).toEqual([
      ["textSize", "auto"],
      ["textSize", 200],
      ["fpsBox", "small"],
    ]);
  });

  it("writes the note about the text size that it is given", () => {
    const { element, note } = render();
    const [line] = all(group(element, "Text size"), "p");
    expect(line?.attributes.get("id")).toBe("note-textSize");
    expect(line?.attributes.get("role")).toBe("status");
    note({ choice: 200, shown: 125, largest: 125 });
    expect(line?.textContent).toBe(
      "200 % does not fit this window. It shows 125 %, the largest that fits here.",
    );
  });
});

describe("day and night (REQ-075)", () => {
  const radios = (element: TestElement) => all(group(element, "Time of day"), "input");
  const checked = (element: TestElement) =>
    radios(element)
      .filter((input) => input.checked)
      .map(({ attributes }) => attributes.get("value"));
  /** Chooses as the browser does: one radio button is on, and it sends the event. */
  const choose = (element: TestElement, value: string) => {
    for (const input of radios(element)) input.checked = input.attributes.get("value") === value;
    radios(element)
      .find((input) => input.checked)
      ?.listeners.get("change")?.();
  };
  const line = (element: TestElement) => all(group(element, "Time of day"), "p")[0];

  it("is left out until the night is complete", () => {
    expect(() => group(render().element, "Time of day")).toThrow("no group");
  });

  it("stands below the text size, with the time that shows now checked", () => {
    const { element } = render(DEFAULT_OPTIONS, DEFAULT_DISPLAY, {
      now: "night",
      set: () => Promise.resolve(true),
    });
    const set = group(element, "Time of day");
    expect(element.children[4]).toBe(set);
    expect(all(set, "label").map(textOf)).toEqual(["Day", "Night"]);
    expect(checked(element)).toEqual(["night"]);
    expect(line(element)?.attributes.get("role")).toBe("status");
  });

  it("asks for the new time at once", async () => {
    const set = vi.fn(() => Promise.resolve(true));
    const { element } = render(DEFAULT_OPTIONS, DEFAULT_DISPLAY, { now: "day", set });
    choose(element, "night");
    expect(set).toHaveBeenCalledExactlyOnceWith("night");
    await Promise.resolve();
    expect([checked(element), line(element)?.textContent]).toEqual([["night"], ""]);
  });

  it("goes back to the day and says so when the night does not load, until the next choice", async () => {
    const set = vi.fn(() => Promise.resolve(false));
    const { element } = render(DEFAULT_OPTIONS, DEFAULT_DISPLAY, { now: "day", set });
    choose(element, "night");
    await vi.waitFor(() => expect(checked(element)).toEqual(["day"]));
    expect(line(element)?.textContent).toBe(
      "The night did not load, so it stays day. Check the connection and choose it again.",
    );
    choose(element, "day");
    expect(line(element)?.textContent).toBe("");
  });
});

describe("the language (REQ-084, CR-06)", () => {
  const languages = (element: TestElement) =>
    all(element, "input").filter(({ attributes }) => attributes.get("name") === "language");
  const checked = (element: TestElement) =>
    languages(element)
      .filter((input) => input.checked)
      .map(({ attributes }) => attributes.get("value"));
  /** Chooses as the browser does: one radio button is on, and it sends the event. */
  const choose = (element: TestElement, value: string) => {
    for (const input of languages(element)) input.checked = input.attributes.get("value") === value;
    const input = languages(element).find((one) => one.checked);
    input?.listeners.get("change")?.();
  };
  const note = (element: TestElement) =>
    all(element, "p").find(({ attributes }) => attributes.get("id") === "note-language");

  /** The game with a file for German that comes, and one for Croatian that does not. */
  async function start() {
    const page = {
      ...{ document: { documentElement: { lang: "en" }, querySelectorAll: () => [] } },
      ...{ setTimeout: () => 0, localStorage: { setItem: () => undefined } },
    } as unknown as Parameters<typeof startLanguage>[0];
    await startLanguage(page, () => undefined, {
      de: () => Promise.resolve({ spoken: MARKED }),
      hr: () => Promise.reject(new Error("offline")),
      zh: () => Promise.reject(new Error("offline")),
    });
    return render();
  }

  it("is the first option, with each name in its own words and the one of now checked", async () => {
    const { element } = await start();
    const set = group(element, "Language");
    expect(element.children[1]).toBe(set);
    expect(set.attributes.get("class")).toBe("segments");
    expect(
      all(set, "label").map(({ children: [input, name] }) => [
        ...[input?.attributes.get("value"), name?.attributes.get("lang"), name?.textContent],
        input?.checked,
      ]),
    ).toEqual([
      ["en", "en", "English", true],
      ["hr", "hr", "Hrvatski", false],
      ["zh", "zh-Hans", "中文（简体）", false],
      ["de", "de", "Deutsch", false],
    ]);
    expect(Object.fromEntries(note(element)?.attributes ?? [])).toEqual({
      ...{ id: "note-language", role: "status" },
    });
    expect(note(element)?.textContent).toBe("");
  });

  it("changes the dialog at once, and the new one is checked", async () => {
    const { element } = await start();
    choose(element, "de");
    await vi.waitFor(() => expect(element.attributes.get("aria-label")).toBe("⟦Options⟧"));
    expect(checked(element)).toEqual(["de"]);
    choose(element, "en");
    await vi.waitFor(() => expect(element.attributes.get("aria-label")).toBe("Options"));
    expect(checked(element)).toEqual(["en"]);
  });

  it("checks the old one again when the file does not load, and says so until the next choice", async () => {
    const { element } = await start();
    choose(element, "hr");
    expect(checked(element)).toEqual(["hr"]);
    await vi.waitFor(() => expect(checked(element)).toEqual(["en"]));
    expect(note(element)?.textContent).toBe(
      "The language did not load. Check the connection and choose it again.",
    );
    choose(element, "de");
    expect(note(element)?.textContent).toBe("");
    await vi.waitFor(() => expect(checked(element)).toEqual(["de"]));
    // In the language that stays.
    choose(element, "zh");
    await vi.waitFor(() => expect(checked(element)).toEqual(["de"]));
    expect(note(element)?.textContent).toMatch(/^⟦The language did not load/);
  });
});

describe("the race for two (REQ-104)", () => {
  it("has a button that loads the page anew for it, below the languages", () => {
    const { container, element } = render();
    const set = group(element, "Two players");
    expect(element.children[2]).toBe(set);
    const [open] = all(set, "button");
    expect([open?.textContent, open?.attributes.get("type")]).toEqual([
      ...["Race for two in the city", "button"],
    ]);
    expect(all(set, "p").map(textOf)).toEqual([
      "Red and blue race at one keyboard in a split picture. The page loads anew for it.",
    ]);
    const page = {
      location: { href: "https://example.org/", replace: vi.fn() },
      sessionStorage: { setItem: vi.fn() },
    };
    Object.assign(container.ownerDocument, { defaultView: page });
    open?.listeners.get("click")?.();
    expect(page.sessionStorage.setItem).toHaveBeenCalledOnce();
    expect(page.location.replace).toHaveBeenCalledExactlyOnceWith(new URL("https://example.org/"));
  });
});

describe("the keys of the player (REQ-106)", () => {
  const keysOf = (element: TestElement) => {
    const set = group(element, "Keys");
    const [open] = all(set, "button");
    const [status] = all(set, "p");
    if (!open || !status) throw new Error("no button");
    return { open, status };
  };
  const click = async (button: TestElement) => {
    button.listeners.get("click")?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  it("have a dialog of their own that a button opens, and that gives the focus back", async () => {
    const { element } = render();
    Object.assign(element, { open: true, querySelectorAll: () => [] });
    const { open } = keysOf(element);
    expect([open.textContent, open.attributes.get("type")]).toEqual(["Change the keys", "button"]);
    await click(open);
    await vi.waitFor(() => expect(keysPart.open).toHaveBeenCalledOnce());
    await click(open);
    expect(keysPart.open).toHaveBeenCalledTimes(2);
    // Another key fills the options anew, so the button of now gets the focus.
    setLanguage(MARKED);
    const focus = vi.fn();
    Object.assign(
      all(element, "button").find((one) => one.textContent === "⟦Change the keys⟧") ?? {},
      {
        focus,
      },
    );
    keysPart.closed?.();
    expect(focus).toHaveBeenCalledOnce();
  });

  it("stay closed when the options were closed before the dialog was there", async () => {
    keysPart.open.mockClear();
    const { element } = render();
    await click(keysOf(element).open);
    await vi.dynamicImportSettled();
    expect(keysPart.open).not.toHaveBeenCalled();
  });

  it("say when the dialog does not load, until the next try", async () => {
    keysPart.open.mockClear();
    keysPart.fails = true;
    const { element } = render();
    Object.assign(element, { open: true, querySelectorAll: () => [] });
    const { open, status } = keysOf(element);
    expect([status.attributes.get("role"), status.textContent]).toEqual(["status", ""]);
    await click(open);
    await vi.waitFor(() =>
      expect(status.textContent).toBe(
        "The page with the keys did not load. Check the connection and open it again.",
      ),
    );
    keysPart.fails = false;
    await click(open);
    await vi.waitFor(() => expect(keysPart.open).toHaveBeenCalledOnce());
    expect(status.textContent).toBe("");
  });
});
