// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-084: brings the subtitles into the game, after its first picture. The scenes have none. */
import type { Feature } from "../game/features";

export const subtitles: Feature = (game) => {
  if (game.scenes) return;
  game.late.add("subtitles", async () => {
    const { openSubtitles } = await import("./subtitlesOpen");
    openSubtitles(game, window.document);
  });
};
