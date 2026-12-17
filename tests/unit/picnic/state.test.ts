// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { createCollider } from "../../../src/game/collision";
import {
  IDLE_PICNIC,
  beginPicnic,
  endPicnic,
  picnicMotion,
  stepPicnic,
  type PicnicState,
} from "../../../src/picnic/state";
import { picnicSite } from "../../../src/picnic/placement";

const site = () => picnicSite({ x: 0, z: 0, heading: 0 }, () => 0, createCollider([], []));
const start = () => beginPicnic(IDLE_PICNIC, "walk", site);
const run = (state: PicnicState, ticks: number) => {
  const sounds = [];
  for (let tick = 0; tick < ticks; tick++) {
    const next = stepPicnic(state);
    state = next.state;
    if (next.sound) sounds.push([tick + 1, next.sound]);
  }
  return { state, sounds };
};

describe("picnic clock", () => {
  it("kneels, unfolds over one second, sits and pours, then packs in under half a second", () => {
    const setup = start();
    expect(setup.phase).toBe("settingUp");
    expect(picnicMotion(setup)).toEqual({ deploy: 0, posture: 0, pour: 0 });
    expect(run(setup, 12).state.tick).toBe(12);
    expect(picnicMotion(run(setup, 12).state).deploy).toBe(0);
    expect(picnicMotion(run(setup, 42).state).deploy).toBe(0.5);
    expect(picnicMotion(run(setup, 72).state).deploy).toBe(1);
    expect(run(setup, 83).state.phase).toBe("settingUp");
    const { state: sitting, sounds } = run(setup, 84);
    expect(sitting.phase).toBe("sitting");
    expect(sounds).toEqual([[76, "clink"]]);
    expect(picnicMotion(sitting)).toEqual({ deploy: 1, posture: 1, pour: 0 });
    expect(run(sitting, 100).sounds).toEqual([[34, "pour"]]);
    expect(picnicMotion(run(sitting, 22).state).pour).toBe(0.5);
    expect(picnicMotion(run(sitting, 34).state).pour).toBe(1);
    expect(picnicMotion(run(sitting, 82).state).pour).toBeCloseTo(0.5);
    expect(picnicMotion(run(sitting, 120).state).pour).toBe(0);

    const packing = endPicnic(run(sitting, 34).state);
    expect(packing.phase).toBe("packing");
    expect(picnicMotion(packing)).toEqual({ deploy: 1, posture: 1, pour: 1 });
    expect(picnicMotion(run(packing, 2).state).pour).toBe(0);
    expect(run(packing, 27).state.phase).toBe("packing");
    expect(run(packing, 28)).toEqual({ state: IDLE_PICNIC, sounds: [] });
  });

  it("only starts on foot and lets a movement request reverse an incomplete setup", () => {
    expect(beginPicnic(IDLE_PICNIC, "car", site)).toBe(IDLE_PICNIC);
    expect(beginPicnic(IDLE_PICNIC, "fly", site)).toBe(IDLE_PICNIC);
    expect(endPicnic(IDLE_PICNIC)).toBe(IDLE_PICNIC);
    expect(stepPicnic(IDLE_PICNIC)).toEqual({ state: IDLE_PICNIC });
    expect(endPicnic(start())).toBe(IDLE_PICNIC);
    const setup = run(start(), 42).state;
    const packing = endPicnic(setup);
    expect(picnicMotion(packing)).toEqual(picnicMotion(setup));
    expect(beginPicnic(packing, "walk", site)).toBe(packing);
    expect(endPicnic(packing)).toBe(packing);
    expect(run(packing, 14).state).toBe(IDLE_PICNIC);
    expect(picnicMotion(IDLE_PICNIC)).toEqual({ deploy: 0, posture: 0, pour: 0 });
  });
});
