// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: every dialog has its words from src/text, and an open one fills itself in another
// language. The texts of the test language stand in ⟦ ⟧ (marked.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { policeMarkdown } from "../../../src/police/table";
import { enMenus } from "../../../src/text/enMenus";
import { setLanguage } from "../../../src/text/language";
import { sayMenu } from "../../../src/text/sayMenu";
import { mountDialog } from "../../../src/ui/dialog";
import { renderHelp } from "../../../src/ui/help";
import { controlsMarkdown } from "../../../src/ui/helpTables";
import { TestElement, all, button, textOf } from "../ui/testDom";
import { MARKED, unmarked } from "./marked";

const html = (element: TestElement) => element as unknown as HTMLElement;
afterEach(() => setLanguage());

/** Every word of the element and of its labels that stands in no text of the language. */
function strays(element: TestElement, known: readonly string[]): string[] {
  const own = ["aria-label", "data-label"].map((name) => element.attributes.get(name) ?? "");
  return [
    ...[element.textContent, ...own].flatMap((text) => unmarked(text, known)),
    ...element.children.flatMap((child) => strays(child, known)),
  ];
}

/** The dialog in the test language, and what in it is not of that language. */
function inMarked(mount: (container: HTMLElement) => HTMLDialogElement, known: string[] = []) {
  const container = new TestElement("div");
  const dialog = mount(html(container)) as unknown as TestElement;
  const english = textOf(dialog);
  setLanguage(MARKED);
  // The same dialog, so an open one stays open.
  expect(container.children).toEqual([dialog]);
  expect(textOf(dialog)).not.toBe(english);
  return { dialog, strays: strays(dialog, known) };
}

it("asks for the English texts until the language has its own (REQ-084)", () => {
  expect(sayMenu()).toBe(enMenus);
  setLanguage(MARKED);
  expect(sayMenu().help.title).toBe("⟦Help⟧");
});

it("keeps the tables of the README in English (REQ-084)", () => {
  const before = controlsMarkdown() + policeMarkdown();
  setLanguage(MARKED);
  expect(controlsMarkdown() + policeMarkdown()).toBe(before);
});

describe("a dialog in another language (REQ-084)", () => {
  it("has its title, its name and Close, and what stands beside them", () => {
    const { dialog, strays } = inMarked((container) =>
      mountDialog(container, "help", (make) => ({
        title: sayMenu().help.title,
        bar: [make("p", sayMenu().help.keys)],
        content: [make("p")],
      })),
    );
    expect(dialog.children.map(({ tag }) => tag)).toEqual(["form", "p"]);
    expect(dialog.children[0]?.children.map(textOf)).toEqual(["⟦Help⟧", "⟦Close⟧", "⟦Keys⟧"]);
    expect(dialog.attributes.get("aria-label")).toBe("⟦Help⟧");
    expect(strays).toEqual([]);
  });

  it("Help, with its buttons at work", () => {
    const onAbout = vi.fn();
    const model = { onAbout } as unknown as Parameters<typeof renderHelp>[1];
    const { dialog, strays } = inMarked(
      (container) => renderHelp(container, model),
      ["?quality=low", "?quality=high"],
    );
    expect(strays).toEqual([]);
    expect(all(dialog, "table")).toHaveLength(4);
    button(dialog, "⟦About⟧").listeners.get("click")?.();
    expect(onAbout).toHaveBeenCalledOnce();
  });
});
