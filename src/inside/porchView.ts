// SPDX-License-Identifier: GPL-3.0-or-later
interface Holder {
  readonly ownerDocument: Document;
  append(child: HTMLElement): void;
}

/**
 * REQ-065: the hint at a door and the dark picture while the player goes through it. The hint stands
 * with the other `notices` of the page (index.html).
 */
export function createPorchView(root: Holder, notices: Holder) {
  const make = (id: string, holder: Holder) => {
    const element = root.ownerDocument.createElement("div");
    element.setAttribute("id", id);
    element.hidden = true;
    holder.append(element);
    return element;
  };
  const shade = "position:fixed;inset:0;z-index:4;background:#0b0d0e;pointer-events:none;opacity:";
  const fade = make("door-fade", root);
  fade.setAttribute("style", `${shade}0`);
  const hint = make("door-hint", notices);
  hint.setAttribute("role", "status");
  let level = 0;
  return {
    show(text: string, dark: number) {
      if (hint.textContent !== text) {
        hint.textContent = text;
        hint.hidden = text === "";
      }
      if (dark === level) return;
      level = dark;
      fade.setAttribute("style", `${shade}${dark.toFixed(3)}`);
      fade.hidden = dark === 0;
    },
  };
}
