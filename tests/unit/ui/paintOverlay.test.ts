// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-050: the dialog that paints the car, and its key.
import { describe, expect, it, vi } from "vitest";
import { DECAL_IDS } from "../../../src/car/decalChoice";
import { CAR_COLOURS } from "../../../src/missions/paint";
import { isPaintToggle } from "../../../src/ui/overlayKeys";
import { renderPaint } from "../../../src/ui/paintOverlay";
import { TestElement, all, textOf } from "./testDom";

function render(chosen = "red") {
  const container = new TestElement("div");
  const onChoose = vi.fn();
  const onDecal = vi.fn();
  const paint = renderPaint(
    container as unknown as HTMLElement,
    { colours: CAR_COLOURS, chosen, onChoose },
    { chosen: "hearts", onChoose: onDecal },
  );
  const [dialog] = container.children as [TestElement];
  const [, colours, decals] = dialog.children as [TestElement, TestElement, TestElement];
  return { container, dialog, colours, decals, paint, onChoose, onDecal };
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
    const { colours } = render("blue");
    expect(all(colours, "label").map(textOf)).toEqual([
      ...["Red", "Yellow", "Orange", "Green", "Turquoise"],
      ...["Blue", "Violet", "White", "Silver", "Black"],
    ]);
    const inputs = all(colours, "input");
    expect(inputs.map(({ attributes }) => Object.fromEntries(attributes))).toEqual(
      CAR_COLOURS.map(({ id }) => ({ type: "radio", name: "car-colour", value: id })),
    );
    expect(
      inputs.filter(({ checked }) => checked).map((one) => one.attributes.get("value")),
    ).toEqual(["blue"]);
    const swatches = all(colours, "span").filter(({ attributes }) => attributes.has("style"));
    expect(swatches.map(({ attributes }) => attributes.get("style"))).toEqual(
      CAR_COLOURS.map(({ hex }) => `background: #${hex.toString(16).padStart(6, "0")}`),
    );
  });

  it("marks a colour that was chosen in the vehicle menu (REQ-058)", () => {
    const { paint, colours, onChoose } = render();
    paint.showColour("blue");
    const marked = all(colours, "input").filter(({ checked }) => checked);
    expect(marked.map(({ attributes }) => attributes.get("value"))).toEqual(["blue"]);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("reports a colour at once", () => {
    const { dialog, onChoose } = render();
    all(dialog, "input")[3]?.listeners.get("change")?.();
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("green");
  });
});

describe("the decals beside the colours (REQ-083)", () => {
  const marked = (group: TestElement) =>
    all(group, "input")
      .filter(({ checked }) => checked)
      .map(({ attributes }) => attributes.get("value"));

  it("are a named group with none and three decals, each with a name and a picture", () => {
    const { decals } = render();
    expect(decals.tag).toBe("fieldset");
    expect(textOf(all(decals, "legend")[0] as TestElement)).toBe("Decal");
    expect(all(decals, "label").map(textOf)).toEqual(["None", "Stripes", "Hearts", "Number 7"]);
    const inputs = all(decals, "input");
    // One value for each decal that a vehicle can show.
    expect(inputs.map(({ attributes }) => Object.fromEntries(attributes))).toEqual(
      DECAL_IDS.map((id) => ({ type: "radio", name: "car-decal", value: id })),
    );
    expect(marked(decals)).toEqual(["hearts"]);
    const pictures = all(decals, "span").filter(({ attributes }) => attributes.has("style"));
    expect(pictures).toHaveLength(4);
    expect(new Set(pictures.map(({ attributes }) => attributes.get("style"))).size).toBe(4);
    // Nothing comes from the net.
    for (const { attributes } of pictures)
      expect(attributes.get("style")).toMatch(
        /^background: (#1746c8$|url\("data:image\/svg\+xml,)/,
      );
  });

  it("report a decal at once and show one that was chosen elsewhere", () => {
    const { paint, decals, colours, onDecal, onChoose } = render();
    all(decals, "input")[1]?.listeners.get("change")?.();
    expect(onDecal).toHaveBeenCalledExactlyOnceWith("stripes");
    expect(onChoose).not.toHaveBeenCalled();
    paint.showDecal("number", false);
    expect(marked(decals)).toEqual(["number"]);
    expect(marked(colours)).toEqual(["red"]);
    expect(onDecal).toHaveBeenCalledOnce();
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
