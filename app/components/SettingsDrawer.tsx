'use client';

import { useState, useEffect, useCallback } from 'react';
import type { BaseComponentData, Concentration } from '../types/process';
import type { ParameterKey } from '../types/parameters';
import { getParameterDefinition } from '../types/parameters';
import type { Unit } from '../lib/units';
import { ParametersSection } from './ComponentSettings/ParametersSection';
import { ConcentrationsSection } from './ComponentSettings/ConcentrationsSection';

type SettingsDrawerProps = {
  nodeId: string | null;
  nodeData: BaseComponentData | null;
  onClose: () => void;
  onUpdate: (nodeId: string, updates: Partial<BaseComponentData>) => void;
};

export function SettingsDrawer({ nodeId, nodeData, onClose, onUpdate }: SettingsDrawerProps) {
  const [parameters, setParameters] = useState<Partial<Record<ParameterKey, Unit>>>({});
  // Track selected display unit for each parameter
  const [selectedUnits, setSelectedUnits] = useState<Partial<Record<ParameterKey, string>>>({});
  const [concentrations, setConcentrations] = useState<Concentration[]>([]);


  // Initialize local state when node changes
  useEffect(() => {
    if (nodeData) {
      setParameters({ ...nodeData.parameters });
      setConcentrations(nodeData.concentrations || []);
      // Initialize selected units with display units from definitions
      const initialUnits: Partial<Record<ParameterKey, string>> = {};
      Object.entries(nodeData.parameters).forEach(([key, unitValue]) => {
        if (unitValue) {
          const paramDef = getParameterDefinition(key as ParameterKey);
          initialUnits[key as ParameterKey] = paramDef.displayUnit;
        }
      });
      setSelectedUnits(initialUnits);
    } else {
      setParameters({});
      setConcentrations([]);
      setSelectedUnits({});
    }
  }, [nodeData]);

  // Handle escape key to close drawer
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && nodeId) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [nodeId, onClose]);

  // Save changes and close
  const handleSave = useCallback(() => {
    if (!nodeId || !nodeData) return;

    onUpdate(nodeId, {
      parameters,
      concentrations,
    });
    onClose();
  }, [nodeId, nodeData, parameters, concentrations, onUpdate, onClose]);


  const componentTypeLabel = nodeData?.componentType
    ? nodeData.componentType.charAt(0).toUpperCase() + nodeData.componentType.slice(1)
    : '';

  const isOpen = !!nodeId && !!nodeData;

  return (
    <>
      {/* Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black bg-opacity-30 transition-opacity"
          onClick={onClose}
        />
      )}

      {/* Drawer */}
      <div
        className={`fixed right-0 top-0 z-50 h-full w-[400px] transform bg-white shadow-xl transition-transform duration-300 ${
          isOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-200 bg-gray-50 px-6 py-4">
          <h2 className="text-lg font-semibold text-gray-800">Settings</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-700"
            aria-label="Close drawer"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        {isOpen && (
          <div className="h-[calc(100%-120px)] overflow-y-auto px-6 py-4">
            {/* Component Type */}
            <div className="mb-6">
              <label className="block text-sm font-medium text-gray-700 mb-1">Component Type</label>
              <div className="rounded-md border border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-600">
                {componentTypeLabel}
              </div>
            </div>

          {/* Parameters Section */}
          {nodeData && (
            <ParametersSection
              nodeData={nodeData}
              parameters={parameters}
              selectedUnits={selectedUnits}
              onParametersChange={setParameters}
              onSelectedUnitsChange={setSelectedUnits}
            />
          )}

          {/* Concentrations Section (for feed components) */}
          {nodeData?.componentType === 'feed' && (
            <ConcentrationsSection
              concentrations={concentrations}
              onConcentrationsChange={setConcentrations}
            />
          )}
          </div>
        )}

        {/* Footer */}
        {isOpen && (
          <div className="absolute bottom-0 left-0 right-0 border-t border-gray-200 bg-gray-50 px-6 py-4">
            <button
              onClick={handleSave}
              className="w-full rounded bg-blue-500 px-4 py-2 font-medium text-white hover:bg-blue-600"
            >
              Save Changes
            </button>
          </div>
        )}
      </div>
    </>
  );
}
