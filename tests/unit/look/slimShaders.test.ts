// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the built game carries its shaders without remarks and indentation, and nothing else
// in them changes.
import { parseSync } from "vite";
import { expect, test } from "vitest";
import { slimShaders } from "../../../src/look/slimShaders";

const slim = (code: string) => slimShaders(code, (js) => parseSync("a.js", js).program);

test("a shader loses its lines of remarks and its indentation", () => {
  const code =
    "const a = `\n  // A remark with ß and 🌳.\n  #ifdef USE_MAP\n    vec3 up = vec3(0.0); // kept\n  #endif\n`;";
  expect(slim(code)).toBe("const a = `\n#ifdef USE_MAP\nvec3 up = vec3(0.0); // kept\n#endif\n`;");
});

test("the values inside a shader stay, also behind a remark", () => {
  const code =
    "const a = `\n  float b = ${ size(1) };\n  // at most ${LIMIT}\n  // gone\n  float c = ${  x  } ;\n`;";
  expect(slim(code)).toBe(
    "const a = `\nfloat b = ${ size(1) };\n// at most ${LIMIT}\nfloat c = ${  x  } ;\n`;",
  );
});

test("a shader inside a value of another text is found", () => {
  const code = "f(`a ${ g(`\n  float b;\n`) }`);";
  expect(slim(code)).toBe("f(`a ${ g(`\nfloat b;\n`) }`);");
});

test("another text beside a shader stays as it is", () => {
  const page = "const page = `\n  <p>Grüße</p>\n  // no shader\n`;";
  expect(slim(`${page} const a = \`\n  float b;\n\`;`)).toBe(`${page} const a = \`\nfloat b;\n\`;`);
});

test("other texts stay as they are", () => {
  for (const code of [
    "const page = `\n  <p>float; it</p>\n  // no shader\n`;",
    'const line = "\\n  float a;";',
    "const url = `https://example.org/${id}`;",
    "const text = `\n    Ein Satz über Boote.\n`;",
  ])
    expect(slim(code)).toBe(code);
});
