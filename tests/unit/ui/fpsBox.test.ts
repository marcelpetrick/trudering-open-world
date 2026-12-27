// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-029, REQ-072: the box with the frames per second and the graph of the last 10 s.
import { describe, expect, it } from "vitest";
import { SPIKE_MS, createFpsBox, fpsLevel, graphMarkup, spikeLabel } from "../../../src/ui/fpsBox";
import { setLanguage } from "../../../src/text/language";
import { MARKED } from "../text/marked";
import { TestElement, textOf } from "./testDom";

const columns = (values: Readonly<Record<number, number>>) =>
  Array.from({ length: 100 }, (_, index) => values[index] ?? 0);

describe("the colour of the number (REQ-072)", () => {
  it.each([
    [60, "smooth"],
    [50, "smooth"],
    // The colour follows the number that shows.
    [49.5, "smooth"],
    [49.4, "fair"],
    [30, "fair"],
    [29.5, "fair"],
    [29.4, "slow"],
    [0, "slow"],
  ])("takes %f fps as %s", (fps, level) => {
    expect(fpsLevel(fps)).toBe(level);
  });
});

describe("the graph (REQ-072)", () => {
  const paths = (markup: string): Record<string, string> =>
    Object.fromEntries(
      [...markup.matchAll(/<path class="(\w+)" d="([^"]*)"/g)].map(
        ([, name = "", d = ""]) => [name, d] as const,
      ),
    );

  it("draws a column for each slice with a frame, and lines at 16.7 and 33.3 ms", () => {
    const markup = graphMarkup(columns({ 0: 16, 2: 20 }));
    expect(markup).toContain('viewBox="0 0 100 50" preserveAspectRatio="none"');
    expect(paths(markup)).toEqual({
      column: "M0 50v-16h1v16zM2 50v-20h1v20z",
      spike: "",
      line: "M0 33.3H100M0 16.7H100",
    });
  });

  it("draws a spike in the other colour, cut at 50 ms", () => {
    expect(SPIKE_MS).toBe(35);
    expect(paths(graphMarkup(columns({ 1: 35, 2: 35.1, 99: 400 })))).toMatchObject({
      column: "M1 50v-35h1v35z",
      spike: "M2 50v-35.1h1v35.1zM99 50v-50h1v50z",
    });
  });

  it("writes the longest frame beside its column, on the side with room", () => {
    expect(spikeLabel(columns({ 4: 20, 5: 35 }))).toBeUndefined();
    expect(spikeLabel(columns({ 10: 84.4, 20: 50 }))).toEqual({
      text: "84 ms",
      style: "left: 12%",
    });
    expect(spikeLabel(columns({ 90: 120 }))).toEqual({ text: "120 ms", style: "right: 11%" });
    // The newest of equal ones.
    expect(spikeLabel(columns({ 10: 40, 30: 40 }))?.style).toBe("left: 32%");
  });
});

function mount() {
  const parent = new TestElement("div");
  const box = createFpsBox(parent as unknown as HTMLElement);
  const [element] = parent.children;
  if (!element) throw new Error("no box");
  const [value, ms, word, graph] = element.children;
  if (!value || !ms || !word || !graph) throw new Error("no parts");
  const [picture, spike] = graph.children;
  if (!picture || !spike) throw new Error("no graph");
  const attributes = () => Object.fromEntries(element.attributes);
  return { box, element, value, ms, word, picture, spike, attributes };
}

describe("createFpsBox (REQ-072)", () => {
  it("adds one named box with a dash before the first reading", () => {
    const { element, value, ms, attributes } = mount();
    expect(attributes()).toEqual({
      id: "fps",
      role: "group",
      "aria-label": "Frames per second",
      "data-size": "large",
    });
    expect([textOf(value), ms.textContent]).toEqual(["–fps", ""]);
    expect(element.hidden).toBe(false);
  });

  it("shows the number, the frame time, a word for the colour and the graph", () => {
    const { box, value, ms, word, picture, spike, attributes } = mount();
    box.show({ fps: 59.6, ms: 16.78 }, columns({ 99: 17 }));
    expect([textOf(value), ms.textContent, word.textContent]).toEqual([
      "60fps",
      "16.8 ms",
      "● smooth",
    ]);
    expect(attributes()["data-level"]).toBe("smooth");
    expect((picture as unknown as { innerHTML: string }).innerHTML).toBe(
      graphMarkup(columns({ 99: 17 })),
    );
    expect(spike.hidden).toBe(true);

    box.show({ fps: 42, ms: 23.8 }, columns({ 98: 84 }));
    expect([word.textContent, attributes()["data-level"]]).toEqual(["▲ fair", "fair"]);
    expect([spike.hidden, spike.textContent, spike.attributes.get("style")]).toEqual([
      false,
      "84 ms",
      "right: 3%",
    ]);

    box.show({ fps: 7, ms: 142.9 }, columns({ 98: 17 }));
    expect([word.textContent, attributes()["data-level"]]).toEqual(["■ slow", "slow"]);
    expect(spike.hidden).toBe(true);
  });

  it("says the same reading in another language at once (REQ-084)", () => {
    const { box, element, ms, word } = mount();
    box.show({ fps: 42, ms: 23.8 }, columns({}));
    setLanguage(MARKED);
    expect([ms.textContent, word.textContent]).toEqual(["23,8 ms", "▲ ⟦fair⟧"]);
    setLanguage();
    expect([ms.textContent, word.textContent]).toEqual(["23.8 ms", "▲ fair"]);
    // Before the first reading there is no word.
    const other = mount();
    setLanguage(MARKED);
    expect([other.ms.textContent, other.word.textContent]).toEqual(["", ""]);
    expect(element.attributes.get("aria-label")).toBe("⟦Frames per second⟧");
    setLanguage();
  });

  it("can be small or large, or off", () => {
    const { box, element, value, attributes } = mount();
    box.setSize("small");
    expect([element.hidden, attributes()["data-size"]]).toEqual([false, "small"]);
    box.setSize("off");
    expect(element.hidden).toBe(true);
    // Off is the default (REQ-079), and a box that nobody sees costs nothing.
    box.show({ fps: 42, ms: 23.8 }, columns({ 98: 84 }));
    expect([textOf(value), attributes()["data-level"]]).toEqual(["–fps", undefined]);
    box.setSize("large");
    expect([element.hidden, attributes()["data-size"]]).toEqual([false, "large"]);
  });
});
