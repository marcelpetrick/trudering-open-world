// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073: every dialog that a key or a button opens, except the big map: Help, About, Options,
 * What's new, the paint shop, the vehicle menu and Sources. No picture needs them before, so the
 * game loads this file after the start (src/guard/later.ts).
 */
import type { VehicleId, VehicleSpec } from "../car/spec";
import type { VehicleAnswer } from "../game/vehicleChoice";
import type { CarColour } from "../missions/paint";
import { renderAbout } from "./aboutOverlay";
import { renderChangelog, withBuildTime } from "./changelogOverlay";
import { renderHelp, type HelpModel } from "./help";
import { renderOptions, type OptionsModel } from "./optionsOverlay";
import { renderPaint } from "./paintOverlay";
import { RELEASES } from "./releases";
import { collectSources, renderSources, type SourceEntry } from "./sources";
import { renderVehicles } from "./vehicleOverlay";

export interface DialogsModel {
  /** The containers of Help and of Sources; those of the other dialogs come right after Help. */
  readonly containers: { readonly help: HTMLElement; readonly sources: HTMLElement };
  /** The version without its "v". */
  readonly version: string;
  /** What the help opens; it closes first. */
  readonly open: HelpModel;
  readonly options: Omit<OptionsModel, "version">;
  readonly vehicles: readonly VehicleSpec[];
  /** The ID of the vehicle that the player has now; "" for a car of the street (REQ-098). */
  readonly chosen: () => string;
  /** The ID of the colour that the vehicle has now. */
  readonly colour: () => string;
  readonly colours: readonly CarColour[];
  /** Changes the vehicle; the answer is why it cannot, or undefined when it did. */
  readonly onVehicle: (id: VehicleId) => VehicleAnswer;
  readonly onColour: (id: string) => void;
  /** REQ-083: the ID of the decal that the vehicle has now; each vehicle has its own. */
  readonly decal: () => string;
  readonly onDecal: (id: string) => void;
  /** CR-11: whether the vehicle of now has white stripes in blue. */
  readonly finish: () => boolean;
  readonly attribution: readonly SourceEntry[];
}

/** Mounts the dialogs, all closed. Open one with showModal(). */
export function createDialogs(model: DialogsModel) {
  const { containers, version, options, vehicles, attribution, onColour } = model;
  let last = containers.help;
  /** The dialogs stand in the page in the order in which they are made. */
  const container = (id: string) => {
    const element = last.ownerDocument.createElement("div");
    element.setAttribute("id", id);
    last.after(element);
    last = element;
    return element;
  };
  /** REQ-050, REQ-058: the paint shop and the vehicle menu change the same colour. */
  const colour = {
    colours: model.colours,
    chosen: model.colour(),
    onChoose(id: string) {
      onColour(id);
      showColour();
      // The red car in blue has a decal of its own.
      showDecal();
    },
  };
  function showColour() {
    const id = model.colour();
    paint.showColour(id);
    menu.showColour(id);
  }
  const decal = {
    chosen: model.decal(),
    onChoose(id: string) {
      model.onDecal(id);
      showDecal();
    },
  };
  function showDecal() {
    const [id, finish] = [model.decal(), model.finish()];
    paint.showDecal(id, finish);
    menu.showDecal(id, finish);
  }
  function dress() {
    showColour();
    showDecal();
  }
  const help = renderHelp(containers.help, model.open);
  const about = renderAbout(container("about"), {
    version: `v${version}`,
    libraries: __LIBRARIES__,
    tools: __TOOLS__,
  });
  const optionsMenu = renderOptions(container("options"), { ...options, version });
  const changelog = renderChangelog(container("changelog"), {
    releases: withBuildTime(RELEASES, version, __RELEASE_TIME__),
  });
  const paint = renderPaint(container("paint"), colour, decal);
  const menu = renderVehicles(container("vehicles"), {
    vehicles,
    chosen: model.chosen(),
    onVehicle(id) {
      const answer = model.onVehicle(id);
      // A late vehicle has its paint and its decal when it is there.
      if (answer instanceof Promise) void answer.then(dress);
      else dress();
      return answer;
    },
    colour,
    decal,
  });
  showDecal();
  /** REQ-098: the player may have another vehicle than at the last look into the menu. */
  function refresh() {
    menu.showVehicle(model.chosen());
    dress();
  }
  const sources = renderSources(containers.sources, collectSources({ attribution }));
  return {
    help,
    about,
    options: optionsMenu,
    changelog,
    paint,
    sources,
    vehicles: Object.assign(menu, { refresh }),
  };
}
export type Dialogs = ReturnType<typeof createDialogs>;
