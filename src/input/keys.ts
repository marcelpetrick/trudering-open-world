// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104, REQ-106: the names of the keys (KeyboardEvent.code), here and nowhere else in the game.
 * ESLint reports such a text in another file (tests/unit/borders.ts names the exceptions). What a key
 * does stands in src/game/actionTable.ts.
 */

/** The keys of the four ways. */
export const WAYS = {
  forward: ["KeyW", "ArrowUp"],
  back: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
} as const;
export const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const;
export const SHIFT = ["ShiftLeft", "ShiftRight"] as const;
export const SPACE = "Space";
export const TAB = "Tab";
export const ESCAPE = "Escape";
/** Its name in KeyboardEvent.key is the same. */
export const ENTER = "Enter";
const ENTERS = [ENTER, "NumpadEnter"] as const;
/** What presses a focused button or link. */
export const ACTIVATE = [...ENTERS, SPACE] as const;

/** Gets into a vehicle and out of it. */
export const ENTER_KEYS = ["KeyF", ...ENTERS] as const;
/** S held walks backwards, so it is in the ways, too (REQ-071). */
export const CALL_KEY = "KeyS";
export const BACK_KEY = "KeyQ";
export const REPAIR_KEY = "KeyR";
export const HONK_KEY = "KeyB";
export const FIRE_KEY = "KeyT";
export const LOAD_KEY = "KeyX";
export const POGO_KEY = "KeyJ";
export const PICNIC_KEY = "KeyP";
export const USE_KEY = "KeyE";
export const PAINT_KEY = "KeyC";
export const PLANE_KEY = "KeyV";

/** The keys of the menus and of the sound (A-47, A-49, A-52, A-58). The game never reads them. */
export const VEHICLES_KEY = "KeyG";
export const MUTE_KEY = "KeyU";
export const BIG_MAP_KEY = "KeyM";
export const HELP_KEY = "KeyH";
export const ABOUT_KEY = "KeyI";
export const OPTIONS_KEY = "KeyO";
export const CHANGELOG_KEY = "KeyL";
export const MAP_KEY = "KeyN";
