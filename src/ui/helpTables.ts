// SPDX-License-Identifier: GPL-3.0-or-later
// The tables of controls with their words (REQ-048): the help overlay (help.ts) shows them in the
// language of the player, and the README has the English ones.
import type { Mode } from "../game/mode";
import { enMenus } from "../text/enMenus";
import type { MenuTexts } from "../text/language";
import { sayMenu } from "../text/sayMenu";
import { KEY_ROWS, type KeyRow } from "./controls";

export interface ControlRow extends Omit<KeyRow, "id" | "modes"> {
  /** The key label shown to the player. */
  readonly keys: string;
  /** What it does, per mode; a missing mode means nothing happens there. */
  readonly does: Readonly<Partial<Record<Mode, string>>>;
}

export function controlRows(texts = sayMenu()): ControlRow[] {
  return KEY_ROWS.map(({ id, modes, ...row }) => {
    const words: Readonly<Partial<Record<Mode | "keys", string>>> & { readonly keys: string } =
      texts.help.rows[id];
    const does = modes.flatMap((mode) => (words[mode] ? [[mode, words[mode]]] : []));
    return { ...row, keys: words.keys, does: Object.fromEntries(does) as ControlRow["does"] };
  });
}

export interface TouchRow {
  readonly gesture: string;
  readonly effect: string;
}

/** The order is that of the English table. */
const GESTURES = Object.keys(enMenus.help.gestures) as (keyof MenuTexts["help"]["gestures"])[];
export const touchRows = (texts = sayMenu()): TouchRow[] =>
  GESTURES.map((id) => texts.help.gestures[id]);

export interface SettingRow {
  readonly setting: string;
  readonly effect: string;
}

/** The settings are parts of the address, so they are the same in every language. */
export const settingRows = (texts = sayMenu()): SettingRow[] =>
  (["low", "high"] as const).map((quality) => ({
    setting: `?quality=${quality}`,
    effect: texts.help.quality[quality],
  }));

/** One table row; an empty value leaves a single space between its pipes. */
const cells = (...values: readonly string[]) =>
  `|${values.map((value) => (value ? ` ${value} ` : " ")).join("|")}|`;
const table = (heads: readonly string[], rows: readonly string[]) => [
  cells(...heads),
  `|${"---|".repeat(heads.length)}`,
  ...rows,
];

/** The three controls tables of the README (Controls section), without a trailing newline. */
export function controlsMarkdown(): string {
  const { keyHeads, touchHeads, settingHeads } = enMenus.help;
  const keys = controlRows(enMenus).map(({ keys, does }) =>
    cells(keys, does.walk ?? "", does.car ?? "", does.fly ?? ""),
  );
  const touch = touchRows(enMenus).map(({ gesture, effect }) => cells(gesture, effect));
  const settings = settingRows(enMenus).map(({ setting, effect }) => cells(setting, effect));
  return [
    ...table(keyHeads, keys),
    "",
    ...table(touchHeads, touch),
    "",
    ...table(settingHeads, settings),
  ].join("\n");
}
