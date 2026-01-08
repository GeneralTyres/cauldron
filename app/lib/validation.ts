import type { ProcessNode, ProcessEdge } from '@/app/types/process';
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from './units';

/**
 * Validation result for a single port
 */
export type PortValidation = {
  portId: string;
  portName: string;
  isConnected: boolean;
  type: 'inlet' | 'outlet';
};

/**
 * Validation result for a single node
 */
export type NodeValidation = {
  nodeId: string;
  nodeType: string;
  unconnectedInlets: PortValidation[];
  unconnectedOutlets: PortValidation[];
  inletsWithoutFlow: PortValidation[];
  parameterErrors: string[]; // Parameter validation errors
};

/**
 * Validation result for the entire process
 */
export type ProcessValidation = {
  nodes: NodeValidation[];
  hasWarnings: boolean;
  hasFlowErrors: boolean;
  hasParameterErrors: boolean;
};

/**
 * Validate process connections
 * Checks for unconnected inlets and outlets
 * 
 * @param nodes - Array of process nodes
 * @param edges - Array of process edges
 * @returns Validation result with warnings for unconnected ports
 */
export function validateProcess(
  nodes: ProcessNode[],
  edges: ProcessEdge[]
): ProcessValidation {
  // Build a set of connected port IDs
  const connectedPortIds = new Set<string>();
  
  for (const edge of edges) {
    if (edge.data?.fromPortId) {
      connectedPortIds.add(edge.data.fromPortId);
    }
    if (edge.data?.toPortId) {
      connectedPortIds.add(edge.data.toPortId);
    }
  }

  // Build a map from inlet port ID to source outlet port ID
  const inletToOutletMap = new Map<string, string>();
  for (const edge of edges) {
    if (edge.data?.fromPortId && edge.data?.toPortId) {
      inletToOutletMap.set(edge.data.toPortId, edge.data.fromPortId);
    }
  }

  // Build a map from outlet port ID to node ID
  const outletToNodeMap = new Map<string, ProcessNode>();
  for (const node of nodes) {
    for (const outlet of node.data.outlets) {
      outletToNodeMap.set(outlet.id, node);
    }
  }

  const nodeValidations: NodeValidation[] = [];
  let hasWarnings = false;
  let hasFlowErrors = false;
  let hasParameterErrors = false;

  for (const node of nodes) {
    const unconnectedInlets: PortValidation[] = [];
    const unconnectedOutlets: PortValidation[] = [];
    const inletsWithoutFlow: PortValidation[] = [];
    const parameterErrors: string[] = [];

    // Check inlets
    for (const inlet of node.data.inlets) {
      if (!connectedPortIds.has(inlet.id)) {
        unconnectedInlets.push({
          portId: inlet.id,
          portName: inlet.name,
          isConnected: false,
          type: 'inlet',
        });
      } else {
        // Check if connected inlet has flow
        // Skip flow validation for outlet components - they are sinks and flow will be calculated
        if (node.data.componentType !== 'outlet') {
          const sourceOutletId = inletToOutletMap.get(inlet.id);
          if (sourceOutletId) {
            const sourceNode = outletToNodeMap.get(sourceOutletId);
            if (sourceNode) {
              // Check calculated flow first (if already calculated)
              const outletFlow = sourceNode.data.calculated.outlets[sourceOutletId]?.flow;
              
              // If not calculated yet, check if source is a feed with flow parameter
              let hasFlow = false;
              if (outletFlow !== undefined && outletFlow > 0) {
                hasFlow = true;
              } else if (sourceNode.data.componentType === 'feed') {
                // For feed nodes, check flow parameter (convert Unit to numeric value)
                const feedFlowParam = getParameterValue(sourceNode.data, 'flow');
                if (feedFlowParam) {
                  const flowDef = getParameterDefinition('flow');
                  const feedFlowSI = toSI(feedFlowParam, flowDef.siUnit);
                  const feedFlow = feedFlowSI.value ?? 0;
                  if (feedFlow > 0) {
                    hasFlow = true;
                  }
                }
              }
              
              if (!hasFlow) {
                inletsWithoutFlow.push({
                  portId: inlet.id,
                  portName: inlet.name,
                  isConnected: true,
                  type: 'inlet',
                });
              }
            }
          }
        }
      }
    }

    // For feed nodes, check if flow parameter is set (convert Unit to numeric value)
    if (node.data.componentType === 'feed') {
      const flowParam = getParameterValue(node.data, 'flow');
      if (!flowParam) {
        hasFlowErrors = true;
      } else {
        const flowDef = getParameterDefinition('flow');
        const flowSI = toSI(flowParam, flowDef.siUnit);
        const flowValue = flowSI.value ?? 0;
        if (flowValue === 0) {
          hasFlowErrors = true;
        }
      }
      
      // Check if pressure parameter is set for feed components
      const pressureParam = getParameterValue(node.data, 'pressure');
      if (!pressureParam) {
        parameterErrors.push('Pressure parameter is required for feed components');
        hasParameterErrors = true;
      } else {
        const pressureDef = getParameterDefinition('pressure');
        const pressureSI = toSI(pressureParam, pressureDef.siUnit);
        const pressureValue = pressureSI.value ?? 0;
        if (pressureValue === 0) {
          parameterErrors.push('Pressure parameter must be greater than zero');
          hasParameterErrors = true;
        }
      }
    }

    // For reactor nodes, check if either volume or residenceTime is set
    if (node.data.componentType === 'reactor') {
      const volumeParam = getParameterValue(node.data, 'volume');
      const residenceTimeParam = getParameterValue(node.data, 'residenceTime');
      
      if (!volumeParam && !residenceTimeParam) {
        parameterErrors.push('Either volume or residenceTime parameter must be set for reactor components');
        hasParameterErrors = true;
      } else {
        // If volume is set, check it's valid
        if (volumeParam) {
          const volumeDef = getParameterDefinition('volume');
          const volumeSI = toSI(volumeParam, volumeDef.siUnit);
          const volumeValue = volumeSI.value ?? 0;
          if (volumeValue <= 0) {
            parameterErrors.push('Volume parameter must be greater than zero');
            hasParameterErrors = true;
          }
        }
        
        // If residenceTime is set, check it's valid
        if (residenceTimeParam) {
          const residenceTimeDef = getParameterDefinition('residenceTime');
          const residenceTimeSI = toSI(residenceTimeParam, residenceTimeDef.siUnit);
          const residenceTimeValue = residenceTimeSI.value ?? 0;
          if (residenceTimeValue <= 0) {
            parameterErrors.push('ResidenceTime parameter must be greater than zero');
            hasParameterErrors = true;
          }
        }
      }
    }

    // Check outlets
    for (const outlet of node.data.outlets) {
      if (!connectedPortIds.has(outlet.id)) {
        unconnectedOutlets.push({
          portId: outlet.id,
          portName: outlet.name,
          isConnected: false,
          type: 'outlet',
        });
      }
    }

    if (unconnectedInlets.length > 0 || unconnectedOutlets.length > 0) {
      hasWarnings = true;
    }

    if (inletsWithoutFlow.length > 0) {
      hasFlowErrors = true;
    }

    if (parameterErrors.length > 0) {
      hasParameterErrors = true;
    }

    nodeValidations.push({
      nodeId: node.id,
      nodeType: node.data.componentType,
      unconnectedInlets,
      unconnectedOutlets,
      inletsWithoutFlow,
      parameterErrors,
    });
  }

  return {
    nodes: nodeValidations,
    hasWarnings,
    hasFlowErrors,
    hasParameterErrors,
  };
}

/**
 * Log validation warnings to console
 * 
 * @param validation - Validation result to log
 */
export function logValidationWarnings(validation: ProcessValidation): void {
  if (!validation.hasWarnings && !validation.hasFlowErrors && !validation.hasParameterErrors) {
    return;
  }

  console.group('Process Validation Warnings');
  
  for (const nodeValidation of validation.nodes) {
    const hasIssues = 
      nodeValidation.unconnectedInlets.length > 0 || 
      nodeValidation.unconnectedOutlets.length > 0 ||
      nodeValidation.inletsWithoutFlow.length > 0 ||
      nodeValidation.parameterErrors.length > 0;
    
    if (hasIssues) {
      console.group(`Node ${nodeValidation.nodeId} (${nodeValidation.nodeType})`);
      
      if (nodeValidation.unconnectedInlets.length > 0) {
        console.warn(
          `Unconnected inlets: ${nodeValidation.unconnectedInlets.map((p) => p.portName).join(', ')}`
        );
      }
      
      if (nodeValidation.unconnectedOutlets.length > 0) {
        console.warn(
          `Unconnected outlets: ${nodeValidation.unconnectedOutlets.map((p) => p.portName).join(', ')}`
        );
      }
      
      if (nodeValidation.inletsWithoutFlow.length > 0) {
        console.error(
          `Inlets without flow: ${nodeValidation.inletsWithoutFlow.map((p) => p.portName).join(', ')}`
        );
      }
      
      if (nodeValidation.parameterErrors.length > 0) {
        nodeValidation.parameterErrors.forEach((error) => {
          console.error(`Parameter error: ${error}`);
        });
      }
      
      console.groupEnd();
    }
  }
  
  console.groupEnd();
}
