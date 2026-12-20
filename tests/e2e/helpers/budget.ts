// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Frame budget of the built-game tests (D-025: the look comes first, the budget is reported).
 * The furnished car (REQ-036) and the thirteen tree types (REQ-040) raised the busiest view to
 * 187 draw calls; the limit is that value plus 10 % (docs/perf.md).
 */
export const MAX_CALLS = 206;
export const MAX_TRIANGLES = 1_500_000;
