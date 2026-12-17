// SPDX-License-Identifier: GPL-3.0-or-later
import type { Mode } from "../game/mode";
import type { PicnicSite } from "./placement";

export type PicnicSound = "clink" | "pour";
export type PicnicState =
  | { readonly phase: "idle"; readonly tick: 0 }
  | {
      readonly phase: "settingUp" | "sitting" | "packing";
      readonly tick: number;
      readonly site: PicnicSite;
      readonly pourOnPack: number;
    };

export const IDLE_PICNIC = { phase: "idle", tick: 0 } as const;
const SETUP_TICKS = 84;
const POUR_END = 94;
const PACK_RATE = 3;

export function beginPicnic(state: PicnicState, mode: Mode, site: () => PicnicSite): PicnicState {
  return state.phase === "idle" && mode === "walk"
    ? { phase: "settingUp", tick: 0, site: site(), pourOnPack: 0 }
    : state;
}

export function endPicnic(state: PicnicState): PicnicState {
  if (state.phase === "idle" || state.phase === "packing") return state;
  if (state.phase === "settingUp" && state.tick === 0) return IDLE_PICNIC;
  return {
    ...state,
    phase: "packing",
    tick: state.phase === "sitting" ? SETUP_TICKS : state.tick,
    pourOnPack: picnicMotion(state).pour,
  };
}

export function stepPicnic(state: PicnicState): { state: PicnicState; sound?: PicnicSound } {
  if (state.phase === "idle") return { state };
  if (state.phase === "packing") {
    const tick = state.tick - PACK_RATE;
    return { state: tick > 0 ? { ...state, tick } : IDLE_PICNIC };
  }
  const tick = state.tick + 1;
  if (state.phase === "settingUp") {
    if (tick >= SETUP_TICKS) return { state: { ...state, phase: "sitting", tick: 0 } };
    return tick === 76
      ? { state: { ...state, tick }, sound: "clink" }
      : { state: { ...state, tick } };
  }
  if (tick > POUR_END) return { state };
  return tick === 34 ? { state: { ...state, tick }, sound: "pour" } : { state: { ...state, tick } };
}

const unit = (value: number) => Math.min(1, Math.max(0, value));

export function picnicMotion(state: PicnicState) {
  if (state.phase === "sitting") {
    return {
      deploy: 1,
      posture: 1,
      pour: unit(Math.min((state.tick - 10) / 24, (POUR_END - state.tick) / 24)),
    };
  }
  return {
    deploy: unit((state.tick - 12) / 60),
    posture: state.tick / SETUP_TICKS,
    pour: state.phase === "packing" ? state.pourOnPack * unit((state.tick - 78) / 6) : 0,
  };
}
