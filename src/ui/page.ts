// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the page around the picture, as one player sees and uses it: the line with their mode, the
 * dial, the touch controls and the key help, the menus and the maps. Each part is made by a call for
 * one player. What an error of a part takes away stays here (REQ-080).
 */
import type { GameAudio } from "../audio/facade";
import { ofMenu, type Garage } from "../car/change";
import { VEHICLES } from "../car/spec";
import { GARAGE } from "../city/garage/site";
import type { Driving } from "../game/driving";
import type { PlayerMoment } from "../game/frame";
import { currentMode, keysOf, modeWords } from "../game/mode";
import type { DisplayStore, GameOptions, OptionStore } from "../game/options";
import type { createPointer } from "../game/pointer";
import { STEP } from "../game/walker";
import type { Part, PartOptions } from "../guard/parts";
import type { MissionView } from "../missions/director";
import { CAR_COLOURS, colourOf, FIRST_COLOUR } from "../missions/paint";
import { endPicnic } from "../picnic/state";
import type { Law, Person } from "../players/open";
import type { Player } from "../players/player";
import { touchView } from "../pogo/rules";
import type { PoliceScene } from "../police/scene";
import { onLanguage, say } from "../text/language";
import { soundToggles } from "../touch/core";
import { mountTouchControls } from "../touch/dom";
import { KEY_LINES } from "./controls";
import type { DialogsModel } from "./dialogs";
import type { FpsBox } from "./fpsBox";
import type { createGauges } from "./gauges";
import type { HealthBar } from "./healthBar";
import { createKeyHint } from "./keyHint";
import type { createKeyLine } from "./keyLine";
import type { MapsFrame } from "./maps";
import { createMenus, type MapsModel, type Menus, type MenusOptions } from "./menus";
import { minimapDefault } from "./minimap";
import { showMode } from "./modeLabel";
import type { MuteViews } from "./soundLabel";
import { readGauge } from "./speedoGauge";
import { createSpeedometer } from "./speedometer";
import type { createTextScale } from "./textSize";

type PartMaker = (name: string, options: PartOptions) => Part;

export interface DisplayGame {
  readonly guard: { readonly part: PartMaker };
  readonly police: Law<"arrested">;
  readonly gameOptions: { readonly current: Pick<GameOptions, "speedometer"> };
}

export interface DisplayOptions {
  readonly page: Window;
  /** The mode for screen readers (modeLabel.ts). */
  readonly label: HTMLElement;
  readonly healthBar: HealthBar;
  readonly gauges: Pick<ReturnType<typeof createGauges>, "count" | "draw">;
  readonly driving: Pick<Driving, "repairing" | "driving" | "canBreak">;
  /** As the minimap, the dial is not in the reference pictures of the scenes and not in a profile. */
  readonly dial: { readonly textScale: () => number } | undefined;
}

/** What a player reads while they move: the mode, the health of the car and the dial. */
export function openDisplay(
  player: Pick<Player, "play" | "place">,
  { guard, gameOptions, ...game }: DisplayGame,
  { page, label, healthBar, gauges, driving, dial }: DisplayOptions,
) {
  const { play, place } = player;
  const { document } = page;
  const police = game.police.of(player);
  // The speedometer (REQ-064).
  const dialPart = guard.part("speedometer", {
    off() {
      document.querySelector("#speedometer")?.remove();
      document.querySelector("#gauges")?.remove();
      document.body.classList.remove("speedometer-shown");
      speedometer = undefined;
    },
  });
  let speedometer =
    dial && createSpeedometer(document, () => page.localStorage, dial.textScale, gauges.count);
  /** What the speedometer has not seen yet: simulated seconds and driven metres. */
  const undialed = { seconds: 0, driven: 0 };
  return {
    /** The line of the page with the mode, the health of the car, and what the speedometer missed. */
    line: ({ steps, view }: Pick<PlayerMoment, "steps" | "view">) => {
      showMode(label, {
        ...modeWords(view, play.car.speed, play.pogo !== undefined, play.vehicle.spec.id),
        note: driving.repairing ? say().mode.repairing : undefined,
      });
      undialed.seconds += steps * STEP;
      if (driving.driving) undialed.driven += Math.abs(play.car.speed) * steps * STEP;
      healthBar.set(
        play.session.damage.health,
        (view === "car" && driving.canBreak()) || driving.repairing,
      );
    },
    /** The same in a house. */
    lineInside() {
      healthBar.set(play.session.damage.health, false);
      showMode(label, { name: say().mode.inside });
    },
    // REQ-080: what the dial shows is read outside its guard. An error there belongs to the player or
    // the car and must be seen.
    dial: () => {
      const shown = {
        ...undialed,
        // In the arrest scene (REQ-061) the player's figure is out of the vehicle, and nothing may
        // cover the picture of the scene.
        gauge: readGauge(
          police.arrested ? "foot" : place().state,
          play.car,
          play.vehicle.spec,
          play.flight?.plane,
        ),
        on: gameOptions.current.speedometer,
      };
      dialPart.run(() => speedometer?.update(shown), undefined);
      undialed.seconds = undialed.driven = 0;
    },
    /** The bars beside the dial: they go with it when it fails. */
    beside: { guard: dialPart, run: () => speedometer?.beside(gauges.draw) },
    /** For the tests. */
    get speedometer() {
      return speedometer?.state;
    },
  };
}

export interface ControlOptions {
  readonly page: Window;
  readonly header: HTMLElement;
  readonly footer: HTMLElement;
  /** The key help of the HUD. */
  readonly keyLine: ReturnType<typeof createKeyLine>;
  /** REQ-079: the first keys of each state. The scenes have none: no key works there. */
  readonly hints: boolean;
  readonly pointer: ReturnType<typeof createPointer>;
  readonly muteViews: Pick<MuteViews, "add">;
  /** The player is in a house (REQ-065). */
  readonly indoors: () => boolean;
  readonly menus: () => Pick<Menus, "openHelp" | "openOptions" | "openVehicles">;
}

/** The touch controls (REQ-015) and the key help of a player. */
export function openControls(
  { play, actions }: Pick<Person, "play" | "actions">,
  game: { readonly audio: Pick<GameAudio, "muted" | "toggleMute" | "unlock"> },
  { page, header, footer, keyLine, pointer, indoors, menus, ...options }: ControlOptions,
) {
  const { document } = page;
  // The stick walks and steers, a drag on the right looks, a pinch zooms.
  const touchControls = mountTouchControls(
    document.body,
    {
      move(vector) {
        actions.touched.stick = vector;
        if (vector.x !== 0 || vector.y !== 0) play.picnic = endPicnic(play.picnic);
      },
      ...pointer,
      button: (button, down) => {
        actions.touch(button, down);
      },
      sound(on) {
        if (soundToggles(on, game.audio.muted)) game.audio.toggleMute();
        game.audio.unlock();
      },
      help: () => menus().openHelp(),
      options: () => menus().openOptions(),
      vehicles: () => menus().openVehicles(),
    },
    {
      // In the top corner of a low screen the FPS box is in the way of the buttons (fpsBox.css).
      hud: () => {
        const corner = document.querySelector("#fps");
        return corner && page.getComputedStyle(corner).getPropertyValue("--fps-corner")
          ? [header, corner]
          : [header];
      },
      dial: () => document.querySelector("#speedometer"),
      foot: () => footer,
    },
  );
  options.muteViews.add((muted) => touchControls.setMuted(muted));
  const keyHint = options.hints
    ? createKeyHint(footer, {
        storage: () => page.localStorage,
        touch: () => document.body.classList.contains("touch-active"),
      })
    : undefined;

  function showButtons() {
    const mode = touchView(currentMode(play.mode), play.pogo !== undefined);
    const alone = indoors() ? "inside" : play.chute && "chute";
    touchControls.update(alone ?? mode, (group) => actions.shown(group));
  }
  /** Shows the touch buttons and the key help of the mode, and of the pogo stick on foot. */
  function showControls() {
    const view = currentMode(play.mode);
    const inside = indoors();
    showButtons();
    keyLine(
      inside ? KEY_LINES.inside : keysOf(view, play.pogo !== undefined, play.vehicle.spec.id),
    );
    keyHint?.mode(inside || play.pogo ? undefined : view);
  }
  onLanguage(() => {
    showControls();
  });
  return {
    showButtons,
    showControls,
    /** The game is on the screen now. */
    start: () => keyHint?.start(),
    /** Lets go of every key and touch control, before a dialog opens. */
    letGo: () => {
      actions.clear();
      pointer.stop();
      touchControls.release();
    },
  };
}

export interface MenuGame {
  readonly guard: { readonly part: PartMaker; readonly missing: (text: string) => void };
  readonly police: Law<"tookVehicle"> & Pick<PoliceScene, "drawn">;
  readonly gameOptions: OptionStore;
  readonly displayOptions: DisplayStore;
}

type Dialogs = ReturnType<MenusOptions["dialogs"]>;
export interface PageMenusOptions
  extends
    Pick<MenusOptions, "containers" | "sourcesButton" | "header" | "anchor">,
    Pick<MenusOptions, "letGo" | "hint" | "atWorkshop">,
    Pick<DialogsModel, "version" | "attribution"> {
  readonly page: Window;
  readonly fpsBox: Pick<FpsBox, "setSize"> | undefined;
  readonly textScale: Pick<ReturnType<typeof createTextScale>, "watch" | "note" | "factor">;
  readonly garage: Pick<Garage, "carPaint" | "colour" | "decal" | "finish">;
  readonly changeVehicle: DialogsModel["onVehicle"];
  /** REQ-075: day and night; undefined where the menu has no such choice. */
  readonly time: Dialogs["options"]["time"] | undefined;
  /** Something keeps the player from another vehicle: a throw from the edge, or a door. */
  readonly refuses: () => boolean;
  /** What the errands show in this picture, and what they show on a map. */
  readonly errands: () => MissionView | undefined;
  readonly errandOnMap: () => MapsFrame["errand"];
  /** What the maps show of the city; undefined without streets, and in the scenes of the tests. */
  readonly map:
    Omit<MapsModel, "pixelRatio" | "textScale" | "shown" | "garages" | "calm" | "now"> | undefined;
}

/** The menus and the maps of a player. */
export function openMenus(
  player: Pick<Person, "play" | "place" | "drawn" | "actions">,
  { guard, gameOptions, displayOptions, ...game }: MenuGame,
  { page, garage, textScale, fpsBox, errands, map, time, ...options }: PageMenusOptions,
) {
  const { play, place, drawn } = player;
  const police = game.police.of(player);
  const media = (query: string) => page.matchMedia(query).matches;
  const menus = createMenus({
    ...options,
    page,
    ...{ part: guard.part, missing: guard.missing },
    dialogs: () => ({
      version: options.version,
      options: {
        options: gameOptions.current,
        onChange(name, on) {
          gameOptions.set(name, on);
        },
        display: {
          current: displayOptions.current,
          onChange(name, value) {
            displayOptions.set(name, value);
            fpsBox?.setSize(displayOptions.current.fpsBox);
            // As for a new window size: the text scale sets the root, and the parts move.
            page.dispatchEvent(new Event("resize"));
          },
          watchNote: (show) => textScale.watch(() => show(textScale.note())),
        },
        ...(time && { time }),
      },
      vehicles: VEHICLES,
      // A taken car (REQ-098) is none of the menu, and its paint is its own.
      chosen: () => ofMenu(play)?.spec.id ?? "",
      colour: () =>
        play.vehicle.spec.taken === undefined
          ? (garage.carPaint.of(play.vehicle.spec)?.id ?? "")
          : "",
      colours: CAR_COLOURS,
      onVehicle: options.changeVehicle,
      onColour(id) {
        // The own vehicle keeps its paint while the player rides a borrowed bicycle (REQ-101).
        if (play.parked) play.vehicle.paint((colourOf(id) ?? FIRST_COLOUR).hex);
        else garage.colour(play.vehicle, id);
      },
      decal: () => play.vehicle.wear.decals.shown,
      onDecal(id) {
        const own = ofMenu(play);
        if (own) garage.decal(own, id);
      },
      finish: () => garage.finish(play.vehicle),
      attribution: options.attribution,
    }),
    mayChangeVehicle: () => !options.refuses(),
    maps: map && {
      ...map,
      pixelRatio: () => page.devicePixelRatio,
      textScale: () => textScale.factor,
      shown: minimapDefault(page.location.search, media("(any-pointer: fine)")),
      garages: [GARAGE],
      calm: () => media("(prefers-reduced-motion: reduce)"),
      now: () => page.performance.now(),
    },
  });
  player.actions.give("paint", {
    press: () => menus.openPaint(),
    button: () => errands()?.workshop !== undefined,
  });
  /** REQ-062: on foot the view is up, as on the screen; the walker turns with every step. */
  const mapUp = () =>
    play.flight?.pose.heading ?? (place().state === "car" ? play.car.heading : play.orbit.yaw);
  return {
    menus,
    /** Draws the maps. What they show is read outside their guard, as for the dial (REQ-080). */
    showMaps: () => {
      const shown = {
        ...{ player: drawn(), police: game.police.drawn, mission: errands() },
        // An impounded vehicle is far off the map (REQ-100).
        car: police.tookVehicle ? undefined : play.car,
        errand: options.errandOnMap(),
        race: play.race?.map,
        travel: play.mode.ground === "car" ? ("car" as const) : ("foot" as const),
        up: gameOptions.current.mapTurns ? mapUp() : undefined,
      };
      menus.mapPart.run(() => menus.drawMaps(shown), undefined);
    },
  };
}
