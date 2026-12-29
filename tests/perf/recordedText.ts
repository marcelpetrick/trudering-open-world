// SPDX-License-Identifier: GPL-3.0-or-later
// The text of a recorded run and the comparison with a stored one (recorded.spec.ts). Pure.
import { createHash } from "node:crypto";

type Value = string | number | boolean | null;
type State = Readonly<Record<string, unknown>>;

/** The state of the game after so many steps, as recordedPage.ts reads it. */
export interface Still {
  readonly step: number;
  readonly state: State;
}

/** So many digits has the hash of one column, and that of all numbers of a row. */
const [SHORT, LONG] = [7, 14];
/** The last column: all values of the row with their names. */
const ALL = "all";
const SAME = "=";
const NONE = "-";

/** Digits only: a hash with letters now and then looks like a word with a typing error. */
function hash(text: string, digits: number): string {
  const bits = BigInt(`0x${createHash("sha256").update(text).digest("hex").slice(0, 16)}`);
  return String(bits % 10n ** BigInt(digits)).padStart(digits, "0");
}

/** Every value of a state under its way there, such as `traffic.3.speed`. 0 and -0 are the same. */
export function leaves(value: unknown, way = ""): (readonly [way: string, value: Value])[] {
  if (value === undefined) return [];
  if (value === null || typeof value !== "object") {
    return [[way, value === 0 ? 0 : (value as Value)]];
  }
  const inside = Object.entries(value).flatMap(([name, one]) =>
    leaves(one, way === "" ? name : `${way}.${name}`),
  );
  // An empty list is another state than no list.
  return inside.length > 0 || way === "" ? inside : [[way, "empty"]];
}

/** `traffic.3.speed` belongs to the column `traffic.speed`: the first two names of the way. */
export const columnOf = (way: string): string =>
  way
    .split(".")
    .filter((name) => !/^-?\d+$/.test(name))
    .slice(0, 2)
    .join(".");

/** What a person reads: rounded, and only here. */
function reading({ state }: Still): Record<string, string> {
  const { mode, walker, car, damage, traffic, people, police, broken } = state as unknown as {
    readonly mode: string;
    readonly walker: Readonly<Record<"x" | "z" | "speed", number>>;
    readonly car: Readonly<Record<"x" | "z" | "speed", number>>;
    readonly damage: { readonly health: number };
  } & Readonly<Record<"traffic" | "people" | "police" | "broken", readonly unknown[] | undefined>>;
  const who = mode === "car" ? car : walker;
  const count = (list: readonly unknown[] = []) => String(list.filter(Boolean).length);
  return {
    mode,
    x: who.x.toFixed(2),
    z: who.z.toFixed(2),
    kmh: (who.speed * 3.6).toFixed(1),
    health: damage.health.toFixed(0),
    cars: count(traffic),
    persons: count(people),
    patrols: count(police),
    breaks: count(broken),
  };
}

type Row = ReadonlyMap<string, string>;

function rowOf(still: Still): Row {
  const texts = new Map<string, string>();
  let all = "";
  for (const [way, value] of leaves(still.state)) {
    const line = `${way} ${value}\n`;
    const column = columnOf(way);
    texts.set(column, (texts.get(column) ?? "") + line);
    all += line;
  }
  const read = Object.entries(reading(still));
  // The mode is there as a word already.
  for (const [name] of read) texts.delete(name);
  return new Map([
    ["step", String(still.step)],
    ...read,
    ...[...texts].map(([column, text]) => [column, hash(text, SHORT)] as const),
    [ALL, hash(all, LONG)],
  ]);
}

/**
 * A table with tabs: a line for each still, a column for each kind of value. `=` is the value of the
 * line above, `-` is no value.
 */
export function textOf(stills: readonly Still[]): string {
  const rows = stills.map(rowOf);
  const names = [...new Set(rows.flatMap((row) => [...row.keys()]))].filter((name) => name !== ALL);
  const lines = rows.map((row, i) =>
    [...names, ALL]
      .map((name) => {
        const value = row.get(name) ?? NONE;
        return value === (rows[i - 1]?.get(name) ?? NONE) && i > 0 ? SAME : value;
      })
      .join("\t"),
  );
  return `${[[...names, ALL].join("\t"), ...lines].join("\n")}\n`;
}

function parse(text: string): { readonly names: readonly string[]; readonly rows: readonly Row[] } {
  const [head = "", ...lines] = text.trimEnd().split("\n");
  const names = head.split("\t");
  let above: readonly string[] = [];
  const rows = lines.map((line) => {
    above = line.split("\t").map((value, i) => (value === SAME ? (above[i] ?? NONE) : value));
    return new Map(names.map((name, i) => [name, above[i] ?? NONE]));
  });
  return { names, rows };
}

const said = (value: Value | undefined) => (value === undefined ? "not there" : String(value));

/** The first value of two states that differs, with both values. */
export function firstOther(before: State, now: State): string {
  const [old, next] = [new Map(leaves(before)), new Map(leaves(now))];
  for (const way of new Set([...old.keys(), ...next.keys()])) {
    const [was, is] = [old.get(way), next.get(way)];
    if (was !== is) return `${way} was ${said(was)} and is ${said(is)}`;
  }
  return "nothing";
}

/**
 * What differs first between a stored text and the stills of now; undefined when nothing does. The
 * text has a hash of each column. With `kept`, the stills behind the stored text, the answer names the
 * one value.
 */
export function difference(
  stored: string,
  stills: readonly Still[],
  kept?: readonly Still[],
): string | undefined {
  const text = textOf(stills);
  if (text === stored) return undefined;
  const [before, now] = [parse(stored), parse(text)];
  const names = [...new Set([...before.names, ...now.names])].filter((name) => name !== ALL);
  for (let i = 0; i < Math.max(before.rows.length, now.rows.length); i++) {
    const [old, next] = [before.rows[i], now.rows[i]];
    const step = (old ?? next)?.get("step") ?? NONE;
    if (!old || !next) return `step ${step}: only the ${old ? "stored" : "new"} run has it`;
    const other = names.filter((name) => (old.get(name) ?? NONE) !== (next.get(name) ?? NONE));
    if (other.length === 0) continue;
    const [first = NONE] = other;
    const exact = kept?.[i] && textOf(kept) === stored && stills[i];
    const what = exact
      ? firstOther((kept[i] as Still).state, exact.state)
      : `${first} was ${old.get(first) ?? NONE} and is ${next.get(first) ?? NONE}`;
    return `step ${step}: ${what}. Columns that differ: ${other.join(", ")}`;
  }
  return "the same values, but another form of the text";
}
