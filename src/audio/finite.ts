// SPDX-License-Identifier: GPL-3.0-or-later
/** A finite number stays; NaN, ±Infinity and a missing value become the fallback. */
export function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}
