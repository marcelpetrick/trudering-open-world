// SPDX-License-Identifier: GPL-3.0-or-later
// What the HUD and a screen reader say about an errand (REQ-050). Pure texts; the names of the
// places come from the map and are shown as plain text only.
import type { MissionNews, MissionView } from "../missions/director";
import type { Checkpoint, Errand } from "../missions/errands";
import { numbers, say } from "../text/language";

/** Whole seconds as minutes and seconds, for example 1:23. */
export function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export function distance(metres: number): string {
  const whole = Math.round(metres);
  return whole < 1000 ? `${whole} m` : `${numbers().num(metres / 1000, 1)} km`;
}

/** What the player has to do, as a sentence. */
export const taskText = ({ id, place }: Errand) => say().mission.tasks[id]({ place: place.name });

/** The name of a checkpoint; the start of the errand has none on the map. */
export const nameOf = ({ kind, name }: Checkpoint) => (kind === "home" ? say().mission.home : name);

/** The short line in the HUD; empty while there is nothing to do. */
export function missionText({ phase, errand, target, seconds, metres }: MissionView): string {
  if (phase === "offered" && errand) return taskText(errand);
  if (phase !== "running" || !errand || !target) return "";
  const parts = [`${say().mission.names[errand.id]} → ${nameOf(target)}`, clock(seconds)];
  return [...parts, ...(metres === undefined ? [] : [distance(metres)])].join(" · ");
}

/** What the touch button for the errands does now; undefined hides it. */
export function errandButton({ phase }: MissionView): "accept" | "stop" | undefined {
  if (phase === "offered") return "accept";
  return phase === "running" ? "stop" : undefined;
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
  const { accept, stop, paint } = say().mission;
  const by = touch ? "touch" : "keys";
  const free = touch || !atDoor;
  if (free && phase === "offered") return accept[by];
  if (free && confirming) return stop[by];
  return workshop ? paint[by] : "";
}

/** The sentence for a screen reader; it is read out once per event. */
export function announcement(
  news: MissionNews | undefined,
  touch: boolean,
  atDoor = false,
): string {
  const texts = say().mission.news;
  const by = touch ? "touch" : "keys";
  const errandBy = atDoor && !touch ? "door" : by;
  switch (news?.kind) {
    case undefined:
      return "";
    case "offer":
      return texts.offer[errandBy]({ task: taskText(news.errand) });
    case "start":
      return texts.start({ next: nameOf(news.target) });
    case "checkpoint":
      return texts.reached({ place: news.name, next: nameOf(news.next) });
    case "confirm":
      return texts.confirm[errandBy];
    case "aborted":
      return texts.stopped;
    case "finished":
      return texts.done({ time: clock(news.result.seconds), points: news.result.points });
    case "workshop":
      return texts.workshop[by]({ place: news.place.name });
  }
}
