// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { collectSources, renderSources } from "../../../src/ui/sources";
import manifest from "../../../web/public/world/turnerschule/manifest.json";

it("keeps one credit per dataset and sorts them with the code and asset credits", () => {
  const dgm = Object.freeze({
    what: "DGM1 terrain",
    text: "Datenquelle: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, verändert",
    licence: "CC BY 4.0",
    url: "https://www.geodaten.bayern.de",
  });
  const trees = Object.freeze({ ...dgm, what: "Einzelbäume" });
  const osm = Object.freeze({
    what: "Street spawn points and forest extent",
    text: "© OpenStreetMap contributors, available under the ODbL",
    licence: "ODbL 1.0",
    url: "https://www.openstreetmap.org/copyright",
  });
  const attribution = Object.freeze([osm, trees, dgm, { ...trees, what: "Einzelba\u0308ume" }]);

  expect(collectSources({ attribution })).toEqual([
    dgm,
    trees,
    ...["014", "019", "024"].map((id) => ({
      what: `Leaf texture LeafSet${id}`,
      text: "ambientCG, Lennart Demes",
      licence: "CC0 1.0",
      url: `https://ambientcg.com/a/LeafSet${id}`,
    })),
    {
      what: "Police siren",
      text: "WWS Policecarsiren by Work With Sounds / Konrad Gutkowski, changed: cut to a loop, mono, resampled",
      licence: "CC BY 4.0",
      url: "https://commons.wikimedia.org/wiki/File:WWS_Policecarsiren.ogg",
    },
    osm,
    {
      what: "three.js",
      text: "three.js authors",
      licence: "MIT",
      url: "https://github.com/mrdoob/three.js/blob/r187/LICENSE",
    },
    {
      what: "Trudering Open World",
      text: "Project code and original assets",
      licence: "GPL-3.0-or-later",
      url: "https://github.com/marcelpetrick/trudering-open-world/blob/main/LICENSE",
    },
  ]);
});

it("credits each dataset in the shipped manifest exactly once", () => {
  const sources = collectSources(manifest);
  expect(sources).toHaveLength(manifest.attribution.length + 6);
  for (const { what, text, licence, url } of manifest.attribution) {
    expect(sources.filter((source) => source.what === what)).toEqual([
      { what, text, licence, url },
    ]);
  }
});

// Vitest runs before Chromium is installed, so these tests record the DOM calls.
class TestElement {
  readonly children: TestElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly ownerDocument = { createElement: (tag: string) => new TestElement(tag) };
  textContent = "";

  constructor(readonly tag: string) {}

  append(...children: TestElement[]) {
    this.children.push(...children);
  }

  replaceChildren(...children: TestElement[]) {
    this.children.splice(0, this.children.length, ...children);
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
}

it("builds a named dialog with a list, external credit links and a close button", () => {
  const container = new TestElement("div");
  container.append(new TestElement("p"));
  const entries = [
    { what: "地図 🌍", text: "Données", licence: "CC BY 4.0", url: "https://example.org/map" },
    { what: "Archive", text: "Details", licence: "CC0", url: "http://example.org/archive" },
    { what: "Notes", text: "<em>Credit</em>", licence: "MIT", url: "data:text/html,test" },
  ];

  const dialog = renderSources(container as unknown as HTMLElement, entries);
  expect(container.children).toEqual([dialog]);
  const [dialogElement] = container.children;
  expect(dialogElement?.tag).toBe("dialog");
  expect(dialogElement?.attributes.get("aria-label")).toBe("Sources and licences");
  const [heading, form, list] = dialogElement?.children ?? [];
  expect([heading?.tag, heading?.textContent]).toEqual(["h2", "Sources and licences"]);
  expect([form?.tag, form?.attributes.get("method")]).toEqual(["form", "dialog"]);
  const [closeButton] = form?.children ?? [];
  expect([closeButton?.tag, closeButton?.textContent, closeButton?.attributes.get("type")]).toEqual(
    ["button", "Close", "submit"],
  );
  expect(list?.tag).toBe("ul");
  expect(
    list?.children.map(({ tag, children: [label, credit] }) => [
      tag,
      label?.tag,
      label?.textContent,
      Object.fromEntries(label?.attributes ?? []),
      credit?.textContent,
    ]),
  ).toEqual([
    [
      "li",
      "a",
      "地図 🌍",
      { href: "https://example.org/map", target: "_blank", rel: "noopener" },
      " — Données (CC BY 4.0)",
    ],
    [
      "li",
      "a",
      "Archive",
      { href: "http://example.org/archive", target: "_blank", rel: "noopener" },
      " — Details (CC0)",
    ],
    ["li", "span", "Notes", {}, " — <em>Credit</em> (MIT)"],
  ]);
});

it("replaces a previous sources dialog and can render an empty list", () => {
  const container = new TestElement("div");
  const host = container as unknown as HTMLElement;
  const previous = renderSources(host, []);
  const current = renderSources(host, []);

  expect(current).not.toBe(previous);
  expect(container.children).toEqual([current]);
  expect(container.children[0]?.children[2]?.children).toEqual([]);
});
