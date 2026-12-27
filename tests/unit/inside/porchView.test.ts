// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createPorchView } from "../../../src/inside/porchView";
import { TestElement } from "../ui/testDom";

function setup() {
  const body = new TestElement("body");
  const notices = new TestElement("div");
  const view = createPorchView(body as unknown as HTMLElement, notices as unknown as HTMLElement);
  const [fade] = body.children as [TestElement];
  const [hint] = notices.children as [TestElement];
  return { view, fade, hint, opacity: () => fade.attributes.get("style")?.split("opacity:")[1] };
}

describe("the hint and the dark picture at a door (REQ-065)", () => {
  it("shows nothing at first and has the status region in the page before its first text", () => {
    const { fade, hint } = setup();
    expect([fade.hidden, hint.hidden]).toEqual([true, true]);
    expect(fade.attributes.get("id")).toBe("door-fade");
    expect(hint.attributes.get("id")).toBe("door-hint");
    expect(hint.attributes.get("role")).toBe("status");
  });

  it("shows the hint while there is one", () => {
    const { view, hint } = setup();
    view.show("Press E to go in", 0);
    expect([hint.hidden, hint.textContent]).toEqual([false, "Press E to go in"]);
    view.show("", 0);
    expect([hint.hidden, hint.textContent]).toEqual([true, ""]);
  });

  it("darkens the picture and takes the dark away again", () => {
    const { view, fade, opacity } = setup();
    view.show("", 0.5);
    expect([fade.hidden, opacity()]).toEqual([false, "0.500"]);
    view.show("", 1);
    expect([fade.hidden, opacity()]).toEqual([false, "1.000"]);
    view.show("", 0);
    expect([fade.hidden, opacity()]).toEqual([true, "0.000"]);
  });
});
