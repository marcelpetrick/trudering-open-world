// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-088: the bubble for the long lines: at most 3 rows of 22 characters, wrapped at words, and by
// visible characters where a word is longer than a row.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CanvasTexture, InstancedMesh, SRGBColorSpace } from "three";
import { describe, expect, it, vi } from "vitest";
import type { Shape, Spot } from "../../../../src/npc/bubbleLayout";
import { SMOKE_LINE } from "../../../../src/npc/street/smokeBreak";
import { STREET_LINES } from "../../../../src/npc/street/lines";
import {
  LONG_CELL,
  LONG_COLUMNS,
  LONG_LIFT,
  LONG_ROWS,
  LONG_SIZE,
  LONG_SLOTS,
  createLongBubbles,
  wrapLine,
  type LongPainter,
} from "../../../../src/npc/street/longBubbles";
import type { Painter } from "../../../../src/street/signFaces";
import { worldText } from "../../../../src/ui/worldText";
import { fakeCanvas, fakeContext, type Call } from "../../street/fakeCanvas";
import { graphemes } from "../fixtures";

const { W, ...pools } = STREET_LINES;
const LINES = [...Object.values(pools), ...Object.values(W)].flat();

/** A context on which each visible character is so many pixels wide at 44 px. */
function painter(perCharacter = 20) {
  const context: LongPainter & Painter & { calls: Call[] } = {
    ...fakeContext(),
    measureText(text: string) {
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(context.font)?.[1]);
      return { width: (graphemes(text) * perCharacter * size) / 44 };
    },
  };
  const fills: { text: string; font: string; colour: unknown; x: number; y: number }[] = [];
  context.fillText = (text, x, y) => {
    fills.push({ text, font: context.font, colour: context.fillStyle, x, y });
  };
  return { context, fills };
}

function bubblesOf(perCharacter?: number) {
  const { context, fills } = painter(perCharacter);
  const canvas = fakeCanvas(context);
  const long = createLongBubbles(canvas);
  const map = long.mesh.material.uniforms.map?.value as CanvasTexture;
  return { canvas, context, fills, long, map };
}

const at =
  (x = 0, y = 0, z = 0) =>
  () => ({ x, y, z });

describe("the rows of a long line (REQ-088)", () => {
  it("hold every line of the street in German and Polish, without a cut word", () => {
    expect(LINES.length).toBe(87);
    for (const text of [...LINES, SMOKE_LINE].flatMap(({ de, pl }) => [de, pl])) {
      const rows = wrapLine(text);
      expect(rows.length, text).toBeLessThanOrEqual(LONG_ROWS);
      expect(rows.join(" ")).toBe(text);
      for (const row of rows) expect(graphemes(row), row).toBeLessThanOrEqual(LONG_COLUMNS);
    }
  });

  it("are as few as possible, and about equally long", () => {
    expect(wrapLine(SMOKE_LINE.de)).toEqual(["erstmal eene rochn"]);
    // 22 characters fit in one row, 23 do not.
    expect(wrapLine("elf Zeichen elf Zeiche")).toEqual(["elf Zeichen elf Zeiche"]);
    expect(wrapLine("elf Zeichen elf Zeichen")).toEqual(["elf Zeichen", "elf Zeichen"]);
    expect(wrapLine("Und ich zahl sonst Eintritt für die Achterbahn.")).toEqual([
      "Und ich zahl sonst",
      "Eintritt für die",
      "Achterbahn.",
    ]);
  });

  it("break Chinese, Japanese and Thai between words, and no mark begins a row", () => {
    const chinese = "我本来还要花钱去坐过山车呢，现在倒是省了。";
    const rows = wrapLine(chinese);
    expect(rows.join("")).toBe(chinese);
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) {
      // Each of these characters is as wide as two letters.
      expect(graphemes(row)).toBeLessThanOrEqual(LONG_COLUMNS / 2);
      expect(row).toMatch(/^\p{L}/u);
    }
    const quoted = "他说：「我的车刚刚才抛光过，你看看现在！」";
    for (const row of wrapLine(quoted)) expect(row).not.toMatch(/「$|^[」：，！]/u);
    const thai = "ฉันจ่ายเงินเพื่อขึ้นรถไฟเหาะอยู่เสมอ";
    expect(wrapLine(thai).length).toBeGreaterThan(1);
    expect(wrapLine(thai).join("")).toBe(thai);
  });

  it("cut a word that is too long between visible characters, never within one", () => {
    const family = "👩‍👩‍👧‍👦";
    expect(wrapLine(family.repeat(12))).toEqual([family.repeat(11), family]);
    // An e with an accent of its own is one character, however it was written.
    const accent = "e\u0301".repeat(23);
    expect(wrapLine(accent)).toEqual(["é".repeat(22), "é"]);
    const dots = "x\u0323\u0307".repeat(23).normalize("NFC");
    expect(wrapLine(dots).map(graphemes)).toEqual([22, 1]);
  });

  it("end with dots when a text has no room, and are one empty row without a text", () => {
    const word = "abcdefghijklmnopqrstuv";
    expect(wrapLine([word, word, word].join(" "))).toEqual([word, word, word]);
    expect(wrapLine([word, word, word, "x"].join(" "))).toEqual([
      word,
      word,
      "abcdefghijklmnopqrstu…",
    ]);
    // Where there is still room for the dots, nothing else goes.
    expect(wrapLine([word, word, "kurz", word].join(" "))).toEqual([word, word, "kurz…"]);
    expect(wrapLine("  ")).toEqual([""]);
  });
});

describe("the long bubbles (REQ-088)", () => {
  it("are one mesh that faces the camera and costs nothing while nobody speaks", () => {
    const { canvas, long, map } = bubblesOf();
    expect([canvas.width, canvas.height]).toEqual([512, 768]);
    expect([LONG_CELL.width, LONG_CELL.height * LONG_SLOTS]).toEqual([512, 768]);
    const { mesh } = long;
    expect(mesh).toBeInstanceOf(InstancedMesh);
    expect([mesh.name, mesh.count, mesh.visible]).toEqual(["Long speech bubbles", 0, false]);
    expect(map.colorSpace).toBe(SRGBColorSpace);
    expect(mesh.material.uniforms.rows?.value).toBe(LONG_SLOTS);
    // REQ-072: they follow the text size of the 3D world, too.
    expect(mesh.material.uniforms.grow).toBe(worldText);
    mesh.geometry.computeBoundingBox();
    const { x = 0, y = 0 } = mesh.geometry.boundingBox?.max ?? {};
    expect([2 * x, 2 * y]).toEqual([expect.closeTo(2.4, 6), expect.closeTo(0.9, 6)]);
    expect(LONG_SIZE.width / LONG_SIZE.height).toBeCloseTo(LONG_CELL.width / LONG_CELL.height, 9);
  });

  it("show a line for its time above whoever says it, also while they walk", () => {
    const { long, fills, map } = bubblesOf();
    const { version } = map;
    const speaker = { x: 10, y: 1, z: 20 };
    long.say("Jetzt bin ich wach. Kaffee gespart.", { seconds: 2, at: () => speaker });
    expect(fills.map(({ text }) => text)).toEqual(["Jetzt bin ich wach.", "Kaffee gespart."]);
    expect(map.version).toBe(version + 1);
    const { mesh } = long;
    expect([mesh.count, mesh.visible, long.texts]).toEqual([
      1,
      true,
      ["Jetzt bin ich wach. Kaffee gespart."],
    ]);
    const place = () => [...mesh.instanceMatrix.array.slice(12, 15)];
    expect(place()).toEqual([10, Math.fround(1 + LONG_LIFT), 20]);
    speaker.x = 11;
    long.step(1.9);
    expect(place()).toEqual([11, Math.fround(1 + LONG_LIFT), 20]);
    expect(mesh.count).toBe(1);
    long.step(0.1);
    expect([mesh.count, mesh.visible, long.texts]).toEqual([0, false, []]);
    // The picture was drawn once, however long the line showed.
    expect(map.version).toBe(version + 1);
    expect(fills).toHaveLength(2);
  });

  it("tell the layout how much is drawn, and stand where it wants them (CR-08)", () => {
    const { long } = bubblesOf();
    const [loud, quiet] = [
      { seconds: 2, at: at(1, 2, 3) },
      { seconds: 2, at: at(4, 5, 6), quiet: true },
    ];
    long.say("Mei!", loud);
    long.say("Und ich zahl sonst Eintritt für die Achterbahn.", quiet);
    const asked: { key: unknown; at: Spot; shape: Shape }[] = [];
    const layout = {
      fitFor: (key: unknown) => (at: Spot, shape: Shape) => {
        asked.push({ key, at, shape });
        return { x: 7, y: 8, z: 9, size: 0.5 };
      },
    };
    long.step(0.1, layout);
    expect(asked.map(({ key }) => key)).toEqual([loud, quiet]);
    expect(asked.map(({ at }) => at)).toEqual([
      { x: 1, y: 2 + LONG_LIFT, z: 3, size: 1 },
      { x: 4, y: expect.closeTo(5 + LONG_LIFT - 0.09, 6) as number, z: 6, size: 0.8 },
    ]);
    const [short, wide] = asked.map(({ shape }) => shape) as [Shape, Shape];
    expect([short.half, wide.half]).toEqual([0.45, 0.45]);
    // "Mei!" is as wide as its rounded ends need; the other has 18 characters in its longest row.
    expect(short.wide).toBeCloseTo((64 * 0.9) / 192, 6);
    expect(wide.wide).toBeCloseTo((204 * 0.9) / 192, 6);
    // One row and three rows of 47 px, with the room around them and the tail.
    expect(short.high).toBeCloseTo((87 * 0.9) / 192, 6);
    expect(wide.high).toBeCloseTo((181 * 0.9) / 192, 6);
    const matrix = long.mesh.instanceMatrix.array;
    expect([...matrix.slice(12, 15), matrix[0]]).toEqual([7, 8, 9, 0.5]);
  });

  it("are smaller and grey for a quiet line, and stay as near to the head", () => {
    const { long, fills } = bubblesOf();
    long.say("Laut.", { seconds: 2, at: at() });
    long.say("Leise.", { seconds: 2, at: at(), quiet: true });
    const matrix = long.mesh.instanceMatrix.array;
    expect([matrix[0], matrix[16]]).toEqual([1, Math.fround(0.8)]);
    expect(fills.map(({ colour }) => colour)).toEqual(["#20242c", "#555555"]);
    const low = (slot: number) =>
      (matrix[slot * 16 + 13] as number) - ((matrix[slot * 16] as number) * LONG_SIZE.height) / 2;
    expect(low(1)).toBeCloseTo(low(0), 6);
    expect(low(0)).toBeCloseTo(1.85, 6);
  });

  it("take a free slot, and the one that would go first when all four are taken", () => {
    const { long, context } = bubblesOf();
    const slots = () => {
      const rows = long.mesh.geometry.getAttribute("bubbleRow");
      return Array.from({ length: long.mesh.count }, (_, i) => rows.getX(i));
    };
    [4, 1, 3, 2].forEach((seconds, i) => {
      long.say(`Satz ${i}`, { seconds, at: at(i) });
    });
    expect([slots(), long.texts]).toEqual([
      [0, 1, 2, 3],
      ["Satz 0", "Satz 1", "Satz 2", "Satz 3"],
    ]);
    context.calls.length = 0;
    long.say("Satz 4", { seconds: 5, at: at(4) });
    expect([slots(), long.texts]).toEqual([
      [0, 2, 3, 1],
      ["Satz 0", "Satz 2", "Satz 3", "Satz 4"],
    ]);
    // Only this slot is drawn again.
    expect(context.calls.filter(([name]) => name === "clearRect")).toEqual([
      ["clearRect", 0, 192, 512, 192],
    ]);
    long.step(2);
    expect([slots(), long.texts]).toEqual([
      [0, 2, 1],
      ["Satz 0", "Satz 2", "Satz 4"],
    ]);
    long.say("Satz 5", { seconds: 1, at: at(5) });
    expect(slots()).toEqual([0, 2, 1, 3]);
  });

  it("end at once when somebody must be silent", () => {
    const { long } = bubblesOf();
    long.say("Eins.", { seconds: 5, at: at() });
    long.hush();
    const silent = [0, false, []];
    expect([long.mesh.count, long.mesh.visible, long.texts]).toEqual(silent);
    long.step(1);
    expect([long.mesh.count, long.mesh.visible, long.texts]).toEqual(silent);
  });

  it("keep every row inside its bubble: a wide script gets smaller letters", () => {
    const text = "Und ich zahl sonst Eintritt für die Achterbahn.";
    const narrow = bubblesOf(20);
    narrow.long.say(text, { seconds: 2, at: at() });
    expect(narrow.fills.map(({ font }) => font)).toEqual(Array(3).fill("bold 44px sans-serif"));
    const wide = bubblesOf(40);
    wide.long.say(text, { seconds: 2, at: at() });
    // "Und ich zahl sonst" has 18 characters: 720 px at 44 px.
    const [first] = wide.fills;
    const size = Number(/([\d.]+)px/.exec(first?.font ?? "")?.[1]);
    expect(size).toBeLessThan(44);
    expect((18 * 40 * size) / 44).toBeLessThanOrEqual(LONG_CELL.width - 48);
    for (const { x, y } of wide.fills) {
      expect(x).toBe(256);
      expect(y).toBeGreaterThan(20);
      expect(y).toBeLessThan(LONG_CELL.height - 20);
    }
  });

  it("are only as large as their words, with the tail at the same place", () => {
    const corners = (text: string) => {
      const { long, context } = bubblesOf();
      long.say(text, { seconds: 2, at: at() });
      const lines = context.calls.filter(([name]) => name === "lineTo" || name === "moveTo");
      const [xs, ys] = [1, 2].map((i) => lines.map((call) => call[i] as number)) as [
        number[],
        number[],
      ];
      return {
        wide: Math.max(...xs) - Math.min(...xs),
        top: Math.min(...ys),
        tip: Math.max(...ys),
      };
    };
    const short = corners("Mei!");
    const long = corners("Und ich zahl sonst Eintritt für die Achterbahn.");
    expect(short.wide).toBeLessThan(long.wide / 2);
    expect(short.top).toBeGreaterThan(long.top + 80);
    expect(short.tip).toBe(long.tip);
    expect(long.top).toBeGreaterThanOrEqual(0);
    expect(long.tip).toBeLessThanOrEqual(LONG_CELL.height);
    expect(long.wide).toBeLessThanOrEqual(LONG_CELL.width);
  });

  it("free what they hold on the graphics card", () => {
    const { long, map } = bubblesOf();
    const freed = vi.fn();
    map.addEventListener("dispose", freed);
    long.mesh.geometry.addEventListener("dispose", freed);
    long.mesh.addEventListener("dispose", freed);
    long.dispose();
    expect(freed).toHaveBeenCalledTimes(3);
  });
});

describe("the start of the game", () => {
  /** All files that this one loads with it, by its imports that are more than types. */
  function loads(path: string, found = new Set<string>()) {
    if (found.has(path)) return found;
    found.add(path);
    const code = readFileSync(path, "utf8");
    for (const [, from = ""] of code.matchAll(
      /^(?:import|export) (?!type\b)[^;]*?from "(\.[^"]+)";/gm,
    )) {
      const base = join(dirname(path), from);
      loads(existsSync(`${base}.ts`) ? `${base}.ts` : join(base, "index.ts"), found);
    }
    return found;
  }

  it("does not load the lines of the street, their voices or the long bubbles", () => {
    const start = [...loads("src/npc/index.ts")];
    expect(start).toContain("src/npc/shout.ts");
    expect(start).toContain("src/npc/street/startRules.ts");
    const late = ["lines", "voices", "longBubbles", "smokeBreak"].map((name) =>
      join("src/npc/street", `${name}.ts`),
    );
    expect(start.filter((path) => late.includes(path))).toEqual([]);
  });
});
