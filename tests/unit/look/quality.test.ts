// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { pickQuality } from "../../../src/look/quality";

describe("pickQuality", () => {
  it("starts low on a software renderer unless a quality was asked for or stored", () => {
    expect(pickQuality("", null, false, true)).toBe("low");
    expect(pickQuality("", "high", false, true)).toBe("high");
    expect(pickQuality("?quality=high", null, false, true)).toBe("high");
  });

  it("takes ?quality=low or ?quality=high from the page first", () => {
    expect(pickQuality("?quality=low", "high", false, false)).toBe("low");
    expect(pickQuality("?quality=high", "low", true, false)).toBe("high");
  });

  it("then the stored choice, then high on desktop and low on touch-only devices", () => {
    expect(pickQuality("?quality=ultra", "low", false, false)).toBe("low");
    expect(pickQuality("", "high", true, false)).toBe("high");
    expect(pickQuality("", null, false, false)).toBe("high");
    expect(pickQuality("", "mid", true, false)).toBe("low");
  });
});
