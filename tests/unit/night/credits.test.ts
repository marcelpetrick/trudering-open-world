// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-009, REQ-075: the credit of the stars names what docs/assets.md names.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { starCredit } from "../../../src/night/credits";

it("credits the stars with source and licence, as docs/assets.md does", () => {
  const assets = readFileSync(new URL("../../../docs/assets.md", import.meta.url), "utf8");
  expect(starCredit.licence).toBe("BSD-3-Clause");
  expect(starCredit.text).toMatch(/Olaf Frohn.*changed: /);
  expect(assets).toContain(`(${starCredit.url})`);
  expect(assets).toContain(`\`${starCredit.file}\``);
  expect(assets).toContain(`\`${starCredit.licenceUrl.slice(2)}\``);
});
