import type { WorkflowGraph, WorkflowRecord } from '@narrativeos/contracts/production';

type Slot = WorkflowRecord['imageSlots'][number];

// Only an explicitly optional LoadImage used exclusively by H3's optional image
// container may be omitted. A shared loader (mask, size, preview, etc.) is not safe.
export function skippableH3ImageSlot(graph: WorkflowGraph, slot: Slot): boolean {
  return [slot.port, ...(slot.mirrorPorts ?? [])].every(port => {
    if (port.jsonPath?.length || port.inputName !== 'image' || graph[port.nodeId]?.class_type !== 'LoadImage') return false;
    let uses = 0;
    for (const node of Object.values(graph)) for (const [name, value] of Object.entries(node.inputs)) {
      if (!Array.isArray(value) || value[0] !== port.nodeId) continue;
      if (value.length !== 2 || value[1] !== 0 || node.class_type !== 'MiniMaxH3ReferenceToVideo' || !/^ref_images\.ref_image_[0-8]$/.test(name)) return false;
      uses++;
    }
    return uses > 0;
  });
}

export function imageReferenceGraph(workflow: WorkflowRecord, selectedSlotIds: string[]): WorkflowGraph {
  const selected = new Set(selectedSlotIds);
  if (selected.size !== selectedSlotIds.length || selectedSlotIds.some(id => !workflow.imageSlots.some(slot => slot.slotId === id))) throw new Error('Invalid image selections');
  const graph = structuredClone(workflow.graph);
  for (const slot of workflow.imageSlots) {
    if (selected.has(slot.slotId)) continue;
    if (!slot.optional) throw new Error('Missing required image');
    if ([slot.port, ...(slot.mirrorPorts ?? [])].some(port => port.nodeId === workflow.outputNodeId || port.nodeId === workflow.outputPackNodeId)) throw new Error('Cannot omit an output node');
    if (skippableH3ImageSlot(graph, slot)) {
      for (const port of [slot.port, ...(slot.mirrorPorts ?? [])]) {
        for (const node of Object.values(graph)) for (const [name, value] of Object.entries(node.inputs)) {
          if (Array.isArray(value) && value[0] === port.nodeId) delete node.inputs[name];
        }
        delete graph[port.nodeId];
      }
    }
    // Other optional nodes keep their original empty value, as before. Never
    // allow an old filename to become an implicit reference after a bad mapping.
    else for (const port of [slot.port, ...(slot.mirrorPorts ?? [])]) {
      if (graph[port.nodeId]?.class_type === 'LoadImage') throw new Error('Cannot skip a shared image loader');
      let value: unknown = graph[port.nodeId]?.inputs[port.inputName];
      if (port.jsonPath?.length) {
        if (typeof value === 'string') value = JSON.parse(value);
        for (const key of port.jsonPath) value = value && typeof value === 'object' ? (value as Record<string | number, unknown>)[key] : undefined;
      }
      if (value !== '') throw new Error('Optional image cannot retain a default file');
    }
  }
  return graph;
}
