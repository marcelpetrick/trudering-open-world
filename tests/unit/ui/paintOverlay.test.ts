// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the dialog that paints the car, and its key.
import { describe, expect, it, vi } from "vitest";
import { CAR_COLOURS } from "../../../src/missions/paint";
import { isPaintToggle } from "../../../src/ui/overlayKeys";
import { renderPaint } from "../../../src/ui/paintOverlay";
import { TestElement, all, textOf } from "./testDom";

function render(chosen = "red") {
  const container = new TestElement("div");
  const onChoose = vi.fn();
  renderPaint(container as unknown as HTMLElement, { colours: CAR_COLOURS, chosen, onChoose });
  const [dialog] = container.children as [TestElement];
  return { container, dialog, onChoose };
}

describe("the paint dialog (REQ-050)", () => {
  it("is one modal dialog with a heading, a close button and a named group", () => {
    const { container, dialog } = render();
    expect(container.children).toHaveLength(1);
    expect(Object.fromEntries(dialog.attributes)).toEqual({
      "aria-label": "Paint the car",
      "aria-modal": "true",
      class: "help paint",
    });
    const [form, group] = dialog.children as [TestElement, TestElement];
    expect([form.tag, form.attributes.get("method")]).toEqual(["form", "dialog"]);
    expect(form.children.map(textOf)).toEqual(["Paint the car", "Close"]);
    // Enter on a colour must not submit the form.
    expect(all(form, "input")).toEqual([]);
    expect(group.tag).toBe("fieldset");
    expect(textOf(all(group, "legend")[0] as TestElement)).toBe("Colour");
  });

  it("has one radio button with a swatch and a name per colour, the current one checked", () => {
    const { dialog } = render("blue");
    expect(all(dialog, "label").map(textOf)).toEqual(CAR_COLOURS.map(({ name }) => name));
    const inputs = all(dialog, "input");
    expect(inputs.map(({ attributes }) => Object.fromEntries(attributes))).toEqual(
      CAR_COLOURS.map(({ id }) => ({ type: "radio", name: "car-colour", value: id })),
    );
    expect(
      inputs.filter(({ checked }) => checked).map((one) => one.attributes.get("value")),
    ).toEqual(["blue"]);
    const swatches = all(dialog, "span").filter(({ attributes }) => attributes.has("style"));
    expect(swatches.map(({ attributes }) => attributes.get("style"))).toEqual(
      CAR_COLOURS.map(({ hex }) => `background: #${hex.toString(16).padStart(6, "0")}`),
    );
  });

  it("marks a colour that was chosen in the vehicle menu (REQ-058)", () => {
    const container = new TestElement("div");
    const model = { colours: CAR_COLOURS, chosen: "red", onChoose: vi.fn() };
    const paint = renderPaint(container as unknown as HTMLElement, model);
    paint.showColour("blue");
    const marked = all(container, "input").filter(({ checked }) => checked);
    expect(marked.map(({ attributes }) => attributes.get("value"))).toEqual(["blue"]);
    expect(model.onChoose).not.toHaveBeenCalled();
  });

  it("reports a colour at once", () => {
    const { dialog, onChoose } = render();
    all(dialog, "input")[3]?.listeners.get("change")?.();
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("green");
  });
});

describe("the paint key", () => {
  const press = { code: "KeyC", repeat: false, ctrlKey: false, metaKey: false, altKey: false };

  it("is C on a plain press, so Ctrl+C still copies", () => {
    expect(isPaintToggle(press)).toBe(true);
    expect(isPaintToggle({ ...press, code: "KeyE" })).toBe(false);
    for (const flag of ["repeat", "ctrlKey", "metaKey", "altKey"]) {
      expect(isPaintToggle({ ...press, [flag]: true }), flag).toBe(false);
    }
  });
});
