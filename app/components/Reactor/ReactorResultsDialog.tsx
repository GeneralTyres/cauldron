'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ProcessNode, ProcessEdge, BaseComponentData } from '../../types/process';
import type { InletProperties } from '../../lib/calculations/types';
import { getParameterValue, getParameterDefinition } from '../../types/parameters';
import { toSI, fromSI, unit } from '../../lib/units';
import { loadCompounds, loadReactions, findReaction, type Reaction } from '../../lib/csvLoader';
import { Card } from '../Common/Card';
import { DetailRow } from '../Common/DetailRow';

type ReactorResultsDialogProps = {
  nodeId: string | null;
  nodeData: BaseComponentData | null;
  nodes: ProcessNode[];
  edges: ProcessEdge[];
  onClose: () => void;
};

/**
 * Helper function to get inlet properties by tracing back through edges
 */
function getInletProperties(
  reactorNode: ProcessNode,
  nodes: ProcessNode[],
  edges: ProcessEdge[]
): InletProperties[] {
  const inletProperties: InletProperties[] = [];

  // Build map from outlet port ID to node
  const outletToNodeMap = new Map<string, ProcessNode>();
  for (const node of nodes) {
    for (const outlet of node.data.outlets) {
      outletToNodeMap.set(outlet.id, node);
    }
  }

  // For each inlet, find connected upstream outlet
  for (const inlet of reactorNode.data.inlets) {
    const edge = edges.find((e) => e.data?.toPortId === inlet.id);
    if (edge?.data?.fromPortId) {
      const sourceNode = outletToNodeMap.get(edge.data.fromPortId);
      if (sourceNode?.data.calculated.outlets[edge.data.fromPortId]) {
        const outlet = sourceNode.data.calculated.outlets[edge.data.fromPortId];
        inletProperties.push({
          temperature: outlet.temperature,
          pressure: outlet.pressure,
          flow: outlet.flow,
          concentrations: outlet.concentrations || [],
        });
      }
    }
  }

  return inletProperties;
}

/**
 * Format temperature for display (convert K to °C)
 */
function formatTemperature(kelvin: number): string {
  const celsius = kelvin - 273.15;
  return `${celsius.toFixed(1)} °C`;
}

/**
 * Format pressure for display (convert Pa to bar)
 */
function formatPressure(pascal: number): string {
  const bar = pascal / 100000;
  return `${bar.toFixed(2)} bar`;
}

/**
 * Format flow for display
 */
function formatFlow(kgPerS: number): string {
  if (kgPerS >= 1) {
    return `${kgPerS.toFixed(2)} kg/s`;
  } else if (kgPerS >= 0.001) {
    return `${(kgPerS * 1000).toFixed(2)} g/s`;
  } else {
    return `${(kgPerS * 1000000).toFixed(2)} mg/s`;
  }
}

/**
 * Format scientific notation
 */
function formatScientific(value: number, precision: number = 2): string {
  if (value === 0) return '0';
  if (Math.abs(value) < 0.01 || Math.abs(value) >= 1000) {
    return value.toExponential(precision);
  }
  return value.toFixed(precision);
}

export function ReactorResultsDialog({
  nodeId,
  nodeData,
  nodes,
  edges,
  onClose,
}: ReactorResultsDialogProps) {
  const [reaction, setReaction] = useState<Reaction | undefined>(undefined);
  const [compounds, setCompounds] = useState<Map<string, { molecularWeight: number }>>(new Map());

  const isOpen = !!nodeId && !!nodeData && nodeData.componentType === 'reactor';

  // Get reactor node
  const reactorNode = useMemo(() => {
    if (!nodeId) return null;
    return nodes.find((n) => n.id === nodeId) ?? null;
  }, [nodeId, nodes]);

  // Get inlet properties
  const inletProperties = useMemo(() => {
    if (!reactorNode) return [];
    return getInletProperties(reactorNode, nodes, edges);
  }, [reactorNode, nodes, edges]);

  // Get outlet properties
  const outletProperties = useMemo(() => {
    if (!nodeData) return [];
    return Object.entries(nodeData.calculated.outlets).map(([portId, props]) => ({
      portId,
      portName: nodeData.outlets.find((p) => p.id === portId)?.name ?? portId,
      ...props,
    }));
  }, [nodeData]);

  // Load reaction data
  useEffect(() => {
    if (!isOpen || !nodeData) return;

    const loadReactionData = async () => {
      try {
        const [compoundsData, reactionsData] = await Promise.all([
          loadCompounds(),
          loadReactions(),
        ]);

        setCompounds(compoundsData);

        // Find matching reaction from inlet concentrations
        const allSubstances = new Set<string>();
        inletProperties.forEach((inlet) => {
          inlet.concentrations.forEach((c) => allSubstances.add(c.substance));
        });

        if (allSubstances.size > 0) {
          const foundReaction = await findReaction(Array.from(allSubstances));
          setReaction(foundReaction);
        }
      } catch (error) {
        console.error('Error loading reaction data:', error);
      }
    };

    loadReactionData();
  }, [isOpen, nodeData, inletProperties]);

  // Handle escape key
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  if (!isOpen || !nodeData) return null;

  const conversion = nodeData.calculated.conversion ?? 0;

  // Calculate additional metrics
  const totalInletFlow = inletProperties.reduce((sum, inlet) => sum + inlet.flow, 0);
  const avgInletTemp =
    totalInletFlow > 0
      ? inletProperties.reduce((sum, inlet) => sum + inlet.temperature * inlet.flow, 0) / totalInletFlow
      : 0;
  const avgInletPressure =
    totalInletFlow > 0
      ? inletProperties.reduce((sum, inlet) => sum + inlet.pressure * inlet.flow, 0) / totalInletFlow
      : 0;

  // Get reactor temperature
  const tempParam = getParameterValue(nodeData, 'temperature');
  const reactorTemp = tempParam ? toSI(tempParam, 'K').value ?? avgInletTemp : avgInletTemp;

  // Get reactor pressure (use inlet pressure)
  const reactorPressure = avgInletPressure;

  // Calculate average molecular weight
  let avgMW = 0;
  if (inletProperties.length > 0 && compounds.size > 0) {
    let totalMassFlow = 0;
    let totalMolarFlow = 0;

    for (const inlet of inletProperties) {
      if (inlet.flow <= 0 || inlet.concentrations.length === 0) continue;

      // Calculate density from concentrations
      let density = 0;
      for (const conc of inlet.concentrations) {
        const compound = compounds.get(conc.substance);
        if (compound) {
          const siConc = conc.unit === 'mol/L' || conc.unit === 'mol/l' ? conc.value * 1000 : conc.value;
          const mwKgPerMol = compound.molecularWeight / 1000;
          density += siConc * mwKgPerMol;
        }
      }

      if (density > 0) {
        const volumetricFlow = inlet.flow / density;
        let inletMolarFlow = 0;
        for (const conc of inlet.concentrations) {
          const siConc = conc.unit === 'mol/L' || conc.unit === 'mol/l' ? conc.value * 1000 : conc.value;
          inletMolarFlow += siConc * volumetricFlow;
        }
        totalMassFlow += inlet.flow;
        totalMolarFlow += inletMolarFlow;
      }
    }

    if (totalMolarFlow > 0) {
      avgMW = totalMassFlow / totalMolarFlow;
    }
  }

  // Calculate molar flow
  const molarFlow = avgMW > 0 && totalInletFlow > 0 ? totalInletFlow / avgMW : 0;

  // Calculate volumetric flow (ideal gas law: V = nRT/P)
  const R = 8.314; // J/(mol·K) = Pa·m³/(mol·K)
  const volumetricFlow =
    molarFlow > 0 && reactorTemp > 0 && reactorPressure > 0
      ? (molarFlow * R * reactorTemp) / reactorPressure
      : 0;

  // Get residence time
  const residenceTimeParam = getParameterValue(nodeData, 'residenceTime');
  let residenceTime = 0;
  if (residenceTimeParam) {
    residenceTime = toSI(residenceTimeParam, 's').value ?? 0;
  } else {
    const volumeParam = getParameterValue(nodeData, 'volume');
    if (volumeParam && volumetricFlow > 0) {
      const volume = toSI(volumeParam, 'm^3').value ?? 0;
      residenceTime = volume / volumetricFlow;
    }
  }

  // Calculate reaction rate (mockup - simplified)
  let reactionRate = 0;
  if (reaction && molarFlow > 0 && reactorTemp > 0 && reactorPressure > 0) {
    // Simplified: rate = k * C_a^a * C_b^b * T * P
    const firstInlet = inletProperties[0];
    if (firstInlet && firstInlet.concentrations.length > 0) {
      const concMap = new Map<string, number>();
      for (const conc of firstInlet.concentrations) {
        const siConc = conc.unit === 'mol/L' || conc.unit === 'mol/l' ? conc.value * 1000 : conc.value;
        concMap.set(conc.substance, siConc);
      }

      let rateProduct = reaction.k;
      for (let i = 0; i < reaction.reagents.length; i++) {
        const reagent = reaction.reagents[i];
        const coeff = reaction.stoichiometry[i];
        const conc = concMap.get(reagent) || 0;
        rateProduct *= Math.pow(conc, coeff);
      }
      rateProduct *= reactorTemp * reactorPressure;
      reactionRate = rateProduct;
    }
  }

  // Find limiting reagent
  let limitingReagent = 'N/A';
  if (reaction && inletProperties.length > 0) {
    const firstInlet = inletProperties[0];
    if (firstInlet && firstInlet.concentrations.length > 0) {
      const concMap = new Map<string, number>();
      for (const conc of firstInlet.concentrations) {
        const siConc = conc.unit === 'mol/L' || conc.unit === 'mol/l' ? conc.value * 1000 : conc.value;
        concMap.set(conc.substance, siConc);
      }

      let limitingRatio = Infinity;
      for (let i = 0; i < reaction.reagents.length; i++) {
        const reagent = reaction.reagents[i];
        const coeff = reaction.stoichiometry[i];
        const conc = concMap.get(reagent) || 0;
        if (coeff > 0 && conc > 0) {
          const ratio = conc / coeff;
          if (ratio < limitingRatio) {
            limitingRatio = ratio;
            limitingReagent = reagent;
          }
        }
      }
    }
  }

  // Mockup metrics (stable placeholder values)
  const selectivity = 96.5; // 95-98% typical range (mockup)
  const reactionYield = conversion * selectivity / 100;
  const spaceVelocity = volumetricFlow > 0 && residenceTime > 0 ? 1 / residenceTime : 0;
  const heatOfReaction = -92; // kJ/mol for Haber process (mockup)
  const catalystEfficiency = 90; // 85-95% typical range (mockup)

  return (
    <>
      {/* Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 bg-black bg-opacity-50 transition-opacity"
          onClick={onClose}
        />
      )}

      {/* Dialog */}
      <div
        className={`fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-full max-w-4xl -translate-x-1/2 -translate-y-1/2 transform overflow-y-auto rounded-lg bg-white shadow-2xl transition-all ${
          isOpen ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-gray-50 px-6 py-4">
          <h2 className="text-xl font-semibold text-gray-800">Reactor Results</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-700"
            aria-label="Close dialog"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        {isOpen && (
          <div className="px-6 py-6">
            {/* Conversion Rate - Prominent Display */}
            <div className="mb-6 rounded-lg bg-blue-50 p-6 text-center">
              <div className="text-sm font-medium text-gray-600">Conversion Rate</div>
              <div className="mt-2 text-5xl font-bold text-blue-700">
                {(conversion * 100).toFixed(2)}%
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Reaction Information */}
              {reaction && (
                <Card title="Reaction Information">
                  <DetailRow label="Equation" value={reaction.equation || 'N/A'} layout="inline" />
                  <DetailRow label="Rate Constant (k)" value={formatScientific(reaction.k)} layout="inline" />
                  <DetailRow label="Reagents" value={reaction.reagents.join(', ')} layout="inline" />
                  <DetailRow label="Products" value={reaction.products.join(', ')} layout="inline" />
                  <DetailRow label="Stoichiometry" value={reaction.stoichiometry.join(' : ')} layout="inline" />
                </Card>
              )}

              {/* Process Metrics */}
              <Card title="Process Metrics">
                <DetailRow
                  label="Residence Time"
                  value={residenceTime > 0 ? `${residenceTime.toFixed(2)} s` : 'N/A'}
                />
                <DetailRow
                  label="Volumetric Flow"
                  value={volumetricFlow > 0 ? `${formatScientific(volumetricFlow)} m³/s` : 'N/A'}
                />
                <DetailRow
                  label="Molar Flow"
                  value={molarFlow > 0 ? `${formatScientific(molarFlow)} mol/s` : 'N/A'}
                />
                <DetailRow
                  label="Average Molecular Weight"
                  value={avgMW > 0 ? `${(avgMW * 1000).toFixed(2)} g/mol` : 'N/A'}
                />
              </Card>

              {/* Reaction Metrics */}
              {reaction && (
                <Card title="Reaction Metrics">
                  <DetailRow
                    label="Reaction Rate"
                    value={reactionRate > 0 ? `${formatScientific(reactionRate)} mol/(m³·s)` : 'N/A'}
                  />
                  <DetailRow label="Limiting Reagent" value={limitingReagent} />
                </Card>
              )}

              {/* Additional Metrics (Mockups) */}
              <Card title="Additional Metrics">
                <DetailRow label="Selectivity" value={`${selectivity.toFixed(1)}%`} />
                <DetailRow label="Yield" value={`${(reactionYield * 100).toFixed(1)}%`} />
                <DetailRow
                  label="Space Velocity"
                  value={spaceVelocity > 0 ? `${formatScientific(spaceVelocity)} s⁻¹` : 'N/A'}
                />
                <DetailRow label="Heat of Reaction" value={`${heatOfReaction} kJ/mol`} />
                <DetailRow label="Catalyst Efficiency" value={`${catalystEfficiency.toFixed(1)}%`} />
              </Card>
            </div>

            {/* Inlet Conditions */}
            {inletProperties.length > 0 && (
              <div className="mt-6 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
                <h3 className="mb-3 text-lg font-semibold text-gray-800">Inlet Conditions</h3>
                <div className="space-y-4">
                  {inletProperties.map((inlet, idx) => {
                    const port = reactorNode?.data.inlets[idx];
                    return (
                      <div key={idx} className="rounded border border-gray-100 bg-gray-50 p-3">
                        <div className="mb-2 font-medium text-gray-700">
                          {port?.name || `Inlet ${idx + 1}`}
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-sm">
                          <div>
                            <span className="text-gray-600">Temperature:</span>{' '}
                            <span className="font-medium text-gray-800">
                              {formatTemperature(inlet.temperature)}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-600">Pressure:</span>{' '}
                            <span className="font-medium text-gray-800">
                              {formatPressure(inlet.pressure)}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-600">Flow:</span>{' '}
                            <span className="font-medium text-gray-800">{formatFlow(inlet.flow)}</span>
                          </div>
                          {inlet.concentrations.length > 0 && (
                            <div className="col-span-2">
                              <span className="text-gray-600">Concentrations:</span>
                              <div className="mt-1 space-y-1">
                                {inlet.concentrations.map((c) => (
                                  <div key={c.substance} className="text-gray-800">
                                    {c.substance}: {c.value.toFixed(3)} {c.unit}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Outlet Conditions */}
            {outletProperties.length > 0 && (
              <div className="mt-6 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
                <h3 className="mb-3 text-lg font-semibold text-gray-800">Outlet Conditions</h3>
                <div className="space-y-4">
                  {outletProperties.map((outlet) => (
                    <div key={outlet.portId} className="rounded border border-gray-100 bg-gray-50 p-3">
                      <div className="mb-2 font-medium text-gray-700">{outlet.portName}</div>
                      <div className="grid grid-cols-2 gap-2 text-sm">
                        <div>
                          <span className="text-gray-600">Temperature:</span>{' '}
                          <span className="font-medium text-gray-800">
                            {formatTemperature(outlet.temperature)}
                          </span>
                        </div>
                        <div>
                          <span className="text-gray-600">Pressure:</span>{' '}
                          <span className="font-medium text-gray-800">
                            {formatPressure(outlet.pressure)}
                          </span>
                        </div>
                        <div>
                          <span className="text-gray-600">Flow:</span>{' '}
                          <span className="font-medium text-gray-800">{formatFlow(outlet.flow)}</span>
                        </div>
                        {outlet.concentrations && outlet.concentrations.length > 0 && (
                          <div className="col-span-2">
                            <span className="text-gray-600">Concentrations:</span>
                            <div className="mt-1 space-y-1">
                              {outlet.concentrations.map((c) => (
                                <div key={c.substance} className="text-gray-800">
                                  {c.substance}: {c.value.toFixed(3)} {c.unit}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {inletProperties.length === 0 && outletProperties.length === 0 && (
              <div className="mt-6 rounded-lg border border-yellow-200 bg-yellow-50 p-4 text-center text-yellow-800">
                No calculation data available. Please run a calculation first.
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
