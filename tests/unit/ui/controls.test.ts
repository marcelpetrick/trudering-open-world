// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isMuteToggle } from "../../../src/audio/settings";
import { ACTION_IDS, ALL_VEHICLES, rowOf } from "../../../src/game/actionTable";
import { GAME_KEY_CODES } from "../../../src/game/input";
import type { Seat } from "../../../src/game/play";
import { deMenus } from "../../../src/text/deMenus";
import { enMenus } from "../../../src/text/enMenus";
import { hrMenus } from "../../../src/text/hrMenus";
import { zhMenus } from "../../../src/text/zhMenus";
import { driveLine, KEY_LINES, KEY_ROWS } from "../../../src/ui/controls";
import { lineText } from "../text/lines";
import { controlRows, controlsMarkdown, settingRows, touchRows } from "../../../src/ui/helpTables";
import { isBigMapToggle } from "../../../src/ui/bigMap";
import { isMinimapToggle } from "../../../src/ui/minimap";
import { clock } from "../../../src/ui/missionText";
import { CONFIRM_STEPS } from "../../../src/missions/director";
import {
  isAboutToggle,
  isChangelogToggle,
  isOptionsToggle,
  isVehiclesToggle,
} from "../../../src/ui/overlayKeys";

const CONTROL_ROWS = controlRows();
const TOUCH_ROWS = touchRows();
const SETTING_ROWS = settingRows();
const DOOR_RULE =
  "at a house door you face: go in, or out again; there E is only the door, so step away from it for an errand";
const CROW_RULE =
  "on the sports ground: throw peanuts to the crows, unless an errand is offered or done; leave the ground first to stop a running errand";

const press = (code: string) => ({
  code,
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
});

describe("the shared controls table", () => {
  const listed = CONTROL_ROWS.flatMap((row) => row.codes);

  it("lists every key the game handles, so a new key must get a row", () => {
    expect(GAME_KEY_CODES.length).toBeGreaterThan(10);
    for (const code of GAME_KEY_CODES) expect(listed, code).toContain(code);
  });

  it("lists only keys that a handler reads: the game keys, U (sound), I (About), O (options), L (What's new), M (big map), N (map) and G (vehicles)", () => {
    for (const code of listed) {
      const read =
        GAME_KEY_CODES.includes(code) ||
        isMuteToggle(press(code)) ||
        isAboutToggle(press(code)) ||
        isOptionsToggle(press(code)) ||
        isChangelogToggle(press(code)) ||
        isMinimapToggle(press(code)) ||
        isBigMapToggle(press(code)) ||
        isVehiclesToggle(press(code));
      expect(read, code).toBe(true);
    }
  });

  it.each([
    ["English", enMenus],
    ["Croatian", hrMenus],
    ["Chinese", zhMenus],
    ["German", deMenus],
  ])("has words for each key in each of its modes, in %s (REQ-084)", (_language, texts) => {
    const rows = controlRows(texts);
    expect(rows).toHaveLength(KEY_ROWS.length);
    rows.forEach(({ does }, i) => {
      const words = Object.entries(does).filter(([, text]) => text.trim() !== "");
      expect(words.map(([mode]) => mode)).toEqual([...(KEY_ROWS[i]?.modes ?? [])]);
    });
  });

  it("names I for the About overlay in every mode, without a HUD hint (REQ-053)", () => {
    const about = "show or hide About: who made the game, the project link and the libraries";
    expect(CONTROL_ROWS.find((row) => row.codes.includes("KeyI"))).toEqual({
      keys: "I",
      codes: ["KeyI"],
      does: { walk: about, car: about, fly: about },
    });
  });

  it("names O for the options in every mode, without a HUD hint (REQ-052)", () => {
    const options =
      "show or hide the options: language, text size, time of day, car damage, police chases, the arrest scene, the turning map, the speedometer, the smooth picture and the technical details";
    expect(CONTROL_ROWS.find((row) => row.codes.includes("KeyO"))).toEqual({
      keys: "O",
      codes: ["KeyO"],
      does: { walk: options, car: options, fly: options },
    });
  });

  it("names L for What's new in every mode, without a HUD hint (REQ-055)", () => {
    const news = "show or hide What's new: every release with its date and time";
    expect(CONTROL_ROWS.find((row) => row.codes.includes("KeyL"))).toEqual({
      keys: "L",
      codes: ["KeyL"],
      does: { walk: news, car: news, fly: news },
    });
  });

  it("names G for the vehicle menu in every mode, and in the HUD on foot and in the car (REQ-058)", () => {
    const menu =
      "choose the red car, the buggy, the tank, the school bus or the bicycle, and its colour (while it stands)";
    expect(CONTROL_ROWS.find((row) => row.codes.includes("KeyG"))).toEqual({
      keys: "G",
      codes: ["KeyG"],
      does: { walk: menu, car: menu, fly: menu },
      hud: { walk: "vehicles", car: "vehicles" },
    });
  });

  it("names N for the minimap in every mode, without a HUD hint (REQ-054)", () => {
    const map = "show or hide the map of the streets around you";
    expect(CONTROL_ROWS.find((row) => row.codes.includes("KeyN"))).toEqual({
      keys: "N",
      codes: ["KeyN"],
      does: { walk: map, car: map, fly: map },
    });
  });

  it("names M for the big map in every mode, and in the HUD on foot and in the car (REQ-063)", () => {
    const map = "show or hide the big map with the route; a click on it sets your goal";
    expect(CONTROL_ROWS.find((row) => row.codes.includes("KeyM"))).toEqual({
      keys: "M",
      codes: ["KeyM"],
      does: { walk: map, car: map, fly: map },
      hud: { walk: "map", car: "map" },
    });
  });

  it("names E for the errands and the doors, and C for the paint shop, which sinks in fly (REQ-050, REQ-057, REQ-065)", () => {
    const again =
      "press it twice within 3 s to stop the running errand; when the errand is done, it closes the result";
    expect(clock(CONFIRM_STEPS / 60)).toBe("0:03");
    expect(CONTROL_ROWS.find((row) => row.codes.includes("KeyE"))).toEqual({
      keys: "E",
      codes: ["KeyE"],
      does: {
        walk: `accept the offered errand; ${again}; ${DOOR_RULE}; ${CROW_RULE}`,
        car: `accept the offered errand; ${again}; at the start of a race: start it, and in a race: stop it, before any errand`,
        fly: again,
      },
    });
    expect(CONTROL_ROWS.find((row) => row.codes.includes("KeyC"))).toEqual({
      keys: "C",
      codes: ["KeyC"],
      does: { car: "paint the car at a car repair shop", fly: "sink (hold)" },
      hud: { fly: "sink" },
    });
  });

  it("shows no key of a feature that is still to come, but its words are ready", () => {
    const shift = CONTROL_ROWS.find((row) => row.codes.includes("ShiftLeft"));
    expect(shift).toEqual({
      ...{ keys: "Shift", codes: ["ShiftLeft", "ShiftRight"] },
      does: {
        walk: "run; on the pogo stick: bounce faster",
        car: "boost (hold): five times the acceleration for up to 5 s",
        fly: "fly faster",
      },
      hud: { walk: "run", car: "boost", fly: "faster" },
    });
    expect(enMenus.help.rows.run.car).toBe(
      "boost (hold): five times the acceleration for up to 5 s",
    );
  });

  it("names B for the horn wherever there is one (REQ-086)", () => {
    expect(CONTROL_ROWS.find((row) => row.codes.includes("KeyB"))).toEqual({
      ...{ keys: "B", codes: ["KeyB"] },
      does: {
        walk: "on the pogo stick: honk",
        car: "honk; on the bicycle: ring the bell",
        fly: "honk",
      },
      hud: { car: "honk", fly: "honk" },
    });
  });

  it("names the drag and Q for the view from a vehicle, without a HUD hint (REQ-061)", () => {
    expect(CONTROL_ROWS.find((row) => row.keys === "Mouse drag, wheel")?.does).toEqual({
      walk: "look around, zoom",
      car: "look around (drag); on the way the view swings back after 2 s",
      fly: "look around, zoom",
    });
    expect(CONTROL_ROWS.find((row) => row.codes.includes("KeyQ"))).toEqual({
      ...{ keys: "Q (hold)", codes: ["KeyQ"] },
      does: { car: "look straight back" },
    });
  });

  it("has a use in the table for each text of the help (src/game/actionTable.ts)", () => {
    const mode = (seat: Seat) =>
      seat === "fly" ? "fly" : ALL_VEHICLES.some((id) => id === seat) ? "car" : "walk";
    for (const [id, words] of Object.entries(enMenus.help.rows)) {
      const seats = ACTION_IDS.map(rowOf).filter(({ help }) => help === id);
      const modes = new Set(seats.flatMap((row) => row.seats).map(mode));
      expect(["keys", ...modes], id).toEqual(expect.arrayContaining(Object.keys(words)));
    }
  });

  it("gives each key to one row only, but S walks and calls the car", () => {
    const twice = listed.filter((code, i) => listed.indexOf(code) !== i);
    expect(twice).toEqual(["KeyS"]);
    expect(KEY_ROWS.filter(({ codes }) => codes.includes("KeyS")).map(({ id }) => id)).toEqual([
      "move",
      "call",
    ]);
  });

  it("says what every row does in at least one mode and names its keys", () => {
    for (const row of CONTROL_ROWS) {
      expect(row.keys.trim(), row.keys).not.toBe("");
      expect(Object.values(row.does).length, row.keys).toBeGreaterThan(0);
    }
  });

  it("covers walking, driving, flying, repair, picnic, sound and help", () => {
    const text = CONTROL_ROWS.map((row) => Object.values(row.does).join(" ")).join(" | ");
    for (const word of ["walk", "accelerate", "fly", "repair", "picnic", "sound", "help"]) {
      expect(text).toContain(word);
    }
  });

  it("explains the touch gestures and the quality setting", () => {
    expect(TOUCH_ROWS.map((row) => row.gesture)).toEqual([
      "Stick on the left",
      "Drag on the right",
      "Pinch",
      "Walk buttons",
      "Pogo buttons",
      "Car buttons",
      "Fly buttons",
      "Errand button",
      "Door button",
      "Feed button",
      "Map button",
      "Tap on the map",
      "⚙ button",
      "? button",
    ]);
    expect(TOUCH_ROWS.find((row) => row.gesture === "Errand button")?.effect).toBe(
      "accept the offered errand; Stop, tapped twice within 3 s, ends the running one; at the start of a race it is Race",
    );
    expect(TOUCH_ROWS.find((row) => row.gesture === "Door button")?.effect).toBe(
      "at a house door you face: go in, or out again; it stands in the place of Picnic",
    );
    expect(TOUCH_ROWS.find((row) => row.gesture === "Feed button")?.effect).toBe(
      "on the sports ground: throw peanuts to the crows; it stands in the place of Pogo",
    );
    expect(TOUCH_ROWS.find((row) => row.gesture === "Car buttons")?.effect).toBe(
      "Gas, Brake, Boost (hold), Handbrake, Exit, Horn (on the bicycle: Bell), Fix (hold to repair), Paint (at a car repair shop), Fire (in the tank)",
    );
    expect(TOUCH_ROWS.slice(-2).map((row) => row.effect)).toEqual([
      "look sensitivity, button opacity, sound and vibration; Vehicles opens the choice of the vehicle and its colour; Game options opens the options: language, text size, time of day, car damage, police chases, the arrest scene, the turning map, the speedometer, the smooth picture and the technical details",
      "show or hide this help; its About button shows who made the game, its Map button opens the big map, its Vehicles button opens the choice of the vehicle, its Options button opens the options, its What's new button lists the releases",
    ]);
    expect(SETTING_ROWS).toEqual([
      {
        setting: "?quality=low",
        effect: "a flat sky and simpler light for slow devices; the browser remembers it",
      },
      {
        setting: "?quality=high",
        effect:
          "sky dome, sky light and ground detail; the browser remembers it; with no choice, desktops get high and phones low",
      },
    ]);
  });
});

describe("the HUD hint line", () => {
  it("is built from the table, ends with the help key and keeps the order of the rows", () => {
    expect(lineText(KEY_LINES.walk)).toBe(
      "WASD walk · Shift run · drag to look · F car · G vehicles · J pogo · P picnic · V fly · M map · H help",
    );
    const drive =
      "W/S drive · A/D steer · Shift boost · Space handbrake · R repair · B horn · F leave · G vehicles · V fly · M map · H help";
    for (const id of ALL_VEHICLES) {
      const line = id === "tank" ? drive.replace("· F", "· T fire · F") : drive;
      expect(lineText(driveLine(id)), id).toBe(
        id === "bicycle" ? line.replace("R repair · ", "") : line,
      );
    }
    expect(lineText(KEY_LINES.fly)).toBe(
      "WASD fly · Shift faster · drag to look · Space up · B horn · T drop · X load · C down · V land · H help",
    );
  });
});

describe("the README", () => {
  it("shows the controls tables exactly as the shared table renders them", () => {
    const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
    expect(readme).toContain(controlsMarkdown());
  });

  it("renders a Markdown table per group, with empty cells for modes without an action", () => {
    const markdown = controlsMarkdown();
    expect(markdown).toContain("| Key | Walking | Driving | Flying |");
    expect(markdown).toContain("| J | get on or off the pogo stick | | |");
    expect(markdown).toContain("| C | | paint the car at a car repair shop | sink (hold) |");
    expect(markdown).toContain("| Touch | What it does |");
    expect(markdown).toContain("| Setting | What it does |");
    expect(markdown.endsWith("\n")).toBe(false);
  });
});
