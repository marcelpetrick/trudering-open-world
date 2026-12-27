// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: an open dialog that fills itself in another language keeps the focus and its place.
import { afterEach, expect, it } from "vitest";
import { say, setLanguage } from "../../../src/text/language";
import { mountDialog } from "../../../src/ui/dialog";
import { MARKED } from "../text/marked";
import { TestElement, all } from "./testDom";

afterEach(() => setLanguage());

/** A page that knows its focus, and that loses it with the element, as a browser does. */
const page = { focused: undefined as PageElement | undefined };
class PageElement extends TestElement {
  override readonly ownerDocument = {
    createElement: (tag: string) => new PageElement(tag),
    get activeElement() {
      return page.focused;
    },
  };
  open = false;
  scrollTop = 0;
  options: unknown;
  querySelectorAll(tags: string) {
    const inside = this.children.flatMap((child) =>
      all(child, "input").concat(all(child, "button")),
    );
    expect(tags).toBe("button, input");
    return inside;
  }
  focus(options: unknown) {
    page.focused = this;
    this.options = options;
  }
  override replaceChildren(...children: TestElement[]) {
    super.replaceChildren(...children);
    page.focused = undefined;
    this.scrollTop = 0;
  }
}

function setup() {
  const dialog = mountDialog(new PageElement("div") as unknown as HTMLElement, "help", (make) => ({
    title: say().map.title,
    content: ["one", "two", "three"].map((name) => {
      const input = make("input");
      input.setAttribute("name", name);
      return input;
    }),
  })) as unknown as PageElement;
  return { dialog, input: (at: number) => all(dialog, "input")[at] as PageElement };
}

it("gives the focus to the same control, and stays where it was scrolled to", () => {
  const { dialog, input } = setup();
  dialog.open = true;
  const old = input(1);
  old.focus({});
  dialog.scrollTop = 120;
  setLanguage(MARKED);
  expect(input(1)).not.toBe(old);
  expect(page.focused).toBe(input(1));
  // The browser does not scroll to it.
  expect(input(1).options).toEqual({ preventScroll: true });
  expect(dialog.scrollTop).toBe(120);
});

it("takes no focus while it is closed, or when the focus is elsewhere", () => {
  const { dialog, input } = setup();
  input(1).focus({});
  setLanguage(MARKED);
  expect(page.focused).toBeUndefined();
  dialog.open = true;
  setLanguage();
  expect(page.focused).toBeUndefined();
});
