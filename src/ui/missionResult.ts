// SPDX-License-Identifier: GPL-3.0-or-later
// The result of an errand (REQ-050): points, time, target time and the best five results. The box
// does not take the focus, so the game goes on. The status region of missionHud.ts announces it.
import type { MissionResult } from "../missions/director";
import type { HighScore } from "../missions/score";
import { ERRAND_NAMES, clock } from "./missionText";

/** The box shows this many of the ten stored results. */
const SHOWN = 5;

export interface MissionResultBox {
  /** Call it once per frame; undefined hides the box. */
  show(result: MissionResult | undefined, scores: readonly HighScore[]): void;
}

export function createMissionResult(parent: HTMLElement, onClose: () => void): MissionResultBox {
  const document = parent.ownerDocument;
  const make = (tag: string, text = "") => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  };
  const box = make("section");
  box.setAttribute("id", "mission-result");
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "Errand result");
  box.hidden = true;
  parent.append(box);

  function best(scores: readonly HighScore[], rank: number | undefined) {
    const list = make("ol");
    scores.slice(0, SHOWN).forEach(({ errand, place, points, seconds }, index) => {
      const item = make("li", `${points} · ${clock(seconds)} · ${ERRAND_NAMES[errand]}, ${place}`);
      if (index + 1 === rank) item.setAttribute("aria-current", "true");
      list.append(item);
    });
    return [make("h3", "Best results"), list];
  }

  function build(result: MissionResult, scores: readonly HighScore[]) {
    const { points, seconds, targetSeconds, rank } = result;
    const facts = make("dl");
    for (const [name, value] of [
      ["Points", String(points)],
      ["Time", clock(seconds)],
      ["Target time", targetSeconds > 0 ? clock(targetSeconds) : "–"],
    ] as const) {
      const row = make("div");
      row.append(make("dt", name), make("dd", value));
      facts.append(row);
    }
    const close = make("button", "Close");
    close.setAttribute("type", "button");
    close.addEventListener("click", onClose);
    const bar = make("div");
    bar.append(make("h2", "Errand done"), close);
    box.replaceChildren(bar, facts, ...(scores.length > 0 ? best(scores, rank) : []));
  }

  let shown: MissionResult | undefined;
  return {
    show(result, scores) {
      if (result === shown) return;
      shown = result;
      box.hidden = !result;
      if (result) build(result, scores);
    },
  };
}
