import type { ProcessNode, ProcessEdge } from '@/app/types/process';

/**
 * Topologically sort nodes from sources (feeds) to sinks (outlets)
 * Ensures dependencies are calculated before dependent nodes
 * 
 * Uses Kahn's algorithm to determine the correct processing order based on
 * the graph topology defined by edges connecting outlet ports to inlet ports.
 * 
 * @param nodes - Array of process nodes
 * @param edges - Array of process edges
 * @returns Topologically sorted array of nodes
 */
export function topologicalSort(nodes: ProcessNode[], edges: ProcessEdge[]): ProcessNode[] {
  // Build maps for dependency tracking
  const nodeMap = new Map<string, ProcessNode>();
  for (const node of nodes) {
    nodeMap.set(node.id, node);
  }
  
  // Map from outlet port ID to source node ID
  const outletToNodeMap = new Map<string, ProcessNode>();
  for (const node of nodes) {
    for (const outlet of node.data.outlets) {
      outletToNodeMap.set(outlet.id, node);
    }
  }
  
  // Map from inlet port ID to source outlet port ID
  const inletToOutletMap = new Map<string, string>();
  for (const edge of edges) {
    if (edge.data?.fromPortId && edge.data?.toPortId) {
      inletToOutletMap.set(edge.data.toPortId, edge.data.fromPortId);
    }
  }
  
  // Build dependency graph: nodeId -> Set of nodeIds it depends on
  const dependencies = new Map<string, Set<string>>();
  for (const node of nodes) {
    dependencies.set(node.id, new Set());
    
    // Find all nodes this node depends on (via its inlets)
    for (const inlet of node.data.inlets) {
      const sourceOutletId = inletToOutletMap.get(inlet.id);
      if (sourceOutletId) {
        const sourceNode = outletToNodeMap.get(sourceOutletId);
        if (sourceNode) {
          dependencies.get(node.id)!.add(sourceNode.id);
        }
      }
    }
  }
  
  // Kahn's algorithm for topological sort
  const sorted: ProcessNode[] = [];
  const inDegree = new Map<string, number>();
  
  // Initialize in-degree (number of dependencies)
  for (const node of nodes) {
    inDegree.set(node.id, dependencies.get(node.id)!.size);
  }
  
  // Start with nodes that have no dependencies (feed nodes or isolated nodes)
  const queue: ProcessNode[] = [];
  for (const node of nodes) {
    if (inDegree.get(node.id) === 0) {
      queue.push(node);
    }
  }
  
  // Process nodes in topological order
  while (queue.length > 0) {
    // Sort queue to prioritize feed nodes, then reactors, then outlets
    queue.sort((a, b) => {
      const order = { feed: 0, reactor: 1, outlet: 2 };
      return order[a.data.componentType] - order[b.data.componentType];
    });
    
    const node = queue.shift()!;
    sorted.push(node);
    
    // Find nodes that depend on this node
    for (const [dependentId, deps] of dependencies.entries()) {
      if (deps.has(node.id)) {
        const newInDegree = inDegree.get(dependentId)! - 1;
        inDegree.set(dependentId, newInDegree);
        
        if (newInDegree === 0) {
          const dependentNode = nodeMap.get(dependentId);
          if (dependentNode) {
            queue.push(dependentNode);
          }
        }
      }
    }
  }
  
  // If there are cycles or unprocessed nodes, add them at the end
  const processedIds = new Set(sorted.map(n => n.id));
  for (const node of nodes) {
    if (!processedIds.has(node.id)) {
      sorted.push(node);
    }
  }
  
  return sorted;
}
