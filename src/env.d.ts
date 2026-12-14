// SPDX-License-Identifier: GPL-3.0-or-later
/** Contents of the VERSION file, injected by vite.config.ts at build time. */
declare const __APP_VERSION__: string;

interface Window {
  /** Set to true after the first frame is rendered; the end-to-end test waits for it. */
  __ready?: boolean;
}
