// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-084: the subtitles in the game: who is heard, in which language, and where the line stands.
import { PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it, vi, beforeAll } from "vitest";
import type { Game } from "../../../src/game/features";
import type { PlayerMoment, Work } from "../../../src/game/frame";
import { createParts } from "../../../src/guard/parts";
import type { NpcEvent } from "../../../src/npc/simulation";
import { setLanguage } from "../../../src/text/language";
import { en } from "../../../src/text/en";
import { spoken } from "../../../src/text/spoken/en";
import { words, type Language } from "../../../src/text/words";
import { showSpeech, speech, type Speaker } from "../../../src/ui/speech";
import { subtitles } from "../../../src/ui/subtitlesFeature";
import { openSubtitles } from "../../../src/ui/subtitlesOpen";
import { soloView } from "../../../src/views/view";
import { gameOfOne } from "../game/players";

/** A node of the page that knows only where it hangs. */
class Node {
  readonly children: Node[] = [];
  parent: Node | undefined;
  private text = "";
  get textContent() {
    return this.text;
  }
  /** As in a page, a new text takes the place of all children. */
  set textContent(text: string) {
    this.text = text;
    this.children.length = 0;
  }
  readonly attributes: Record<string, string> = {};
  readonly ownerDocument = { createElement: () => new Node() };
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  remove() {
    const list = this.parent?.children;
    list?.splice(list.indexOf(this), 1);
    this.parent = undefined;
  }
  prepend(node: Node) {
    this.children.unshift(node);
  }
  append(node: Node) {
    node.remove();
    node.parent = this;
    this.children.push(node);
  }
  before(node: Node) {
    node.remove();
    const { parent } = this;
    if (!parent) return;
    node.parent = parent;
    parent.children.splice(parent.children.indexOf(this), 0, node);
  }
}

const choose = (language: Language) =>
  setLanguage({ language, start: en, numbers: words(language) });
/** The files of the languages come in a moment. */
const loaded = () => new Promise((done) => setTimeout(done, 20));
// Read once before, the tables come at once, also on a busy computer.
beforeAll(() =>
  Promise.all([
    import("../../../src/text/spoken/en"),
    import("../../../src/text/spoken/hr"),
    import("../../../src/text/spoken/zh"),
    import("../../../src/text/spoken/de"),
  ]),
);

afterEach(() => {
  setLanguage();
  showSpeech(undefined);
});

async function open(tables?: Parameters<typeof openSubtitles>[2]) {
  const [hud, lane, note, hint] = [new Node(), new Node(), new Node(), new Node()];
  hud.append(lane);
  hud.append(hint);
  lane.append(note);
  let touch = false;
  const page = {
    querySelector: (selector: string) => (selector === "#notices" ? lane : hint),
    body: { classList: { contains: () => touch } },
  };
  let work: Work<"view"> | undefined;
  const parts = createParts(vi.fn());
  const missing = vi.fn();
  /** The player stands at (0, 0); the camera is 5 m behind and looks along +z. */
  const camera = new PerspectiveCamera();
  camera.position.set(0, 2, -5);
  camera.lookAt(0, 2, 0);
  camera.updateMatrixWorld();
  let layer: { events: NpcEvent[] } | undefined = { events: [] };
  const state = { height: 0, indoors: false, speakers: [] as Speaker[] };
  let ticks = 100;
  const game = {
    guard: { ...parts, missing },
    frame: {
      give: (list: string, name: string, given: Work<"view">) => {
        expect([list, name]).toEqual(["picture", "subtitles"]);
        work = given;
        return () => (work = undefined);
      },
    },
    people: () => layer,
    place: () => ({ x: 0, z: 0, height: state.height }),
    camera,
    speakers: () => state.speakers,
  };
  const one = gameOfOne(game);
  openSubtitles(one, page as unknown as Document, tables);
  await loaded();
  /** One picture after so many seconds. Returns the words on the page. */
  const shown = () =>
    [...lane.children, ...hud.children].find(({ attributes }) => attributes.id === "subtitle");
  const picture = (seconds = 0) => {
    ticks += Math.round(seconds * 60);
    const now = { ticks, seconds, indoors: state.indoors } as PlayerMoment;
    work?.guard?.run(() => work?.run(now, soloView(one)), undefined);
    return shown()?.textContent;
  };
  const shout = (line: string | undefined, z = 5) => {
    const event = { kind: "flee", id: 1, time: 1, x: 0, z, line } as NpcEvent;
    layer?.events.push(event);
  };
  return {
    ...{ hud, lane, note, hint, parts, missing, state, picture, shout, camera },
    /** The name of the sign before the words. */
    sign: () => shown()?.children[0]?.attributes["aria-label"],
    setTouch: (on: boolean) => (touch = on),
    setLayer: (next: typeof layer) => (layer = next),
    filled: () => work !== undefined,
  };
}

describe("REQ-084 the subtitles in the game", () => {
  it("shows the shout of a person once, and none from before the subtitles were there", async () => {
    const { picture, shout } = await open();
    shout("Langsam!");
    expect(picture()).toBe("");
    shout(undefined);
    expect(picture()).toBe("");
    shout("Vorsicht!");
    expect(picture()).toBe("Look out!");
    // It goes by the steps of the game: 2 s for a short line.
    expect(picture(1.9)).toBe("Look out!");
    expect(picture(0.2)).toBe("");
    expect(picture(1)).toBe("");
  });

  it("hears a new crowd from its first shout, and goes on without one", async () => {
    const { picture, shout, setLayer } = await open();
    shout("Langsam!");
    picture();
    setLayer(undefined);
    expect(picture()).toBe("");
    setLayer({ events: [] });
    shout("Vorsicht!");
    expect(picture()).toBe("Look out!");
  });

  it("shows no shout behind the camera and none far below the player", async () => {
    const { picture, shout, state } = await open();
    picture();
    shout("Langsam!", -6);
    expect(picture()).toBe("");
    state.height = 12.1;
    shout("Langsam!");
    expect(picture()).toBe("");
    state.height = 12;
    expect(picture()).toBe("");
    shout("Langsam!");
    expect(picture()).toBe("Slow down!");
  });

  it("shows each line of the arrest scene once, as long as its bubble says it", async () => {
    const { picture, state } = await open();
    state.speakers = [{ line: "Zack!", at: { x: 0, z: 2 } }];
    // This bubble was there before.
    expect(picture()).toBe("");
    state.speakers = [{ line: undefined, at: { x: 0, z: 2 } }];
    expect(picture()).toBe("");
    state.speakers = [{ line: "Hände hoch!", at: { x: 0, z: 2 } }];
    expect(picture()).toBe("Hands up!");
    expect(picture(2.1)).toBe("");
    expect(picture(1)).toBe("");
  });

  it("shows what somebody says in a house, wherever the camera outside looks", async () => {
    const { picture, state } = await open();
    picture();
    state.indoors = true;
    state.speakers = [{ line: "Psst!", at: undefined }];
    expect(picture()).toBe("Shh!");
  });

  it("takes the long lines of the street", async () => {
    const { picture } = await open();
    speech.say("Mein Lack!", { x: 0, z: -30 }, { seconds: 3, spoken: "Mein Lack!" });
    expect(picture()).toBe("My paint!");
    speech.hush();
    expect(picture()).toBe("");
  });

  it.each([
    ["beside the edge of the picture", 0.95, undefined],
    ["past its right edge", 1.05, "From the right"],
    ["past its left edge", -1.05, "From the left"],
  ])("says where somebody %s is, as the real camera sees them", async (_name, edge, label) => {
    const { picture, camera, sign } = await open();
    picture();
    // 20 m before the camera: from the middle of the picture to its edge, and on.
    const { x, z } = new Vector3(edge, 0, new Vector3(0, 2, 15).project(camera).z).unproject(
      camera,
    );
    speech.say("Mein Lack!", { x, z }, { seconds: 3 });
    expect([picture(), sign()]).toEqual(["My paint!", label]);
    camera.lookAt(0, 2, -100);
    camera.updateMatrixWorld();
    expect([picture(), sign()]).toEqual(["My paint!", "Behind you"]);
    camera.lookAt(x, 2, z);
    camera.updateMatrixWorld();
    expect([picture(), sign()]).toEqual(["My paint!", undefined]);
  });

  it("stands before the key hint, and last in the lane while fingers play", async () => {
    const { hud, lane, note, hint, picture, setTouch } = await open();
    picture();
    expect(hud.children).toEqual([lane, expect.objectContaining({ textContent: "" }), hint]);
    expect(lane.children).toEqual([note]);
    setTouch(true);
    picture();
    expect(hud.children).toEqual([lane, hint]);
    expect(lane.children).toHaveLength(2);
    expect(lane.children[1]?.attributes).toEqual({ id: "subtitle" });
    setTouch(false);
    picture();
    expect(lane.children).toEqual([note]);
  });

  it.each([
    ["hr", "Polako!"],
    ["zh", "慢点！"],
    ["de", ""],
  ] as const)("speaks the language of now: %s", async (language, text) => {
    const { picture, shout, missing } = await open();
    picture();
    choose(language);
    await loaded();
    shout("Langsam!");
    expect(picture()).toBe(text);
    // German shows a line in dialect in standard German.
    shout("Ned so schnell!");
    if (language === "de") expect(picture()).toBe("Nicht so schnell!");
    expect(missing).not.toHaveBeenCalled();
  });

  it("keeps the old language when the new one does not load, and says so", async () => {
    const english = () => Promise.resolve({ spoken });
    const offline = () => Promise.reject(new Error("offline"));
    const { picture, shout, missing } = await open({
      ...{ "en-GB": english, de: english, "zh-Hans": english, hr: offline },
    });
    picture();
    choose("hr");
    await loaded();
    expect(missing.mock.calls).toEqual([["The subtitles stay in the old language: offline"]]);
    shout("Langsam!");
    expect(picture()).toBe("Slow down!");
  });

  it("goes away with an error and comes back empty; after the last one it stays away", async () => {
    const { picture, shout, parts, lane, hud, filled } = await open();
    picture();
    for (let life = 0; life < 2; life++) {
      parts.breakNext("subtitles");
      picture();
      expect(filled()).toBe(true);
      expect(picture()).toBe("");
      await loaded();
      shout("Vorsicht!");
      expect(picture()).toBe("Look out!");
      // Only one element.
      expect(lane.children.length + hud.children.length).toBe(4);
    }
    parts.breakNext("subtitles");
    picture();
    expect(filled()).toBe(false);
    expect(lane.children.length + hud.children.length).toBe(3);
    expect(() => speech.say("Hey!", { x: 0, z: 0 })).not.toThrow();
    expect(parts.caught).toEqual([{ part: "subtitles", message: "broken on purpose", count: 3 }]);
  });
});

describe("REQ-084 the feature", () => {
  it("loads after the first picture, and not in the scenes of the tests", async () => {
    const add = vi.fn();
    subtitles({ scenes: true, late: { add } } as unknown as Game);
    expect(add).not.toHaveBeenCalled();
    const part = vi.fn(() => ({ run: vi.fn() }));
    subtitles({ scenes: false, late: { add }, guard: { part } } as unknown as Game);
    expect(add.mock.calls[0]?.[0]).toBe("subtitles");
    expect(part).not.toHaveBeenCalled();
    vi.stubGlobal("window", { document: {} });
    await (add.mock.calls[0]?.[1] as () => Promise<void>)();
    vi.unstubAllGlobals();
    expect(part).toHaveBeenCalledTimes(1);
  });
});
