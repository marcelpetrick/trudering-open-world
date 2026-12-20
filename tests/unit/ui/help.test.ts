// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { ABOUT } from "../../../src/ui/about";
import { CONTROL_ROWS, SETTING_ROWS, TOUCH_ROWS } from "../../../src/ui/controls";
import { renderHelp } from "../../../src/ui/help";

// Vitest runs before Chromium is installed, so these tests record the DOM calls.
class TestElement {
  readonly children: TestElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, () => void>();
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

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }
}

function all(element: TestElement, tag: string): TestElement[] {
  return [
    ...(element.tag === tag ? [element] : []),
    ...element.children.flatMap((child) => all(child, tag)),
  ];
}

function section(dialog: TestElement, title: string): TestElement {
  const index = dialog.children.findIndex(
    (child) => child.tag === "h3" && child.textContent === title,
  );
  const next = dialog.children[index + 1];
  if (!next) throw new Error(`no section ${title}`);
  return next;
}

const rowsOf = (table: TestElement) =>
  all(table, "tbody")[0]?.children.map((row) => row.children.map((cell) => cell.textContent));

const libraries = [
  { name: "three", version: "0.187.0", licence: "MIT" },
  { name: "Ünïcode-库 🌍", version: "1.0.0", licence: "ISC" },
];

function render(onSources = () => undefined) {
  const container = new TestElement("div");
  container.append(new TestElement("p"));
  const dialog = renderHelp(container as unknown as HTMLElement, {
    version: "v0.14.0",
    libraries,
    tools: [{ name: "vite", version: "8.4.4", licence: "MIT" }],
    onSources,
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
        row.keys,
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
    const space = CONTROL_ROWS.findIndex((row) => row.keys === "Space");
    const emptyCell = all(keys, "tbody")[0]?.children[space]?.children[1];
    expect(emptyCell?.attributes.get("data-empty")).toBe("true");
    expect(first?.[1]?.attributes.has("data-empty")).toBe(false);
  });

  it("explains the touch gestures and the settings", () => {
    const { element } = render();
    expect(rowsOf(section(element, "Touch"))).toEqual(
      TOUCH_ROWS.map(({ gesture, effect }) => [gesture, effect]),
    );
    expect(rowsOf(section(element, "Settings"))).toEqual(
      SETTING_ROWS.map(({ setting, effect }) => [setting, effect]),
    );
  });

  it("shows the maker, the mail link, the project link, version, licence and libraries", () => {
    const { element } = render();
    const about = section(element, "About");
    const items = all(about, "li");
    expect(items.map((item) => item.children.map((child) => child.textContent))).toEqual([
      ["Made by ", "Marcel Petrick"],
      ["Mail: ", "mail@marcelpetrick.it"],
      ["Project: ", "https://github.com/marcelpetrick/trudering-open-world"],
      ["Version: ", "v0.14.0"],
      ["Licence: ", "GPL-3.0-or-later"],
    ]);
    const links = all(about, "a").map((link) => [
      link.textContent,
      Object.fromEntries(link.attributes),
    ]);
    expect(links).toEqual([
      ["mail@marcelpetrick.it", { href: "mailto:mail@marcelpetrick.it" }],
      [
        "https://github.com/marcelpetrick/trudering-open-world",
        {
          href: "https://github.com/marcelpetrick/trudering-open-world",
          target: "_blank",
          rel: "noopener",
        },
      ],
    ]);
  });

  it("lists the runtime libraries with version and licence", () => {
    const { element } = render();
    const list = section(element, "Libraries");
    expect(list.tag).toBe("ul");
    expect(list.children.map((item) => item.textContent)).toEqual([
      "three 0.187.0 — MIT",
      "Ünïcode-库 🌍 1.0.0 — ISC",
    ]);
  });

  it("lists the build and test tools under Built with", () => {
    const { element } = render();
    const list = section(element, "Built with");
    expect(list.tag).toBe("ul");
    expect(list.children.map((item) => item.textContent)).toEqual(["vite 8.4.4 — MIT"]);
  });

  it("opens the Sources dialog from a button", () => {
    let opened = 0;
    const { element } = render(() => {
      opened += 1;
    });
    const button = all(element, "button").find(
      (candidate) => candidate.textContent === "Sources and licences",
    );
    expect(button?.attributes.get("type")).toBe("button");
    button?.listeners.get("click")?.();
    expect(opened).toBe(1);
  });
});

describe("ABOUT", () => {
  it("holds the maker, the mail address, the project link and the licence", () => {
    expect(ABOUT).toEqual({
      maker: "Marcel Petrick",
      mail: "mail@marcelpetrick.it",
      project: "https://github.com/marcelpetrick/trudering-open-world",
      licence: "GPL-3.0-or-later",
    });
  });
});
