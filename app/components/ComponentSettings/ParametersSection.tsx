'use client';

import { useMemo } from 'react';
import type { BaseComponentData } from '@/app/types/process';
import type { ParameterKey } from '@/app/types/parameters';
import { getEditableParameters, getParameterDefinition } from '@/app/types/parameters';
import { unit, type Unit } from '@/app/lib/units';
import { ParameterInput } from './ParameterInput';

type ParametersSectionProps = {
  nodeData: BaseComponentData;
  parameters: Partial<Record<ParameterKey, Unit>>;
  selectedUnits: Partial<Record<ParameterKey, string>>;
  onParametersChange: (parameters: Partial<Record<ParameterKey, Unit>>) => void;
  onSelectedUnitsChange: (selectedUnits: Partial<Record<ParameterKey, string>>) => void;
};

export function ParametersSection({
  nodeData,
  parameters,
  selectedUnits,
  onParametersChange,
  onSelectedUnitsChange,
}: ParametersSectionProps) {
  const editableParameters = useMemo(() => {
    return getEditableParameters(nodeData);
  }, [nodeData]);

  const availableParametersToAdd = useMemo(() => {
    return editableParameters.filter((param) => !(param.key in parameters));
  }, [editableParameters, parameters]);

  const addParameter = (parameterKey: ParameterKey) => {
    const paramDef = getParameterDefinition(parameterKey);
    const defaultUnit = paramDef.displayUnit;
    const unitValue = unit(0, defaultUnit);
    onParametersChange({ ...parameters, [parameterKey]: unitValue });
    onSelectedUnitsChange({ ...selectedUnits, [parameterKey]: defaultUnit });
  };

  const removeParameter = (key: ParameterKey) => {
    const updated = { ...parameters };
    delete updated[key];
    onParametersChange(updated);
    
    const updatedUnits = { ...selectedUnits };
    delete updatedUnits[key];
    onSelectedUnitsChange(updatedUnits);
  };

  const updateParameter = (key: ParameterKey, value: Unit) => {
    onParametersChange({ ...parameters, [key]: value });
  };

  const updateParameterUnit = (key: ParameterKey, newUnit: string) => {
    onSelectedUnitsChange({ ...selectedUnits, [key]: newUnit });
    // Convert existing value to new unit for display
    const currentUnit = parameters[key];
    if (currentUnit) {
      try {
        // Try to convert - this will fail if dimensions don't match
        const converted = currentUnit.to(newUnit);
        onParametersChange({ ...parameters, [key]: converted });
      } catch (error) {
        // If conversion fails (e.g., different dimensions like mol/s to kg/s),
        // create a new unit with value 0 in the new unit
        // This happens when switching between incompatible unit types
        try {
          const newUnitValue = unit(0, newUnit);
          onParametersChange({ ...parameters, [key]: newUnitValue });
        } catch (createError) {
          console.error(`Failed to create unit with ${newUnit}`, createError);
        }
      }
    }
  };

  return (
    <div className="mb-6">
      <div className="mb-3 flex items-center justify-between">
        <label className="block text-sm font-medium text-gray-700">Parameters</label>
        {availableParametersToAdd.length > 0 && (
          <select
            onChange={(e) => {
              if (e.target.value) {
                addParameter(e.target.value as ParameterKey);
                e.target.value = '';
              }
            }}
            className="rounded border border-gray-300 bg-white px-3 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
            defaultValue=""
          >
            <option value="">Add Parameter</option>
            {availableParametersToAdd.map((param) => (
              <option key={param.key} value={param.key}>
                {param.label} ({param.displayUnit})
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="space-y-3">
        {Object.entries(parameters).map(([key, unitValue]) => (
          <ParameterInput
            key={key}
            parameterKey={key as ParameterKey}
            value={unitValue}
            selectedUnit={selectedUnits[key as ParameterKey] || ''}
            onUpdate={updateParameter}
            onUnitChange={updateParameterUnit}
            onRemove={removeParameter}
          />
        ))}
        {Object.keys(parameters).length === 0 && (
          <p className="text-sm text-gray-500">No parameters defined. Select a parameter from the dropdown above.</p>
        )}
      </div>
    </div>
  );
}
