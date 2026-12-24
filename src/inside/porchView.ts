// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-065: the hint at a door and the dark picture while the player goes through it. */
export function createPorchView(root: Pick<HTMLElement, "append" | "ownerDocument">) {
  const make = (id: string, style: string) => {
    const element = root.ownerDocument.createElement("div");
    element.setAttribute("id", id);
    element.setAttribute("style", style);
    element.hidden = true;
    root.append(element);
    return element;
  };
  const shade = "position:fixed;inset:0;z-index:4;background:#0b0d0e;pointer-events:none;opacity:";
  const fade = make("door-fade", `${shade}0`);
  // In the middle, below the figure and above the footer and the touch buttons.
  const hint = make(
    "door-hint",
    "position:fixed;left:50%;bottom:27%;transform:translateX(-50%);z-index:20;max-width:80vw;" +
      "box-sizing:border-box;padding:.5rem .9rem;border-radius:.5rem;pointer-events:none;" +
      "background:rgb(18 27 30 / 88%);border:1px solid rgb(255 255 255 / 24%);color:#ffdc72;" +
      "font-size:.95rem;font-weight:650;text-align:center",
  );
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
