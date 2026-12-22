// SPDX-License-Identifier: GPL-3.0-or-later
import type { Painter } from "../../../src/street/signFaces";

export type Call = [string, ...unknown[]];

/** A 2D context stand-in that records every drawing call. */
export function fakeContext(): Painter & { calls: Call[] } {
  const calls: Call[] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  return {
    calls,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "center",
    textBaseline: "middle",
    clearRect: record("clearRect"),
    beginPath: record("beginPath"),
    closePath: record("closePath"),
    moveTo: record("moveTo"),
    lineTo: record("lineTo"),
    arc: record("arc"),
    fill: record("fill"),
    stroke: record("stroke"),
    fillRect: record("fillRect"),
    fillText: record("fillText"),
  };
}

export function fakeCanvas<T extends Painter = Painter>(
  context: T | null = fakeContext() as Painter as T,
) {
  return { width: 0, height: 0, getContext: () => context };
}
