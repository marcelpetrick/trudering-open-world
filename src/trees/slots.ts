// SPDX-License-Identifier: GPL-3.0-or-later
// The slots of an instanced mesh, packed without gaps. A plant that comes or goes touches its own
// slot and at most the last one, so a sort uploads what changed and not the whole forest (REQ-073).
import type { BufferAttribute, InstancedMesh } from "three";
import { uploadSlots } from "../uploadSlots";
import type { TreeInstance } from "./instances";

/** `variants` is the attribute with the variant of each slot, for the shared impostor mesh. */
export function createSlots(mesh: InstancedMesh, variants?: BufferAttribute) {
  const plants: TreeInstance[] = [];
  const slotOf = new Map<TreeInstance, number>();
  const colours = mesh.instanceColor as BufferAttribute;

  function put(plant: TreeInstance, slot: number) {
    plants[slot] = plant;
    slotOf.set(plant, slot);
    mesh.setMatrixAt(slot, plant.matrix);
    mesh.setColorAt(slot, plant.colour);
    variants?.setX(slot, plant.variant);
    for (const attribute of [mesh.instanceMatrix, colours, variants]) {
      if (attribute) uploadSlots(attribute, slot);
    }
  }
  function resize() {
    mesh.count = plants.length;
    mesh.visible = plants.length > 0;
  }

  return {
    add(plant: TreeInstance) {
      put(plant, plants.length);
      resize();
    },
    /** The last plant fills the gap. */
    remove(plant: TreeInstance) {
      const slot = slotOf.get(plant) as number;
      const last = plants.pop() as TreeInstance;
      slotOf.delete(plant);
      if (last !== plant) put(last, slot);
      resize();
    },
    /** Writes the matrix of a plant that has moved; a plant of another mesh is ignored. */
    move(plant: TreeInstance) {
      const slot = slotOf.get(plant);
      if (slot === undefined) return;
      mesh.setMatrixAt(slot, plant.matrix);
      uploadSlots(mesh.instanceMatrix, slot);
    },
  };
}

export type Slots = ReturnType<typeof createSlots>;
