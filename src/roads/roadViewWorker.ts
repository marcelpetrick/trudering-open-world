// SPDX-License-Identifier: GPL-3.0-or-later
import type { RoadViewReply, RoadViewRequest } from "./batches";
import { parseRoads } from "./format";
import { createRoads, createRoadView } from "./mesh";

let view: ReturnType<typeof createRoadView> | undefined;
self.onmessage = ({ data }: MessageEvent<RoadViewRequest>) => {
  if ("bytes" in data) {
    const roads = parseRoads(data.bytes);
    if (data.whole)
      send({ add: [{ key: "whole", batches: createRoads(roads, data.field) }], drop: [] });
    else view = createRoadView(roads, data.field, data.worn);
    return;
  }
  if (!view) throw new Error("Road view was not initialized.");
  send(view.update(data.x, data.z, data.others));
};

/** The buffers go over without a copy. */
function send(reply: RoadViewReply) {
  const transfer: Transferable[] = [];
  for (const batch of (reply?.add ?? []).flatMap(({ batches }) => batches)) {
    transfer.push(
      batch.index.buffer,
      batch.positions.buffer,
      batch.normals.buffer,
      batch.uv.buffer,
    );
    if (batch.across) transfer.push(batch.across.buffer);
  }
  self.postMessage(reply, { transfer });
}
