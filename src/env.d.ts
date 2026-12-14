// SPDX-License-Identifier: GPL-3.0-or-later
/** Contents of the VERSION file, injected by vite.config.ts at build time. */
declare const __APP_VERSION__: string;

interface Window {
  /** Set to true after the first frame is rendered; the end-to-end test waits for it. */
  __ready?: boolean;
  /** Read-only view of the game state for the end-to-end tests; set once the world is loaded. */
  readonly __game?: { readonly player: { readonly x: number; readonly z: number } };
}
