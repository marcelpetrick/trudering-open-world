// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Frame budget of the built-game tests (D-025: the look comes first, the budget is reported).
 * The furnished car (REQ-036) and the thirteen tree types (REQ-040) raised the busiest view to
 * 187 draw calls. The house details (REQ-033 and REQ-034) raised the high start peak to
 * 1,608,034 triangles, the Markgrafenschule area (REQ-049, owner option C on 2026-12-21) to
 * 2,193,553. The far building level (tech.md B36) lowered it to 1,535,487; the draw calls stay.
 * The limits use the measured values plus 10 % (docs/perf.md).
 */
export const MAX_CALLS = 206;
export const MAX_TRIANGLES = 1_689_036;
