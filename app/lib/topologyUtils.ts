import type { ProcessNode, ProcessEdge } from '@/app/types/process';

/**
 * Build a map from node ID to ProcessNode for efficient lookup
 */
export function buildNodeMap(nodes: ProcessNode[]): Map<string, ProcessNode> {
  const nodeMap = new Map<string, ProcessNode>();
  for (const node of nodes) {
    nodeMap.set(node.id, node);
  }
  return nodeMap;
}

/**
 * Build a map from inlet port ID to source outlet port ID
 */
export function buildInletToOutletMap(edges: ProcessEdge[]): Map<string, string> {
  const inletToOutletMap = new Map<string, string>();
  for (const edge of edges) {
    if (edge.data?.fromPortId && edge.data?.toPortId) {
      inletToOutletMap.set(edge.data.toPortId, edge.data.fromPortId);
    }
  }
  return inletToOutletMap;
}

/**
 * Build a map from outlet port ID to ProcessNode
 */
export function buildOutletToNodeMap(nodes: ProcessNode[]): Map<string, ProcessNode> {
  const outletToNodeMap = new Map<string, ProcessNode>();
  for (const node of nodes) {
    for (const outlet of node.data.outlets) {
      outletToNodeMap.set(outlet.id, node);
    }
  }
  return outletToNodeMap;
}

/**
 * Build all topology maps for efficient lookup
 */
export function buildTopologyMaps(nodes: ProcessNode[], edges: ProcessEdge[]) {
  return {
    nodeMap: buildNodeMap(nodes),
    inletToOutletMap: buildInletToOutletMap(edges),
    outletToNodeMap: buildOutletToNodeMap(nodes),
  };
}
