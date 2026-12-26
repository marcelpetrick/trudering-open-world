// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the text and the moving bar of the loading screen.
import { expect, it } from "vitest";
import { createProgress } from "../../../src/guard/progress";
import { TestElement } from "../ui/testDom";

const moves: { keys: unknown; timing: unknown }[] = [];
class PageElement extends TestElement {
  override readonly ownerDocument = { createElement: (tag: string) => new PageElement(tag) };
  animate(keys: unknown, timing: unknown) {
    moves.push({ keys, timing });
  }
}

function open(still: boolean) {
  moves.length = 0;
  const status = new PageElement("p");
  status.textContent = "Loading…";
  const progress = createProgress(status as unknown as HTMLElement, still);
  const [text, line] = status.children as [TestElement, TestElement];
  return { status, progress, text, line };
}

it("keeps the text of the page, says each step and leaves with its bar", () => {
  const { status, progress, text, line } = open(false);
  expect(text.textContent).toBe("Loading…");
  expect(line.attributes.get("aria-hidden")).toBe("true");
  progress.say("Building the houses 🏠…");
  expect(text.textContent).toBe("Building the houses 🏠…");
  expect(status.children).toHaveLength(2);
  progress.done();
  expect([status.hidden, status.children.length]).toEqual([true, 0]);
});

it("moves the bar without end, and only fades it for a player who wants no movement", () => {
  const timing = { duration: 1500, iterations: Infinity };
  open(false);
  expect(moves).toEqual([
    { keys: [{ transform: "translateX(-100%)" }, { transform: "translateX(333%)" }], timing },
  ]);
  open(true);
  expect(moves).toEqual([{ keys: [{ opacity: 1 }, { opacity: 0.2 }, { opacity: 1 }], timing }]);
});
