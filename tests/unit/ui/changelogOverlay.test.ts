// SPDX-License-Identifier: GPL-3.0-or-later
import { afterEach, describe, expect, it } from "vitest";
import { GAME_KEY_CODES } from "../../../src/game/input";
import { spoken as de } from "../../../src/text/de";
import { spoken as hr } from "../../../src/text/hr";
import { setLanguage } from "../../../src/text/language";
import { spoken as zh } from "../../../src/text/zh";
import { releaseTimeText, renderChangelog, withBuildTime } from "../../../src/ui/changelogOverlay";
import { CHANGELOG_KEY } from "../../../src/input/keys";
import { isChangelogToggle } from "../../../src/ui/overlayKeys";
import { TestElement, all, textOf } from "./testDom";

const RELEASES = [
  { version: "0.18.0", changes: ["Errands to Bäckerei Müller 🥖", "A paint shop"] },
  { version: "0.17.0", released: "2026-12-22T14:49:32Z", changes: ["Police chases"] },
];

function render(releases = RELEASES as Parameters<typeof renderChangelog>[1]["releases"]) {
  const container = new TestElement("div");
  container.append(new TestElement("p"));
  const dialog = renderChangelog(container as unknown as HTMLElement, {
    releases,
    timeZone: "Europe/Berlin",
  });
  const [element] = container.children;
  if (!element) throw new Error("no dialog");
  return { container, dialog, element };
}

describe("renderChangelog (REQ-055)", () => {
  it("mounts its own named modal dialog with a heading bar and a close button", () => {
    const { container, dialog, element } = render();
    expect(container.children).toEqual([dialog]);
    expect(element.tag).toBe("dialog");
    expect(Object.fromEntries(element.attributes)).toEqual({
      "aria-label": "What's new",
      "aria-modal": "true",
      class: "help changelog",
    });
    const [form] = element.children;
    const [heading, close] = form?.children ?? [];
    expect([form?.tag, form?.attributes.get("method")]).toEqual(["form", "dialog"]);
    expect([heading?.tag, heading?.textContent]).toEqual(["h2", "What's new"]);
    expect([close?.tag, close?.textContent, close?.attributes.get("type")]).toEqual([
      "button",
      "Close",
      "submit",
    ]);
  });

  it("lists the releases in the order of the file, each with version, time and bullets", () => {
    const { element } = render();
    expect(element.children.map(({ tag }) => tag)).toEqual(["form", "h3", "ul", "h3", "ul"]);
    expect(all(element, "h3").map(textOf)).toEqual([
      "v0.18.0 not released yet",
      "v0.17.0 22 Dec 2026, 15:49 CET",
    ]);
    expect(all(element, "ul").map((list) => list.children.map((item) => item.textContent))).toEqual(
      [["Errands to Bäckerei Müller 🥖", "A paint shop"], ["Police chases"]],
    );
  });

  it("puts only a known time in a time element with the UTC time for machines", () => {
    const { element } = render();
    const [next, last] = all(element, "h3");
    if (!next || !last) throw new Error("no headings");
    expect(all(next, "time")).toEqual([]);
    expect(all(last, "time").map((time) => Object.fromEntries(time.attributes))).toEqual([
      { datetime: "2026-12-22T14:49:32Z" },
    ]);
  });
});

describe("What's new in the language of the player (REQ-084, CR-06.1)", () => {
  afterEach(() => setLanguage());
  const LISTS = [
    {
      ...{ version: "0.33.0", changes: ["A bus"] },
      texts: { hr: ["Autobus"], zh: ["校车"], de: ["Ein Bus"] },
    },
    { version: "0.32.0", released: "2026-12-27T20:56:35Z", changes: ["Open gates"] },
    { version: "0.31.0", released: "2026-12-27T15:29:15Z", changes: ["A summer day"] },
  ];
  const parts = (element: TestElement) =>
    element.children.slice(1).map((part) => [part.tag, part.attributes.get("lang")]);
  const items = (element: TestElement) => all(element, "li").map(textOf);

  it("is all English without a note in English", () => {
    const { element } = render(LISTS);
    expect(items(element)).toEqual(["A bus", "Open gates", "A summer day"]);
    expect(parts(element).filter(([tag]) => tag !== "h3")).toEqual([
      ["ul", undefined],
      ["ul", undefined],
      ["ul", undefined],
    ]);
  });

  it.each([
    [hr, "Autobus", "Starije verzije opisane su samo na engleskom."],
    [zh, "校车", "更早的版本只有英文说明。"],
    [de, "Ein Bus", "Ältere Versionen sind nur auf Englisch beschrieben."],
  ])(
    "changes while it is open, and one line says that older ones are English",
    (own, bus, note) => {
      const { element } = render(LISTS);
      Object.assign(element, { open: true, querySelectorAll: () => [] });
      setLanguage(own);
      expect(items(element)).toEqual([bus, "Open gates", "A summer day"]);
      // The new list has the language of the page; the note stands once, above the first older one.
      expect(parts(element)).toEqual([
        ...[
          ["h3", undefined],
          ["ul", undefined],
          ["p", undefined],
        ],
        ...[
          ["h3", undefined],
          ["ul", "en"],
          ["h3", undefined],
          ["ul", "en"],
        ],
      ]);
      expect(all(element, "p").map(textOf)).toEqual([note]);
      setLanguage();
      expect(items(element)[0]).toBe("A bus");
      expect(all(element, "p")).toEqual([]);
    },
  );
});

describe("releaseTimeText (REQ-055)", () => {
  it.each([
    // The day can differ from the UTC day.
    ["2026-12-15T23:04:59Z", "Europe/Berlin", "16 Dec 2026, 00:04 CET"],
    ["2026-12-22T14:49:32Z", "Europe/Berlin", "22 Dec 2026, 15:49 CET"],
    ["2026-07-01T08:05:00Z", "Europe/Berlin", "1 Jul 2026, 10:05 CEST"],
    ["2026-12-22T14:49:32Z", "UTC", "22 Dec 2026, 14:49 UTC"],
    ["2026-12-22T01:21:30Z", "America/New_York", "21 Dec 2026, 20:21 GMT-5"],
  ])("shows %s in %s as %s", (iso, timeZone, text) => {
    expect(releaseTimeText(iso, timeZone)).toBe(text);
  });

  it("uses the time zone of the device when none is given", () => {
    const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
    const iso = "2026-12-22T14:49:32Z";
    expect(releaseTimeText(iso)).toBe(releaseTimeText(iso, timeZone));
  });
});

describe("withBuildTime (REQ-055)", () => {
  const time = "2026-12-22T18:00:00Z";

  it("gives the entry of the built version the time of the release build", () => {
    expect(withBuildTime(RELEASES, "0.18.0", time)).toEqual([
      { ...RELEASES[0], released: time },
      RELEASES[1],
    ]);
  });

  it("changes nothing without a build time or for another version", () => {
    expect(withBuildTime(RELEASES, "0.18.0", null)).toEqual(RELEASES);
    expect(withBuildTime(RELEASES, "0.18.1", time)).toEqual(RELEASES);
  });

  it("keeps the time that stands in the file", () => {
    expect(withBuildTime(RELEASES, "0.17.0", time)).toEqual(RELEASES);
  });
});

describe("the key of What's new (REQ-055, A-52)", () => {
  const press = (code: string, over = {}) => ({
    code,
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...over,
  });

  it("is L, a key the game does not use", () => {
    expect(CHANGELOG_KEY).toBe("KeyL");
    expect(GAME_KEY_CODES).not.toContain(CHANGELOG_KEY);
  });

  it("toggles on a plain press only", () => {
    expect(isChangelogToggle(press("KeyL"))).toBe(true);
    expect(isChangelogToggle(press("KeyI"))).toBe(false);
    for (const over of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(isChangelogToggle(press("KeyL", over))).toBe(false);
    }
  });
});
