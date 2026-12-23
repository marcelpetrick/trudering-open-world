// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Keeps the lower edge of the HUD box in the CSS variable --hud-bottom, so that the police banner
 * stands below the box in a low window (REQ-051). The box moves with its own size and with the
 * margins of the layer around it, which has the size of the window.
 */
export function trackHudBottom(header: HTMLElement): void {
  const { style } = header.ownerDocument.documentElement;
  const observer = new ResizeObserver(() => {
    style.setProperty("--hud-bottom", `${header.getBoundingClientRect().bottom}px`);
  });
  observer.observe(header);
  observer.observe(header.parentElement as HTMLElement);
}
