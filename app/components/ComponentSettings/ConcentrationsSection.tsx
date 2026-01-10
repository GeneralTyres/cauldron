'use client';

import { useState, useEffect } from 'react';
import type { Concentration } from '@/app/types/process';
import { FractionInput } from './ConcentrationInput';
import { loadCompounds } from '@/app/lib/csvLoader';

type FractionsSectionProps = {
  concentrations: Concentration[];
  onConcentrationsChange: (concentrations: Concentration[]) => void;
};

export function FractionsSection({
  concentrations,
  onConcentrationsChange,
}: FractionsSectionProps) {
  const [availableCompounds, setAvailableCompounds] = useState<string[]>([]);

  // Load compounds on mount
  useEffect(() => {
    loadCompounds()
      .then((compoundsMap) => {
        const compoundNames = Array.from(compoundsMap.keys()).sort();
        setAvailableCompounds(compoundNames);
      })
      .catch((error) => {
        console.error('Failed to load compounds:', error);
      });
  }, []);

  const addFraction = () => {
    onConcentrationsChange([
      ...concentrations,
      { substance: '', value: 0, unit: 'fraction' },
    ]);
  };

  const removeFraction = (index: number) => {
    onConcentrationsChange(concentrations.filter((_, i) => i !== index));
  };

  const updateFraction = (index: number, field: keyof Concentration, value: string | number) => {
    onConcentrationsChange(
      concentrations.map((conc, i) =>
        i === index ? { ...conc, [field]: value } : conc
      )
    );
  };

  return (
    <div className="mb-6">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <label className="block text-sm font-medium text-gray-700">Mole Fractions</label>
          <p className="mt-1 text-xs text-gray-500">
            Enter mole fractions for each component. Values are normalized to sum to 1.0.
            Use "fraction" (0-1) or "percent" (0-100) units.
          </p>
        </div>
        <button
          onClick={addFraction}
          className="rounded border border-gray-300 bg-white px-3 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
        >
          + Add
        </button>
      </div>
      <div className="space-y-3">
        {concentrations.map((conc, index) => (
          <FractionInput
            key={index}
            concentration={conc}
            index={index}
            availableCompounds={availableCompounds}
            onUpdate={updateFraction}
            onRemove={removeFraction}
          />
        ))}
        {concentrations.length === 0 && (
          <p className="text-sm text-gray-500">No mole fractions defined. Click "Add" to add a fraction.</p>
        )}
      </div>
    </div>
  );
}
