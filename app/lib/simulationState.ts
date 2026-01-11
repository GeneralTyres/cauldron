/**
 * State management for dynamic simulation
 * 
 * This module handles initialization and updates of simulation state,
 * including state propagation and steady-state detection.
 */

import type { ProcessNode, ProcessEdge, OutletProperties } from '@/app/types/process';
import type { ReactorComponentData } from '@/app/types/process';
import { isReactorComponent, isFeedComponent } from '@/app/types/process';
import { simulationSubscription, type NodeState } from './simulationSubscription';
import { initializeHoldup } from './calculations/Reactor/dynamic/reactorDynamic';
import { calculateMolarFlows } from './calculations/Reactor/reactorUtils';
import { calculateOutletFlowsFromHoldup } from './calculations/Reactor/dynamic/reactorDynamic';
import { calculateFeed } from './calculations/feed';
import { loadCompounds } from './csvLoader';
import type { InletProperties } from './calculations/types';
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from './units';
import { STEADY_STATE_TOLERANCE, STEADY_STATE_PERSISTENCE, DEFAULT_PRESSURE } from './calculations/Reactor/constants';

/**
 * Overall simulation state
 */
export interface SimulationState {
  time: number; // Current simulation time (s)
  nodeStates: Map<string, NodeState>;
  isRunning: boolean;
  isPaused: boolean;
}

/**
 * History of derivative checks for steady-state detection
 */
export interface DerivativeHistory {
  checks: Array<{
    time: number;
    derivatives: Map<string, number[]>;
    isSteady: boolean;
  }>;
  windowStart?: number; // Time when steady-state window started
}

/**
 * Initialize simulation state from process nodes
 * 
 * @param nodes - Process nodes
 * @param edges - Process edges
 * @returns Initialized simulation state
 */
export async function initializeSimulationState(
  nodes: ProcessNode[],
  edges: ProcessEdge[]
): Promise<SimulationState> {
  const nodeStates = new Map<string, NodeState>();
  const compounds = await loadCompounds();

  // Build inlet-to-outlet mapping for collecting inlet properties
  const inletToOutletMap = new Map<string, string>();
  const outletToNodeMap = new Map<string, ProcessNode>();

  for (const edge of edges) {
    if (edge.data?.fromPortId && edge.data?.toPortId) {
      inletToOutletMap.set(edge.data.toPortId, edge.data.fromPortId);
    }
  }

  for (const node of nodes) {
    for (const outlet of node.data.outlets) {
      outletToNodeMap.set(outlet.id, node);
    }
  }

  // First pass: Initialize feed nodes to ensure they have calculated outlet properties
  // This ensures reactors can get proper inlet properties during initialization
  for (const node of nodes) {
    if (isFeedComponent(node.data)) {
      const outletProperties = calculateFeed(node.data);
      nodeStates.set(node.id, {
        temperature: outletProperties.temperature,
        outletProperties,
      });
      // Set a feed node's calculated outlet properties to it's feed
      node.data.calculated.outlets[node.data.outlets[0].id] = {
        temperature: outletProperties.temperature,
        pressure: outletProperties.pressure,
        flow: outletProperties.flow,
        concentrations: outletProperties.concentrations,
      };
    }
  }

  // Second pass: Initialize reactors using feed node states (or calculated properties)
  for (const node of nodes) {
    if (isReactorComponent(node.data)) {
      const reactorData = node.data as ReactorComponentData;

      // Collect inlet properties from connected sources
      // Prefer nodeStates (from feeds), fallback to calculated properties
      const inletProperties: InletProperties[] = [];
      for (const inlet of node.data.inlets) {
        const sourceOutletId = inletToOutletMap.get(inlet.id);
        if (sourceOutletId) {
          const sourceNode = outletToNodeMap.get(sourceOutletId);
          if (sourceNode) {
            // First try to get from nodeStates (for feeds initialized above)
            const sourceState = nodeStates.get(sourceNode.id);
            if (sourceState) {
              inletProperties.push({
                temperature: sourceState.outletProperties.temperature,
                pressure: sourceState.outletProperties.pressure,
                flow: sourceState.outletProperties.flow,
                concentrations: sourceState.outletProperties.concentrations || [],
              });
            } else if (sourceNode.data.calculated?.outlets[sourceOutletId]) {
              // Fallback to calculated properties
              const outlet = sourceNode.data.calculated.outlets[sourceOutletId];
              inletProperties.push({
                temperature: outlet.temperature,
                pressure: outlet.pressure,
                flow: outlet.flow,
                concentrations: outlet.concentrations || [],
              });
            }
          }
        }
      }

      // Initialize holdup
      let holdup: Map<string, number>;
      let temperature: number;

      if (reactorData.holdup) {
        // Use existing holdup if present
        holdup = new Map<string, number>(Object.entries(reactorData.holdup.species));
        temperature = reactorData.holdup.temperature;
      } else {
        // Initialize from initial conditions
        const initialized = await initializeHoldup(reactorData, inletProperties, compounds);
        holdup = initialized.holdup;
        temperature = initialized.temperature;
      }

      // Calculate outlet properties from holdup
      const { molarFlows: inletMolarFlows } = calculateMolarFlows(inletProperties, compounds);
      
      // Get pressure from inlet or default
      const pressure = inletProperties.length > 0 && inletProperties[0].pressure > 0
        ? inletProperties[0].pressure : 101325; // Default to atmospheric pressure
      
      // Get reactor volume (required)
      const volumeParam = getParameterValue(reactorData, 'volume');
      if (!volumeParam) {
        throw new Error(`Volume parameter required for reactor ${node.id}`);
      }
      const volumeDef = getParameterDefinition('volume');
      const volumeSI = toSI(volumeParam, volumeDef.siUnit);
      const volume = volumeSI.value ?? 0;

      if (volume <= 0) {
        throw new Error(`Invalid volume parameter for reactor ${node.id}: ${volume} m³`);
      }

      // Calculate outlet flows from holdup using ideal gas law: V̇_out = (ΣN·R·T)/P
      // Returns molar flows (mol/s) - INTERNAL UNIT
      const { outletFlows: outletMolarFlows } = calculateOutletFlowsFromHoldup(
        holdup,
        volume,
        temperature,
        pressure
      );

      // Convert outlet flows to OutletProperties format
      // Calculate total molar flow (mol/s)
      const totalOutletFlow = Array.from(outletMolarFlows.values()).reduce((sum, f) => sum + f, 0);
      
      // Convert to mass flow (kg/s) for UI display
      // Use compound molecular weights for conversion
      let totalMassFlow = 0;
      for (const [substance, molarFlow] of outletMolarFlows.entries()) {
        const compound = compounds.get(substance);
        if (compound) {
          // Convert molecular weight from g/mol to kg/mol, then multiply by molar flow
          const molecularWeightKgPerMol = compound.molecularWeight / 1000; // kg/mol
          totalMassFlow += molarFlow * molecularWeightKgPerMol; // (mol/s) * (kg/mol) = kg/s
        }
      }

      const outletConcentrations = Array.from(outletMolarFlows.entries()).map(([substance, flow]) => ({
        substance,
        value: totalOutletFlow > 0 ? flow / totalOutletFlow : 0,
        unit: 'fraction' as const,
      }));

      const outletProperties: OutletProperties = {
        temperature,
        pressure,
        flow: totalMassFlow, // Mass flow in kg/s
        concentrations: outletConcentrations,
      };

      nodeStates.set(node.id, {
        holdup,
        temperature,
        outletProperties,
      });
    } else {
      // Non-reactor nodes: use calculated outlet properties if available
      const outletProps = node.data.calculated?.outlets;
      if (outletProps && Object.keys(outletProps).length > 0) {
        const firstOutlet = Object.values(outletProps)[0];
        nodeStates.set(node.id, {
          temperature: firstOutlet.temperature,
          outletProperties: firstOutlet,
        });
      } else {
        // Default state for non-reactor nodes
        nodeStates.set(node.id, {
          temperature: 300,
          outletProperties: {
            temperature: 300,
            pressure: 101325,
            flow: 0,
            concentrations: [],
          },
        });
      }
    }
  }

  return {
    time: 0,
    nodeStates,
    isRunning: false,
    isPaused: false,
  };
}

/**
 * Update simulation state after one time step
 * Publishes updates to subscribers
 * 
 * @param state - Current simulation state
 * @param nodeUpdates - Map of node ID to updated node state
 * @returns Updated simulation state
 */
export function updateSimulationState(
  state: SimulationState,
  nodeUpdates: Map<string, NodeState>
): SimulationState {
  const newState = {
    ...state,
    nodeStates: new Map(state.nodeStates),
  };

  // Update node states and publish to subscribers
  for (const [nodeId, nodeState] of nodeUpdates.entries()) {
    newState.nodeStates.set(nodeId, nodeState);
    simulationSubscription.publish(nodeId, nodeState);
  }

  return newState;
}

/**
 * Check if system has reached steady-state (basic implementation)
 * 
 * Full hysteresis-based detection will be implemented in Phase 6.
 * This is a basic check that all derivatives are near zero.
 * 
 * @param state - Current simulation state
 * @param derivatives - Map of node ID to derivative vector
 * @param tolerance - Tolerances for steady-state detection
 * @returns true if steady-state reached
 */
export function isSteadyState(
  state: SimulationState,
  derivatives: Map<string, number[]>,
  tolerance: { material?: number; energy?: number } = {
    material: 1e-6, // mol/s
    energy: 1e-3,  // K/s
  }
): boolean {
  // Check all reactors have derivatives near zero
  for (const [nodeId, derivs] of derivatives.entries()) {
    const nodeState = state.nodeStates.get(nodeId);
    if (!nodeState) continue;

    // Check material balance derivatives (all except last, which is temperature)
    for (let i = 0; i < derivs.length - 1; i++) {
      if (Math.abs(derivs[i]) > tolerance.material!) {
        return false;
      }
    }

    // Check energy balance derivative (last element)
    if (Math.abs(derivs[derivs.length - 1]) > tolerance.energy!) {
      return false;
    }
  }

  return true;
}

/**
 * Calculate normalized derivative norm for steady-state detection
 * 
 * Norm: max(|dN_i/dt| / max(N_i, ε), |dT/dt| / T)
 * 
 * @param derivatives - Derivative vector [dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]
 * @param holdup - Holdup map (species → moles)
 * @param temperature - Current temperature (K)
 * @returns Normalized derivative norm
 */
export function calculateDerivativeNorm(
  derivatives: number[],
  holdup: Map<string, number>,
  temperature: number
): number {
  if (derivatives.length === 0) {
    return 0;
  }
  
  const EPSILON = 1e-10; // Small value to prevent division by zero
  
  // Calculate norm for material balance derivatives
  let norm_N = 0;
  const speciesList = Array.from(holdup.keys());
  for (let i = 0; i < speciesList.length && i < derivatives.length - 1; i++) {
    const dN_dt = derivatives[i];
    const N_i = holdup.get(speciesList[i]) ?? 0;
    const scale = Math.max(N_i, EPSILON);
    const relativeDerivative = Math.abs(dN_dt) / scale;
    norm_N = Math.max(norm_N, relativeDerivative);
  }
  
  // Calculate norm for temperature derivative
  const dT_dt = derivatives[derivatives.length - 1];
  const norm_T = temperature > EPSILON ? Math.abs(dT_dt) / temperature : Math.abs(dT_dt) / EPSILON;
  
  // Return maximum of material and energy norms
  return Math.max(norm_N, norm_T);
}
