// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-080: a file that is missing, cut short or broken gives a message or a simpler replacement.
import { describe, expect, it, vi } from "vitest";
import { needed, NeededFileError, optional, startProblem } from "../../../src/guard/files";

const lost = () => Promise.reject(new Error("HTTP 404"));

describe("REQ-080 files", () => {
  it("gives what was loaded", async () => {
    const warn = vi.fn();
    expect(await needed("ground", () => Promise.resolve(3))).toBe(3);
    expect(await optional("The trees", () => 4, 0, warn)).toBe(4);
    expect(warn).not.toHaveBeenCalled();
  });

  it("names a needed file that is missing, and keeps the cause", async () => {
    const error: unknown = await needed("ground", lost).catch((one: unknown) => one);
    expect(error).toBeInstanceOf(NeededFileError);
    expect(error).toMatchObject({
      what: "ground",
      message: 'The needed file "ground" did not load: HTTP 404',
    });
    expect(startProblem(error)).toBe(
      "The game cannot start. The shape of the ground did not load. Check the connection, then load again.",
    );
  });

  it("goes on without an optional file, also when only reading it fails", async () => {
    const warn = vi.fn();
    const instead: number | undefined = undefined;
    expect(await optional<number, undefined>("The trees", lost, instead, warn)).toBeUndefined();
    const broken = () => JSON.parse("{") as number;
    expect(await optional("The signs", broken, -1, warn)).toBe(-1);
    expect(warn.mock.calls[0]).toEqual([
      "The trees did not load; the game starts without: HTTP 404",
    ]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("tells a browser without WebGL from any other error", () => {
    expect(startProblem(new Error("Error creating WebGL context."))).toContain(
      "hardware acceleration",
    );
    expect(startProblem(new Error("x is undefined"))).toBe(
      "The game cannot start because of an error. Load again.",
    );
  });
});
