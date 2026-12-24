// SPDX-License-Identifier: GPL-3.0-or-later
// What the HUD and a screen reader say about an errand (REQ-050). Pure texts; the names of the
// places come from the map and are shown as plain text only.
import type { MissionNews, MissionView } from "../missions/director";
import type { ErrandId } from "../missions/errands";

export const ERRAND_NAMES: Readonly<Record<ErrandId, string>> = {
  bread: "Bread",
  groceries: "Groceries",
  medicine: "Medicine",
  school: "Lunch box",
};

/** Whole seconds as minutes and seconds, for example 1:23. */
export function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function distance(metres: number): string {
  const whole = Math.round(metres);
  return whole < 1000 ? `${whole} m` : `${(metres / 1000).toFixed(1)} km`;
}

/** The short line in the HUD; empty while there is nothing to do. */
export function missionText({ phase, errand, target, seconds, metres }: MissionView): string {
  if (phase === "offered" && errand) return errand.text;
  if (phase !== "running" || !errand || !target) return "";
  const parts = [`${ERRAND_NAMES[errand.id]} → ${target.name}`, clock(seconds)];
  return [...parts, ...(metres === undefined ? [] : [distance(metres)])].join(" · ");
}

/** The label of the touch button for the errands; undefined hides it. */
export function errandButton({ phase }: MissionView): "Errand" | "Stop" | undefined {
  if (phase === "offered") return "Errand";
  return phase === "running" ? "Stop" : undefined;
}

/**
 * What the player can press now: a key, or a button on a touch screen. At a house door E opens the
 * door (REQ-065, src/inside/doorKey.ts), so it is not offered for the errand there.
 */
export function hintText(
  { phase, confirming, workshop }: MissionView,
  touch: boolean,
  atDoor = false,
): string {
  const free = touch || !atDoor;
  if (free && phase === "offered") return touch ? "Tap Errand to accept" : "Press E to accept";
  if (free && confirming) return `${touch ? "Tap Stop" : "Press E"} again to stop the errand`;
  return workshop ? `${touch ? "Tap Paint" : "Press C"} to paint the car` : "";
}

/** The sentence for a screen reader; it is read out once per event. */
export function announcement(
  news: MissionNews | undefined,
  touch: boolean,
  atDoor = false,
): string {
  const key = atDoor ? "Step away from the door and press E" : "Press E";
  switch (news?.kind) {
    case undefined:
      return "";
    case "offer":
      return `New errand: ${news.errand.text} ${touch ? "Tap Errand" : key} to accept.`;
    case "start":
      return `The errand has started. Next: ${news.target.name}.`;
    case "checkpoint":
      return `${news.name} reached. Next: ${news.next.name}.`;
    case "confirm":
      return `${touch ? "Tap Stop" : key} again within 3 seconds to stop the errand.`;
    case "aborted":
      return "The errand has stopped.";
    case "finished":
      return `Errand done in ${clock(news.result.seconds)}: ${news.result.points} points.`;
    case "workshop":
      return `${news.place.name} can paint your car. ${touch ? "Tap Paint" : "Press C"} to choose a colour.`;
  }
}
