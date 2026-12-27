// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-058: the menu with the three vehicles and the colours, and its key.
import { describe, expect, it, vi } from "vitest";
import { VEHICLES } from "../../../src/car/spec";
import type { VehicleProblem } from "../../../src/game/vehicleChoice";
import { CAR_COLOURS } from "../../../src/missions/paint";
import { isVehiclesToggle } from "../../../src/ui/overlayKeys";
import { renderVehicles } from "../../../src/ui/vehicleOverlay";
import { TestElement, all, textOf } from "./testDom";

function render(answer?: VehicleProblem) {
  const container = new TestElement("div");
  const onVehicle = vi.fn(() => answer);
  const onChoose = vi.fn();
  const onDecal = vi.fn();
  const dialog = renderVehicles(container as unknown as HTMLElement, {
    vehicles: VEHICLES,
    chosen: "hatchback",
    onVehicle,
    colour: { colours: CAR_COLOURS, chosen: "red", onChoose },
    decal: { chosen: "none", onChoose: onDecal },
  });
  const [element] = container.children as [TestElement];
  const [form, list, colours, decals] = element.children;
  const problem = all(element, "p").find(({ attributes }) => attributes.get("role") === "status");
  if (!form || !list || !problem || !colours || !decals) throw new Error("a part is missing");
  const marked = (group: TestElement) =>
    all(group, "input")
      .filter(({ checked }) => checked)
      .map(({ attributes }) => attributes.get("value"));
  const choose = (index: number) => {
    // The browser marks the radio button before it sends the event.
    const inputs = all(list, "input");
    for (const input of inputs) input.checked = input === inputs[index];
    inputs[index]?.listeners.get("change")?.();
  };
  return {
    ...{ dialog, element, form, list, problem, colours, decals },
    ...{ onVehicle, onChoose, onDecal },
    marked,
    choose,
  };
}

describe("the vehicle menu (REQ-058)", () => {
  it("is one modal dialog with a heading and a close button, and no input in the form", () => {
    const { element, form } = render();
    expect(Object.fromEntries(element.attributes)).toEqual({
      "aria-label": "Vehicles",
      "aria-modal": "true",
      class: "help paint vehicles",
    });
    expect([form.tag, form.attributes.get("method")]).toEqual(["form", "dialog"]);
    expect(form.children.map(textOf)).toEqual(["Vehicles", "Close", ""]);
    expect(all(form, "input")).toEqual([]);
  });

  it("shows the name, the top speed and one line on the driving of each vehicle", () => {
    const { list, marked } = render();
    expect(all(list, "label").map((label) => label.children.map(textOf))).toEqual([
      ["", "Red car", "200 km/h"],
      ["", "Buggy", "110 km/h"],
      ["", "Tank", "60 km/h"],
    ]);
    const notes = all(list, "p");
    expect(notes.map(textOf)).toEqual([
      "Fast on the street, half the grip on grass.",
      "Slower on the street, but quick on grass, up steep slopes and over kerbs.",
      "Slow and heavy; turns on the spot and rolls over everything but houses.",
    ]);
    // A screen reader reads the line with its button.
    expect(all(list, "input").map(({ attributes }) => attributes.get("aria-describedby"))).toEqual(
      notes.map(({ attributes }) => attributes.get("id")),
    );
    expect(marked(list)).toEqual(["hatchback"]);
  });

  it("offers at least eight colours in a group of their own", () => {
    const { colours, marked, onChoose } = render();
    const inputs = all(colours, "input");
    expect(inputs.length).toBeGreaterThanOrEqual(8);
    expect(new Set(inputs.map(({ attributes }) => attributes.get("name")))).toEqual(
      new Set(["vehicle-colour"]),
    );
    expect(marked(colours)).toEqual(["red"]);
    inputs[5]?.listeners.get("change")?.();
    expect(onChoose).toHaveBeenCalledExactlyOnceWith("blue");
  });

  it("changes the vehicle at once", () => {
    const { list, problem, onVehicle, marked, choose } = render();
    choose(2);
    expect(onVehicle).toHaveBeenCalledExactlyOnceWith("tank");
    expect(marked(list)).toEqual(["tank"]);
    expect(problem.textContent).toBe("");
  });

  it.each([
    ["moving", 1, "Stop first, then choose again."],
    ["wreck", 1, "Wait until the wreck has burnt out, then choose again."],
    ["police", 1, "Not now: the police hold you. Choose again when they have gone."],
    ["crowded", 0, "No room here for the red car. Go to a free place and choose again."],
    ["crowded", 2, "No room here for the tank. Go to a free place and choose again."],
  ] as const)(
    "says why the vehicle cannot change and keeps the old one marked: %s, %i",
    (answer, index, text) => {
      const { list, problem, marked, choose } = render(answer);
      choose(index);
      expect(problem.attributes.get("role")).toBe("status");
      expect(problem.textContent).toBe(text);
      expect(marked(list)).toEqual(["hatchback"]);
    },
  );

  it("says it in the bar that stays at the top, and forgets it when the menu closes", () => {
    const { element, form, problem, choose } = render("moving");
    choose(1);
    expect(form.children.at(-1)).toBe(problem);
    element.listeners.get("close")?.();
    expect(problem.textContent).toBe("");
  });

  it("marks a colour that was chosen in the paint shop (REQ-050)", () => {
    const { dialog, colours, marked } = render();
    dialog.showColour("green");
    expect(marked(colours)).toEqual(["green"]);
  });

  it("offers the decals of the vehicle beside its colour (REQ-083)", () => {
    const { dialog, decals, colours, marked, onDecal } = render();
    const inputs = all(decals, "input");
    expect(new Set(inputs.map(({ attributes }) => attributes.get("name")))).toEqual(
      new Set(["vehicle-decal"]),
    );
    expect(marked(decals)).toEqual(["none"]);
    inputs[2]?.listeners.get("change")?.();
    expect(onDecal).toHaveBeenCalledExactlyOnceWith("hearts");
    dialog.showDecal("stripes", false);
    expect([marked(decals), marked(colours)]).toEqual([["stripes"], ["red"]]);
  });
});

describe("the vehicle key (A-58)", () => {
  const press = { code: "KeyG", repeat: false, ctrlKey: false, metaKey: false, altKey: false };

  it("is G on a plain press", () => {
    expect(isVehiclesToggle(press)).toBe(true);
    expect(isVehiclesToggle({ ...press, code: "KeyH" })).toBe(false);
    for (const flag of ["repeat", "ctrlKey", "metaKey", "altKey"])
      expect(isVehiclesToggle({ ...press, [flag]: true }), flag).toBe(false);
  });
});
