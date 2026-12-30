// SPDX-License-Identifier: GPL-3.0-or-later
// The tables of controls with their words (REQ-048): the help overlay (help.ts) shows them in the
// language of the player, and the README has the English ones.
import { ACTION_IDS, rowOf } from "../game/actionTable";
import type { Mode } from "../game/mode";
import { baseNames, namesOf } from "../input/keyNames";
import { ownKeys } from "../input/keyStore";
import { STANDARD_KEYS, isKeyId, placesOf, type KeyId, type Keys } from "../input/keyTable";
import { en } from "../text/en";
import { enMenus } from "../text/enMenus";
import { fillKeys } from "../text/fillKeys";
import { NO_KEY, namesNow, type MenuTexts } from "../text/language";
import { sayMenu } from "../text/sayMenu";
import { KEY_ROWS, modeOf, type KeyRow } from "./controls";

export interface ControlRow extends Omit<KeyRow, "id" | "modes"> {
  /** The key label shown to the player. */
  readonly keys: string;
  /** What it does, per mode; a missing mode means nothing happens there. */
  readonly does: Readonly<Partial<Record<Mode, string>>>;
}

/** The actions with the words of one row of the help, and where each works. */
const actionsOfRow = (help: KeyRow["id"]) =>
  ACTION_IDS.filter((id) => rowOf(id).help === help && !rowOf(id).coming).flatMap((row) => {
    const own = placesOf("alone").filter((place) => place.row === row);
    const ids: readonly KeyId[] = own.length > 0 ? own.map(({ id }) => id) : [row as KeyId];
    return ids.map((id) => ({ id, modes: new Set(rowOf(row).seats.map(modeOf)) }));
  });

/** Which keys the tables show, and what stands on them. */
interface Shown {
  readonly keys: Pick<Keys, "keysOf">;
  readonly names: (codes: readonly string[]) => readonly string[];
}
/** The keys of one row: "F or Enter" for one action, and "W S ↑ ↓" for actions side by side. */
function label(lists: readonly (readonly string[])[], names: Shown["names"], or: string) {
  const [first = [], ...others] = lists.map(names);
  if (others.length === 0) return first.join(` ${or} `) || NO_KEY;
  const all = [first, ...others];
  const columns = Array.from({ length: Math.max(...all.map((list) => list.length)) }, (_, at) =>
    all.flatMap((list) => list[at] ?? []),
  );
  return columns.flat().join(" ");
}

/** The rows of the keys. A row whose modes have different keys (REQ-106) is one row for each. */
export function controlRows(
  texts = sayMenu(),
  { keys, names }: Shown = { keys: ownKeys(), names: namesNow },
): ControlRow[] {
  return KEY_ROWS.flatMap(({ id, modes, hud }) => {
    const words: Readonly<Partial<Record<Mode | "keys", string>>> & { readonly keys: string } =
      texts.help.rows[id];
    const parts = new Map<string, { lists: string[][]; modes: Mode[] }>();
    for (const mode of modes) {
      const inMode = actionsOfRow(id).filter((action) => action.modes.has(mode));
      const texts = inMode.map((action) => JSON.stringify(keys.keysOf("alone", action.id)));
      const lists = [...new Set(texts)].map((text) => JSON.parse(text) as string[]);
      const part = parts.get(JSON.stringify(lists));
      if (part) part.modes.push(mode);
      else parts.set(JSON.stringify(lists), { lists, modes: [mode] });
    }
    return [...parts.values()].map(({ lists, modes }) => ({
      ...(hud && { hud }),
      codes: [...new Set(lists.flat())],
      keys: words.keys.replace("{keys}", () => label(lists, names, texts.help.or)),
      does: Object.fromEntries(modes.map((mode) => [mode, words[mode]])),
    }));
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

/** The README has the standard keys with their names on a US keyboard, whatever this browser keeps. */
const README: Shown = {
  keys: STANDARD_KEYS,
  names: (codes) => namesOf(codes, en.keyNames, baseNames("en")),
};

/** The three controls tables of the README (Controls section), without a trailing newline. */
export function controlsMarkdown(): string {
  const texts = fillKeys(enMenus, (id) =>
    isKeyId(id) ? README.names(README.keys.keysOf("alone", id))[0] : undefined,
  );
  const { keyHeads, touchHeads, settingHeads } = texts.help;
  const keys = controlRows(texts, README).map(({ keys, does }) =>
    cells(keys, does.walk ?? "", does.car ?? "", does.fly ?? ""),
  );
  const touch = touchRows(texts).map(({ gesture, effect }) => cells(gesture, effect));
  const settings = settingRows(texts).map(({ setting, effect }) => cells(setting, effect));
  return [
    ...table(keyHeads, keys),
    "",
    ...table(touchHeads, touch),
    "",
    ...table(settingHeads, settings),
  ].join("\n");
}
