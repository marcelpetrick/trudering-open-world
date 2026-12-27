// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: every part of the HUD has its words from src/text, and writes them anew in another
// language. The texts of the test language stand in ⟦ ⟧ (marked.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callProblem } from "../../../src/game/call";
import { keysOf, modeWords } from "../../../src/game/mode";
import { NeededFileError, startProblem } from "../../../src/guard/files";
import { createNotice } from "../../../src/guard/notice";
import { doorHint } from "../../../src/inside/doorKey";
import type { MissionNews, MissionView } from "../../../src/missions/director";
import { say, setLanguage } from "../../../src/text/language";
import { createFpsBox } from "../../../src/ui/fpsBox";
import { createHealthBar } from "../../../src/ui/healthBar";
import { createJumpNotice } from "../../../src/ui/jumpNotice";
import { createKeyHint } from "../../../src/ui/keyHint";
import { createMissionResult } from "../../../src/ui/missionResult";
import { announcement, hintText, missionText } from "../../../src/ui/missionText";
import { bannerText } from "../../../src/ui/policeBanner";
import { createSoundLabel } from "../../../src/ui/soundLabel";
import { faceMarkup } from "../../../src/ui/speedoFace";
import { breadErrand, place } from "../missions/fixtures";
import { TestElement, textOf } from "../ui/testDom";
import { modeText } from "./lines";
import { MARKED, unmarked } from "./marked";

/** Some parts set their look themselves. */
class Styled extends TestElement {
  readonly style = {};
  override readonly ownerDocument = { createElement: (tag: string) => new Styled(tag) };
}
const html = (element: TestElement) => element as unknown as HTMLElement;
/** Every word of the element and of its labels that stands in no text of the language. */
function strays(element: TestElement, known: readonly string[] = []): string[] {
  const own = [element.textContent, element.attributes.get("aria-label") ?? ""];
  return [
    ...own.flatMap((text) => unmarked(text, known)),
    ...element.children.flatMap((child) => strays(child, known)),
  ];
}

beforeEach(() => setLanguage());
afterEach(() => setLanguage());

describe("the texts that the code asks for (REQ-084)", () => {
  beforeEach(() => setLanguage(MARKED));

  it("name the mode, its speed and its keys", () => {
    for (const mode of ["walk", "car", "fly"] as const)
      for (const pogo of [false, true]) {
        expect(unmarked(modeText(modeWords(mode, 9, pogo, "tank")))).toEqual([]);
        for (const entry of keysOf(mode, pogo)) expect(say().line[entry].words).toMatch(/^⟦/);
      }
    expect(modeWords("car", 10, false, "buggy")).toEqual({ name: "⟦Buggy⟧", speed: "⟦36 km/h⟧" });
  });

  it("tell about the errands", () => {
    const errand = breadErrand();
    const [shop, home] = errand.checkpoints;
    const workshop = place("car_repair", 5, 5);
    const view = { phase: "running", errand, target: home, seconds: 5, metres: 1200 };
    expect(missionText(view as unknown as MissionView)).toBe("⟦Bread⟧ → ⟦Home⟧ · 0:05 · 1,2 km");
    const result = { errand, points: 1, seconds: 5, targetSeconds: 9, rank: 1 };
    const news = [
      { kind: "offer", errand },
      { kind: "start", target: shop },
      { kind: "checkpoint", name: "Shop", next: home },
      { kind: "confirm" },
      { kind: "aborted" },
      { kind: "finished", result },
      { kind: "workshop", place: workshop },
    ] as unknown as MissionNews[];
    for (const touch of [false, true]) {
      for (const one of news)
        for (const atDoor of [false, true])
          expect(unmarked(announcement(one, touch, atDoor))).toEqual([]);
      const base = { errand, confirming: false } as unknown as MissionView;
      for (const change of [{ phase: "offered" }, { confirming: true }, { workshop }])
        expect(hintText({ ...base, ...change } as MissionView, touch)).toMatch(/^⟦.+⟧$/);
    }
  });

  it("answer at the doors, to the call of the car and from the police", () => {
    for (const door of ["in", "out", undefined] as const)
      for (const touch of [false, true])
        for (const errand of [false, true]) {
          const text = doorHint({ door, touch, errand, crows: true });
          expect(unmarked(text)).toEqual([]);
          expect(text === "").toBe(door === undefined && errand);
        }
    const [police, distance] = [true, 0];
    const state = { police, distance } as unknown as Parameters<typeof callProblem>[0];
    expect(say().call[callProblem(state) ?? "nowhere"]).toMatch(/^⟦.+police.+⟧$/);
    expect([bannerText("chasing"), bannerText("caught")].flatMap((text) => unmarked(text))).toEqual(
      [],
    );
  });

  it("say why the game does not start", () => {
    const errors = [new NeededFileError("walls", "HTTP 404"), new Error("no WebGL"), "x"];
    for (const error of errors) expect(startProblem(error)).toMatch(/^⟦.+⟧$/);
  });

  it("stand on the dial", () => {
    const scale = { max: 60, long: 10, short: 5 } as unknown as Parameters<typeof faceMarkup>[1];
    for (const kind of ["full", "small", "tiny", "compact"] as const) {
      const texts = [...faceMarkup(kind, scale).matchAll(/>([^<]*)</g)].map(([, text]) => text);
      expect(unmarked(texts.join(" "))).toEqual([]);
      expect(texts.join(" ")).toContain("⟦km/h⟧");
    }
  });
});

describe("the parts that stay on the page (REQ-084)", () => {
  /** What the part shows now, and what is not in the language after it has changed. */
  function change(root: TestElement, known: readonly string[] = [], again?: () => void) {
    const before = textOf(root);
    setLanguage(MARKED);
    again?.();
    expect(textOf(root)).not.toBe(before);
    expect(strays(root, known)).toEqual([]);
    return textOf(root);
  }

  it("the health of the car", () => {
    const header = new Styled("header");
    const bar = createHealthBar(html(header));
    bar.set(80, true);
    expect(header.children[0]?.attributes.get("aria-label")).toBe("Car health");
    expect(change(header, [], () => bar.set(80, true))).toBe("⟦Health 80 %⟧");
    expect(header.children[0]?.attributes.get("aria-label")).toBe("⟦Car health⟧");
  });

  it("the state of the sound", () => {
    const foot = new TestElement("p");
    createSoundLabel(html(foot), true).set(false);
    expect(textOf(foot)).toBe("Sound on (U)");
    expect(change(foot)).toBe("⟦Sound on (U)⟧");
  });

  it("the frames per second", () => {
    const body = new TestElement("body");
    const box = createFpsBox(html(body));
    const show = () => box.show({ fps: 60, ms: 16.7 }, [16, 60]);
    show();
    const text = change(body, ["ms"], show);
    expect(text).toContain("⟦fps⟧");
    expect(text).toContain("● ⟦smooth⟧");
    expect(text).toContain("16,7 ms");
  });

  it("a jump, in the language of the moment", () => {
    const body = new TestElement("body");
    const notice = createJumpNotice(
      () => new Styled("div") as unknown as HTMLElement,
      (element) => body.append(element as unknown as TestElement),
    );
    notice.land({ length: 12, seconds: 2 }, 0);
    const text = change(body, [], () => notice.land({ length: 5, seconds: 1 }, 1));
    expect(text).toBe("⟦Jump: 5.0 m in 1.0 s · longest: 12.0 m in 2.0 s⟧");
  });

  it("the result of an errand", () => {
    const body = new TestElement("body");
    const close = vi.fn();
    const box = createMissionResult(html(body), close);
    const errand = breadErrand();
    const result = { errand, points: 5, seconds: 9, targetSeconds: 0, rank: 1 };
    const scores = [{ errand: "bread", place: "Shop", points: 5, seconds: 9 }];
    const show = () => box.show(result, scores as never);
    show();
    expect(change(body, ["Shop"], show)).toContain("⟦Errand done⟧");
    expect(body.children[0]?.attributes.get("aria-label")).toBe("⟦Errand result⟧");
  });

  it("the button of the box that stops the game", () => {
    const body = new TestElement("body");
    createNotice(html(body), () => undefined);
    expect(change(body)).toBe("⟦Load again⟧");
  });

  it("the first keys of a state", () => {
    vi.useFakeTimers();
    const added: TestElement[] = [];
    const footer = {
      ownerDocument: {
        createElement: (tag: string) => new TestElement(tag),
        defaultView: { addEventListener: () => undefined },
      },
      before: (element: TestElement) => added.push(element),
    } as unknown as HTMLElement;
    const storage = () => ({ getItem: () => null, setItem: () => undefined });
    const hint = createKeyHint(footer, { storage, touch: () => false });
    hint.start();
    hint.mode("fly");
    const [line] = added as [TestElement];
    expect(change(line)).toBe("⟦WASD⟧ ⟦fly⟧ · ⟦Space⟧ ⟦up⟧ · ⟦C⟧ ⟦down⟧ · ⟦V⟧ ⟦land⟧");
    vi.useRealTimers();
  });
});
