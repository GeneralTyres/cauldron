'use client';

import { useEffect, useState, useMemo } from 'react';
import { simulationSubscription, type NodeState } from '@/app/lib/simulationSubscription';
import { TimeSeriesGraph, type TimeSeriesGraphVariable } from './TimeSeriesGraph';
import type { ReactorComponentData } from '@/app/types/process';

export interface DynamicSimulationDialogProps {
  nodeId: string;
  open: boolean;
  onClose: () => void;
  nodeData?: ReactorComponentData; // For initial setup
}

export function DynamicSimulationDialog({
  nodeId,
  open,
  onClose,
  nodeData,
}: DynamicSimulationDialogProps) {
  const [currentState, setCurrentState] = useState<NodeState | null>(null);

  // Subscribe to simulation updates
  useEffect(() => {
    if (!open) return;

    const unsubscribe = simulationSubscription.subscribe(nodeId, (nodeState: NodeState) => {
      setCurrentState(nodeState);
    });

    return () => unsubscribe();
  }, [nodeId, open]);

  // Convert temperature from K to °C
  const formatTemperature = (kelvin: number): string => {
    return `${(kelvin - 273.15).toFixed(1)} °C`;
  };

  // Prepare variables for temperature graph
  const temperatureVariables: TimeSeriesGraphVariable[] = useMemo(
    () => [
      {
        key: 'temperature',
        label: 'Temperature (°C)',
        color: '#ef4444',
      },
    ],
    []
  );

  // Prepare variables for component fractions graph
  const componentVariables: TimeSeriesGraphVariable[] = useMemo(() => {
    if (!currentState?.outletProperties.concentrations) {
      return [];
    }

    const colors = [
      '#3b82f6', // blue
      '#10b981', // green
      '#f59e0b', // amber
      '#8b5cf6', // purple
      '#ec4899', // pink
      '#06b6d4', // cyan
      '#84cc16', // lime
    ];

    return currentState.outletProperties.concentrations.map((c, index) => ({
      key: c.substance,
      label: c.substance,
      color: colors[index % colors.length],
    }));
  }, [currentState]);

  // Handle escape key
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-black bg-opacity-50 transition-opacity"
        onClick={onClose}
      />

      {/* Dialog */}
      <div
        className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-full max-w-7xl -translate-x-1/2 -translate-y-1/2 transform overflow-y-auto rounded-lg bg-white shadow-2xl transition-all"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-gray-50 px-6 py-4">
          <h2 className="text-xl font-semibold text-gray-800">Dynamic Simulation</h2>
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
        <div className="px-6 py-6">
          {/* Current Values Panel */}
          {currentState && (
            <div className="mb-6 rounded-lg border border-gray-200 bg-gray-50 p-4">
              <h3 className="mb-3 text-lg font-semibold text-gray-800">Current Values</h3>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div className="text-sm font-medium text-gray-600">Temperature</div>
                  <div className="text-lg font-semibold text-gray-800">
                    {formatTemperature(currentState.temperature)}
                  </div>
                </div>
                {currentState.outletProperties.concentrations &&
                  currentState.outletProperties.concentrations.length > 0 && (
                    <div>
                      <div className="text-sm font-medium text-gray-600 mb-2">Component Fractions</div>
                      <div className="space-y-1">
                        {currentState.outletProperties.concentrations.map((c) => (
                          <div key={c.substance} className="text-sm text-gray-800">
                            <span className="font-medium">{c.substance}:</span>{' '}
                            {c.value.toFixed(4)} {c.unit}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            </div>
          )}

          {/* Temperature Graph */}
          <div className="mb-6">
            <TimeSeriesGraph
              nodeId={nodeId}
              variables={temperatureVariables}
              title="Temperature"
              height={300}
            />
          </div>

          {/* Component Fractions Graph */}
          {componentVariables.length > 0 && (
            <div className="mb-6">
              <TimeSeriesGraph
                nodeId={nodeId}
                variables={componentVariables}
                title="Component Fractions"
                height={300}
              />
            </div>
          )}

          {!currentState && (
            <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-4 text-center text-yellow-800">
              Waiting for simulation data... Start the simulation to see graphs.
            </div>
          )}
        </div>
      </div>
    </>
  );
}
