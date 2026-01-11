import type { ProcessNode, OutletProperties } from '@/app/types/process';
import type { InletProperties } from './calculations/types';
import type { SimulationState } from './simulationState';
import { buildTopologyMaps } from './topologyUtils';

/**
 * Convert outlet properties to inlet properties format
 */
export function convertOutletToInletProperties(
  outlet: OutletProperties,
  flow: number
): InletProperties {
  return {
    temperature: outlet.temperature,
    pressure: outlet.pressure,
    flow: flow,
    concentrations: outlet.concentrations || [],
  };
}

/**
 * Collect inlet properties from upstream nodes
 */
export function collectInletProperties(
  node: ProcessNode,
  state: SimulationState,
  inletToOutletMap: Map<string, string>,
  outletToNodeMap: Map<string, ProcessNode>
): InletProperties[] {
  const inletProperties: InletProperties[] = [];
  
  for (const inlet of node.data.inlets) {
    const sourceOutletId = inletToOutletMap.get(inlet.id);
    if (sourceOutletId) {
      const sourceNode = outletToNodeMap.get(sourceOutletId);
      if (sourceNode) {
        const sourceState = state.nodeStates.get(sourceNode.id);
        if (sourceState) {
          inletProperties.push(convertOutletToInletProperties(
            sourceState.outletProperties,
            sourceState.outletProperties.flow
          ));
        }
      }
    }
  }

  return inletProperties;
}

/**
 * Create a function to publish accumulated updates (throttled)
 */
export function createPublishUpdates(
  throttleInterval: number,
  pendingUpdates: Map<string, any>,
  getSimulationState: () => SimulationState | null,
  onUpdate: (state: SimulationState) => void,
  simulationSubscription: any
) {
  let lastPublishTime = 0;
  
  return function publishUpdates() {
    const now = Date.now();
    if (now - lastPublishTime >= throttleInterval) {
      // Publish all pending updates
      for (const [nodeId, nodeState] of pendingUpdates.entries()) {
        simulationSubscription.publish(nodeId, nodeState);
      }
      
      // Call onUpdate callback with current state
      const simulationState = getSimulationState();
      if (simulationState) {
        onUpdate(simulationState);
      }
      
      pendingUpdates.clear();
      lastPublishTime = now;
    }
  };
}
