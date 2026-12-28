// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { crowCredits } from "../../../src/audio/credits";
import { starCredit } from "../../../src/night/credits";
import { collectSources, renderSources } from "../../../src/ui/sources";
import manifest from "../../../web/public/world/turnerschule/manifest.json";

it("keeps one credit per dataset and sorts them with the code and asset credits", () => {
  const dgm = Object.freeze({
    what: "DGM1 terrain",
    text: "Datenquelle: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, verändert",
    licence: "CC BY 4.0",
    url: "https://www.geodaten.bayern.de",
  });
  const ccBy = { licenceUrl: "https://creativecommons.org/licenses/by/4.0/" };
  const trees = Object.freeze({ ...dgm, what: "Einzelbäume" });
  const osm = Object.freeze({
    what: "Street spawn points and forest extent",
    text: "© OpenStreetMap contributors, available under the ODbL",
    licence: "ODbL 1.0",
    url: "https://www.openstreetmap.org/copyright",
  });
  const attribution = Object.freeze([osm, trees, dgm, { ...trees, what: "Einzelba\u0308ume" }]);

  const cc0 = {
    licence: "CC0 1.0",
    licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  };

  const [ravens, alaska, flock] = crowCredits;
  const crowLicence = { licenceUrl: cc0.licenceUrl };
  expect(collectSources({ attribution })).toEqual([
    { ...dgm, ...ccBy },
    { ...trees, ...ccBy },
    {
      ...cc0,
      what: "Engine sounds",
      text: "Car Engine Contact Recording - Mini Cooper S 2019 Gunning it by TheLittleCrow, changed: cut to five loops at fixed engine speeds, mono, resampled, level evened",
      url: "https://freesound.org/people/TheLittleCrow/sounds/669622/",
    },
    { ...flock, ...crowLicence },
    {
      ...cc0,
      what: "Gear lever and handbrake sounds",
      text: "Some sounds by Ziph, changed: cut short, mono, resampled",
      url: "https://opengameart.org/content/some-sounds-0",
    },
    ...["014", "019", "024"].map((id) => ({
      what: `Leaf texture LeafSet${id}`,
      text: "ambientCG, Lennart Demes",
      licence: "CC0 1.0",
      url: `https://ambientcg.com/a/LeafSet${id}`,
      licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    })),
    {
      what: "meshoptimizer",
      text: "Arseny Kapoulkine, unpacks the buildings; part of three.js",
      licence: "MIT",
      url: "https://github.com/zeux/meshoptimizer/blob/master/LICENSE.md",
      licenceUrl: "./THIRD-PARTY-NOTICES.txt",
    },
    {
      what: "Police siren",
      text: "WWS Policecarsiren by Work With Sounds / Konrad Gutkowski, changed: cut to a loop, mono, resampled",
      licence: "CC BY 4.0",
      url: "https://commons.wikimedia.org/wiki/File:WWS_Policecarsiren.ogg",
      ...ccBy,
    },
    { ...ravens, ...cc0 },
    { ...alaska, ...cc0 },
    {
      what: "Stars",
      text: starCredit.text,
      licence: "BSD-3-Clause",
      url: "https://github.com/ofrohn/d3-celestial",
      licenceUrl: "./stars/stars.LICENSE.txt",
    },
    { ...osm, licenceUrl: "https://opendatacommons.org/licenses/odbl/1-0/" },
    {
      what: "three.js",
      text: "three.js authors",
      licence: "MIT",
      url: "https://github.com/mrdoob/three.js/blob/r188/LICENSE",
      licenceUrl: "./THIRD-PARTY-NOTICES.txt",
    },
    {
      what: "Trudering Open World",
      text: "Project code and original assets",
      licence: "GPL-3.0-or-later",
      url: "https://github.com/marcelpetrick/trudering-open-world/blob/main/LICENSE",
      licenceUrl: "./LICENSE.txt",
    },
    {
      ...cc0,
      what: "Voice of the driver who smokes",
      text: "Synthetic speech made for this game with eSpeak NG, Rubber Band and FFmpeg",
      url: "https://github.com/marcelpetrick/trudering-open-world/blob/main/tools/make_voice_line.py",
    },
  ]);
});

it("keeps the licence link of an entry and adds none for an unknown licence", () => {
  const entry = { what: "A", text: "B", licence: "CC BY 4.0", url: "https://example.org" };
  const own = { ...entry, licenceUrl: "https://example.org/licence" };
  const unknown = { ...entry, what: "C", licence: "Own terms" };
  const sources = collectSources({ attribution: [own, unknown] });
  expect(sources.find(({ what }) => what === "A")).toEqual(own);
  expect(sources.find(({ what }) => what === "C")).toStrictEqual(unknown);
});

it("credits each dataset in the shipped manifest exactly once", () => {
  const sources = collectSources(manifest);
  expect(sources).toHaveLength(manifest.attribution.length + 14);
  for (const { what, text, licence, url } of manifest.attribution) {
    expect(sources.filter((source) => source.what === what)).toEqual([
      { what, text, licence, url, licenceUrl: expect.stringMatching(/^https:/) as string },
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
    {
      what: "地図 🌍",
      text: "Données",
      licence: "CC BY 4.0",
      url: "https://example.org/map",
      licenceUrl: "https://example.org/by",
    },
    { what: "Archive", text: "Details", licence: "CC0", url: "http://example.org/archive" },
    {
      what: "Notes",
      text: "<em>Credit</em>",
      licence: "MIT",
      url: "data:text/html,test",
      licenceUrl: "data:text/html,licence",
    },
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
    list?.children.map(({ tag, children }) => [
      tag,
      ...children.map((part) => [part.tag, part.textContent, Object.fromEntries(part.attributes)]),
    ]),
  ).toEqual([
    [
      "li",
      ["a", "地図 🌍", { href: "https://example.org/map", target: "_blank", rel: "noopener" }],
      ["span", " — Données (", {}],
      ["a", "CC BY 4.0", { href: "https://example.org/by", target: "_blank", rel: "noopener" }],
      ["span", ")", {}],
    ],
    [
      "li",
      ["a", "Archive", { href: "http://example.org/archive", target: "_blank", rel: "noopener" }],
      ["span", " — Details (", {}],
      ["span", "CC0", {}],
      ["span", ")", {}],
    ],
    [
      "li",
      ["span", "Notes", {}],
      ["span", " — <em>Credit</em> (", {}],
      ["span", "MIT", {}],
      ["span", ")", {}],
    ],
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
