import type { ProcessNode, ProcessEdge, OutletProperties, MassBalance, EnergyBalance } from '@/app/types/process';
import { isFeedComponent, isReactorComponent, isOutletComponent } from '@/app/types/process';
import type { CalculationResult } from '@/app/types/calculation';
import { topologicalSort } from './topologicalSort';
import { calculateFeed } from './calculations/feed';
import { calculateReactor } from './calculations/Reactor/reactor';
import { calculateOutlet } from './calculations/outlet';
import type { InletProperties } from './calculations/types';
import { printDebugLogs, clearDebugLogs } from './debugLogger';
import { buildTopologyMaps } from './topologyUtils';

// Re-export simulation controller types and functions
export { startDynamicSimulation, type SimulationController } from './simulationController';
export type { SimulationState } from './simulationState';

/**
 * Calculate process outlet properties
 * 
 * This function performs steady-state calculation of the entire process,
 * computing outlet properties for each node based on component type and
 * inlet connections.
 * 
 * @param nodes - Array of process nodes with component data
 * @param edges - Array of process edges connecting nodes
 * @returns Calculation result mapping node IDs to calculated outlet properties
 */
export async function calculateProcess(
  nodes: ProcessNode[],
  edges: ProcessEdge[]
): Promise<CalculationResult> {
  // Clear any previous logs at the start of calculation
  clearDebugLogs();
  
  const result: CalculationResult = {};
  
  // Topologically sort nodes to ensure dependencies are calculated first
  const sortedNodes = topologicalSort(nodes, edges);
  
  // Build topology maps for efficient lookup
  const { inletToOutletMap, outletToNodeMap } = buildTopologyMaps(nodes, edges);
  
  // Calculate outlet properties for each node in topological order
  for (const node of sortedNodes) {
    result[node.id] = {
      outlets: {},
    };
    
    // Collect inlet properties from connected sources
    const inletProperties: InletProperties[] = [];
    for (const inlet of node.data.inlets) {
      const sourceOutletId = inletToOutletMap.get(inlet.id);
      if (sourceOutletId) {
        const sourceNode = outletToNodeMap.get(sourceOutletId);
        if (sourceNode) {
          // Since nodes are topologically sorted, source nodes are already calculated
          const sourceOutlet = result[sourceNode.id]?.outlets[sourceOutletId];
          if (sourceOutlet) {
            inletProperties.push({
              temperature: sourceOutlet.temperature,
              pressure: sourceOutlet.pressure,
              flow: sourceOutlet.flow,
              concentrations: sourceOutlet.concentrations || [],
            });
          }
        }
      }
    }
    
    // Calculate outlet properties based on component type
    let outletProperties: OutletProperties;
    let conversion: number | undefined;
    let massBalance: MassBalance | undefined;
    let energyBalance: EnergyBalance | undefined;
    const componentData = node.data;
    if (isFeedComponent(componentData)) {
      outletProperties = calculateFeed(componentData);
    } else if (isReactorComponent(componentData)) {
      const reactorResult = await calculateReactor(componentData, inletProperties);
      // Extract conversion and balances before assigning outlet properties
      conversion = reactorResult.conversion;
      massBalance = reactorResult.massBalance;
      energyBalance = reactorResult.energyBalance;
      // Remove conversion and balances from outlet properties (they're not part of OutletProperties type)
      const { conversion: _, massBalance: __, energyBalance: ___, ...outletProps } = reactorResult;
      outletProperties = outletProps;
    } else if (isOutletComponent(componentData)) {
      outletProperties = calculateOutlet(componentData, inletProperties);
    } else {
      // Fallback: zero values
      outletProperties = {
        temperature: 0,
        pressure: 0,
        flow: 0,
        concentrations: [],
      };
    }
    
    // Assign calculated values to all outlets
    // For outlet components (which have no outlets), store values using inlet port IDs
    if (node.data.componentType === 'outlet' && node.data.outlets.length === 0) {
      // Store inlet values for outlet components
      for (const inlet of node.data.inlets) {
        result[node.id].outlets[inlet.id] = outletProperties;
      }
    } else {
      // Normal case: store values for outlets
      for (const outlet of node.data.outlets) {
        result[node.id].outlets[outlet.id] = outletProperties;
      }
    }

    // Store conversion and balances for reactors
    if (conversion !== undefined) {
      result[node.id].conversion = conversion;
    }
    if (massBalance !== undefined) {
      result[node.id].massBalance = massBalance;
    }
    if (energyBalance !== undefined) {
      result[node.id].energyBalance = energyBalance;
    }
  }
  
  // Print all accumulated debug logs at the end
  await printDebugLogs();
  
  return result;
}
