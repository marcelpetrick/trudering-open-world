// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the start screen of the city race: who is red and who is blue with their keys, a test of the
 * keyboard, Start for both, and the best times. It reads no key itself: the reader of the keys
 * (src/input) tells it with `key` which key of whom goes down or up.
 */
import {
  RACE_KEYS,
  SIDES,
  type Both,
  type Clock,
  type KeyName,
  type RaceKey,
  type Side,
  type TimeRow,
} from "./contract";
import { reveal, write, type Make } from "./page";
import { button, createScreen, timesList } from "./screen";
import { cityTexts } from "./texts";

/** Why the race is not possible here. */
export type Problem = "touch" | "small" | "load";
/** The smallest window for two pictures, in pixels of the page. */
const SMALLEST = { width: 900, height: 600 } as const;

/** What the page itself is not right for; `load` comes from the one who loads the race. */
export function problemOf(page: {
  readonly touch: boolean;
  readonly width: number;
  readonly height: number;
}): Problem | undefined {
  if (page.touch) return "touch";
  return page.width < SMALLEST.width || page.height < SMALLEST.height ? "small" : undefined;
}

/** So long (ms) a racer holds the key to start. A short press only tests the key. */
export const HOLD_MS = 1000;
/** The key that starts the race is the one that gets into a vehicle. */
const START: RaceKey = "enter";

export interface StartModel {
  readonly keyNames: Both<KeyName>;
  readonly problem: () => Problem | undefined;
  readonly times: () => readonly TimeRow[];
  readonly clock: Clock;
  readonly onStart: () => void;
  readonly onBack: () => void;
}

type KeyId = `${Side}.${RaceKey}`;

export function createStartScreen(container: HTMLElement, model: StartModel) {
  const { keyNames, problem, onStart, onBack } = model;
  /** The keys that are down now, and those that have arrived so far. */
  const down = new Set<KeyId>();
  const arrived = new Set<KeyId>();
  const caps = new Map<KeyId, HTMLElement>();
  const holds = new Map<Side, ReturnType<typeof setTimeout>>();
  /** What changes while the screen is open. */
  let live: { together: HTMLElement; alert: HTMLElement; go: HTMLButtonElement } | undefined;

  function racer(make: Make, side: Side) {
    const { sides, start } = cityTexts();
    const box = make("section", side);
    box.append(make("h3", "", sides[side]));
    for (const action of RACE_KEYS) {
      const row = make("p", "race-key");
      row.append(make("kbd", "", keyNames[side](action)), make("span", "", start.actions[action]));
      caps.set(`${side}.${action}`, row);
      box.append(row);
    }
    return box;
  }

  const screen = createScreen(container, {
    look: "race-start",
    onEscape: onBack,
    fill(make) {
      const { start, course } = cityTexts();
      const alert = make("p", "race-problem");
      alert.setAttribute("role", "alert");
      const keys = make("div", "race-keys");
      const best = make("section", "race-best");
      best.append(
        make("h3", "", start.best),
        make("p", "race-course", course),
        timesList(make, model.times(), model.clock),
      );
      keys.append(...SIDES.map((side) => racer(make, side)), best);
      const test = make("section", "race-test");
      const together = make("strong", "race-together");
      test.append(
        make("h3", "", start.testTitle),
        together,
        ...[start.test, start.drops, start.sticky].map((text) => make("p", "", text)),
      );
      const go = button(make, start.go, begin, "race-go");
      const hold = make("span", "race-hold");
      hold.append(
        make("span", "", start.hold),
        ...SIDES.map((side) => make("kbd", side, keyNames[side](START))),
      );
      const foot = make("div", "race-buttons");
      foot.append(button(make, start.back, onBack), hold, go);
      live = { together, alert, go };
      light();
      refresh();
      return { title: start.title, content: [make("p", "", start.intro), alert, keys, test, foot] };
    },
  });

  /** Shows which keys are down now, and which ones have arrived. */
  function light() {
    for (const [id, cap] of caps)
      cap.setAttribute("data-key", down.has(id) ? "down" : arrived.has(id) ? "seen" : "new");
    if (live) write(live.together, cityTexts().start.together({ keys: down.size }));
  }
  /** Says whether the race is possible now: also after each change of the window. */
  function refresh() {
    if (!live) return;
    const why = problem();
    write(live.alert, why ? cityTexts().start[why] : "");
    reveal(live.alert, why !== undefined);
    live.go.disabled = why !== undefined;
  }
  function begin() {
    if (problem() === undefined) onStart();
  }

  function release(side: Side) {
    clearTimeout(holds.get(side));
    holds.delete(side);
  }
  /** No key is down any more: the window has lost the focus. */
  function letGo() {
    SIDES.forEach(release);
    down.clear();
    light();
  }

  return {
    open() {
      arrived.clear();
      letGo();
      screen.open();
    },
    /** A key of a racer goes down or up. */
    key(side: Side, action: RaceKey, isDown: boolean) {
      const id = `${side}.${action}` as const;
      if (isDown === down.has(id)) return;
      if (isDown) {
        down.add(id);
        arrived.add(id);
        if (action === START) holds.set(side, setTimeout(begin, HOLD_MS));
      } else {
        down.delete(id);
        if (action === START) release(side);
      }
      light();
    },
    letGo,
    refresh,
    close() {
      letGo();
      screen.close();
    },
    remove: screen.remove,
  };
}
export type StartScreen = ReturnType<typeof createStartScreen>;
