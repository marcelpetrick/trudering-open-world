// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The errand in the HUD (REQ-050): one line and one hint. Their place and look are in index.html.
 * The clock in the line is no live region. Events go to a status region of their own, which stays
 * in the page: a screen reader announces a new text only in a region that was there before.
 */
import type { MissionNews, MissionView } from "../missions/director";
import { say, type Texts } from "../text/language";
import { announcement, hintText, missionText } from "./missionText";

export interface MissionHud {
  /**
   * Call it once per frame; `touch` names the touch buttons instead of the keys. `atDoor`: E opens
   * a house door now (REQ-065).
   */
  show(view: MissionView, touch: boolean, atDoor?: boolean): void;
}

export function createMissionHud(header: HTMLElement): MissionHud {
  const document = header.ownerDocument;
  const box = document.createElement("div");
  box.setAttribute("id", "mission");
  const line = document.createElement("p");
  const hint = document.createElement("p");
  // On a touch screen the question whether to stop covers the line and the hint. They keep the height
  // of the box, so the Stop button does not move away from the finger.
  const ask = document.createElement("p");
  ask.className = "ask";
  box.append(line, hint, ask);
  const status = document.createElement("div");
  status.setAttribute("id", "mission-news");
  status.setAttribute("role", "status");
  header.append(box, status);
  for (const element of [box, line, hint, ask]) element.hidden = true;
  let said: MissionNews | undefined;
  let language: Texts | undefined;

  function write(element: HTMLElement, text: string) {
    if (element.textContent === text) return;
    element.textContent = text;
    element.hidden = text === "";
  }

  return {
    show(view, touch, atDoor) {
      write(line, missionText(view));
      const asks = touch && view.confirming;
      write(hint, hintText(asks ? { ...view, confirming: false } : view, touch, atDoor));
      write(ask, asks ? hintText(view, touch) : "");
      const empty = line.hidden && hint.hidden;
      if (box.hidden !== empty) box.hidden = empty;
      if (view.news === said && say() === language) return;
      said = view.news;
      language = say();
      status.textContent = announcement(said, touch, atDoor);
    },
  };
}
