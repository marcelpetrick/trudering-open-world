// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the dialogs that load after the start, mounted together.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { VEHICLES } from "../../../src/car/spec";
import { DEFAULT_DISPLAY, DEFAULT_OPTIONS } from "../../../src/game/options";
import type { VehicleAnswer } from "../../../src/game/vehicleChoice";
import { CAR_COLOURS } from "../../../src/missions/paint";
import { createDialogs } from "../../../src/ui/dialogs";
import { RELEASES } from "../../../src/ui/releases";
import { TestElement, all, button, textOf } from "./testDom";

/** An element of a page that knows its neighbours. */
class PageElement extends TestElement {
  static order: PageElement[] = [];
  override readonly ownerDocument = { createElement: (tag: string) => new PageElement(tag) };
  after(next: PageElement) {
    PageElement.order.splice(PageElement.order.indexOf(this) + 1, 0, next);
  }
}

const [newest] = RELEASES as [(typeof RELEASES)[number]];
beforeEach(() => {
  vi.stubGlobal("__LIBRARIES__", [{ name: "three", version: "0.187.0", licence: "MIT" }]);
  vi.stubGlobal("__TOOLS__", [{ name: "vite", version: "8.4.6", licence: "MIT" }]);
  vi.stubGlobal("__RELEASE_TIME__", null);
});
afterEach(() => vi.unstubAllGlobals());

function mount() {
  const [help, map, sources] = ["help", "map", "sources"].map((id) => {
    const element = new PageElement("div");
    element.setAttribute("id", id);
    return element;
  }) as [PageElement, PageElement, PageElement];
  PageElement.order = [help, map];
  const page = (element: PageElement) => element as unknown as HTMLElement;
  const open = {
    ...{ onSources: vi.fn(), onAbout: vi.fn(), onOptions: vi.fn() },
    ...{ onChangelog: vi.fn(), onVehicles: vi.fn(), onMap: vi.fn() },
  };
  let painted = "";
  const onColour = vi.fn((id: string) => void (painted = id));
  const own: Record<string, string> = {
    ...{ tank: "hearts", buggy: "none", hatchback: "stripes" },
    "buggy blue": "stripes",
  };
  let vehicle = "tank";
  const onVehicle = vi.fn((id: string): VehicleAnswer => {
    if (id === "hatchback") return "crowded" as const;
    vehicle = id;
    // The bus comes late.
    return id === "bus" ? Promise.resolve(undefined) : undefined;
  });
  const onDecal = vi.fn((id: string) => {
    own[painted === "blue" && vehicle === "buggy" ? "buggy blue" : vehicle] = id;
  });
  const dialogs = createDialogs({
    containers: { help: page(help), sources: page(sources) },
    version: newest.version,
    open,
    options: {
      options: DEFAULT_OPTIONS,
      onChange: vi.fn(),
      display: { current: DEFAULT_DISPLAY, onChange: vi.fn(), watchNote: vi.fn() },
    },
    vehicles: VEHICLES,
    chosen: () => (vehicle === "taken" ? "" : vehicle),
    colour: () => (vehicle === "taken" ? "" : painted || (vehicle === "bus" ? "yellow" : "green")),
    colours: CAR_COLOURS,
    ...{ onVehicle, onColour, onDecal },
    // The rule of the game (decalChoice.ts): blue has a decal of its own on one vehicle.
    decal: () => own[`${vehicle} ${painted}`] ?? own[vehicle] ?? "",
    finish: () => vehicle === "buggy" && own["buggy blue"] === "stripes",
    attribution: [{ what: "Bäume 🌳", text: "Stadt", licence: "CC0", url: "https://example.org" }],
  });
  const at = (name: keyof typeof dialogs) => dialogs[name] as unknown as TestElement;
  const inputs = (name: keyof typeof dialogs, group: string) =>
    all(at(name), "input").filter(({ attributes }) => attributes.get("name") === group);
  const marked = (name: keyof typeof dialogs, group: string) =>
    inputs(name, group)
      .filter(({ checked }) => checked)
      .map(({ attributes }) => attributes.get("value"));
  const choose = (name: keyof typeof dialogs, group: string, value: string) =>
    inputs(name, group)
      .find(({ attributes }) => attributes.get("value") === value)
      ?.listeners.get("change")?.();
  const have = (id: string) => void (vehicle = id);
  return { dialogs, at, sources, open, onColour, onVehicle, onDecal, inputs, marked, choose, have };
}

it("puts the dialogs behind the help and before the big map, each in its container", () => {
  const { dialogs, sources } = mount();
  expect(PageElement.order.map(({ attributes }) => attributes.get("id"))).toEqual([
    "help",
    "about",
    "options",
    "changelog",
    "paint",
    "vehicles",
    "map",
  ]);
  expect(PageElement.order.slice(0, 6).map(({ children }) => children)).toEqual([
    [dialogs.help],
    [dialogs.about],
    [dialogs.options],
    [dialogs.changelog],
    [dialogs.paint],
    [dialogs.vehicles],
  ]);
  expect(sources.children).toEqual([dialogs.sources]);
});

it("shows the version, the libraries, the releases and the credits", () => {
  const { at, open } = mount();
  expect(textOf(at("about"))).toContain(`v${newest.version}`);
  expect(textOf(at("about"))).toContain("three 0.187.0 — MIT");
  expect(textOf(at("about"))).toContain("vite 8.4.6 — MIT");
  expect(all(at("changelog"), "h3")).toHaveLength(RELEASES.length);
  expect(textOf(at("sources"))).toContain("Bäume 🌳");
  button(at("help"), "Vehicles").listeners.get("click")?.();
  expect(open.onVehicles).toHaveBeenCalledOnce();
});

it("marks the vehicle and the colour of the player, and a new colour in both dialogs", () => {
  const { inputs, marked, onColour, onVehicle } = mount();
  expect(marked("vehicles", "vehicle")).toEqual(["tank"]);
  expect([marked("paint", "car-colour"), marked("vehicles", "vehicle-colour")]).toEqual([
    ["green"],
    ["green"],
  ]);
  inputs("paint", "car-colour")
    .find(({ attributes }) => attributes.get("value") === "blue")
    ?.listeners.get("change")?.();
  expect(onColour).toHaveBeenCalledExactlyOnceWith("blue");
  expect([marked("paint", "car-colour"), marked("vehicles", "vehicle-colour")]).toEqual([
    ["blue"],
    ["blue"],
  ]);
  inputs("vehicles", "vehicle")[0]?.listeners.get("change")?.();
  expect(onVehicle).toHaveBeenCalledExactlyOnceWith("hatchback");
  // It cannot change here, so the choice goes back.
  expect(marked("vehicles", "vehicle")).toEqual(["tank"]);
});

it("marks the decal of the vehicle that the player has, in both dialogs (REQ-083)", () => {
  const { marked, choose, onDecal, onColour } = mount();
  const both = () => [marked("paint", "car-decal"), marked("vehicles", "vehicle-decal")];
  expect(both()).toEqual([["hearts"], ["hearts"]]);
  choose("vehicles", "vehicle-decal", "number");
  expect(onDecal).toHaveBeenCalledExactlyOnceWith("number");
  expect(both()).toEqual([["number"], ["number"]]);
  // A new vehicle brings its own decal; one that cannot come leaves it.
  choose("vehicles", "vehicle", "buggy");
  expect(both()).toEqual([["none"], ["none"]]);
  choose("paint", "car-decal", "stripes");
  expect(both()).toEqual([["stripes"], ["stripes"]]);
  choose("vehicles", "vehicle", "hatchback");
  expect(both()).toEqual([["stripes"], ["stripes"]]);
  choose("vehicles", "vehicle", "tank");
  expect(both()).toEqual([["number"], ["number"]]);
  expect(onColour).not.toHaveBeenCalled();
});

it("marks the stripes at once when blue brings them, and shows them on the blue swatch (CR-11)", () => {
  const { marked, choose, at } = mount();
  const both = () => [marked("paint", "car-decal"), marked("vehicles", "vehicle-decal")];
  /** The background of the small picture before a colour, in both dialogs. */
  const swatch = (name: string) =>
    (["paint", "vehicles"] as const).map((dialog) => {
      const label = all(at(dialog), "label").find((one) => textOf(one) === name);
      return label && all(label, "span")[0]?.attributes.get("style");
    });
  const [plain, striped] = ["background: #1746c8", /^background: url\("data:image\/svg\+xml,/];
  expect(swatch("Blue")).toEqual([plain, plain]);
  choose("vehicles", "vehicle", "buggy");
  expect(both()).toEqual([["none"], ["none"]]);
  // The swatch shows what blue would bring, before it is chosen.
  expect(swatch("Blue")).toEqual([expect.stringMatching(striped), expect.stringMatching(striped)]);
  expect(swatch("Green")).toEqual(["background: #2f7d46", "background: #2f7d46"]);
  choose("paint", "car-colour", "blue");
  expect(both()).toEqual([["stripes"], ["stripes"]]);
  choose("vehicles", "vehicle-decal", "none");
  expect(both()).toEqual([["none"], ["none"]]);
  expect(swatch("Blue")).toEqual([plain, plain]);
  choose("vehicles", "vehicle-colour", "green");
  expect(both()).toEqual([["none"], ["none"]]);
});

it("marks the first colour of a new vehicle, also of a late one, and then the chosen one", async () => {
  const { marked, choose, onVehicle } = mount();
  const both = () => [marked("paint", "car-colour"), marked("vehicles", "vehicle-colour")];
  expect(both()).toEqual([["green"], ["green"]]);
  choose("vehicles", "vehicle", "bus");
  await onVehicle.mock.results[0]?.value;
  await Promise.resolve();
  expect(both()).toEqual([["yellow"], ["yellow"]]);
  choose("paint", "car-colour", "blue");
  choose("vehicles", "vehicle", "buggy");
  expect(both()).toEqual([["blue"], ["blue"]]);
});

it("marks nothing in a car of the street, so that a click brings the own car back (REQ-098)", () => {
  const { dialogs, marked, choose, have, onVehicle } = mount();
  const all = () => [
    marked("vehicles", "vehicle"),
    marked("vehicles", "vehicle-colour"),
    marked("vehicles", "vehicle-decal"),
    marked("paint", "car-colour"),
  ];
  expect(all()).toEqual([["tank"], ["green"], ["hearts"], ["green"]]);
  have("taken");
  dialogs.refresh();
  expect(all()).toEqual([[], [], [], []]);
  choose("vehicles", "vehicle", "tank");
  expect(onVehicle).toHaveBeenCalledExactlyOnceWith("tank");
  expect(all()).toEqual([["tank"], ["green"], ["hearts"], ["green"]]);
});
