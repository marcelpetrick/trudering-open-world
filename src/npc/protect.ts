// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Who must stay when the crowd gets smaller (REQ-026): people and cars that take part in something.
 * Each part of the game adds a test of its own. The simulation asks before somebody leaves
 * because the computer is short of time (REQ-091). The normal rule goes on for all: far away and out of
 * view, they go.
 */

/** True for the ID of a person or a car that must stay; both share one row of IDs. */
export type ProtectTest = (id: number) => boolean;

export function createProtection() {
  // An entry for each call, so that ending one leaves an equal test of somebody else.
  const entries = new Set<{ readonly test: ProtectTest }>();
  return {
    /** Adds a test. The returned function takes it away again. */
    protect: (test: ProtectTest): (() => void) => {
      const entry = { test };
      entries.add(entry);
      return () => {
        entries.delete(entry);
      };
    },
    isProtected: (id: number): boolean => [...entries].some(({ test }) => test(id)),
  };
}
