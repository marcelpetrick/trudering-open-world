// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: the build takes the lines of remarks and the indentation out of the shader text (GLSL),
 * because no tool that makes code smaller looks into a text. Only the build uses this file.
 */

interface Node {
  readonly type: string;
  readonly start: number;
  readonly end: number;
}

/** A statement of a shader: a type of GLSL, a name, and what can follow the name. */
const SHADER =
  /(?:^|\n)\s*(?:(?:uniform|varying|const) )?(?:float|int|bool|vec[234]|mat[34]) \w+(?: =|;|\()/;

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "type" in value && "start" in value;
}

/** All pieces of the shader texts below this node, without the values between them. */
function shaderPieces(node: Node, code: string, found: Node[]): Node[] {
  if (node.type === "TemplateLiteral") {
    const pieces = (node as Node & { quasis: Node[] }).quasis;
    if (SHADER.test(code.slice(node.start + 1, node.end - 1))) found.push(...pieces);
  }
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value])
      if (isNode(child)) shaderPieces(child, code, found);
  }
  return found;
}

/** The same code with smaller shaders. A remark with a value in it stays, and so does each line. */
export function slimShaders(code: string, parse: (code: string) => unknown): string {
  if (!SHADER.test(code)) return code;
  const program = parse(code);
  if (!isNode(program)) return code;
  let slim = "";
  let from = 0;
  for (const { start, end } of shaderPieces(program, code, []).sort((a, b) => a.start - b.start)) {
    const text = code.slice(start, end).replace(/\n[ \t]*\/\/[^\n]*(?=\n)/g, "");
    slim += code.slice(from, start) + text.replace(/\n[ \t]+/g, "\n");
    from = end;
  }
  return slim + code.slice(from);
}
