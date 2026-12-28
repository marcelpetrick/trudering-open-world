// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-075: everything that only the night needs; it loads when the night is chosen. */
import { Color, Group } from "three";
import { starCredit } from "./credits";
import { NIGHT, TRUDERING } from "./directions";
import { createNightDome } from "./dome";
import { moonOf } from "./moon";
import { moonlight } from "./moonlight";
import { createStars } from "./starField";
import { loadStars } from "./stars";

/** `load` fetches a file beside the game. Without the stars the sky has the moon alone. */
export async function openNight(
  load: (file: string) => Promise<ArrayBuffer>,
  missing: (text: string) => void,
) {
  const { stars, problem } = await loadStars(() => load(starCredit.file));
  const moon = moonOf(NIGHT, TRUDERING);
  const light = moonlight(moon);
  const sky = new Group();
  sky.name = "night";
  sky.add(createNightDome(moon, new Color().setHex(light.haze as number)));
  if (problem) missing(problem);
  else sky.add(createStars(stars, moon));
  return { sky, light };
}
