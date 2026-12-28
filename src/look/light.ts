// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-079: the light of the world as one state. The shadows, the sky, the rooms and the paint of the
 * cars read it, so all of them have the same sun. Whoever keeps something made from it compares
 * `version` and makes it again after a change. REQ-075: at night the same light comes from the moon.
 */
interface Direction {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface LightState {
  /** From the middle of the shadows to the light of the sun (m): x east, y up, z south. */
  readonly toSun: Direction;
  /** Colours as sRGB hex. */
  readonly sunColour: number;
  readonly skyColour: number;
  /** What the ground throws back from below. */
  readonly groundColour: number;
  /** Strength as a share of the day: 1 is the day. The quality sets what that is (atmosphere.ts). */
  readonly sun: number;
  readonly sky: number;
  /** The haze far away and the horizon behind it (sRGB hex); undefined: as the sky of the day has it. */
  readonly haze: number | undefined;
  /** The exposure as a share of the day. */
  readonly exposure: number;
  /** How bright a thing is that no light falls on, such as a sign or smoke, as a share of the day. */
  readonly unlit: number;
  /** How strongly lamps, headlights and windows shine: 0 by day, 1 at night. */
  readonly lamps: number;
}

/** A clear summer afternoon with the sun in the south-west, 55° high (owner, 2026-12-26). */
export const DAY: LightState = {
  toSun: { x: -85, y: 145, z: 55 },
  sunColour: 0xffebd0,
  skyColour: 0xe6ecf4,
  groundColour: 0x8f7f62,
  sun: 1,
  sky: 1,
  haze: undefined,
  exposure: 1,
  unlit: 1,
  lamps: 0,
};

/** `unlit` of now as a uniform. Give this object to the shader of a thing that no light falls on. */
export const unlit = { value: DAY.unlit };

let now = DAY;
let version = 0;

export const light = {
  get now(): LightState {
    return now;
  },
  /** Another number after each change. */
  get version(): number {
    return version;
  },
  set(change: Partial<LightState>): void {
    now = { ...now, ...change };
    version += 1;
    unlit.value = now.unlit;
  },
};
