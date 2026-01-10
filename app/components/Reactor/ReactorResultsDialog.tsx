'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ProcessNode, ProcessEdge, BaseComponentData } from '../../types/process';
import type { InletProperties } from '../../lib/calculations/types';
import { getParameterValue, getParameterDefinition } from '../../types/parameters';
import { toSI, fromSI, unit } from '../../lib/units';
import { loadCompounds, loadReactions, findReaction, type Reaction } from '../../lib/csvLoader';
import { ReactionInfo } from './ReactionInfo';
import { MassBalanceSection } from './MassBalanceSection';
import { EnergyBalanceSection } from './EnergyBalanceSection';
import { BalanceFlowDiagram } from './BalanceFlowDiagram';
import { Card } from '../Common/Card';
import { DetailRow } from '../Common/DetailRow';
import { calculateArrheniusRateConstant, calculateReactionRate, getReactionKinetics } from '../../lib/calculations/Reactor/reactionRate';
import { R_GAS } from '../../lib/calculations/Reactor/constants';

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
  const tempUnit = unit(kelvin, 'K');
  const tempCelsius = fromSI(tempUnit, 'degC');
  return `${tempCelsius.value?.toFixed(1) ?? kelvin.toFixed(1)} °C`;
}

/**
 * Format pressure for display (convert Pa to bar)
 */
function formatPressure(pascal: number): string {
  const pressureUnit = unit(pascal, 'Pa');
  const pressureBar = fromSI(pressureUnit, 'bar');
  return `${pressureBar.value?.toFixed(2) ?? pascal.toFixed(2)} bar`;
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

  const massBalance = nodeData.calculated.massBalance;
  const energyBalance = nodeData.calculated.energyBalance;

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

      // Convert concentrations to mole fractions (same approach as main reactor calculation)
      const moleFractions = new Map<string, number>();
      let totalRatio = 0;
      
      for (const conc of inlet.concentrations) {
        const compound = compounds.get(conc.substance);
        if (!compound) continue;
        
        const unit = conc.unit.toLowerCase();
        let ratio: number;
        
        if (unit === 'fraction') {
          ratio = conc.value;
        } else if (unit === 'percent') {
          ratio = conc.value / 100;
        } else {
          // Unknown unit, skip
          continue;
        }
        
        moleFractions.set(conc.substance, ratio);
        totalRatio += ratio;
      }
      
      if (totalRatio <= 0) continue;
      
      // Normalize to get true mole fractions
      for (const [substance, ratio] of moleFractions.entries()) {
        moleFractions.set(substance, ratio / totalRatio);
      }
      
      // Calculate mixture MW: MW_mix = Σ(y_i × MW_i)
      let mixtureMW = 0;
      for (const [substance, y_i] of moleFractions.entries()) {
        const compound = compounds.get(substance);
        if (compound) {
          const mwKgPerMol = compound.molecularWeight / 1000;
          mixtureMW += y_i * mwKgPerMol;
        }
      }
      
      if (mixtureMW > 0) {
        // Calculate total molar flow: ṅ_total = ṁ / MW_mix
        const inletMolarFlow = inlet.flow / mixtureMW;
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
  const volumetricFlow =
    molarFlow > 0 && reactorTemp > 0 && reactorPressure > 0
      ? (molarFlow * R_GAS * reactorTemp) / reactorPressure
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

  // Calculate reaction rate using proper Arrhenius kinetics
  let reactionRate = 0;
  if (reaction && molarFlow > 0 && reactorTemp > 0 && reactorPressure > 0) {
    const firstInlet = inletProperties[0];
    if (firstInlet && firstInlet.concentrations.length > 0) {
      // Convert mole fractions to SI units (mol/m³) using ideal gas law
      // First get mole fractions
      const moleFractions = new Map<string, number>();
      let totalRatio = 0;
      for (const conc of firstInlet.concentrations) {
        const unit = conc.unit.toLowerCase();
        let ratio: number;
        if (unit === 'fraction') {
          ratio = conc.value;
        } else if (unit === 'percent') {
          ratio = conc.value / 100;
        } else {
          continue; // Skip unknown units
        }
        moleFractions.set(conc.substance, ratio);
        totalRatio += ratio;
      }
      
      // Normalize
      for (const [substance, ratio] of moleFractions.entries()) {
        moleFractions.set(substance, ratio / totalRatio);
      }
      
      // Convert to concentrations using ideal gas law: C_i = y_i × P / (R × T)
      const concMap = new Map<string, number>();
      for (const [substance, y_i] of moleFractions.entries()) {
        const siConc = reactorPressure > 0 && reactorTemp > 0 
          ? (y_i * reactorPressure) / (R_GAS * reactorTemp)
          : 0;
        concMap.set(substance, siConc);
      }

      // Get reaction kinetics parameters
      const { k0, Ea } = getReactionKinetics(reaction);
      
      // Calculate Arrhenius rate constant
      const kT = calculateArrheniusRateConstant(k0, Ea, reactorTemp);
      
      // Calculate reaction rate using power law (or equilibrium mode)
      reactionRate = calculateReactionRate(kT, reaction, concMap, reactorTemp);
    }
  }

  // Find limiting reagent
  let limitingReagent = 'N/A';
  if (reaction && inletProperties.length > 0) {
    const firstInlet = inletProperties[0];
    if (firstInlet && firstInlet.concentrations.length > 0) {
      // Convert mole fractions to concentrations using ideal gas law: C_i = y_i × P / (R × T)
      const concMap = new Map<string, number>();
      for (const conc of firstInlet.concentrations) {
        const unit = conc.unit.toLowerCase();
        let moleFraction: number;
        if (unit === 'fraction') {
          moleFraction = conc.value;
        } else if (unit === 'percent') {
          moleFraction = conc.value / 100;
        } else {
          continue; // Skip unknown units
        }
        const siConc = reactorPressure > 0 && reactorTemp > 0 
          ? (moleFraction * reactorPressure) / (R_GAS * reactorTemp)
          : 0;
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
        className={`fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-full max-w-7xl -translate-x-1/2 -translate-y-1/2 transform overflow-y-auto rounded-lg bg-white shadow-2xl transition-all ${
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
            {/* Balance Flow Diagram - Top */}
            <div className="mb-6">
              <BalanceFlowDiagram
                massBalance={massBalance}
                energyBalance={energyBalance}
                reaction={reaction}
                conversion={nodeData.calculated.conversion}
              />
            </div>

            {/* Mass Balance Section */}
            <div className="mb-6">
              {massBalance ? (
                <MassBalanceSection massBalance={massBalance} />
              ) : (
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-6 text-center text-gray-500">
                  Mass balance data not available
                </div>
              )}
            </div>

            {/* Energy Balance Section */}
            <div className="mb-6">
              {energyBalance ? (
                <EnergyBalanceSection energyBalance={energyBalance} />
              ) : (
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-6 text-center text-gray-500">
                  Energy balance data not available
                </div>
              )}
            </div>

            {/* Process Metrics */}
            <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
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

              {reaction && (
                <Card title="Reaction Metrics">
                  <DetailRow
                    label="Reaction Rate"
                    value={reactionRate > 0 ? `${formatScientific(reactionRate)} mol/(m³·s)` : 'N/A'}
                  />
                  <DetailRow label="Limiting Reagent" value={limitingReagent} />
                  {nodeData.calculated.conversion !== undefined && (
                    <DetailRow
                      label="Conversion"
                      value={`${(nodeData.calculated.conversion * 100).toFixed(2)}%`}
                    />
                  )}
                </Card>
              )}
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

            {/* Reaction Information - Bottom */}
            {reaction && (
              <div className="mt-6">
                <ReactionInfo reaction={reaction} />
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
