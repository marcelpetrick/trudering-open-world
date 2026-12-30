// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-006, REQ-015: the live side of the table of keys and touch buttons (actionTable.ts). Each part of
 * the game gives the work of its actions, also a late one. A press reaches it only in a seat of the
 * action, and only while it is allowed; a key repeat and a finger that stays down are no press. An
 * action that is held gets exactly one release for its press, whatever ends it.
 */
import { ownKeys } from "../input/keyStore";
import type { OwnId } from "../input/keyTable";
import {
  ACTIONS,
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
import { createShortTap } from "./shortTap";

export interface ActionWork {
  /** At the press; `button` is that of the touch layer, or undefined for a key. */
  press?(button?: TouchButton): void;
  /** At the end of a held action: the key or the finger goes up, a dialog opens, the seat changes. */
  release?(): void;
  /** Asked at each press, in each step of a held action, and for the touch button. Default: yes. */
  allowed?(): boolean;
  /** For a `tap`: whether a short press counts now. Default: no, so that the key walks at once. */
  tap?(): boolean;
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
  /** The stick, and the buttons under a finger that input.ts reads. */
  readonly touched: TouchInput;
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

  const tap = createShortTap();
  /** The key that is a tap or a step, until it goes up. */
  let tapped: { readonly id: ActionId; readonly code: string } | undefined;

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
  /** Nothing else moves the player, so a short press may mean something else. */
  const still = () =>
    pressed.size + touched.held.size === 0 && touched.stick.x === 0 && touched.stick.y === 0;
  /** The key is no tap: with another key it walks at once. */
  function endTap(walks: boolean) {
    if (tapped && walks) pressed.add(tapped.code);
    tapped = undefined;
    tap.end();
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
    /** A key of the game goes down at `time` (ms), or repeats; without a time it is no tap. */
    down(code: string, repeat: boolean, time: number | undefined) {
      if (tapped?.code === code) return;
      if (!repeat) {
        endTap(true);
        const short = ownKeys().tapAt(code);
        if (short && time !== undefined && still() && ready(short) && works.get(short)?.tap?.()) {
          tapped = { id: short, code };
          tap.down(time);
          return;
        }
      }
      const id = ownKeys().rowAt(code, seat());
      const press = id && rowOf(id).press;
      if (id && press !== "read" && !repeat) begin(id, code);
      if (press !== "once") pressed.add(code);
    },
    up(code: string, time: number) {
      if (tapped?.code === code) {
        const { id } = tapped;
        if (tap.up(time) && ready(id)) works.get(id)?.press?.();
        endTap(false);
      }
      pressed.delete(code);
      lift(code);
    },
    /**
     * REQ-104: an action by its name, for a player whose keys are not those of a player alone
     * (src/input/raceKeys.ts). The rules of input.ts find the name among the pressed keys.
     */
    act(id: OwnId, down: boolean) {
      if (!down) {
        pressed.delete(id);
        lift(id);
        return;
      }
      pressed.add(id);
      if (id in ACTIONS && rowOf(id as ActionId).press !== "read") begin(id as ActionId, id);
    },
    touch(button: TouchButton, down: boolean) {
      const id = actionOfButton(button);
      if (rowOf(id).press === "read") {
        if (down) touched.held.add(button);
        else touched.held.delete(button);
      } else if (down) begin(id, button, button);
      else lift(button);
    },
    /** Once per picture, before anything reads the keys: ends what may not go on. `now` in ms. */
    step(now: number) {
      if (tapped && tap.tick(now)) pressed.add(tapped.code);
      for (const id of going.keys()) if (!goesOn(id)) end(id);
    },
    /** Lets go of every key: the window lost the focus, or a dialog opens. */
    clear() {
      endTap(false);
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
