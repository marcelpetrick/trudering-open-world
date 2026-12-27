// SPDX-License-Identifier: GPL-3.0-or-later
/** The car's health in the HUD: a small bar with the percent (owner 2026-12-15). */
import { FIRE_BELOW, SMOKE_BELOW } from "../fx/explosion";
import { inLanguage, say } from "../text/language";

/** Green while healthy, amber when the car smokes, red when it burns. */
export function healthColour(health: number): string {
  if (health >= SMOKE_BELOW) return "#4caf50";
  if (health >= FIRE_BELOW) return "#f0a830";
  return "#e53935";
}

export interface HealthBar {
  /**
   * Shows the health in percent. The bar goes on foot (visible false). While the car is whole it is
   * there for screen readers alone (index.html).
   */
  set(health: number, visible: boolean): void;
}

/** Appends a hidden meter to the container (the HUD header). */
export function createHealthBar(container: HTMLElement): HealthBar {
  const document = container.ownerDocument;
  const meter = document.createElement("div");
  meter.setAttribute("id", "car-health");
  meter.setAttribute("role", "meter");
  meter.setAttribute("aria-valuemin", "0");
  meter.setAttribute("aria-valuemax", "100");
  // Shown and hidden by its display style: an inline display would override the hidden attribute.
  // Its look is that of all boxes (index.html).
  Object.assign(meter.style, { display: "none" });
  const track = document.createElement("div");
  Object.assign(track.style, {
    width: "8rem",
    height: "0.55rem",
    background: "rgb(255 255 255 / 18%)",
    border: "1px solid rgb(255 255 255 / 35%)",
    borderRadius: "0.3rem",
    overflow: "hidden",
  });
  const fill = document.createElement("div");
  Object.assign(fill.style, { height: "100%" });
  const label = document.createElement("span");
  track.append(fill);
  meter.append(track, label);
  container.append(meter);

  let shown: number | undefined;
  inLanguage(() => {
    meter.setAttribute("aria-label", say().health.name);
    shown = undefined;
  });
  return {
    set(health, visible) {
      meter.style.display = visible ? "flex" : "none";
      if (health === shown) return;
      shown = health;
      meter.className = health < 100 ? "" : "whole";
      meter.setAttribute("aria-valuenow", String(health));
      fill.style.width = `${health}%`;
      fill.style.background = healthColour(health);
      label.textContent = say().health.now({ percent: health });
    },
  };
}
