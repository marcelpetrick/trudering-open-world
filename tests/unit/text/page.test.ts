// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: the texts of the markup: index.html and the touch controls.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { en } from "../../../src/text/en";
import { setLanguage } from "../../../src/text/language";
import { applyTexts, textAt } from "../../../src/text/page";
import { MARKUP } from "../../../src/touch/dom";
import { KEY_LINES } from "../../../src/ui/controls";
import { TestElement } from "../ui/testDom";
import { lineText } from "./lines";
import { MARKED, unmarked } from "./marked";

const PAGE = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
const keysIn = (html: string) =>
  [...html.matchAll(/data-(?:text|label)="([^"]*)"/g)].map(([, key]) => key as string);
/** What the elements say by themselves, and the names that they have by themselves. */
const wordsIn = (html: string) =>
  [
    ...html.replaceAll(/<!--[\s\S]*?-->/g, " ").matchAll(/>([^<]*)</g),
    ...html.matchAll(/ (?:aria-label|title|placeholder)="([^"]*)"/g),
  ].flatMap(([, text]) => unmarked(text as string));

afterEach(() => setLanguage());

describe("applyTexts (REQ-084)", () => {
  it("writes the texts and the names for screen readers, and nothing else", () => {
    const [button, plain] = [new TestElement("button"), new TestElement("p")];
    const elements = Object.assign([button, plain], {});
    const withKeys = (element: TestElement) =>
      Object.assign(element, {
        getAttribute: (name: string) => element.attributes.get(name) ?? null,
      });
    elements.forEach(withKeys);
    button.setAttribute("data-text", "touch.fly.name");
    button.setAttribute("data-label", "touch.fly.label");
    plain.textContent = "⛶";
    plain.setAttribute("data-label", "touch.fullscreen");
    const root = {
      querySelectorAll: (selector: string) =>
        elements.filter(({ attributes }) => attributes.has(selector.slice(1, -1))),
    } as unknown as ParentNode;
    applyTexts(root);
    expect([button.textContent, button.attributes.get("aria-label")]).toEqual([
      "Fly",
      "Start the toy airplane",
    ]);
    expect([plain.textContent, plain.attributes.get("aria-label")]).toEqual(["⛶", "Fullscreen"]);
    setLanguage(MARKED);
    applyTexts(root);
    expect(button.textContent).toBe("⟦Fly⟧");
  });
});

describe("the touch controls (REQ-015, REQ-084)", () => {
  it("have a text for every key, and no word without one", () => {
    const keys = keysIn(MARKUP);
    // 19 buttons with two texts each, the five groups and the settings.
    expect(keys.length).toBeGreaterThan(45);
    for (const key of keys) expect(typeof textAt(key), key).toBe("string");
    expect(wordsIn(MARKUP)).toEqual([]);
  });

  it("keep the words of the pedals and of the buttons at the foot", () => {
    const say = (key: string) => [textAt(`touch.${key}.name`), textAt(`touch.${key}.label`)];
    expect(["accelerate", "handbrake", "repair", "getOff", "land"].map(say)).toEqual([
      ["Gas", "Gas pedal"],
      ["Hand\u00adbrake", "Handbrake"],
      ["Fix", "Hold to repair the car"],
      ["Walk", "Get off the pogo stick"],
      ["Walk", "Land the toy airplane"],
    ]);
  });
});

describe("index.html (REQ-084)", () => {
  it("has the English text of each key, so nothing jumps when the code comes", () => {
    const parts = [...PAGE.matchAll(/data-text="([^"]*)"[^>]*>([^<]*)</g)];
    expect(parts.map(([, key]) => key)).toEqual([
      ...["page.title", "page.title", "page.help", "page.sources", "page.changed"],
    ]);
    for (const [, key, text] of parts) expect(textAt(key as string)).toBe(text);
    expect(en.page.title).toBe("Trudering open world – early preview");
  });

  it("keeps the wording of the credits that their owners ask for, each in its own language (REQ-009)", () => {
    const [, credit = ""] = /<p id="credit">([\s\S]*?)<\/p>/.exec(PAGE) ?? [];
    const plain = (html: string) =>
      html
        .replaceAll(/<[^>]*>/g, "")
        .replaceAll(/\s+/g, " ")
        .trim();
    const [, german = ""] = /<span lang="de"\s*>([\s\S]*?)<\/span\s*>/.exec(credit) ?? [];
    expect(plain(german)).toBe(
      "Datenquelle: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, verändert",
    );
    const [, english = ""] = /lang="en"\s*>([^<]*)</.exec(credit) ?? [];
    expect(english).toBe("© OpenStreetMap contributors (ODbL)");
    // Nothing else but our own note, which follows the chosen language.
    expect(plain(credit)).toBe(`${plain(german)} ${en.page.changed} · ${english}`);
  });

  it("shows the keys of the start before the code comes", () => {
    const [, line = ""] = /<span id="controls"\s*>([^<]*)</.exec(PAGE) ?? [];
    expect(line.replaceAll(/\s+/g, " ").trim()).toBe(lineText(KEY_LINES.page));
  });
});
