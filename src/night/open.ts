// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-075: everything that only the night needs; it loads when the night is chosen. */
import { Color, Group, type WebGLRenderer } from "three";
import { starCredit } from "./credits";
import { NIGHT, TRUDERING } from "./directions";
import { createNightDome } from "./dome";
import { createLamps, type LampSources } from "./lamps";
import { moonOf } from "./moon";
import { moonlight } from "./moonlight";
import { createStars } from "./starField";
import { loadStars } from "./stars";

export interface NightHost {
  /** Fetches a file beside the game. Without the stars the sky has the moon alone. */
  readonly load: (file: string) => Promise<ArrayBuffer>;
  readonly missing: (text: string) => void;
  readonly renderer: WebGLRenderer;
  /** What has lamps; nothing until the world is there. */
  readonly lampSources: () => LampSources | undefined;
}

export async function openNight({ load, missing, renderer, lampSources }: NightHost) {
  const { stars, problem } = await loadStars(() => load(starCredit.file));
  const moon = moonOf(NIGHT, TRUDERING);
  const light = moonlight(moon);
  const sky = new Group();
  sky.name = "night";
  sky.add(createNightDome(moon, new Color().setHex(light.haze as number)));
  const lamps = createLamps(renderer, lampSources);
  lamps.prepare(renderer);
  sky.add(lamps.glow);
  if (problem) missing(problem);
  else sky.add(createStars(stars, moon));
  return { sky, light, lamps };
}
