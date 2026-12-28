// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * How much time the pictures leave for more people, cars and animals. The governor of REQ-091 says it
 * (src/npc/governor.ts), and the animals of the woods listen (src/wildlife/herd.ts).
 */
export type Mood = "rise" | "hold" | "pause" | "fall";
