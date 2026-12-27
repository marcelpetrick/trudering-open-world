// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-006, REQ-015: the live side of the table of keys and touch buttons (actionTable.ts). Each part of
 * the game gives the work of its actions, also a late one. A press reaches it only in a seat of the
 * action, and only while it is allowed; a key repeat and a finger that stays down are no press. An
 * action that is held gets exactly one release for its press, whatever ends it.
 */
import {
  actionOf,
  actionOfButton,
  rowOf,
  spotsOf,
  type ActionId,
  type BuiltId,
  type ButtonText,
  type TouchButton,
  type TouchGroup,
} from "./actionTable";
import type { TouchInput } from "./input";
import type { Seat } from "./play";

export interface ActionWork {
  /** At the press; `button` is that of the touch layer, or undefined for a key. */
  press?(button?: TouchButton): void;
  /** At the end of a held action: the key or the finger goes up, a dialog opens, the seat changes. */
  release?(): void;
  /** Asked at each press, in each step of a held action, and for the touch button. Default: yes. */
  allowed?(): boolean;
  /** Whether a touch button shows, when that is less than `allowed`: the key works all the same. */
  button?(button: TouchButton): boolean;
  /** What stands on a button now, when that changes; undefined for the text of the table. */
  text?(button: TouchButton): ButtonText | undefined;
}

export interface ShownButton {
  readonly button: TouchButton;
  readonly text: ButtonText;
}

/** What a feature gets. */
export interface Actions {
  /** Joins an action with its work. The result takes it away again, for example when a part goes off. */
  give(id: BuiltId, work: ActionWork): () => void;
  /** True while a `held` action goes on. */
  held(id: ActionId): boolean;
  /** The codes of the keys that are down, for the rules of input.ts. */
  readonly pressed: ReadonlySet<string>;
}

export interface ActionsOptions {
  readonly seat: () => Seat;
  /** The police hold the player. */
  readonly held: () => boolean;
}

export function createActions({ seat, held: caught }: ActionsOptions) {
  const works = new Map<ActionId, ActionWork>();
  /** The held actions that go on: the seat where each began, and the keys and buttons on it. */
  const going = new Map<ActionId, { readonly seat: Seat; readonly on: Set<string> }>();
  const pressed = new Set<string>();
  const touched: { stick: TouchInput["stick"]; held: Set<TouchButton> } = {
    stick: { x: 0, y: 0 },
    held: new Set(),
  };

  function ready(id: ActionId): boolean {
    const { press, seats, free } = rowOf(id);
    const work = works.get(id);
    if (!work && press !== "read") return false;
    return seats.includes(seat()) && !(free && caught()) && work?.allowed?.() !== false;
  }
  const goesOn = (id: ActionId) => going.get(id)?.seat === seat() && ready(id);

  function end(id: ActionId) {
    if (going.delete(id)) works.get(id)?.release?.();
  }
  function begin(id: ActionId, from: string, button?: TouchButton) {
    const now = going.get(id);
    if (now) {
      now.on.add(from);
      return;
    }
    if (!ready(id)) return;
    if (rowOf(id).press === "held") going.set(id, { seat: seat(), on: new Set([from]) });
    works.get(id)?.press?.(button);
  }
  function lift(from: string) {
    for (const [id, { on }] of going) if (on.delete(from) && on.size === 0) end(id);
  }

  return {
    pressed,
    /** The stick, and the buttons under a finger that input.ts reads. */
    touched,
    give(id: BuiltId, work: ActionWork) {
      end(id);
      works.set(id, work);
      return () => {
        if (works.get(id) !== work) return;
        end(id);
        works.delete(id);
      };
    },
    held: goesOn,
    /** A key of the game goes down, or repeats. */
    down(code: string, repeat: boolean) {
      const id = actionOf(code, seat());
      const press = id && rowOf(id).press;
      if (id && press !== "read" && !repeat) begin(id, code);
      if (press !== "once") pressed.add(code);
    },
    up(code: string) {
      pressed.delete(code);
      lift(code);
    },
    touch(button: TouchButton, down: boolean) {
      const id = actionOfButton(button);
      if (rowOf(id).press === "read") {
        if (down) touched.held.add(button);
        else touched.held.delete(button);
      } else if (down) begin(id, button, button);
      else lift(button);
    },
    /** Once per picture, before anything reads the keys: ends what may not go on. */
    step() {
      for (const id of going.keys()) if (!goesOn(id)) end(id);
    },
    /** Lets go of every key: the window lost the focus, or a dialog opens. */
    clear() {
      pressed.clear();
      for (const id of going.keys()) end(id);
    },
    /** The buttons of a group that show now, with their texts. */
    shown(group: TouchGroup): readonly ShownButton[] {
      const taken = new Set<string>();
      return spotsOf(group).flatMap(({ button, action, cell, text }) => {
        const work = works.get(action);
        if (taken.has(cell) || !ready(action) || work?.button?.(button) === false) return [];
        taken.add(cell);
        return { button, text: work?.text?.(button) ?? text };
      });
    },
  };
}
export type LiveActions = ReturnType<typeof createActions>;
