'use client';

import { useState, useEffect } from 'react';
import type { ParameterKey } from '@/app/types/parameters';
import { getParameterDefinition } from '@/app/types/parameters';
import { unit, type Unit } from '@/app/lib/units';

type ParameterInputProps = {
  parameterKey: ParameterKey;
  value: Unit | undefined;
  selectedUnit: string;
  onUpdate: (key: ParameterKey, value: Unit) => void;
  onUnitChange: (key: ParameterKey, newUnit: string) => void;
  onRemove: (key: ParameterKey) => void;
};

export function ParameterInput({
  parameterKey,
  value,
  selectedUnit,
  onUpdate,
  onUnitChange,
  onRemove,
}: ParameterInputProps) {
  const paramDef = getParameterDefinition(parameterKey);
  const displayLabel = paramDef.label;
  const unitOptions = paramDef.unitOptions || [];
  const effectiveUnit = selectedUnit || paramDef.displayUnit;

  // Convert unit value to selected display unit for input
  let displayValue = 0;
  try {
    if (value) {
      const converted = value.to(effectiveUnit);
      displayValue = converted.value ?? 0;
    }
  } catch (error) {
    console.error(`Failed to convert unit for display`, error);
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-gray-700">{displayLabel}</label>
        <button
          onClick={() => onRemove(parameterKey)}
          className="rounded p-1 text-red-500 hover:bg-red-50"
          aria-label="Remove parameter"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </button>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="number"
          step="any"
          value={displayValue}
          onChange={(e) => {
            const numValue = parseFloat(e.target.value) || 0;
            try {
              const unitValue = unit(numValue, effectiveUnit);
              onUpdate(parameterKey, unitValue);
            } catch (error) {
              console.error(`Failed to create unit: ${numValue} ${effectiveUnit}`, error);
            }
          }}
          className="flex-1 rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 placeholder:text-gray-400"
          placeholder="Value"
        />
        {unitOptions.length > 0 && (
          <select
            value={effectiveUnit}
            onChange={(e) => {
              const newUnit = e.target.value;
              onUnitChange(parameterKey, newUnit);
            }}
            className="rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700"
          >
            {unitOptions.map((unitOpt) => (
              <option key={unitOpt} value={unitOpt}>
                {unitOpt}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
