'use client';

import type { Concentration } from '@/app/types/process';

type FractionInputProps = {
  concentration: Concentration;
  index: number;
  availableCompounds: string[];
  onUpdate: (index: number, field: keyof Concentration, value: string | number) => void;
  onRemove: (index: number) => void;
};

// Unit options for mole fractions
// fraction: 0-1 range (direct mole fraction)
// percent: 0-100 range (mole fraction percentage)
const fractionUnitOptions = ['fraction', 'percent'];

export function FractionInput({
  concentration,
  index,
  availableCompounds,
  onUpdate,
  onRemove,
}: FractionInputProps) {
  return (
    <div className="space-y-2 rounded border border-gray-200 bg-gray-50 p-3">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-gray-700">Substance {index + 1}</label>
        <button
          onClick={() => onRemove(index)}
          className="rounded p-1 text-red-500 hover:bg-red-50"
          aria-label="Remove fraction"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </button>
      </div>
      <div className="space-y-2">
        <div>
          <label className="block text-xs text-gray-600 mb-1">Compound</label>
          <select
            value={concentration.substance}
            onChange={(e) => onUpdate(index, 'substance', e.target.value)}
            className="w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900"
          >
            <option value="">Select compound...</option>
            {availableCompounds.map((compound) => (
              <option key={compound} value={compound}>
                {compound}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <label className="block text-xs text-gray-600 mb-1">Mole Fraction</label>
            <input
              type="number"
              step="any"
              value={concentration.value}
              onChange={(e) => onUpdate(index, 'value', parseFloat(e.target.value) || 0)}
              className="w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 placeholder:text-gray-400"
              placeholder="0"
            />
          </div>
          <div className="flex-1">
            <label className="block text-xs text-gray-600 mb-1">Unit</label>
            <select
              value={concentration.unit}
              onChange={(e) => onUpdate(index, 'unit', e.target.value)}
              className="w-full rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700"
            >
              {fractionUnitOptions.map((unitOpt) => (
                <option key={unitOpt} value={unitOpt}>
                  {unitOpt}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
