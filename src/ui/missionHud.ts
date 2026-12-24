// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The errand in the HUD (REQ-050): one line and one hint. Their place and look are in index.html.
 * The clock in the line is no live region. Events go to a status region of their own, which stays
 * in the page: a screen reader announces a new text only in a region that was there before.
 */
import type { MissionNews, MissionView } from "../missions/director";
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
  box.append(line, hint);
  const status = document.createElement("div");
  status.setAttribute("id", "mission-news");
  status.setAttribute("role", "status");
  header.append(box, status);
  for (const element of [box, line, hint]) element.hidden = true;
  let said: MissionNews | undefined;

  function write(element: HTMLElement, text: string) {
    if (element.textContent === text) return;
    element.textContent = text;
    element.hidden = text === "";
  }

  return {
    show(view, touch, atDoor) {
      write(line, missionText(view));
      write(hint, hintText(view, touch, atDoor));
      const empty = line.hidden && hint.hidden;
      if (box.hidden !== empty) box.hidden = empty;
      if (view.news === said) return;
      said = view.news;
      status.textContent = announcement(said, touch, atDoor);
    },
  };
}
