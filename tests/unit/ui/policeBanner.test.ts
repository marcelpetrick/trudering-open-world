// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-051: the banner of a police chase and what it says to a screen reader.
import { describe, expect, it } from "vitest";
import { bannerText, createPoliceBanner } from "../../../src/ui/policeBanner";
import { en } from "../../../src/text/en";
import { TestElement } from "./testDom";

const CHASE_TEXT = "Police: Please stop!";
const CAUGHT_TEXT = "Police: Stopped!";

describe("the police banner (REQ-051)", () => {
  it("says what the police want, and nothing without a chase or while they drive off", () => {
    expect(bannerText("idle")).toBe("");
    expect(bannerText("chasing")).toBe(CHASE_TEXT);
    expect(bannerText("caught")).toBe(CAUGHT_TEXT);
    expect(bannerText("leaving")).toBe("");
  });

  it("shows a notice in place of it, in the language of the page (REQ-061)", () => {
    expect(bannerText("chasing", "more")).toBe(en.police.more);
    expect(bannerText("caught", "tank")).toBe(en.police.tank);
    const body = new TestElement("body");
    const banner = createPoliceBanner(body as unknown as HTMLElement);
    const [element] = body.children;
    const seen = () => element?.textContent;
    banner.show("chasing");
    expect(seen()).toEqual(CHASE_TEXT);
    banner.show("chasing", "more");
    expect(seen()).toEqual("More police are on their way.");
    banner.show("chasing");
    expect(seen()).toEqual(CHASE_TEXT);
  });

  it("is a status region that is in the page before its first text", () => {
    const body = new TestElement("body");
    const other = new TestElement("div");
    body.append(other);
    createPoliceBanner(body as unknown as HTMLElement);
    // First of all notices: a low window shows only two of them (REQ-079).
    const [element, second] = body.children;
    expect(second).toBe(other);
    expect(body.children).toHaveLength(2);
    expect(element?.textContent).toBe("");
    expect(Object.fromEntries(element?.attributes ?? [])).toEqual({
      id: "police-banner",
      role: "status",
    });
  });

  it("writes the text only when it changes, so it is announced once", () => {
    const body = new TestElement("body");
    const banner = createPoliceBanner(body as unknown as HTMLElement);
    const element = body.children[0];
    if (!element) throw new Error("no banner");
    const written: string[] = [];
    Object.defineProperty(element, "textContent", { set: (text: string) => written.push(text) });
    for (const phase of ["idle", "chasing", "chasing", "caught", "caught", "leaving"] as const) {
      banner.show(phase);
    }
    expect(written).toEqual([CHASE_TEXT, CAUGHT_TEXT, ""]);
  });
});
