// SPDX-License-Identifier: GPL-3.0-or-later
// Which functions a CPU profile of Chrome was in: pure, unit-tested.

interface CallFrame {
  functionName: string;
  url: string;
  lineNumber: number;
}

export interface CpuProfile {
  nodes: { id: number; callFrame: CallFrame }[];
  samples?: number[];
  timeDeltas?: number[];
}

/** A node of the allocation profile: what the function itself took, in bytes. */
export interface HeapNode {
  callFrame: CallFrame;
  selfSize: number;
  children: HeapNode[];
}

function nameOf({ functionName, url, lineNumber }: CallFrame) {
  const file = url.split("/").at(-1);
  return (functionName || "(anonymous)") + (file ? ` ${file}:${lineNumber + 1}` : "");
}

/** Self time in ms per function and source position, added up over all call stacks. */
export function selfTimes({ nodes, samples = [], timeDeltas = [] }: CpuProfile) {
  const byNode = new Map<number, number>();
  samples.forEach((node, index) => {
    byNode.set(node, (byNode.get(node) ?? 0) + (timeDeltas[index] ?? 0) / 1000);
  });
  const byFunction = new Map<string, number>();
  for (const { id, callFrame } of nodes) {
    const name = nameOf(callFrame);
    byFunction.set(name, (byFunction.get(name) ?? 0) + (byNode.get(id) ?? 0));
  }
  return [...byFunction]
    .filter(([, ms]) => ms > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, ms]) => ({ name, ms: Number(ms.toFixed(2)) }));
}

/** The functions with the most self time, without the time in which the page waited. */
export function topFunctions(profile: CpuProfile, count: number) {
  return selfTimes(profile)
    .filter(({ name }) => name !== "(idle)")
    .slice(0, count);
}

/** The functions that took the most memory, in KiB, added up over all call stacks. */
export function topAllocations(head: HeapNode, count: number) {
  const byFunction = new Map<string, number>();
  const visit = ({ callFrame, selfSize, children }: HeapNode) => {
    const name = nameOf(callFrame);
    byFunction.set(name, (byFunction.get(name) ?? 0) + selfSize);
    children.forEach(visit);
  };
  visit(head);
  return [...byFunction]
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([name, bytes]) => ({ name, kib: Math.round(bytes / 1024) }));
}
