// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-048, REQ-054, REQ-063, REQ-073, REQ-080: which menu opens when, one at a time, the maps, and what
// happens when the code of the menus or the maps fails.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createParts } from "../../../src/guard/parts";
import type { MapsFrame } from "../../../src/ui/maps";
import { createDialogs } from "../../../src/ui/dialogs";
import { createMaps } from "../../../src/ui/maps";
import { createMenus, type MenusOptions } from "../../../src/ui/menus";
import { createMinimap } from "../../../src/ui/minimap";
import { TestElement } from "./testDom";
import { wordsOf } from "../text/lines";

const NAMES = ["help", "about", "options", "changelog", "paint", "vehicles", "sources"] as const;
type Name = (typeof NAMES)[number];

/** A dialog that only knows whether it is open. */
class FakeDialog extends TestElement {
  open = false;
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
}

vi.mock("../../../src/ui/dialogs", () => ({ createDialogs: vi.fn() }));
vi.mock("../../../src/ui/minimap", () => ({ createMinimap: vi.fn() }));
vi.mock("../../../src/ui/maps", () => ({ createMaps: vi.fn() }));

/** A page whose elements are found by their id. */
class PageElement extends TestElement {
  next: PageElement[] = [];
  id = "";
  focused = 0;
  override readonly ownerDocument = { createElement: (tag: string) => new PageElement(tag) };
  after(...elements: PageElement[]) {
    this.next.push(...elements);
  }
  focus() {
    this.focused++;
  }
}

function setup({ withMaps = true, refuses = false, workshop = true } = {}) {
  const [help, sources, button, header, anchor] = ["div", "div", "button", "header", "p"].map(
    (tag) => new PageElement(tag),
  ) as [PageElement, PageElement, PageElement, PageElement, PageElement];
  button.hidden = true;
  const dialogs = Object.fromEntries(
    NAMES.map((name) => [name, new FakeDialog("dialog")]),
  ) as Record<Name, FakeDialog>;
  /** What was open at each call: nothing, as the menus read the state of the game before. */
  const refresh = vi.fn(() => NAMES.filter((name) => dialogs[name].open));
  vi.mocked(createDialogs).mockReturnValue({ ...dialogs, refresh } as never);
  const map = new FakeDialog("dialog");
  const minimap = { state: { shown: true }, toggle: vi.fn(), update: vi.fn() };
  const maps = { dialog: map, state: { text: "way" }, frame: vi.fn() };
  vi.mocked(createMinimap).mockReturnValue(minimap as never);
  vi.mocked(createMaps).mockReturnValue(maps as never);

  const removed: string[] = [];
  const page = {
    document: {
      createElement: (tag: string) => new PageElement(tag),
      querySelector: (id: string) =>
        id === "#minimap" ? null : { remove: () => removed.push(id) },
    },
  } as unknown as Window;
  const parts = createParts(vi.fn());
  const [letGo, hint, missing] = [vi.fn(), vi.fn(), vi.fn()];
  const state = { refuses, workshop };
  const element = (one: PageElement) => one as unknown as HTMLElement;
  const menus = createMenus({
    ...{ page, letGo, hint, missing, part: (name, how) => parts.part(name, how) },
    containers: { help: element(help), sources: element(sources) },
    ...{ sourcesButton: element(button), header: element(header), anchor: element(anchor) },
    dialogs: () => ({ version: "1.2.3" }) as ReturnType<MenusOptions["dialogs"]>,
    mayChangeVehicle: () => !state.refuses,
    atWorkshop: () => state.workshop,
    maps: withMaps ? ({ bounds: "bounds", shown: true } as never) : undefined,
  });
  const key = (code: string, more: object = {}) => {
    const preventDefault = vi.fn();
    const plain = { repeat: false, ctrlKey: false, metaKey: false, altKey: false };
    const handled = menus.key({ code, ...plain, ...more, preventDefault });
    return { handled, prevented: preventDefault.mock.calls.length > 0 };
  };
  const open = () => [
    ...NAMES.filter((name) => dialogs[name].open),
    ...(map.open ? (["map"] as const) : []),
  ];
  return {
    ...{ menus, dialogs, refresh, map, maps, minimap, page, parts, removed, state, key, open },
    ...{ help, sources, button, header, anchor, letGo, hint, missing },
  };
}

beforeEach(() => vi.clearAllMocks());

const GAME = { handled: false, prevented: false };
const TAKEN = { handled: true, prevented: true };
const LEFT = { handled: true, prevented: false };

describe("the menus", () => {
  it("load after the start, with the choices of that moment, and open what was asked for", async () => {
    const { menus, open, letGo, help, sources, refresh } = setup();
    expect(createDialogs).not.toHaveBeenCalled();
    menus.openHelp();
    expect(open()).toEqual([]);
    expect(menus.open).toBe(false);
    await menus.ahead();
    expect(createDialogs).toHaveBeenCalledOnce();
    expect(vi.mocked(createDialogs).mock.lastCall?.[0]).toMatchObject({
      version: "1.2.3",
      containers: { help, sources },
    });
    expect(open()).toEqual(["help"]);
    expect(refresh.mock.results.map(({ value }) => value as unknown)).toEqual([[]]);
    expect(menus.open).toBe(true);
    expect(letGo).toHaveBeenCalledOnce();
  });

  it("open one at a time: the help closes for the others, and nothing opens over them", async () => {
    const { menus, dialogs, open, state } = setup();
    await menus.ahead();
    const ways = [
      ["about", menus.openAbout],
      ["options", menus.openOptions],
      ["changelog", menus.openChangelog],
      ["vehicles", menus.openVehicles],
      ["paint", menus.openPaint],
      ["sources", menus.openSources],
    ] as const;
    for (const [name, openIt] of ways) {
      menus.openHelp();
      expect(open()).toEqual(["help"]);
      openIt();
      expect(open()).toEqual([name]);
      menus.openHelp();
      expect(open()).toEqual([name]);
      dialogs[name].close();
    }
    state.refuses = true;
    menus.openVehicles();
    expect(open()).toEqual([]);
    state.workshop = false;
    menus.openPaint();
    expect(open()).toEqual([]);
  });

  it("ask again when they have loaded whether the player may", async () => {
    const { menus, state, open } = setup();
    menus.openPaint();
    // The car has left the workshop by the time the menu is here.
    state.workshop = false;
    await menus.ahead();
    expect(open()).toEqual([]);
  });

  it("give the help its buttons", async () => {
    const { menus, dialogs, map, open } = setup();
    await menus.ahead();
    const { open: buttons } = vi.mocked(createDialogs).mock.lastCall?.[0] ?? {};
    for (const [button, name] of [
      ["onSources", "sources"],
      ["onAbout", "about"],
      ["onOptions", "options"],
      ["onChangelog", "changelog"],
      ["onVehicles", "vehicles"],
    ] as const) {
      menus.openHelp();
      buttons?.[button]();
      expect(open()).toEqual([name]);
      dialogs[name].close();
    }
    menus.openHelp();
    buttons?.onMap();
    expect(open()).toEqual(["map"]);
    map.close();
  });

  it("open the sources from their button, which has the focus afterwards", async () => {
    const { menus, button, open } = setup();
    expect(button.hidden).toBe(false);
    button.listeners.get("click")?.();
    await menus.ahead();
    expect(open()).toEqual(["sources"]);
    expect(button.focused).toBe(1);
  });

  it("tell a waiting player that they did not load, and nobody else", async () => {
    const { menus, hint, missing } = setup();
    vi.mocked(createDialogs).mockImplementation(() => {
      throw new Error("offline");
    });
    await menus.ahead();
    expect(missing).toHaveBeenCalledExactlyOnceWith("The menus did not load: offline");
    expect(hint).not.toHaveBeenCalled();
    menus.openHelp();
    await vi.waitFor(() => expect(hint).toHaveBeenCalledOnce());
    expect(wordsOf(hint)[0]?.[0]).toMatch(/^The menu did not load\./);
  });
});

describe("the keys of the menus", () => {
  it.each([
    ["KeyH", "help"],
    ["KeyI", "about"],
    ["KeyO", "options"],
    ["KeyL", "changelog"],
    ["KeyG", "vehicles"],
    ["KeyM", "map"],
  ] as const)("%s opens %s and closes it again", async (code, name) => {
    const { menus, key, open } = setup();
    await menus.ahead();
    expect(key(code)).toEqual(TAKEN);
    expect(open()).toEqual([name]);
    expect(key(code)).toEqual(TAKEN);
    expect(open()).toEqual([]);
  });

  it("leave the other keys to the game, or to the dialog that is open", async () => {
    const { menus, key } = setup();
    await menus.ahead();
    expect(key("KeyW")).toEqual(GAME);
    expect(key("KeyH", { ctrlKey: true })).toEqual(GAME);
    menus.openOptions();
    expect(key("KeyW")).toEqual(LEFT);
    expect(key("KeyH")).toEqual(LEFT);
  });

  it("belong to the sources while those are open", async () => {
    const { menus, dialogs, key, open } = setup();
    await menus.ahead();
    menus.openSources();
    expect(key("KeyH")).toEqual(LEFT);
    expect(open()).toEqual(["sources"]);
    dialogs.sources.close();
    expect(key("KeyH")).toEqual(TAKEN);
  });
});

describe("the maps", () => {
  it("load by themselves: the minimap is there at once, and the big map a moment later (REQ-073)", async () => {
    const { header, anchor, help, minimap } = setup();
    expect(createMaps).not.toHaveBeenCalled();
    expect(vi.mocked(createMinimap).mock.lastCall?.[0]).toMatchObject({
      ...{ container: header, anchor, shown: true },
    });
    const [box] = help.next;
    expect(box?.id).toBe("map");
    // Nobody has asked for it.
    await vi.waitFor(() => expect(createMaps).toHaveBeenCalledOnce());
    expect(vi.mocked(createMaps).mock.lastCall?.[0]).toMatchObject({
      ...{ minimap, container: box, bounds: "bounds" },
    });
  });

  it("show their state to the browser tests", async () => {
    const { menus, page, minimap, maps } = setup();
    expect([page.__minimap, page.__map]).toEqual([minimap.state, undefined]);
    await menus.ahead();
    expect([page.__minimap, page.__map]).toEqual([minimap.state, maps.state]);
  });

  it("hear how wide the minimap shows on the page (REQ-054)", () => {
    const seen: { tell: (entries: unknown[]) => void; canvas: unknown }[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly tell: (entries: unknown[]) => void) {}
        observe(canvas: unknown) {
          seen.push({ tell: this.tell, canvas });
        }
      },
    );
    setup();
    const [canvas, tell] = ["canvas", vi.fn()];
    vi.mocked(createMinimap).mock.lastCall?.[0].watchSide?.(canvas as never, tell);
    expect(seen.map((one) => one.canvas)).toEqual([canvas]);
    seen[0]?.tell([{ contentRect: { width: 112 } }]);
    // Without a size the map has none.
    seen[0]?.tell([]);
    expect(tell.mock.calls).toEqual([[112], [0]]);
    vi.unstubAllGlobals();
  });

  it("open from the minimap, in place of the help", async () => {
    const { menus, open, letGo } = setup();
    await menus.ahead();
    menus.openHelp();
    vi.mocked(createMinimap).mock.lastCall?.[0].onOpen?.();
    expect(open()).toEqual(["map"]);
    expect(menus.open).toBe(true);
    expect(letGo).toHaveBeenCalledTimes(2);
  });

  it("get the frame, and the key of the minimap", async () => {
    const { menus, maps, minimap } = setup();
    const [player, car, police, errand] = [{ x: 1 }, { x: 2 }, [{ x: 3 }], { goal: { x: 4 } }];
    const frame = {
      player,
      car,
      police,
      errand,
      up: 1,
      race: { starts: [] },
    } as never as MapsFrame;
    // Until the way finder has loaded, the minimap shows the same without a way of its own.
    menus.drawMaps(frame);
    expect(minimap.update).toHaveBeenCalledExactlyOnceWith(player, car, police, errand, 1, []);
    menus.drawMaps({ ...frame, race: undefined });
    expect(minimap.update).toHaveBeenLastCalledWith(player, car, police, errand, 1, undefined);
    await menus.ahead();
    menus.drawMaps(frame);
    expect(minimap.update).toHaveBeenCalledTimes(2);
    expect(maps.frame).toHaveBeenCalledExactlyOnceWith(frame);
    menus.toggleMinimap();
    expect(minimap.toggle).toHaveBeenCalledOnce();
  });

  it("open as soon as they are there when M comes first (REQ-073)", async () => {
    const { menus, key, open, letGo } = setup();
    expect(key("KeyM")).toEqual(TAKEN);
    expect(open()).toEqual([]);
    expect(letGo).not.toHaveBeenCalled();
    await menus.ahead();
    expect(open()).toEqual(["map"]);
    expect(letGo).toHaveBeenCalledOnce();
  });

  it.each([
    ["KeyM", "KeyO", "options"],
    ["KeyO", "KeyM", "map"],
  ])("of %s and then %s while both load, only the last one opens", async (one, other, name) => {
    const { menus, key, open } = setup();
    key(one);
    key(other);
    await menus.ahead();
    expect(open()).toEqual([name]);
  });

  it("do not load: the minimap goes on, a waiting player hears of it, and M tries again", async () => {
    const { menus, key, open, hint, missing, minimap } = setup();
    vi.mocked(createMaps).mockImplementationOnce(() => {
      throw new Error("offline");
    });
    await menus.ahead();
    expect(missing).toHaveBeenCalledExactlyOnceWith("The big map did not load: offline");
    expect(hint).not.toHaveBeenCalled();
    menus.drawMaps({} as MapsFrame);
    expect(minimap.update).toHaveBeenCalledOnce();
    vi.mocked(createMaps).mockImplementationOnce(() => {
      throw new Error("offline");
    });
    key("KeyM");
    await vi.waitFor(() => expect(hint).toHaveBeenCalledOnce());
    expect(wordsOf(hint)[0]?.[0]).toMatch(/^The menu did not load\./);
    expect(open()).toEqual([]);
    key("KeyM");
    await vi.waitFor(() => expect(open()).toEqual(["map"]));
  });

  it("do not come back when they load after an error", async () => {
    const { menus, map, minimap, key, open, page, maps } = setup();
    key("KeyM");
    minimap.toggle.mockImplementation(() => {
      throw new Error("no canvas");
    });
    menus.toggleMinimap();
    await menus.ahead();
    await vi.waitFor(() => expect(createMaps).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect([map.open, open(), page.__map]).toEqual([false, [], undefined]);
    menus.drawMaps({} as MapsFrame);
    expect(maps.frame).not.toHaveBeenCalled();
  });

  it("leave the page after an error, and the menus go on", async () => {
    const { menus, map, minimap, removed, page, parts, key, open } = setup();
    await menus.ahead();
    menus.openMap();
    minimap.toggle.mockImplementation(() => {
      throw new Error("no canvas");
    });
    menus.toggleMinimap();
    expect(parts.caught).toEqual([{ part: "maps", message: "no canvas", count: 1 }]);
    expect(map.open).toBe(false);
    expect(removed).toEqual(["#map", "#minimap-button"]);
    expect([page.__minimap, page.__map]).toEqual([undefined, undefined]);
    expect(menus.mapPart.on).toBe(false);
    menus.drawMaps({} as MapsFrame);
    expect(key("KeyM")).toEqual(TAKEN);
    expect(open()).toEqual([]);
    menus.openHelp();
    expect(open()).toEqual(["help"]);
  });

  it("are not there without streets and in the scenes of the tests", () => {
    const { menus, page, help, open } = setup({ withMaps: false });
    expect(createMinimap).not.toHaveBeenCalled();
    expect(createMaps).not.toHaveBeenCalled();
    expect([page.__minimap, page.__map]).toEqual([undefined, undefined]);
    // The page keeps the place of the map.
    expect(help.next).toHaveLength(1);
    menus.openMap();
    menus.toggleMinimap();
    menus.drawMaps({} as MapsFrame);
    expect(open()).toEqual([]);
  });
});
