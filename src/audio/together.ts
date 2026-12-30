// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-104: two engines together are at most 2 dB louder than the louder one of them alone, also when
 * both run in step, as two cars of the same model do on the grid. Pure.
 */
const MOST = 10 ** (2 / 20);

/** The share of its level that an engine keeps beside the levels of the others; 1 when it is alone. */
export function engineShare(own: number, others: readonly number[]): number {
  const sum = others.reduce((all, level) => all + level, own);
  return sum > 0 ? Math.min(1, (MOST * Math.max(own, ...others)) / sum) : 1;
}
