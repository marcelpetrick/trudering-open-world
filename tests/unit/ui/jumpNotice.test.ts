// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-067: the length and time of a jump show for a moment, and the longest one is kept.
import { expect, test } from "vitest";
import { createJumpNotice, JUMP_MS } from "../../../src/ui/jumpNotice";

function setup() {
  const mounted: { id: string; style: Record<string, string>; textContent: string | null }[] = [];
  const notice = createJumpNotice(
    () => ({ id: "", style: {}, textContent: "" }),
    (element) => mounted.push(element),
  );
  const [element] = mounted as [(typeof mounted)[number]];
  return { notice, element };
}

test("shows a new longest jump for a moment", () => {
  const { notice, element } = setup();
  expect(element.id).toBe("jump-notice");
  expect(element.style.display).toBe("none");
  expect(notice.longest).toBeUndefined();
  notice.land({ length: 31.24, seconds: 1.263 }, 1000);
  expect(element.textContent).toBe("Longest jump: 31.2 m in 1.3 s");
  expect(element.style.display).toBe("block");
  expect(notice.longest).toEqual({ length: 31.24, seconds: 1.263 });
  notice.update(1000 + JUMP_MS - 1);
  expect(element.style.display).toBe("block");
  notice.update(1000 + JUMP_MS);
  expect(element.style.display).toBe("none");
});

test("a shorter jump names the longest one too, and a hop stays silent", () => {
  const { notice, element } = setup();
  notice.land({ length: 2.9, seconds: 0.3 }, 0);
  expect(element.textContent).toBe("");
  expect(notice.longest).toBeUndefined();
  notice.land({ length: 40, seconds: 1.5 }, 0);
  notice.land({ length: 20, seconds: 1 }, 100);
  expect(element.textContent).toBe("Jump: 20.0 m in 1.0 s · longest: 40.0 m in 1.5 s");
  expect(notice.longest?.length).toBe(40);
});
