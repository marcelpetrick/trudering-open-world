// SPDX-License-Identifier: GPL-3.0-or-later
import { packRoadBatches, type RoadViewReply, type RoadViewRequest } from "./batches";
import { parseRoads } from "./format";
import { createRoadMaterials } from "./materials";
import { createRoadView } from "./mesh";

let view: ReturnType<typeof createRoadView> | undefined;
self.onmessage = ({ data }: MessageEvent<RoadViewRequest>) => {
  if ("bytes" in data) {
    view = createRoadView(parseRoads(data.bytes), data.field, createRoadMaterials({}));
    return;
  }
  if (!view) throw new Error("Road view was not initialized.");
  const batches: RoadViewReply = view.update(data.x, data.z) ? packRoadBatches(view.group) : null;
  const transfer: Transferable[] = [];
  for (const batch of batches ?? []) {
    transfer.push(
      batch.index.buffer,
      batch.positions.buffer,
      batch.normals.buffer,
      batch.uv.buffer,
    );
    if (batch.across) transfer.push(batch.across.buffer);
  }
  self.postMessage(batches, { transfer });
};
