// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-035, REQ-073: the model of the picnic loads beside the world; without it there is still a picnic.
import { describe, expect, it, vi } from "vitest";
import { barePicnic, loadPicnic } from "../../../src/picnic/load";
import { createPicnicModel } from "../../../src/picnic/model";

describe("the model of the picnic", () => {
  it("comes from its file", async () => {
    const missing = vi.fn();
    expect(await loadPicnic(missing)).toBe(createPicnicModel);
    expect(missing).not.toHaveBeenCalled();
  });

  it("is a picnic in the grass when the file does not load (REQ-080)", async () => {
    const missing = vi.fn();
    const create = await loadPicnic(missing, () => Promise.reject(new Error("offline")));
    expect(create).toBe(barePicnic);
    expect(missing).toHaveBeenCalledExactlyOnceWith(
      "The picnic did not load; the game starts without: offline",
    );
    const { group, blanket, basket, teapot, cups, update } = create();
    expect([group, blanket, basket, teapot].map(({ children }) => children)).toEqual([
      ...[[], [], [], []],
    ]);
    expect(cups).toEqual([]);
    expect(() => {
      update({ x: 1, z: 2, yaw: 0, ground: () => 0 }, 1, 1);
    }).not.toThrow();
  });
});
