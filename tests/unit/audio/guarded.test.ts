// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080, REQ-104: an error in the sound of any player stays in the part "sound".
import { describe, expect, it, vi } from "vitest";
import { createGameAudio, type StartedAudio } from "../../../src/audio/facade";
import { guardAudio } from "../../../src/audio/guarded";
import { createParts } from "../../../src/guard/parts";

const [RED, BLUE] = [{ id: 0 }, { id: 1 }];
const FAST = { rpm: 3000, throttle: 1, brake: 0, gear: 2, speed: 9, slip: 0 };

/** The sound with a graph whose voices fail when `broken` says so. */
function game() {
  const update = vi.fn();
  const voice = { update } as unknown as StartedAudio;
  const nothing = () => undefined;
  const graph = {
    ...{ update, of: () => voice, mute: nothing, setMode: nothing, siren: nothing },
    ...{ wake: nothing, suspend: nothing, honking: () => true },
  } as unknown as StartedAudio;
  const sounds = createGameAudio(() => graph, false);
  sounds.unlock();
  const parts = createParts(nothing);
  const part = parts.part("sound", {
    off: nothing,
    restart: () => {
      now.audio = guardAudio(part, sounds);
    },
  });
  const now = { audio: guardAudio(part, sounds) };
  return { now, parts, update, part };
}

describe("the guarded sound", () => {
  it("gives each player their sound, always the same object until a restart", () => {
    const { now, update } = game();
    expect(now.audio.of(BLUE)).toBe(now.audio.of(BLUE));
    expect(now.audio.of(BLUE)).not.toBe(now.audio.of(RED));
    now.audio.of(BLUE).update(FAST, 0.1);
    now.audio.of(RED).update(FAST, 0.2);
    expect(update.mock.calls).toEqual([
      [FAST, 0.1],
      [FAST, 0.2],
    ]);
    expect(now.audio.muted).toBe(false);
  });

  it("an error in the sound of the second player stops the old sound, and a new one goes on", () => {
    const { now, parts, update } = game();
    const before = now.audio;
    update.mockImplementationOnce(() => {
      throw new Error("no voice");
    });
    before.of(BLUE).update(FAST, 0.1);
    expect(parts.caught).toEqual([{ part: "sound", message: "no voice", count: 1 }]);
    expect(now.audio).not.toBe(before);
    update.mockClear();
    before.of(BLUE).update(FAST, 0.1);
    expect(update).not.toHaveBeenCalled();
    now.audio.of(BLUE).update(FAST, 0.1);
    expect(update).toHaveBeenCalledOnce();
  });

  it("has an answer for each question once it is off", () => {
    const { now, part, parts } = game();
    expect(now.audio.honking()).toBe(true);
    // The third error leaves it off.
    for (let i = 0; i < 3; i++) part.fail(new Error("again"));
    expect(parts.caught[0]?.count).toBe(3);
    expect(part.on).toBe(false);
    const { audio } = now;
    expect([audio.toggleMute(), audio.probe(), audio.honking()]).toEqual([true, undefined, false]);
    audio.of(BLUE).update(FAST, 0.1);
  });
});
