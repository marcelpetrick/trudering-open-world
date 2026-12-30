// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the display of one half: laps, clock, next checkpoint, countdown and the keys of that racer.
import { afterEach, describe, expect, it } from "vitest";
import type {
  HudState,
  KeyName,
  RacerView,
  Side,
} from "../../../../../src/modes/cityRace/view/contract";
import { createDivider } from "../../../../../src/modes/cityRace/view/divider";
import { createHalf } from "../../../../../src/modes/cityRace/view/half";
import { TEXTS } from "../../../../../src/modes/cityRace/view/texts";
import { en } from "../../../../../src/text/en";
import { say, setLanguage } from "../../../../../src/text/language";
import { words } from "../../../../../src/text/words";
import { all, TestElement, textOf } from "../../../ui/testDom";

afterEach(() => setLanguage());

const RACER: RacerView = {
  ...{ status: "racing", laps: 1, next: 3, seconds: undefined, givingUp: 0 },
};
const RACING: HudState = {
  ...{ racer: RACER, laps: 3, checkpoints: 5, begun: true, seconds: 42.3 },
  ...{ waiting: false, prompts: [] },
};
const GAVE_UP: RacerView = { ...RACER, status: "gaveUp", next: undefined };
const KEYS: Record<Side, Record<Parameters<KeyName>[0], string>> = {
  red: {
    ...{ forward: "W", back: "S", left: "A", right: "D", boost: "Q", handbrake: "Space" },
    ...{ fire: "T", enter: "F", garage: "E", giveUp: "X", pause: "Esc" },
  },
  blue: {
    ...{ forward: "↑", back: "↓", left: "←", right: "→", boost: "-", handbrake: "⇧" },
    ...{ fire: ",", enter: "↵", garage: "⌫", giveUp: ".", pause: "Esc" },
  },
};

function setup(side: Side = "red") {
  const parent = new TestElement("div");
  const keys = { ...KEYS[side] };
  const half = createHalf(parent as unknown as HTMLElement, {
    side,
    keyName: (action) => keys[action],
    clock: (seconds) => `<${seconds}>`,
  });
  const [root] = parent.children as [TestElement];
  /** The part with this class. */
  const part = (name: string) => {
    const find = (one: TestElement): TestElement | undefined =>
      one.attributes.get("class") === name
        ? one
        : one.children.map(find).find((found) => found !== undefined);
    const found = find(root);
    if (!found) throw new Error(`no ${name}`);
    return found;
  };
  const said = (name: string) => textOf(part(name));
  return { parent, keys, half, root, part, said };
}

describe("the bar", () => {
  it.each([
    [{ laps: 0, next: 0 }, false, "0/3", "Start line"],
    [{ laps: 0, next: 1 }, true, "0/3", "Checkpoint 1/5"],
    [{ laps: 0, next: 0 }, true, "0/3", "Finish line"],
    [{ laps: 1, next: 5 }, true, "1/3", "Checkpoint 5/5"],
    [{ laps: 2, next: 0 }, true, "2/3", "Finish line"],
  ])("shows %o, begun: %s, as laps %s and %s", (racer, begun, laps, next) => {
    const { half, said } = setup();
    half.show({ ...RACING, begun, racer: { ...RACER, ...racer } });
    expect(said("race-laps")).toBe(`Laps${laps}`);
    expect(said("race-next")).toBe(`Next${next}`);
    expect(said("race-clock")).toBe("Time<42.3>");
  });

  it.each([
    ["red", "Red"],
    ["blue", "Blue"],
  ] as const)("says who is %s, and the half has that colour", (side, name) => {
    const { half, root, said } = setup(side);
    half.show(RACING);
    expect(said("race-who")).toBe(name);
    expect(root.attributes.get("class")).toBe(`race-half ${side}`);
    expect([root.attributes.get("role"), root.attributes.get("aria-label")]).toEqual([
      ...["group", `Race of ${name}`],
    ]);
  });

  it("has nothing more for a racer whose race is over", () => {
    const { half, part } = setup();
    half.show(RACING);
    expect(part("race-next").hidden).toBe(false);
    half.show({ ...RACING, racer: GAVE_UP });
    expect(part("race-next").hidden).toBe(true);
  });

  it("writes a text only when it changes", () => {
    const { half, part } = setup();
    half.show(RACING);
    const [, value] = part("race-clock").children as [TestElement, TestElement];
    const writes: string[] = [];
    let text = value.textContent;
    Object.defineProperty(value, "textContent", {
      get: () => text,
      set: (next: string) => void writes.push((text = next)),
    });
    half.show(RACING);
    half.show({ ...RACING, seconds: 43 });
    half.show({ ...RACING, seconds: 43 });
    expect(writes).toEqual(["<43>"]);
  });
});

it("shows nothing before the first picture of the race", () => {
  const { half, root } = setup();
  expect(root.hidden).toBe(true);
  half.show(RACING);
  expect(root.hidden).toBe(false);
});

describe("the display of the vehicle", () => {
  const VEHICLE = { speed: 47.6, health: 63.4, boost: { share: 0.507, state: "active" } };

  it("has the speed, the charge and the health of the vehicle, and is away on foot", () => {
    const { half, part, said } = setup();
    half.show(RACING);
    expect(part("race-dash").hidden).toBe(true);
    half.show({ ...RACING, vehicle: VEHICLE });
    expect(part("race-dash").hidden).toBe(false);
    expect(said("race-speed")).toBe("Speed48km/h");
    const meter = (name: string) => {
      const { attributes, children } = part(`race-meter ${name}`);
      const [fill, label] = children as [TestElement, TestElement];
      const about = ["role", "aria-label", "aria-valuenow"].map((key) => attributes.get(key));
      return [...about, fill.style.width, textOf(label)];
    };
    // The charge moves in steps of two percent.
    expect(meter("boost")).toEqual(["meter", say().boost.charge, "50", "50%", "Boost"]);
    expect(meter("health")).toEqual(["meter", say().health.name, "63", "63%", "Health"]);
    expect(part("race-dash").attributes.get("data-boost")).toBe("active");
    // Only a tank has a gun to load (REQ-097).
    expect(part("race-meter reload").hidden).toBe(true);
    half.show({ ...RACING, vehicle: { ...VEHICLE, reload: { share: 0.3 } } });
    expect(part("race-meter reload").hidden).toBe(false);
    expect(meter("reload")).toEqual(["meter", "Reload", "30", "30%", "Reload"]);
    half.show({ ...RACING, vehicle: { ...VEHICLE, boost: undefined } });
    expect([meter("boost")[2], part("race-dash").attributes.get("data-boost")]).toEqual([
      ...["0", "empty"],
    ]);
  });
});

describe("the big word", () => {
  it.each([
    [5, "5", "", "count"],
    [1, "1", "", "count"],
    ["start", "START", "", "start"],
    ["paused", "Paused", "Press Esc to go on", "text"],
  ] as const)("is %s as %s", (big, word, hint, kind) => {
    const { half, part, said } = setup();
    half.show({ ...RACING, big });
    expect([part("race-big").hidden, said("race-word"), said("race-hint")]).toEqual([
      ...[false, word, hint],
    ]);
    expect(part("race-word").attributes.get("data-kind")).toBe(kind);
    half.show(RACING);
    expect(part("race-big").hidden).toBe(true);
  });

  it("tells a racer who is through the time, and that the other one still races", () => {
    const { half, part, said } = setup();
    const done = {
      ...RACER,
      status: "finished",
      laps: 3,
      next: undefined,
      seconds: 260.5,
    } as const;
    half.show({ ...RACING, racer: done, waiting: true });
    expect(said("race-word")).toBe("Finished!");
    expect(said("race-hint")).toBe("The other racer is still on the way.");
    // The shared clock goes on, but not for this racer.
    expect(said("race-clock")).toBe("Time<260.5>");
    half.show({ ...RACING, racer: GAVE_UP, waiting: false });
    expect([said("race-word"), said("race-hint")]).toEqual(["You gave up", ""]);
    expect(part("race-hint").hidden).toBe(true);
    // The pause is for both, so it comes before that.
    half.show({ ...RACING, big: "paused", racer: GAVE_UP });
    expect(said("race-word")).toBe("Paused");
  });
});

describe("the prompts", () => {
  const keysOf = (element: TestElement) => all(element, "kbd").map(textOf);

  it("name the keys of that racer", () => {
    const seen = (["red", "blue"] as const).map((side) => {
      const { half, part, said } = setup(side);
      half.show({ ...RACING, prompts: ["enter", "garage"] });
      expect(said("race-prompts")).toMatch(/Get in.*Open the garage/);
      return keysOf(part("race-prompts"));
    });
    expect(seen).toEqual([
      ["F", "E"],
      ["↵", "⌫"],
    ]);
  });

  it("change with the prompt, the key and the language, and else stay as they are", () => {
    const { half, keys, part, said } = setup();
    half.show({ ...RACING, prompts: ["leave"] });
    const [first] = part("race-prompts").children;
    half.show({ ...RACING, prompts: ["leave"] });
    expect(part("race-prompts").children[0]).toBe(first);
    expect(said("race-prompts")).toBe("FGet out");
    keys.enter = "G";
    half.show({ ...RACING, prompts: ["leave"] });
    expect(said("race-prompts")).toBe("GGet out");
    setLanguage({ language: "de", start: en, numbers: words("de") });
    half.show({ ...RACING, prompts: ["leave"] });
    expect(said("race-prompts")).toBe(`G${TEXTS.de.hud.prompts.leave}`);
    expect(said("race-who")).toBe("Rot");
    half.show(RACING);
    expect(part("race-prompts").children).toEqual([]);
  });

  it("show how long the key to give up is held", () => {
    const { half, part, said } = setup("blue");
    half.show(RACING);
    expect(part("race-give-up").hidden).toBe(true);
    half.show({ ...RACING, racer: { ...RACER, givingUp: 0.504 } });
    expect(part("race-give-up").hidden).toBe(false);
    expect(said("race-give-up")).toBe(".Giving up …");
    const [bar] = all(part("race-give-up"), "progress") as [TestElement];
    expect(bar.attributes.get("value")).toBe("0.5");
  });
});

it("takes the half and the dividing line off the page", () => {
  const { parent, half } = setup();
  const line = createDivider(parent as unknown as HTMLElement);
  expect(parent.children.map((one) => one.attributes.get("class"))).toEqual([
    ...["race-half red", "race-divider"],
  ]);
  expect(parent.children[1]?.attributes.get("aria-hidden")).toBe("true");
  line.remove();
  half.remove();
  expect(parent.children).toEqual([]);
});
