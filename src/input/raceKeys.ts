// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the keys of red and blue on one keyboard. While it runs, this reader stands before every
 * other one of the page: a key of the race goes to its racer, and no other key does anything in the
 * game. It loads with the race.
 */
import type { LiveActions } from "../game/actions";
import { ACTIVATE } from "./keys";
import { ownKeys } from "./keyStore";
import type { OwnId } from "./keyTable";

export const RACE_SETS = ["red", "blue"] as const;
export type RaceSet = (typeof RACE_SETS)[number];

export interface RaceKeysOptions {
  /** A key of a racer goes down or up; a key that repeats is told once. */
  readonly key: (set: RaceSet, id: OwnId, isDown: boolean) => void;
  /** Esc. True when the race does something with it; else it stays with the page. */
  readonly pause: () => boolean;
  /** No key is down any more: the window has lost the focus, or nobody sees it. */
  readonly lost: () => void;
}

/** Somebody types a name, and the page has to get the letters. */
const typing = ({ target }: Event) => target instanceof HTMLInputElement;
/** Enter and Space press a button that has the focus. */
const pressesButton = ({ target, code }: KeyboardEvent) =>
  target instanceof HTMLButtonElement && ACTIVATE.some((key) => key === code);

/** Those that work once at the press: a key that is still down when the race goes on does not count. */
const ONCE: ReadonlySet<OwnId> = new Set(["enter", "use", "fire"]);

export function createRaceKeys(page: Window, { key, pause, lost }: RaceKeysOptions) {
  /** The keys that are down, and what each of them does. */
  const down = new Map<string, readonly [set: RaceSet, id: OwnId]>();
  /** Those that were down while somebody held the system key: a repeat counts later. */
  const missed = new Set<string>();
  const stop = new AbortController();
  const options = { capture: true, signal: stop.signal };

  function press(event: KeyboardEvent) {
    const { code, repeat } = event;
    if (typing(event) || pressesButton(event)) return;
    if (code === "Escape") {
      if (!repeat && !pause()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    // The system key belongs to the system. macOS never says that another key goes up while it is down,
    // so a racer would drive on without a hand on the keyboard. What is down already goes up for that too.
    if (event.metaKey) {
      for (const [held, [, id]] of [...down]) {
        release({ code: held });
        if (!ONCE.has(id)) missed.add(held);
      }
      missed.add(code);
      return;
    }
    // The sound has one key for all.
    if (ownKeys().actionOf("red", code) === "sound") return;
    const set = RACE_SETS.find((one) => ownKeys().actionOf(one, code));
    // Ctrl and Alt lie beside the keys of the race. A slip of one racer takes no key from the other, and
    // Ctrl+S or Alt with an arrow does nothing in the browser. All that is no key of the race stays there.
    if (!set && (event.ctrlKey || event.altKey)) return;
    event.stopImmediatePropagation();
    if (!set) return;
    // The page neither scrolls nor goes back.
    event.preventDefault();
    const isNew = !repeat || missed.delete(code);
    if (!isNew || down.has(code)) return;
    const id = ownKeys().actionOf(set, code) as OwnId;
    down.set(code, [set, id]);
    key(set, id, true);
  }
  function release({ code }: Pick<KeyboardEvent, "code">) {
    missed.delete(code);
    const held = down.get(code);
    if (!held) return;
    down.delete(code);
    key(...held, false);
  }
  function letGo() {
    for (const code of [...down.keys(), ...missed]) release({ code });
    lost();
  }

  page.addEventListener("keydown", press, options);
  page.addEventListener("keyup", release, options);
  page.addEventListener("blur", letGo, options);
  page.document.addEventListener(
    "visibilitychange",
    () => {
      if (page.document.hidden) letGo();
    },
    options,
  );
  return {
    /** What a racer holds down now. */
    held: (set: RaceSet): readonly OwnId[] =>
      [...down.values()].flatMap(([one, id]) => (one === set ? [id] : [])),
    /** The page has its keys again. */
    stop: () => {
      stop.abort();
    },
  };
}
export type RaceKeys = ReturnType<typeof createRaceKeys>;

/** Hands the keys of a racer to their player; the key of the boost also runs on foot (A-412). */
export function steer(actions: Pick<LiveActions, "act">, id: OwnId, isDown: boolean) {
  actions.act(id, isDown);
  if (id === "boost") actions.act("run", isDown);
}

/** The race goes on: what the racer holds down since before counts from here on. */
export function resume(actions: Pick<LiveActions, "act">, held: readonly OwnId[]) {
  for (const id of held) if (!ONCE.has(id)) steer(actions, id, true);
}
