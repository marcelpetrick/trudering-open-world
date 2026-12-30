// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-015, REQ-064, REQ-079, REQ-104: the parts of the page that belong to one player.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Garage } from "../../../src/car/change";
import { colourOf, FIRST_COLOUR } from "../../../src/missions/paint";
import { modeWords } from "../../../src/game/mode";
import { createParts } from "../../../src/guard/parts";
import type { PoliceCase } from "../../../src/police/scene";
import { say, setLanguage } from "../../../src/text/language";
import type { TouchOptions, TouchSink } from "../../../src/touch/dom";
import type { KeyHintOptions } from "../../../src/ui/keyHint";
import { KEY_LINES } from "../../../src/ui/controls";
import type { MenusOptions } from "../../../src/ui/menus";
import { openControls, openDisplay, openMenus } from "../../../src/ui/page";
import { readGauge } from "../../../src/ui/speedoGauge";
import { lawOf } from "../game/players";
import { DRIVING, flatPerson, moment } from "../players/people";
import { TestElement } from "./testDom";

/** What the mocked parts of the page got, and what they do. */
const got = vi.hoisted((): Record<"touch" | "hint" | "menus" | "dial", unknown> => ({
  touch: undefined,
  hint: undefined,
  menus: undefined,
  dial: undefined,
}));
const controls = { update: vi.fn(), setMuted: vi.fn(), release: vi.fn() };
const hint = { mode: vi.fn(), start: vi.fn() };
const menus = {
  ...{ openHelp: vi.fn(), openOptions: vi.fn(), openVehicles: vi.fn(), openPaint: vi.fn() },
  drawMaps: vi.fn(),
  mapPart: { run: (work: () => unknown) => work() },
};
const dial = { state: { speed: 3 }, update: vi.fn(), beside: vi.fn() };
vi.mock("../../../src/touch/dom", () => ({
  mountTouchControls: (...given: unknown[]) => ((got.touch = given), controls),
}));
vi.mock("../../../src/ui/keyHint", () => ({
  createKeyHint: (...given: unknown[]) => ((got.hint = given), hint),
}));
vi.mock("../../../src/ui/menus", () => ({
  createMenus: (given: unknown) => ((got.menus = given), menus),
}));
vi.mock("../../../src/ui/speedometer", () => ({
  createSpeedometer: (...given: unknown[]) => ((got.dial = given), dial),
}));
beforeEach(() => {
  vi.clearAllMocks();
});

const element = (tag = "div") => new TestElement(tag) as TestElement & HTMLElement;

/** The window with a page of these elements, by their selectors. */
function fakePage(found: Record<string, unknown> = {}) {
  const shown = new Set<string>();
  const body = { classList: { contains: (name: string) => shown.has(name), remove: vi.fn() } };
  return {
    shown,
    document: { body, querySelector: (selector: string) => found[selector] ?? null },
    localStorage: "storage",
    performance: { now: () => 77 },
    devicePixelRatio: 2,
    location: { search: "" },
    matchMedia: vi.fn((query: string) => ({ matches: query.includes("reduce") })),
    getComputedStyle: () => ({ getPropertyValue: () => shown.has("corner") && "1" }),
    dispatchEvent: vi.fn(),
  };
}
const asWindow = (page: ReturnType<typeof fakePage>) => page as unknown as Window;

describe("the display of a player", () => {
  function setup({ withDial = true, found = {} } = {}) {
    const { person, play } = flatPerson();
    const guard = createParts(() => undefined);
    const law: Pick<PoliceCase, "arrested"> = { arrested: undefined };
    const police = lawOf(law);
    const [label, healthBar] = [element("p"), { set: vi.fn() }];
    const driving = { repairing: false, driving: true, canBreak: () => true };
    const choice = { speedometer: true };
    const page = fakePage(found);
    const gauges = { count: () => 1, draw: vi.fn(), add: vi.fn() };
    const display = openDisplay(
      person,
      { guard, police: police, gameOptions: { current: choice } },
      {
        ...{ page: asWindow(page), label, healthBar, gauges, driving },
        dial: withDial ? { textScale: () => 1.5 } : undefined,
      },
    );
    const drive = (speed: number) => {
      play.mode = DRIVING;
      play.session = { ...play.session, car: { ...play.car, speed } };
    };
    return {
      person,
      play,
      guard,
      police,
      label,
      healthBar,
      driving,
      choice,
      page,
      gauges,
      display,
      drive,
    };
  }

  it("says the mode, the speed and the repair in its line", () => {
    const { display, label, driving, drive } = setup();
    const line = (view: "walk" | "car") => {
      display.line({ ...moment(1), view });
      // The name is a text of its own, the other parts are elements.
      const parts: readonly (string | { readonly textContent: string | null })[] = label.children;
      return parts.map((part) => (typeof part === "string" ? part : part.textContent));
    };
    const { mode } = say();
    expect(line("walk")).toEqual([modeWords("walk", 0, false, "hatchback").name]);
    drive(10);
    const { name, speed = "" } = modeWords("car", 10, false, "hatchback");
    expect(speed).toContain("36");
    expect(line("car")).toEqual([name, ` · ${speed}`]);
    driving.repairing = true;
    expect(line("car")).toEqual([name, ` · ${speed}`, ` · ${mode.repairing}`]);
    display.lineInside();
    expect(label.children).toEqual([mode.inside]);
  });

  it("shows the health in a vehicle that can break, and beside one under repair", () => {
    const { display, healthBar, driving } = setup();
    const shown = (view: "walk" | "car") => {
      display.line({ ...moment(1), view });
      return healthBar.set.mock.lastCall;
    };
    expect(shown("car")).toEqual([100, true]);
    expect(shown("walk")).toEqual([100, false]);
    driving.repairing = true;
    expect(shown("walk")).toEqual([100, true]);
    driving.repairing = false;
    driving.canBreak = () => false;
    expect(shown("car")).toEqual([100, false]);
    display.lineInside();
    expect(healthBar.set).toHaveBeenLastCalledWith(100, false);
  });

  it("gives the dial the time and the way since its last picture, and then begins again", () => {
    const { display, driving, drive, play } = setup();
    drive(-30);
    display.line({ ...moment(2), view: "car" });
    display.line({ ...moment(1), view: "car" });
    driving.driving = false;
    display.line({ ...moment(3), view: "car" });
    display.dial();
    const [seen] = dial.update.mock.lastCall as [{ seconds: number; driven: number }];
    expect(seen.seconds).toBeCloseTo(0.1, 9);
    expect(seen.driven).toBeCloseTo(1.5, 9);
    expect(seen).toMatchObject({
      on: true,
      gauge: readGauge("car", play.car, play.vehicle.spec, undefined),
    });
    display.dial();
    expect(dial.update.mock.lastCall?.[0]).toMatchObject({ seconds: 0, driven: 0 });
  });

  it("has no needle for a player whom the police arrest, and none when it is switched off", () => {
    const { display, drive, police, choice, person } = setup();
    drive(30);
    Object.assign(police, { arrested: {} });
    choice.speedometer = false;
    display.dial();
    expect(dial.update.mock.lastCall?.[0]).toMatchObject({ on: false, gauge: undefined });
    expect(police.of).toHaveBeenCalledExactlyOnceWith(person);
  });

  it("knows the text size, the storage and the bars beside the dial", () => {
    const { display, page, gauges } = setup();
    const [document, storage, scale, count] = got.dial as [
      unknown,
      () => unknown,
      () => number,
      unknown,
    ];
    expect([document, storage(), scale(), count]).toEqual([
      ...[page.document, "storage", 1.5, gauges.count],
    ]);
    expect(display.speedometer).toBe(dial.state);
    display.beside.run();
    expect(dial.beside).toHaveBeenCalledExactlyOnceWith(gauges.draw);
  });

  it("goes on without the dial after an error of it (REQ-080)", () => {
    const parts = { "#speedometer": { remove: vi.fn() }, "#gauges": { remove: vi.fn() } };
    const { display, guard, page } = setup({ found: parts });
    guard.breakNext("speedometer");
    display.dial();
    for (const part of Object.values(parts)) expect(part.remove).toHaveBeenCalledOnce();
    expect(page.document.body.classList.remove).toHaveBeenCalledWith("speedometer-shown");
    expect(display.speedometer).toBeUndefined();
    display.beside.run();
    expect(dial.beside).not.toHaveBeenCalled();
    const bare = setup();
    bare.guard.breakNext("speedometer");
    bare.display.dial();
    expect(bare.display.speedometer).toBeUndefined();
  });

  it("has no dial in the scenes of the tests", () => {
    const { display } = setup({ withDial: false });
    display.dial();
    display.beside.run();
    expect([dial.update, dial.beside].map(({ mock }) => mock.calls.length)).toEqual([0, 0]);
    expect(display.speedometer).toBeUndefined();
  });
});

describe("the controls of a player", () => {
  function setup({ hints = true, found = {} } = {}) {
    const { person, play } = flatPerson();
    const page = fakePage(found);
    const audio = { muted: false, toggleMute: vi.fn(), unlock: vi.fn() };
    const pointer = { look: vi.fn(), rest: vi.fn(), zoom: vi.fn(), stop: vi.fn() };
    const muteViews = { add: vi.fn((view: (muted: boolean) => void) => view(true)) };
    const state = { indoors: false };
    const [header, footer, keyLine] = [element("header"), element("footer"), vi.fn()];
    const made = openControls(
      person,
      { audio: audio },
      {
        ...{ page: asWindow(page), header, footer, keyLine, hints, pointer, muteViews },
        ...{ indoors: () => state.indoors, menus: () => menus },
      },
    );
    const [body, sink, options] = got.touch as [unknown, TouchSink, TouchOptions];
    return {
      ...{ person, play, page, audio, pointer, state, header, footer, keyLine },
      made,
      body,
      sink,
      options,
    };
  }

  it("a touch stick moves them and ends the picnic, a stick that rests does not", () => {
    const { sink, person, play, body, page } = setup();
    expect(body).toBe(page.document.body);
    play.picnic = { phase: "sitting", tick: 0 } as never;
    sink.move({ x: 0, y: 0 });
    expect(play).toMatchObject({ picnic: { phase: "sitting" } });
    sink.move({ x: 0, y: -1 });
    expect(person.actions.touched.stick).toEqual({ x: 0, y: -1 });
    expect(play).toMatchObject({ picnic: { phase: "packing" } });
    play.picnic = { phase: "sitting", tick: 0 } as never;
    sink.move({ x: 1, y: 0 });
    expect(play).toMatchObject({ picnic: { phase: "packing" } });
  });

  it("the touch layer looks, zooms, presses, sounds and opens the menus", () => {
    const { sink, person, pointer, audio } = setup();
    const { look, rest, zoom } = pointer;
    expect(sink).toMatchObject({ look, rest, zoom });
    sink.button("accelerate", true);
    expect([...person.actions.touched.held]).toEqual(["accelerate"]);
    sink.sound?.(true);
    expect([audio.toggleMute, audio.unlock].map(({ mock }) => mock.calls.length)).toEqual([0, 1]);
    sink.sound?.(false);
    expect([audio.toggleMute, audio.unlock].map(({ mock }) => mock.calls.length)).toEqual([1, 2]);
    sink.help?.();
    sink.options?.();
    sink.vehicles?.();
    for (const open of [menus.openHelp, menus.openOptions, menus.openVehicles])
      expect(open).toHaveBeenCalledOnce();
    expect(controls.setMuted).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("the touch layer keeps clear of the header, the dial, the foot, and an FPS box in the corner", () => {
    const corner = element();
    const needle = element();
    const { options, page, header, footer } = setup({
      found: { "#fps": corner, "#speedometer": needle },
    });
    expect([options.dial?.(), options.foot?.()]).toEqual([needle, footer]);
    expect(options.hud()).toEqual([header]);
    page.shown.add("corner");
    expect(options.hud()).toEqual([header, corner]);
    expect(setup().options.hud()).toHaveLength(1);
  });

  it("shows the keys and the buttons of the seat, also in a new language", () => {
    const { made, play, state, keyLine } = setup();
    made.showControls();
    expect(keyLine).toHaveBeenLastCalledWith(KEY_LINES.walk);
    expect(hint.mode).toHaveBeenLastCalledWith("walk");
    expect(controls.update.mock.lastCall?.[0]).toBe("walk");
    const shown = controls.update.mock.lastCall?.[1] as (group: "walk") => unknown[];
    expect(shown("walk")).toEqual([]);
    play.pogo = {} as never;
    made.showControls();
    expect(hint.mode).toHaveBeenLastCalledWith(undefined);
    expect(controls.update.mock.lastCall?.[0]).toBe("pogo");
    state.indoors = true;
    play.pogo = undefined;
    keyLine.mockClear();
    setLanguage();
    expect(keyLine).toHaveBeenLastCalledWith(KEY_LINES.inside);
    expect(hint.mode).toHaveBeenLastCalledWith(undefined);
    expect(controls.update.mock.lastCall?.[0]).toBe("inside");
    state.indoors = false;
    play.chute = {} as never;
    made.showButtons();
    expect(controls.update.mock.lastCall?.[0]).toBe("chute");
  });

  it("has the first keys of each state, but not in the scenes of the tests", () => {
    const { made, page, footer } = setup();
    const [foot, options] = got.hint as [unknown, KeyHintOptions];
    expect([foot, options.storage(), options.touch()]).toEqual([footer, "storage", false]);
    page.shown.add("touch-active");
    expect(options.touch()).toBe(true);
    made.start();
    expect(hint.start).toHaveBeenCalledOnce();
    const bare = setup({ hints: false });
    vi.clearAllMocks();
    bare.made.showControls();
    bare.made.start();
    expect([hint.mode, hint.start].map(({ mock }) => mock.calls.length)).toEqual([0, 0]);
  });

  it("lets go of every key, of the drag and of the touch controls", () => {
    const { made, person, pointer } = setup();
    person.actions.down("KeyW", false, undefined);
    made.letGo();
    expect(person.actions.pressed.size).toBe(0);
    expect(pointer.stop).toHaveBeenCalledOnce();
    expect(controls.release).toHaveBeenCalledOnce();
  });
});

describe("the menus and the maps of a player", () => {
  function setup({ map = true, time = false } = {}) {
    const { person, play } = flatPerson();
    const page = fakePage();
    const police = Object.assign(lawOf({ tookVehicle: false }), { drawn: ["police car"] });
    const own = play.vehicle;
    const garage = {
      ...{ carPaint: { of: vi.fn((): unknown => ({ id: "blue" })) }, colour: vi.fn() },
      ...{ decal: vi.fn(), finish: vi.fn(() => true) },
    };
    const game = {
      guard: { part: vi.fn(), missing: vi.fn() },
      ...{ police, gameOptions: { current: { mapTurns: true }, set: vi.fn() } },
      displayOptions: { current: { fpsBox: "small" }, set: vi.fn() },
    };
    const textScale = {
      factor: 1.5,
      watch: vi.fn((tell: () => void) => tell()),
      note: () => "note",
    };
    const state = { refuses: false, workshop: false, errands: undefined as unknown };
    const calls = { letGo: vi.fn(), hint: vi.fn(), changeVehicle: vi.fn() };
    const fpsBox = { setSize: vi.fn() };
    const made = openMenus(person, game as never, {
      ...{ page: asWindow(page), version: "1.2.3", attribution: [], fpsBox: fpsBox },
      ...{
        containers: {} as never,
        sourcesButton: element(),
        header: element(),
        anchor: element(),
      },
      ...{ garage: garage as unknown as Garage, textScale: textScale as never, ...calls },
      changeVehicle: calls.changeVehicle as never,
      time: time ? ({ now: "now" } as never) : undefined,
      ...{ refuses: () => state.refuses, atWorkshop: () => state.workshop },
      ...{ errands: () => state.errands as never, errandOnMap: () => "errand" as never },
      map: map ? ({ roads: "roads" } as never) : undefined,
    });
    const options = got.menus as MenusOptions;
    return {
      ...calls,
      ...{ person, play, own, page, police, garage, game, textScale, state, fpsBox, made, options },
    };
  }

  it("the menus know the page and the game", () => {
    const { options, game, state, hint, letGo, page } = setup();
    expect(options).toMatchObject({ page, letGo, hint, ...game.guard });
    expect([options.mayChangeVehicle(), options.atWorkshop()]).toEqual([true, false]);
    Object.assign(state, { refuses: true, workshop: true });
    expect([options.mayChangeVehicle(), options.atWorkshop()]).toEqual([false, true]);
  });

  it("C opens the paint shop, whose button shows only there (REQ-050)", () => {
    const { person, play, state } = setup();
    play.mode = DRIVING;
    const shown = () => person.actions.shown("car").some(({ button }) => button === "paint");
    expect(shown()).toBe(false);
    state.errands = {};
    expect(shown()).toBe(false);
    state.errands = { workshop: {} };
    expect(shown()).toBe(true);
    person.actions.down("KeyC", false, undefined);
    expect(menus.openPaint).toHaveBeenCalledOnce();
  });

  it("the options change the game at once, and the page gets its new size", () => {
    const { options, game, fpsBox, page, textScale } = setup();
    const model = options.dialogs();
    expect([model.version, model.attribution]).toEqual(["1.2.3", []]);
    expect(model.options.options).toBe(game.gameOptions.current);
    model.options.onChange("mapTurns", false);
    expect(game.gameOptions.set).toHaveBeenCalledExactlyOnceWith("mapTurns", false);
    const { display } = model.options;
    expect(display.current).toBe(game.displayOptions.current);
    display.onChange("fpsBox", "small");
    expect(game.displayOptions.set).toHaveBeenCalledExactlyOnceWith("fpsBox", "small");
    expect(fpsBox.setSize).toHaveBeenCalledExactlyOnceWith("small");
    expect((page.dispatchEvent.mock.lastCall as unknown as [Event])[0].type).toBe("resize");
    const note = vi.fn();
    display.watchNote(note);
    expect(note).toHaveBeenCalledExactlyOnceWith("note");
    expect(textScale.watch).toHaveBeenCalledOnce();
    expect(model.options).not.toHaveProperty("time");
    expect(setup({ time: true }).options.dialogs().options).toHaveProperty("time", { now: "now" });
  });

  it("the vehicle menu shows and changes the vehicle of this player", () => {
    const { options, garage, own, play, changeVehicle } = setup();
    const model = options.dialogs();
    const paint = vi.fn();
    Object.assign(own, { paint });
    Object.assign(own.wear.decals, { shown: "hearts" });
    expect(model.onVehicle).toBe(changeVehicle);
    expect([model.chosen(), model.colour(), model.decal(), model.finish()]).toEqual([
      ...["hatchback", "blue", "hearts", true],
    ]);
    garage.carPaint.of.mockReturnValue(undefined);
    expect(model.colour()).toBe("");
    model.onColour("green");
    expect(garage.colour).toHaveBeenCalledExactlyOnceWith(own, "green");
    model.onDecal("stripes");
    expect(garage.decal).toHaveBeenCalledExactlyOnceWith(own, "stripes");
    // A borrowed bicycle gets the paint itself (REQ-101), and no decal.
    play.parked = play.session;
    const [colour] = model.colours;
    model.onColour(colour?.id ?? "");
    expect(paint).toHaveBeenLastCalledWith(colourOf(colour?.id ?? "")?.hex);
    model.onColour("no colour");
    expect(paint).toHaveBeenLastCalledWith(FIRST_COLOUR.hex);
    model.onDecal("stripes");
    expect(garage.colour).toHaveBeenCalledOnce();
    expect(garage.decal).toHaveBeenCalledOnce();
    expect(model.chosen()).toBe("");
    // A car of the street has a paint of its own (REQ-098).
    play.parked = undefined;
    play.vehicle = { ...own, spec: { ...own.spec, taken: "car" } } as never;
    expect([model.chosen(), model.colour()]).toEqual(["", ""]);
  });

  it("the maps know the city, the window and the text size; without streets there is none", () => {
    const { options, page } = setup();
    const maps = options.maps as NonNullable<MenusOptions["maps"]>;
    expect(maps).toMatchObject({ roads: "roads", shown: false });
    expect([maps.pixelRatio(), maps.textScale(), maps.now(), maps.calm?.()]).toEqual([
      ...[2, 1.5, 77, true],
    ]);
    expect(maps.garages).toHaveLength(1);
    expect(page.matchMedia).toHaveBeenCalledWith("(any-pointer: fine)");
    expect(setup({ map: false }).options.maps).toBeUndefined();
  });

  it("the maps show this player, their vehicle and their way", () => {
    const { made, person, play, police, state, game } = setup();
    const shown = () => {
      made.showMaps();
      return menus.drawMaps.mock.lastCall?.[0] as Record<string, unknown>;
    };
    state.errands = "mission";
    play.orbit = { ...play.orbit, yaw: 1 };
    expect(shown()).toEqual({
      ...{ player: person.walkerFrame, police: police.drawn, car: play.car, race: undefined },
      ...{ mission: "mission", errand: "errand", travel: "foot", up: 1 },
    });
    play.mode = DRIVING;
    play.session = { ...play.session, car: { ...play.car, heading: 2 } };
    play.race = { map: "race" } as never;
    expect(shown()).toMatchObject({ travel: "car", up: 2, race: "race", player: play.car });
    play.flight = { plane: {}, pose: { heading: 3 } } as never;
    expect(shown()).toMatchObject({ up: 3 });
    game.gameOptions.current.mapTurns = false;
    police.tookVehicle = true;
    expect(shown()).toMatchObject({ up: undefined, car: undefined });
    expect(police.of).toHaveBeenCalledExactlyOnceWith(person);
  });
});
