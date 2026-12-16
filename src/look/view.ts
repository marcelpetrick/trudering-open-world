// SPDX-License-Identifier: GPL-3.0-or-later

type Triple = [number, number, number];

/** A fixed camera for screenshots and before/after comparisons. */
export interface View {
  position: Triple;
  target: Triple;
}

/** Reads `?view=x,y,z,tx,ty,tz` (metres, world space) from a page's query string. */
export function parseView(search: string): View | undefined {
  const value = new URLSearchParams(search).get("view");
  if (value === null) return undefined;
  const parts = value.split(",");
  const numbers = parts.map((part) => (part.trim() === "" ? NaN : Number(part)));
  if (numbers.length !== 6 || !numbers.every(Number.isFinite)) return undefined;
  const [x, y, z, tx, ty, tz] = numbers as [number, number, number, number, number, number];
  return { position: [x, y, z], target: [tx, ty, tz] };
}
