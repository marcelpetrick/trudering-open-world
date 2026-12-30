// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The menus and the maps of the game: which key or button opens which dialog, one at a time, and the
 * minimap with the big map. Help (REQ-048): H or the touch ? button opens it, H or Esc closes it.
 * About (REQ-053): I or the About button in the help opens it, I or Esc closes it. Options (REQ-052):
 * the same with O, the Options button in the help and Game options in the touch settings. What's new
 * (REQ-055): the same with L and its button in the help. Sources (REQ-009): the HUD button opens every
 * dataset and code credit. The help closes first for the others. The game goes on behind them; the
 * keys and touch controls held are let go.
 *
 * The dialogs load after the start (REQ-073), so this file may import only the types of dialogs.ts. So
 * may it of maps.ts: the big map and the way finder are no part of the start code either. They load when
 * the menus are made, beside the last steps of the loading, and the minimap goes on without them.
 */
import { createLater } from "../guard/later";
import { messageOf, type Part, type PartOptions } from "../guard/parts";
import { say } from "../text/language";
import type { Dialogs, DialogsModel } from "./dialogs";
import type { MapsFrame, MapsOptions } from "./maps";
import { createMinimap, type Minimap, type MinimapOptions } from "./minimap";
import { overlayStep, type OpenOverlay } from "./overlayKeys";

type Shared = "roads" | "lights" | "pixelRatio" | "textScale";
/** What both maps need, and then each of them. */
export type MapsModel = Required<Pick<MinimapOptions & MapsOptions, Shared>> &
  Pick<MinimapOptions, "shown"> &
  Omit<MapsOptions, Shared | "minimap" | "container">;

export interface MenusOptions {
  readonly page: Pick<Window, "document">;
  /** The dialogs of the page: Help with the others behind it, and Sources. */
  readonly containers: DialogsModel["containers"];
  readonly sourcesButton: HTMLElement;
  /** The box of the page that holds the minimap, and the part in it that the Map button follows. */
  readonly header: HTMLElement;
  readonly anchor: HTMLElement;
  /** The choices and the answers of the dialogs, asked when they have loaded. */
  readonly dialogs: () => Omit<DialogsModel, "containers" | "open">;
  /** Lets go of every key and touch control before a dialog opens. */
  readonly letGo: () => void;
  readonly mayChangeVehicle: () => boolean;
  /** The car stands at a car repair shop (REQ-050). */
  readonly atWorkshop: () => boolean;
  /** Says something to the player. */
  readonly hint: (text: () => string) => void;
  /** Notes that the game goes on without something. */
  readonly missing: (text: string) => void;
  /** Makes the guard of the maps. */
  readonly part: (name: string, options: PartOptions) => Part;
  /** Undefined without streets, and in the scenes of the tests: they show the 3D view alone. */
  readonly maps: MapsModel | undefined;
}

/** What the menus read of a key press. */
type Key = Parameters<typeof overlayStep>[1] & Pick<KeyboardEvent, "preventDefault">;

export function createMenus(options: MenusOptions) {
  const { page, containers, sourcesButton, atWorkshop } = options;
  const { document } = page;
  const dialogs = createLater({
    load: async () => {
      const { createDialogs } = await import("./dialogs");
      return createDialogs({
        ...{ ...options.dialogs(), containers },
        open: {
          onSources: openSources,
          onAbout: openAbout,
          onOptions: openOptions,
          onChangelog: openChangelog,
          onVehicles: openVehicles,
          onMap: openMap,
        },
      });
    },
    failed(error, asked) {
      options.missing(`The menus did not load: ${messageOf(error)}`);
      if (asked) options.hint(() => say().guard.menu);
    },
  });

  // The minimap (REQ-054): N or the touch Map button shows and hides it.
  const mapPart = options.part("maps", {
    off() {
      maps?.now?.dialog.close();
      for (const id of ["map", "minimap", "minimap-button"])
        document.querySelector(`#${id}`)?.remove();
      minimap = maps = undefined;
    },
  });
  const model = options.maps;
  let minimap =
    model &&
    createMinimap({
      ...{ roads: model.roads, lights: model.lights, shown: model.shown },
      ...{ pixelRatio: model.pixelRatio, textScale: model.textScale },
      ...{ container: options.header, anchor: options.anchor, onOpen: openMap },
      // The map draws the new size with its next frame, so nothing here can fail.
      watchSide(canvas, tell) {
        new ResizeObserver(([entry]) => tell(entry?.contentRect.width ?? 0)).observe(canvas);
      },
    });
  Object.defineProperty(page, "__minimap", { get: () => minimap?.state });
  // The big map (REQ-063) and the route to the goal, which the minimap shows too.
  const container = document.createElement("div");
  container.id = "map";
  containers.help.after(container);
  const makeMaps = (model: MapsModel, minimap: Minimap) =>
    createLater({
      load: async () => {
        const { createMaps } = await import("./maps");
        return createMaps({ ...model, minimap, container });
      },
      failed(error, asked) {
        options.missing(`The big map did not load: ${messageOf(error)}`);
        if (asked) options.hint(() => say().guard.menu);
      },
    });
  let maps = model && minimap && makeMaps(model, minimap);
  void maps?.ahead();
  Object.defineProperty(page, "__map", { get: () => maps?.now?.state });

  const sourcesOpen = () => dialogs.now?.sources.open === true;
  const openName = (): OpenOverlay =>
    maps?.now?.dialog.open
      ? "map"
      : (["help", "about", "options", "changelog", "paint", "vehicles"] as const).find(
          (name) => dialogs.now?.[name].open,
        );
  function show(dialog: HTMLDialogElement) {
    options.letGo();
    dialog.showModal();
  }
  /** What the player asked for last: the dialogs and the big map are two files, and one may be late. */
  let wanted: Exclude<keyof Dialogs, "refresh"> | "map" | undefined;
  /**
   * Opens a dialog in place of the help, now or when it has loaded, unless another one is open. The
   * player may be elsewhere by then, so `may` is asked at that moment.
   */
  function openMenu(name: Exclude<keyof Dialogs, "refresh">, may = () => true) {
    wanted = name;
    dialogs.use((loaded) => {
      if (wanted !== name || !may()) return;
      loaded.help.close();
      if (openName() || sourcesOpen()) return;
      // showModal remembers this focus and restores it when the dialog closes.
      if (name === "sources") sourcesButton.focus();
      loaded.refresh();
      show(loaded[name]);
    });
  }
  function openSources() {
    openMenu("sources");
  }
  function openHelp() {
    openMenu("help");
  }
  function openAbout() {
    openMenu("about");
  }
  function openOptions() {
    openMenu("options");
  }
  function openChangelog() {
    openMenu("changelog");
  }
  function openVehicles() {
    openMenu("vehicles", options.mayChangeVehicle);
  }
  /** M, the Map button in the help or a tap on the minimap (REQ-063). */
  function openMap() {
    wanted = "map";
    maps?.use(({ dialog }) => {
      // An error may have taken the maps off the page since.
      if (wanted !== "map" || !maps) return;
      dialogs.now?.help.close();
      show(dialog);
    });
  }
  /** C or the touch Paint button: only while the car stands at a car repair shop (REQ-050). */
  function openPaint() {
    if (atWorkshop()) openMenu("paint", atWorkshop);
  }
  sourcesButton.addEventListener("click", openSources);
  sourcesButton.hidden = false;

  const openers = {
    "open-help": openHelp,
    "open-about": openAbout,
    "open-options": openOptions,
    "open-changelog": openChangelog,
    "open-vehicles": openVehicles,
    "open-map": openMap,
  };
  return {
    ...{ openHelp, openAbout, openOptions, openChangelog, openVehicles, openSources },
    ...{ openMap, openPaint },
    /** Loads the dialogs and the big map, if they are not here or on their way. */
    ahead: () => Promise.all([dialogs.ahead(), maps?.ahead()]),
    /** One of them is open. */
    get open() {
      return sourcesOpen() || openName() !== undefined;
    },
    /** True when the press belongs to the menus; the game does nothing with it then. */
    key(press: Key): boolean {
      if (sourcesOpen()) return true;
      const name = openName();
      const step = overlayStep(name, press);
      if (step === "game") return false;
      // Other keys reach the open dialog (Tab, Enter, Space press its buttons), not the game.
      if (step === "dialog") return true;
      press.preventDefault();
      if (step === "close")
        (name === "map" ? maps?.now?.dialog : name && dialogs.now?.[name])?.close();
      else openers[step]();
      return true;
    },
    /** The guard of the maps, for the part of the picture that draws them. */
    mapPart,
    toggleMinimap: () => mapPart.run(() => minimap?.toggle(), undefined),
    /** Once per drawn picture. Without the way finder the minimap shows the way that the errand has. */
    drawMaps(frame: MapsFrame) {
      if (maps?.now) maps.now.frame(frame);
      else {
        const { player, car, police, errand, up, race } = frame;
        minimap?.update(player, car, police, errand, up, race?.starts);
      }
    },
  };
}
export type Menus = ReturnType<typeof createMenus>;
