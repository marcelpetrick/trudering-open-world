// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from "vitest";
import { lookQuality, type QualityPage } from "../../../src/look/settings";

function page(search: string, stored: string | null, coarseOnly = false) {
  const values = new Map<string, string>(stored === null ? [] : [["look-quality", stored]]);
  const storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void values.set(key, value)),
  };
  const fake: QualityPage = {
    location: { search },
    localStorage: storage,
    matchMedia: (query: string) => ({
      matches: query === "(any-pointer: fine)" ? !coarseOnly : false,
    }),
  };
  return { fake, storage };
}

describe("lookQuality", () => {
  it("stores a quality asked for in the address, so it stays after a reload", () => {
    const { fake, storage } = page("?quality=low", null);
    expect(lookQuality(fake)).toBe("low");
    expect(storage.setItem).toHaveBeenCalledWith("look-quality", "low");
  });

  it("uses the stored choice, else high with a mouse and low on touch-only devices", () => {
    expect(lookQuality(page("", "low").fake)).toBe("low");
    expect(lookQuality(page("", null).fake)).toBe("high");
    expect(lookQuality(page("", null, true).fake)).toBe("low");
    expect(page("", null).storage.setItem).not.toHaveBeenCalled();
  });

  it("answers the same for the same page without reading again", () => {
    const { fake, storage } = page("", "low");
    expect([lookQuality(fake), lookQuality(fake)]).toEqual(["low", "low"]);
    expect(storage.getItem).toHaveBeenCalledTimes(1);
  });

  it("starts low on a software renderer such as SwiftShader or llvmpipe", () => {
    expect(
      lookQuality(page("", null).fake, "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))"),
    ).toBe("low");
    expect(lookQuality(page("", null).fake, "llvmpipe (LLVM 19.1.7, 256 bits)")).toBe("low");
    expect(
      lookQuality(page("", null).fake, "ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics)"),
    ).toBe("high");
  });

  it("still answers when storage is blocked", () => {
    const fake: QualityPage = {
      location: { search: "?quality=high" },
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("blocked");
        },
      },
      matchMedia: () => ({ matches: true }),
    };
    expect(lookQuality(fake)).toBe("high");
  });
});
