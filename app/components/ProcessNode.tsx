'use client';

import { Position, NodeProps } from '@xyflow/react';
import { useMemo, useState, useEffect } from 'react';
import type { ProcessNode as ProcessNodeType } from '../types/process';
import { PortHandle } from './PortHandle';
import type { NodeValidation } from '../lib/validation';
import { simulationSubscription, type NodeState } from '../lib/simulationSubscription';

type ProcessNodeProps = NodeProps<ProcessNodeType> & {
  validation?: NodeValidation | null;
  onSettingsClick?: () => void;
  onResultsClick?: () => void;
  onDynamicSimulationClick?: () => void;
  isSimulationRunning?: boolean;
};

export function ProcessNode({ data, selected, validation, onSettingsClick, onResultsClick, onDynamicSimulationClick, isSimulationRunning }: ProcessNodeProps) {
  const componentTypeLabel = data.componentType.charAt(0).toUpperCase() + data.componentType.slice(1);

  // Simulation state (for dynamic simulation)
  const [simulationState, setSimulationState] = useState<{
    temperature: number;
    componentFractions: Array<{ substance: string; value: number; unit: string }>;
  } | null>(null);

  // Subscribe to simulation updates
  useEffect(() => {
    const unsubscribe = simulationSubscription.subscribe(
      data.id,
      (nodeState: NodeState) => {
        // Update local state with temperature and component fractions
        setSimulationState({
          temperature: nodeState.temperature,
          componentFractions: nodeState.outletProperties.concentrations || [],
        });
      }
    );
    return () => unsubscribe();
  }, [data.id]);

  // Get calculated outlet values for display
  const outletValues = useMemo(() => {
    return Object.entries(data.calculated.outlets).map(([portId, values]) => {
      const outlet = data.outlets.find((p) => p.id === portId);
      return {
        portId,
        portName: outlet?.name ?? portId,
        ...values,
      };
    });
  }, [data.calculated.outlets, data.outlets]);

  // Convert temperature from K to °C
  const formatTemperature = (kelvin: number): string => {
    return `${(kelvin - 273.15).toFixed(1)} °C`;
  };

  return (
    <div
      className={`min-w-[200px] rounded-lg border-2 bg-white shadow-md transition-all ${
        selected ? 'border-blue-500 shadow-lg' : 'border-gray-300'
      }`}
    >
      {/* Header */}
      <div className="rounded-t-lg bg-gray-100 px-4 py-2 font-semibold text-gray-800 flex items-center justify-between">
        <span>{componentTypeLabel}</span>
        <div className="flex items-center gap-2">
          {validation &&
            (validation.unconnectedInlets.length > 0 || validation.unconnectedOutlets.length > 0) && (
              <span
                className="rounded-full bg-yellow-500 px-2 py-0.5 text-xs font-normal text-white"
                title={`Unconnected: ${validation.unconnectedInlets.length} inlet(s), ${validation.unconnectedOutlets.length} outlet(s)`}
              >
                ⚠
              </span>
            )}
          {data.componentType === 'reactor' && (
            <>
              {data.calculated.conversion !== undefined && onResultsClick && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onResultsClick();
                  }}
                  className="rounded p-1 text-gray-600 hover:bg-gray-200 hover:text-gray-800 transition-colors"
                  title="View reactor results"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-4 w-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                    />
                  </svg>
                </button>
              )}
              {isSimulationRunning && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onDynamicSimulationClick) {
                      onDynamicSimulationClick();
                    }
                  }}
                  className="rounded p-1 text-gray-600 hover:bg-gray-200 hover:text-gray-800 transition-colors"
                  title="View dynamic simulation"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-4 w-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z"
                    />
                  </svg>
                </button>
              )}
            </>
          )}
          {onSettingsClick && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onSettingsClick();
              }}
              className="rounded p-1 text-gray-600 hover:bg-gray-200 hover:text-gray-800 transition-colors"
              title="Open settings"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Conversion Rate (for reactors - steady-state) */}
      {data.componentType === 'reactor' && data.calculated.conversion !== undefined && !simulationState && (
        <div className="border-t border-gray-200 bg-blue-50 px-4 py-2">
          <div className="text-xs font-medium text-gray-700">Conversion Rate</div>
          <div className="text-sm text-blue-700">{(data.calculated.conversion * 100).toFixed(2)}%</div>
        </div>
      )}

      {/* Simulation State (for reactors - dynamic simulation) */}
      {data.componentType === 'reactor' && simulationState && (
        <div className="border-t border-gray-200 bg-green-50 px-4 py-2 transition-all">
          <div className="text-xs font-medium text-gray-700 mb-1">Simulation State</div>
          <div className="text-sm text-gray-800">
            <div className="mb-1">
              <span className="font-medium">T:</span> {formatTemperature(simulationState.temperature)}
            </div>
            {simulationState.componentFractions.length > 0 && (
              <div className="text-xs">
                <span className="font-medium">y:</span>{' '}
                {simulationState.componentFractions
                  .map((c) => `${c.substance}=${c.value.toFixed(3)}`)
                  .join(', ')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Ports Section */}
      <div className="relative px-4 py-3">
        {/* Inlets */}
        {data.inlets.length > 0 && (
          <div className="mb-2">
            <div className="mb-1 text-xs font-medium text-gray-600">Inlets</div>
            <div className="relative min-h-[40px]">
              {data.inlets.map((port, index) => {
                // For outlet components, calculated values are stored using inlet port IDs
                const calculated = data.componentType === 'outlet' 
                  ? data.calculated.outlets[port.id]
                  : undefined;
                return (
                  <div
                    key={port.id}
                    className="relative flex items-center gap-2 py-1"
                    style={{ minHeight: `${Math.max(40 / data.inlets.length, 20)}px` }}
                  >
                    <PortHandle
                      port={port}
                      type="target"
                      position={Position.Left}
                      index={index}
                      totalPorts={data.inlets.length}
                    />
                    <div className="flex-1">
                      <span className="text-sm text-gray-700">{port.name}</span>
                      {calculated && (
                        <div className="mt-0.5 text-xs text-gray-500">
                          <div>
                            T: {calculated.temperature.toFixed(1)} | P: {calculated.pressure.toFixed(1)} | F:{' '}
                            {calculated.flow.toFixed(1)}
                          </div>
                          {calculated.concentrations && calculated.concentrations.length > 0 && (
                            <div className="mt-0.5">
                              y: {calculated.concentrations.map(c => `${c.substance}=${c.value.toFixed(3)}`).join(', ')}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Outlets */}
        {data.outlets.length > 0 && (
          <div>
            <div className="mb-1 text-xs font-medium text-gray-600">Outlets</div>
            <div className="relative min-h-[40px]">
              {data.outlets.map((port, index) => {
                const calculated = data.calculated.outlets[port.id];
                return (
                  <div
                    key={port.id}
                    className="relative flex items-center gap-2 py-1"
                    style={{ minHeight: `${Math.max(40 / data.outlets.length, 20)}px` }}
                  >
                    <PortHandle
                      port={port}
                      type="source"
                      position={Position.Right}
                      index={index}
                      totalPorts={data.outlets.length}
                    />
                    <div className="flex-1">
                      <span className="text-sm text-gray-700">{port.name}</span>
                      {calculated && (
                        <div className="mt-0.5 text-xs text-gray-500">
                          <div>
                            T: {calculated.temperature.toFixed(1)} | P: {calculated.pressure.toFixed(1)} | F:{' '}
                            {calculated.flow.toFixed(1)}
                          </div>
                          {calculated.concentrations && calculated.concentrations.length > 0 && (
                            <div className="mt-0.5">
                              y: {calculated.concentrations.map(c => `${c.substance}=${c.value.toFixed(3)}`).join(', ')}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
