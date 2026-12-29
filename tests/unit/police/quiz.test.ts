// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-100: which question comes after a catch, and what counts as an answer.
import { describe, expect, it } from "vitest";
import { nextQuestion, QUIZ, readAnswer, resultOf, type Question } from "../../../src/police/quiz";

/** Every question that can come after this one, and how many there are. */
function possible(last?: Question) {
  let count = 1;
  const found: Question[] = [];
  for (let at = 0; at < count; at++)
    found.push(
      nextQuestion((many) => {
        count = many;
        return at;
      }, last),
    );
  return found;
}

describe("REQ-100 the question", () => {
  it("has both numbers from 2 to 10, and each pair comes", () => {
    const all = possible();
    expect(all).toHaveLength(81);
    expect(new Set(all.map(({ a, b }) => `${a}x${b}`)).size).toBe(81);
    const numbers = all.flatMap(({ a, b }) => [a, b]);
    expect([Math.min(...numbers), Math.max(...numbers)]).toEqual([QUIZ.least, QUIZ.most]);
    expect([QUIZ.least, QUIZ.most]).toEqual([2, 10]);
  });

  it("is never the last one again, the other way round neither", () => {
    const next = possible({ a: 6, b: 7 });
    expect(next).toHaveLength(79);
    expect(next).not.toContainEqual({ a: 6, b: 7 });
    expect(next).not.toContainEqual({ a: 7, b: 6 });
    // The same result is no reason: 3 × 4 can follow 2 × 6.
    expect(possible({ a: 2, b: 6 })).toContainEqual({ a: 3, b: 4 });
    expect(possible({ a: 5, b: 5 })).toHaveLength(80);
  });

  it("has its product as the answer", () => {
    expect([resultOf({ a: 6, b: 7 }), resultOf({ a: 10, b: 10 })]).toEqual([42, 100]);
  });
});

describe("REQ-100 the entry", () => {
  it.each([
    ["42", 42],
    [" 42 ", 42],
    ["042", 42],
    ["0", 0],
    ["100", 100],
    // Full width, as a Chinese keyboard writes them.
    ["\uFF14\uFF12", 42],
  ])("%j is the number %d", (entry, number) => {
    expect(readAnswer(entry)).toBe(number);
  });

  it.each(["", "  ", "hgf", "-1", "4.2", "4 2", "1e2", "1000", "🚓", "é"])(
    "%j is none",
    (entry) => {
      expect(readAnswer(entry)).toBeUndefined();
    },
  );
});
