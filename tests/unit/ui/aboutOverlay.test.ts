// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { HELP_KEY } from "../../../src/game/input";
import { ABOUT } from "../../../src/ui/about";
import { renderAbout } from "../../../src/ui/aboutOverlay";
import {
  ABOUT_KEY,
  isAboutToggle,
  overlayStep,
  type OpenOverlay,
} from "../../../src/ui/overlayKeys";
import { TestElement, all, section } from "./testDom";

const libraries = [
  { name: "three", version: "0.187.0", licence: "MIT" },
  { name: "Ünïcode-库 🌍", version: "1.0.0", licence: "ISC" },
];

function render() {
  const container = new TestElement("div");
  container.append(new TestElement("p"));
  const dialog = renderAbout(container as unknown as HTMLElement, {
    version: "v0.16.0",
    libraries,
    tools: [{ name: "vite", version: "8.4.4", licence: "MIT" }],
  });
  const [element] = container.children;
  if (!element) throw new Error("no dialog");
  return { container, dialog, element };
}

const press = (code: string, over: Partial<Parameters<typeof isAboutToggle>[0]> = {}) => ({
  code,
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...over,
});

describe("renderAbout (REQ-053)", () => {
  it("mounts its own named modal dialog with a heading bar and a close button", () => {
    const { container, dialog, element } = render();
    expect(container.children).toEqual([dialog]);
    expect(element.tag).toBe("dialog");
    expect(Object.fromEntries(element.attributes)).toEqual({
      "aria-label": "About",
      "aria-modal": "true",
      class: "help about",
    });
    const [form] = element.children;
    const [heading, close] = form?.children ?? [];
    expect([form?.tag, form?.attributes.get("method")]).toEqual(["form", "dialog"]);
    expect([heading?.tag, heading?.textContent]).toEqual(["h2", "About"]);
    expect([close?.tag, close?.textContent, close?.attributes.get("type")]).toEqual([
      "button",
      "Close",
      "submit",
    ]);
  });

  it("shows the maker, the mail link, the project link, version and licence", () => {
    const { element } = render();
    const about = section(element, "Who made it");
    expect(all(about, "li").map((item) => item.children.map((child) => child.textContent))).toEqual(
      [
        ["Made by ", ABOUT.maker],
        ["Mail: ", ABOUT.mail],
        ["Project: ", ABOUT.project],
        ["Version: ", "v0.16.0"],
        ["Licence: ", ABOUT.licence],
      ],
    );
    expect(
      all(about, "a").map((link) => [link.textContent, Object.fromEntries(link.attributes)]),
    ).toEqual([
      [ABOUT.mail, { href: `mailto:${ABOUT.mail}` }],
      [ABOUT.project, { href: ABOUT.project, target: "_blank", rel: "noopener" }],
    ]);
  });

  it("lists the runtime libraries and the build tools with version and licence", () => {
    const { element } = render();
    const runtime = section(element, "Libraries");
    expect(runtime.tag).toBe("ul");
    expect(runtime.children.map((item) => item.textContent)).toEqual([
      "three 0.187.0 — MIT",
      "Ünïcode-库 🌍 1.0.0 — ISC",
    ]);
    // No native reader has checked every word (A-84).
    expect(all(element, "p").map((line) => line.textContent)).toEqual([
      "Is a word wrong? Tell us on the project page.",
    ]);
    const tools = section(element, "Built with");
    expect(tools.children.map((item) => item.textContent)).toEqual(["vite 8.4.4 — MIT"]);
    expect(all(element, "h3").map((heading) => heading.textContent)).toEqual([
      "Who made it",
      "Libraries",
      "Built with",
    ]);
  });
});

describe("ABOUT (REQ-053)", () => {
  it("holds the maker, the mail address, the project link and the licence", () => {
    expect(ABOUT).toEqual({
      maker: "Marcel Petrick",
      mail: "mail@marcelpetrick.it",
      project: "https://github.com/marcelpetrick/trudering-open-world",
      licence: "GPL-3.0-or-later",
    });
  });
});

describe("the About key (REQ-053, A-47)", () => {
  it("is I, a key no other control uses", () => {
    expect(ABOUT_KEY).toBe("KeyI");
    expect(ABOUT_KEY).not.toBe(HELP_KEY);
  });

  it("toggles on a plain press only", () => {
    expect(isAboutToggle(press("KeyI"))).toBe(true);
    expect(isAboutToggle(press("KeyH"))).toBe(false);
    expect(isAboutToggle(press("KeyI", { repeat: true }))).toBe(false);
    expect(isAboutToggle(press("KeyI", { ctrlKey: true }))).toBe(false);
    expect(isAboutToggle(press("KeyI", { metaKey: true }))).toBe(false);
    expect(isAboutToggle(press("KeyI", { altKey: true }))).toBe(false);
  });
});

describe("overlayStep: one overlay at a time (REQ-053)", () => {
  const cases: [OpenOverlay, ReturnType<typeof press>, ReturnType<typeof overlayStep>][] = [
    // Nothing open: H opens Help, I About, O the options (REQ-052), L What's new (REQ-055);
    // other keys go to the game.
    [undefined, press("KeyH"), "open-help"],
    [undefined, press("KeyI"), "open-about"],
    [undefined, press("KeyO"), "open-options"],
    [undefined, press("KeyL"), "open-changelog"],
    [undefined, press("KeyL", { ctrlKey: true }), "game"],
    [undefined, press("KeyL", { repeat: true }), "game"],
    [undefined, press("KeyO", { ctrlKey: true }), "game"],
    [undefined, press("KeyO", { repeat: true }), "game"],
    [undefined, press("KeyW"), "game"],
    [undefined, press("KeyI", { ctrlKey: true }), "game"],
    [undefined, press("KeyH", { repeat: true }), "game"],
    // Help open: H closes it; I and O close it and open About and the options, like the buttons
    // in the help; a held or Ctrl+I and every other key stay with the dialog.
    ["help", press("KeyH"), "close"],
    ["help", press("KeyI"), "open-about"],
    ["help", press("KeyI", { repeat: true }), "dialog"],
    ["help", press("KeyI", { ctrlKey: true }), "dialog"],
    ["help", press("KeyO"), "open-options"],
    ["help", press("KeyO", { ctrlKey: true }), "dialog"],
    ["help", press("KeyW"), "dialog"],
    // About open: I closes it; H, O and every other key stay with the dialog.
    ["about", press("KeyI"), "close"],
    ["about", press("KeyH"), "dialog"],
    ["about", press("KeyO"), "dialog"],
    ["about", press("KeyW"), "dialog"],
    ["about", press("KeyI", { repeat: true }), "dialog"],
    // Options open: O closes it; H, I and every other key stay with the dialog.
    ["options", press("KeyO"), "close"],
    ["options", press("KeyO", { repeat: true }), "dialog"],
    ["options", press("KeyO", { metaKey: true }), "dialog"],
    ["options", press("KeyH"), "dialog"],
    ["options", press("KeyI"), "dialog"],
    ["options", press("Space"), "dialog"],
    // What's new (REQ-055): L closes it, and in the help L opens it; elsewhere L does nothing.
    ["help", press("KeyL"), "open-changelog"],
    ["help", press("KeyL", { ctrlKey: true }), "dialog"],
    ["changelog", press("KeyL"), "close"],
    ["changelog", press("KeyL", { repeat: true }), "dialog"],
    ["changelog", press("KeyH"), "dialog"],
    ["changelog", press("KeyI"), "dialog"],
    ["changelog", press("KeyO"), "dialog"],
    ["changelog", press("KeyW"), "dialog"],
    ["about", press("KeyL"), "dialog"],
    ["options", press("KeyL"), "dialog"],
    ["paint", press("KeyL"), "dialog"],
    // The paint shop (REQ-050): C opens it in the game only, where a workshop is near.
    [undefined, press("KeyC"), "game"],
    ["help", press("KeyC"), "dialog"],
    ["paint", press("KeyC"), "close"],
    ["paint", press("KeyC", { ctrlKey: true }), "dialog"],
    ["paint", press("KeyH"), "dialog"],
    ["paint", press("KeyI"), "dialog"],
    ["paint", press("KeyO"), "dialog"],
    // The vehicle menu (REQ-058): G opens it in the game and from the help, and closes it.
    [undefined, press("KeyG"), "open-vehicles"],
    [undefined, press("KeyG", { ctrlKey: true }), "game"],
    ["help", press("KeyG"), "open-vehicles"],
    ["vehicles", press("KeyG"), "close"],
    ["vehicles", press("KeyG", { repeat: true }), "dialog"],
    ["vehicles", press("KeyC"), "dialog"],
    ["options", press("KeyG"), "dialog"],
    // The big map (REQ-063): M opens it in the game and from the help, and closes it.
    [undefined, press("KeyM"), "open-map"],
    [undefined, press("KeyM", { ctrlKey: true }), "game"],
    ["help", press("KeyM"), "open-map"],
    ["map", press("KeyM"), "close"],
    ["map", press("KeyM", { repeat: true }), "dialog"],
    ["map", press("KeyN"), "dialog"],
    ["map", press("KeyH"), "dialog"],
    ["about", press("KeyM"), "dialog"],
  ];
  it.each(cases)("with %s open, %o gives %s", (open, key, step) => {
    expect(overlayStep(open, key)).toBe(step);
  });
});
