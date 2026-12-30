// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084, REQ-085, REQ-097: the bars beside the dial: where they stand, what they say, and that
// they write to the page only for a change that shows.
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../../../src/text/language";
import { createGauges, createReadings, type GaugeReading } from "../../../src/ui/gauges";
import type { DialRoom } from "../../../src/ui/speedometer";
import { MARKED, strays } from "../text/marked";
import { TestElement, textOf } from "./testDom";

afterEach(() => setLanguage());

const PLACE = { kind: "full", left: 1000, top: 300, width: 200, height: 200 } as const;
const COMPACT = { kind: "compact", left: 1100, top: 400, width: 76, height: 48 } as const;
const DIAL: DialRoom = { place: PLACE, shown: true };

function setup() {
  const body = new TestElement("body");
  const document = { body, createElement: (tag: string) => new TestElement(tag) };
  const gauges = createGauges(document as unknown as Document);
  let boost: GaugeReading | undefined;
  let reload: GaugeReading | undefined;
  return {
    ...{ body, gauges },
    addBoth: () => {
      gauges.add("boost", () => boost);
      gauges.add("reload", () => reload);
      const [box] = body.children as [TestElement];
      const [first, second] = box.children as [TestElement, TestElement];
      return { box, first, second };
    },
    read: (next: { boost?: GaugeReading; reload?: GaugeReading }, room = DIAL) => {
      ({ boost, reload } = { boost: undefined, reload: undefined, ...next });
      gauges.draw(room);
    },
  };
}
const attributes = (element: TestElement, ...names: string[]) =>
  names.map((name) => element.attributes.get(name));

describe("the bars beside the dial", () => {
  it("are not on the page until a feature adds one", () => {
    const { body, gauges } = setup();
    gauges.draw(DIAL);
    expect(body.children).toEqual([]);
    expect(gauges.count()).toBe(0);
  });

  it("show only while they have something to read, and are counted then", () => {
    const { addBoth, read, gauges } = setup();
    const { box, first, second } = addBoth();
    read({});
    expect([box.hidden, gauges.count()]).toEqual([true, 0]);
    read({ reload: { share: 1, state: "ready" } });
    expect([box.hidden, first.hidden, second.hidden, gauges.count()]).toEqual([
      false,
      true,
      false,
      1,
    ]);
    read({ boost: { share: 1, state: "ready" }, reload: { share: 1, state: "ready" } });
    expect([first.hidden, gauges.count()]).toEqual([false, 2]);
    // The dial has no room, or the big map is open.
    read({ boost: { share: 1, state: "ready" } }, { place: undefined, shown: false });
    expect(box.hidden).toBe(true);
  });

  it.each([
    ["left of the dial, as high as it", PLACE, true, "", "left:1000px;top:300px;--dial:200px"],
    ["in its place without it", PLACE, false, "alone", "left:1200px;top:300px;--dial:200px"],
    ["above the number alone", COMPACT, true, "flat", "left:1100px;top:400px;width:76px"],
    [
      ...["in the place of the number without it", COMPACT, false, "flat alone"],
      "left:1100px;top:448px;width:76px",
    ],
  ] as const)("stand %s", (_name, place, shown, look, style) => {
    const { addBoth, read } = setup();
    const { box } = addBoth();
    read({ boost: { share: 1, state: "ready" } }, { place, shown });
    expect(attributes(box, "class", "style")).toEqual([look, style]);
  });

  it.each([
    ["ready", 1, "100", "", "Ready"],
    ["active", 0.5, "50", "Boost!", "Boost!"],
    ["empty", 0, "0", "Empty", "Empty"],
    ["busy", 0.42, "42", "Reloading", "Reloading"],
  ] as const)(
    "say %s in a word too, not by the colour alone",
    (state, share, percent, word, value) => {
      const { addBoth, read } = setup();
      const { first, second } = addBoth();
      read({ boost: { share, state }, reload: { share, state } });
      for (const [bar, name] of [
        [first, "Boost charge"],
        [second, "Reload"],
      ] as const) {
        expect(attributes(bar, "role", "aria-label", "data-state")).toEqual(["meter", name, state]);
        // Its word stands above the bars or below them (gauges.css).
        expect(attributes(bar, "data-gauge")).toEqual([name === "Reload" ? "reload" : "boost"]);
        expect(attributes(bar, "aria-valuemin", "aria-valuemax")).toEqual(["0", "100"]);
        expect(attributes(bar, "aria-valuenow", "aria-valuetext")).toEqual([percent, value]);
        expect(bar.attributes.get("style")).toBe(`--share:${percent}%`);
        expect(textOf(bar)).toBe(word);
      }
    },
  );

  it("move in steps of 2 %, within the bar, and write nothing in between (REQ-073)", () => {
    const { addBoth, read } = setup();
    const { first } = addBoth();
    let writes = 0;
    const set = first.setAttribute.bind(first);
    first.setAttribute = (name, value) => {
      writes += 1;
      set(name, value);
    };
    const shown = (share: number) => {
      read({ boost: { share, state: "active" } });
      return first.attributes.get("aria-valuenow");
    };
    expect([1.2, 0.507, 0.51, -0.1].map(shown)).toEqual(["100", "50", "52", "0"]);
    writes = 0;
    expect([0.001, 0.009].map(shown)).toEqual(["0", "0"]);
    expect(writes).toBe(0);
  });

  it("change their words with the language", () => {
    const { addBoth, read } = setup();
    const { box, first } = addBoth();
    const both = {
      boost: { share: 1, state: "active" },
      reload: { share: 0.2, state: "busy" },
    } as const;
    read(both);
    setLanguage(MARKED);
    read(both);
    expect(strays(box)).toEqual([]);
    expect(attributes(first, "aria-label", "aria-valuetext")).toEqual([
      "⟦Boost charge⟧",
      "⟦Boost!⟧",
    ]);
  });
});

it("REQ-104 the readings can be asked for by a page that has bars of its own", () => {
  const { gauges } = setup();
  for (const own of [gauges, createReadings()]) {
    expect(own.read("reload")).toBeUndefined();
    let share = 0.5;
    own.add("reload", () => ({ share, state: "busy" }));
    share = 0.75;
    expect(own.read("reload")).toEqual({ share: 0.75, state: "busy" });
    expect(own.read("boost")).toBeUndefined();
  }
});
