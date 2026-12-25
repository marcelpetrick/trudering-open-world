// SPDX-License-Identifier: GPL-3.0-or-later
import type { RoadViewReply, RoadViewRequest } from "./batches";
import { parseRoads } from "./format";
import { createRoadView } from "./mesh";

let view: ReturnType<typeof createRoadView> | undefined;
self.onmessage = ({ data }: MessageEvent<RoadViewRequest>) => {
  if ("bytes" in data) {
    view = createRoadView(parseRoads(data.bytes), data.field);
    return;
  }
  if (!view) throw new Error("Road view was not initialized.");
  const reply: RoadViewReply = view.update(data.x, data.z);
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
};
