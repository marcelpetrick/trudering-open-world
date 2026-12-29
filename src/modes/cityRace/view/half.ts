// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: the display of one racer in their half: laps, clock and next gate, the big countdown, and
 * what their own keys do now. It stands in an element that belongs to the view, and its sizes follow
 * that element (half.css). Nothing here has an ID, because it is on the page twice.
 */
import type { Clock, HudState, KeyName, PromptId, Side } from "./contract";
import { maker, reveal, write } from "./page";
import { cityTexts } from "./texts";
import "./half.css";

export interface HalfModel {
  readonly side: Side;
  /** The keys of this racer. */
  readonly keyName: KeyName;
  readonly clock: Clock;
}

const KEY_OF = { enter: "enter", leave: "enter", garage: "garage" } as const satisfies Record<
  PromptId,
  Parameters<KeyName>[0]
>;

/** The big word, the line below it, and how the word looks; undefined when there is none. */
function wordOf({ big, racer: { status }, waiting }: HudState, keyName: KeyName) {
  const { hud } = cityTexts();
  if (big === "paused") return [hud.paused, hud.resume({ key: keyName("pause") }), "text"] as const;
  if (big === "start") return [hud.start, "", "start"] as const;
  if (big !== undefined) return [String(big), "", "count"] as const;
  if (status === "racing") return undefined;
  return [hud[status], waiting ? hud.waits : "", "text"] as const;
}

function nextOf({ begun, racer: { next }, checkpoints }: HudState): string {
  const { hud } = cityTexts();
  if (next) return hud.checkpoint({ next, all: checkpoints });
  return begun ? hud.finishLine : hud.startLine;
}

export function createHalf(parent: HTMLElement, { side, keyName, clock }: HalfModel) {
  const make = maker(parent.ownerDocument);
  const root = make("div", `race-half ${side}`);
  root.setAttribute("role", "group");
  const who = make("strong", "race-who");
  const bar = make("div", "race-bar");
  /** A small name and its value. */
  const fact = (look: string) => {
    const box = make("span", look);
    const [name, value] = [make("small"), make("b")];
    box.append(name, value);
    bar.append(box);
    return { box, name, value };
  };
  bar.append(who);
  const [laps, time, next] = [fact("race-laps"), fact("race-clock"), fact("race-next")];
  const big = make("div", "race-big");
  const [word, hint] = [make("p", "race-word"), make("p", "race-hint")];
  big.append(word, hint);
  const prompts = make("div", "race-prompts");
  const giveUp = make("div", "race-give-up");
  const [giveUpKey, giveUpText, held] = [make("kbd"), make("span"), make("progress")];
  giveUp.append(giveUpKey, giveUpText, held);
  const foot = make("div", "race-foot");
  foot.append(giveUp, prompts);
  root.append(bar, big, foot);
  parent.append(root);

  /** What the prompts say now. */
  let shown = "";
  function showPrompts(ids: readonly PromptId[]) {
    const { hud } = cityTexts();
    const lines = ids.map((id) => [keyName(KEY_OF[id]), hud.prompts[id]] as const);
    const now = JSON.stringify(lines);
    if (now === shown) return;
    shown = now;
    prompts.replaceChildren(
      ...lines.map(([key, text]) => {
        const line = make("p");
        line.append(make("kbd", "", key), make("span", "", text));
        return line;
      }),
    );
  }

  return {
    /** Once per picture. */
    show(state: HudState) {
      const { hud, sides } = cityTexts();
      const { racer } = state;
      const name = sides[side];
      if (who.textContent !== name) root.setAttribute("aria-label", hud.half({ name }));
      write(who, name);
      write(laps.name, hud.laps);
      write(laps.value, `${racer.laps}/${state.laps}`);
      write(time.name, hud.time);
      write(time.value, clock(racer.seconds ?? state.seconds));
      write(next.name, hud.next);
      write(next.value, nextOf(state));
      reveal(next.box, racer.status === "racing");

      const words = wordOf(state, keyName);
      reveal(big, words !== undefined);
      if (words) {
        write(word, words[0]);
        write(hint, words[1]);
        reveal(hint, words[1] !== "");
        word.setAttribute("data-kind", words[2]);
      }

      showPrompts(state.prompts);
      reveal(giveUp, racer.givingUp > 0);
      write(giveUpKey, keyName("giveUp"));
      write(giveUpText, hud.givingUp);
      held.setAttribute("value", String(Math.round(racer.givingUp * 50) / 50));
    },
    remove: () => root.remove(),
  };
}
export type Half = ReturnType<typeof createHalf>;
