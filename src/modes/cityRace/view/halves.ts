// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-104: the page of the race: a box over each half of the picture with its display, and the line. */
import type { Both, Clock, HudState, KeyName } from "./contract";
import { SIDES } from "./contract";
import { createDivider } from "./divider";
import { createHalf } from "./half";
import { maker } from "./page";
import "./halves.css";

/** The page has this class while two play; the display of one player is away then. */
const TWO = "two-players";

export function createHalves(body: HTMLElement, keyNames: Both<KeyName>, clock: Clock) {
  const make = maker(body.ownerDocument);
  body.classList.add(TWO);
  const boxes = SIDES.map((side) => make("div", `race-view ${side}`));
  body.append(...boxes);
  // REQ-104: the banner of a chase stands in the half of whom the police want.
  const banner = body.querySelector("#police-banner");
  if (banner) boxes[0]?.append(banner);
  createDivider(body);
  const halves = SIDES.map((side, at) =>
    createHalf(boxes[at] as HTMLElement, { side, keyName: keyNames[side], clock }),
  );
  return {
    boxes,
    show(at: number, state: HudState) {
      halves[at]?.show(state);
    },
  };
}
