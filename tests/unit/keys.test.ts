// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104, REQ-106: the names of the keys, and what must not share one.
import { expect, it } from "vitest";
import { ACTIONS } from "../../src/game/actionTable";
import * as keys from "../../src/input/keys";
import { KEY_NAMES } from "./borders";

const every = [
  ...Object.values(keys).flatMap((value) => (typeof value === "string" ? [value] : [])),
  ...[...Object.values(keys.WAYS).flat(), ...keys.ARROWS, ...keys.SHIFT],
  ...[...keys.ACTIVATE, ...keys.ENTER_KEYS],
];

it("each name is one that the lint rule knows", () => {
  expect(every.length).toBeGreaterThan(30);
  expect(every.filter((name) => !KEY_NAMES.test(name))).toEqual([]);
  // Names of other things are none.
  expect(["Home", "Shift", "Keys", "space", "KeyWW"].filter((one) => KEY_NAMES.test(one))).toEqual(
    [],
  );
});

it("the keys of the menus differ from each other and from all keys of the game", () => {
  const rows = Object.values(ACTIONS).map(({ codes, press }) => ({ codes, press }));
  const codesOf = (menu: boolean) =>
    rows.filter(({ press }) => (press === "menu") === menu).flatMap(({ codes }) => [...codes]);
  const menus: string[] = codesOf(true);
  expect(menus.sort()).toEqual(
    ["G", "H", "I", "L", "M", "N", "O", "U"].map((letter) => `Key${letter}`),
  );
  expect(codesOf(false).filter((code) => menus.includes(code))).toEqual([]);
});
