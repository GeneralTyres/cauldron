import type { ProcessNode, ProcessEdge } from '@/app/types/process';

/**
 * Detect cycles in process topology
 * 
 * @param nodes - Array of process nodes
 * @param edges - Array of process edges
 * @returns Object with hasCycles flag and list of cycle paths
 */
export function detectCycles(
  nodes: ProcessNode[],
  edges: ProcessEdge[]
): { hasCycles: boolean; cycles: string[][] } {
  // Build directed graph: nodeId → Set of nodeIds it depends on (via edges)
  const graph = new Map<string, Set<string>>();
  const nodeIds = new Set(nodes.map(n => n.id));
  
  // Initialize graph
  for (const node of nodes) {
    graph.set(node.id, new Set());
  }
  
  // Build edge map: inlet port ID → source outlet port ID
  const inletToOutletMap = new Map<string, string>();
  const outletToNodeMap = new Map<string, ProcessNode>();
  
  for (const node of nodes) {
    for (const outlet of node.data.outlets) {
      outletToNodeMap.set(outlet.id, node);
    }
  }
  
  for (const edge of edges) {
    if (edge.data?.fromPortId && edge.data?.toPortId) {
      inletToOutletMap.set(edge.data.toPortId, edge.data.fromPortId);
    }
  }
  
  // Build graph edges: for each node, find nodes it depends on
  for (const node of nodes) {
    const dependencies = graph.get(node.id)!;
    for (const inlet of node.data.inlets) {
      const sourceOutletId = inletToOutletMap.get(inlet.id);
      if (sourceOutletId) {
        const sourceNode = outletToNodeMap.get(sourceOutletId);
        if (sourceNode) {
          dependencies.add(sourceNode.id);
        }
      }
    }
  }
  
  // DFS to detect cycles
  const cycles: string[][] = [];
  const visited = new Set<string>();
  const recStack = new Set<string>();
  const path: string[] = [];
  
  function dfs(nodeId: string): boolean {
    if (recStack.has(nodeId)) {
      // Found a cycle - extract cycle path
      const cycleStart = path.indexOf(nodeId);
      if (cycleStart >= 0) {
        const cycle = path.slice(cycleStart).concat(nodeId);
        cycles.push(cycle);
        return true;
      }
      return false;
    }
    
    if (visited.has(nodeId)) {
      return false;
    }
    
    visited.add(nodeId);
    recStack.add(nodeId);
    path.push(nodeId);
    
    const dependencies = graph.get(nodeId);
    if (dependencies) {
      for (const depId of dependencies) {
        if (dfs(depId)) {
          return true;
        }
      }
    }
    
    recStack.delete(nodeId);
    path.pop();
    return false;
  }
  
  // Check all nodes for cycles
  for (const nodeId of nodeIds) {
    if (!visited.has(nodeId)) {
      dfs(nodeId);
    }
  }
  
  return {
    hasCycles: cycles.length > 0,
    cycles,
  };
}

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
  // Detect cycles first
  const cycleResult = detectCycles(nodes, edges);
  if (cycleResult.hasCycles) {
    const cyclePaths = cycleResult.cycles.map(cycle => cycle.join(' → ')).join('; ');
    throw new Error(
      `Cycles detected in process topology. Current implementation does not support recycle loops.\n` +
      `Cycles: ${cyclePaths}\n` +
      `Please remove cycles from your process topology.`
    );
  }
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
