// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: the length and time of a jump show for a moment, and the longest one is kept.
import { expect, test } from "vitest";
import { createJumpNotice } from "../../../src/ui/jumpNotice";

function setup() {
  const shown: string[] = [];
  return { notice: createJumpNotice((text) => shown.push(text())), shown };
}

test("shows a new longest jump", () => {
  const { notice, shown } = setup();
  expect(notice.longest).toBeUndefined();
  notice.land({ length: 31.24, seconds: 1.263 });
  expect(shown).toEqual(["Longest jump: 31.2 m in 1.3 s"]);
  expect(notice.longest).toEqual({ length: 31.24, seconds: 1.263 });
});

test("a shorter jump names the longest one too, and a hop stays silent", () => {
  const { notice, shown } = setup();
  notice.land({ length: 2.9, seconds: 0.3 });
  expect(shown).toEqual([]);
  expect(notice.longest).toBeUndefined();
  notice.land({ length: 40, seconds: 1.5 });
  notice.land({ length: 20, seconds: 1 });
  expect(shown.at(-1)).toBe("Jump: 20.0 m in 1.0 s · longest: 40.0 m in 1.5 s");
  expect(notice.longest?.length).toBe(40);
});
