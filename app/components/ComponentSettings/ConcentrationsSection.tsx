'use client';

import { useState, useEffect } from 'react';
import type { Concentration } from '@/app/types/process';
import { ConcentrationInput } from './ConcentrationInput';
import { loadCompounds } from '@/app/lib/csvLoader';

type ConcentrationsSectionProps = {
  concentrations: Concentration[];
  onConcentrationsChange: (concentrations: Concentration[]) => void;
};

export function ConcentrationsSection({
  concentrations,
  onConcentrationsChange,
}: ConcentrationsSectionProps) {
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

  const addConcentration = () => {
    onConcentrationsChange([
      ...concentrations,
      { substance: '', value: 0, unit: 'mol/L' },
    ]);
  };

  const removeConcentration = (index: number) => {
    onConcentrationsChange(concentrations.filter((_, i) => i !== index));
  };

  const updateConcentration = (index: number, field: keyof Concentration, value: string | number) => {
    onConcentrationsChange(
      concentrations.map((conc, i) =>
        i === index ? { ...conc, [field]: value } : conc
      )
    );
  };

  return (
    <div className="mb-6">
      <div className="mb-3 flex items-center justify-between">
        <label className="block text-sm font-medium text-gray-700">Concentrations</label>
        <button
          onClick={addConcentration}
          className="rounded border border-gray-300 bg-white px-3 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
        >
          + Add
        </button>
      </div>
      <div className="space-y-3">
        {concentrations.map((conc, index) => (
          <ConcentrationInput
            key={index}
            concentration={conc}
            index={index}
            availableCompounds={availableCompounds}
            onUpdate={updateConcentration}
            onRemove={removeConcentration}
          />
        ))}
        {concentrations.length === 0 && (
          <p className="text-sm text-gray-500">No concentrations defined. Click "Add" to add a concentration.</p>
        )}
      </div>
    </div>
  );
}
