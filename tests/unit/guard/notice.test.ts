// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: the box that says why the game waits or cannot go on.
import { describe, expect, it, vi } from "vitest";
import { createNotice } from "../../../src/guard/notice";
import { TestElement } from "../ui/testDom";

function setup() {
  const body = new TestElement("body");
  const reload = vi.fn();
  const dialog = { close: vi.fn() };
  const document = {
    createElement: (tag: string) => new TestElement(tag),
    querySelectorAll: (which: string) => (which === "dialog[open]" ? [dialog] : []),
  };
  const parent = { append: (box: TestElement) => body.append(box), ownerDocument: document };
  const notice = createNotice(parent as unknown as HTMLElement, reload);
  const [box] = body.children as [TestElement];
  const [line, button] = box.children as [TestElement, TestElement];
  return { box, line, button, notice, reload, dialog };
}

describe("REQ-080 the notice", () => {
  it("is an alert that shows nothing at first", () => {
    const { box, notice } = setup();
    expect(box.hidden).toBe(true);
    expect(box.attributes.get("role")).toBe("alert");
    expect(notice.text).toBeUndefined();
  });

  it("shows the newest reason, and the one before when that is gone", () => {
    const { box, line, button, notice } = setup();
    notice.say("loading", "still loads", true);
    expect([box.hidden, line.textContent, button.hidden]).toEqual([false, "still loads", false]);
    notice.say("graphics", "no picture", false);
    expect([line.textContent, button.hidden, notice.text]).toEqual([
      "no picture",
      true,
      "no picture",
    ]);
    notice.say("graphics", "no picture", true);
    expect(button.hidden).toBe(false);
    notice.clear("stopped");
    expect(line.textContent).toBe("no picture");
    notice.clear("graphics");
    expect(line.textContent).toBe("still loads");
    notice.clear("loading");
    expect(box.hidden).toBe(true);
  });

  it("closes a dialog that would cover the button, and only for the button", () => {
    const { notice, dialog } = setup();
    notice.say("graphics", "no picture", false);
    expect(dialog.close).not.toHaveBeenCalled();
    notice.say("graphics", "no picture", true);
    expect(dialog.close).toHaveBeenCalledTimes(1);
  });

  it("loads again on a click", () => {
    const { button, reload } = setup();
    expect(button.textContent).toBe("Load again");
    button.listeners.get("click")?.();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
