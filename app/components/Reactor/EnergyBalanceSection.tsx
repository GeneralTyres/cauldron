'use client';

import { useState } from 'react';
import type { EnergyBalance } from '../../types/process';
import { BalanceSummaryCard } from './BalanceSummaryCard';
import { fromSI, unit } from '../../lib/units';

type EnergyBalanceSectionProps = {
  energyBalance: EnergyBalance;
};

/**
 * Format scientific notation
 */
function formatScientific(value: number, precision: number = 3): string {
  if (value === 0) return '0';
  if (Math.abs(value) < 0.001 || Math.abs(value) >= 1000) {
    return value.toExponential(precision);
  }
  return value.toFixed(precision);
}

/**
 * Convert J/s to kW
 */
function toKW(js: number): number {
  return js / 1000;
}

/**
 * Format temperature for display (convert K to °C)
 */
function formatTemperature(kelvin: number): string {
  const tempUnit = unit(kelvin, 'K');
  const tempCelsius = fromSI(tempUnit, 'degC');
  return `${tempCelsius.value?.toFixed(1) ?? kelvin.toFixed(1)} °C`;
}

export function EnergyBalanceSection({ energyBalance }: EnergyBalanceSectionProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showJoules, setShowJoules] = useState(false);

  const enthalpyIn = showJoules ? energyBalance.enthalpyIn : toKW(energyBalance.enthalpyIn);
  const enthalpyOut = showJoules ? energyBalance.enthalpyOut : toKW(energyBalance.enthalpyOut);
  const reactionHeat = showJoules ? energyBalance.reactionHeat : toKW(energyBalance.reactionHeat);
  const closureError = showJoules ? energyBalance.closureError : toKW(energyBalance.closureError);
  const unit = showJoules ? 'J/s' : 'kW';

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <svg
            className="h-6 w-6 text-orange-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"
            />
          </svg>
          <h2 className="text-xl font-bold text-gray-800">Energy Balance</h2>
          {energyBalance.temperatureIn !== undefined && energyBalance.temperatureOut !== undefined && (
            <div className="ml-2 flex items-center gap-2">
              <span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">
                T_in: {formatTemperature(energyBalance.temperatureIn)}
              </span>
              <span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">
                T_out: {formatTemperature(energyBalance.temperatureOut)}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowJoules(!showJoules)}
            className="rounded px-2 py-1 text-xs text-gray-600 hover:bg-gray-100"
          >
            {showJoules ? 'Show kW' : 'Show J/s'}
          </button>
          <button
            onClick={() => setIsExpanded(!isExpanded)}
            className="flex items-center gap-1 rounded px-3 py-1 text-sm text-gray-600 hover:bg-gray-100"
          >
            <span>{isExpanded ? 'Hide Details' : 'Show Details'}</span>
            <svg
              className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
        </div>
      </div>

      <BalanceSummaryCard
        title="Summary"
        totalIn={enthalpyIn}
        totalOut={enthalpyOut}
        closureError={closureError}
        closureErrorPercent={energyBalance.closureErrorPercent}
        unit={unit}
        icon={
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            />
          </svg>
        }
      />

      {isExpanded && (
        <div className="mt-6 space-y-4">
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
            <h4 className="mb-3 text-sm font-semibold text-gray-700">Energy Components</h4>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-600">Enthalpy In:</span>
                <span className="font-medium text-gray-800">
                  {formatScientific(enthalpyIn)} {unit}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Enthalpy Out:</span>
                <span className="font-medium text-gray-800">
                  {formatScientific(enthalpyOut)} {unit}
                </span>
              </div>
              <div className="flex justify-between border-t border-gray-300 pt-2">
                <span className="text-gray-600">Reaction Heat:</span>
                <span className={`font-medium ${energyBalance.reactionHeat >= 0 ? 'text-red-600' : 'text-blue-600'}`}>
                  {formatScientific(reactionHeat)} {unit}
                  {energyBalance.reactionHeat >= 0 ? ' (Exothermic)' : ' (Endothermic)'}
                </span>
              </div>
              <div className="flex justify-between border-t border-gray-300 pt-2">
                <span className="text-gray-600">Reaction Enthalpy (ΔH):</span>
                <span className="font-medium text-gray-800">
                  {(energyBalance.deltaH_rxn / 1000).toFixed(1)} kJ/mol
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
            <h4 className="mb-2 text-sm font-semibold text-blue-800">Energy Balance Equation</h4>
            <div className="text-xs text-blue-700">
              <div className="font-mono">
                Enthalpy<sub>in</sub> - Enthalpy<sub>out</sub> + Reaction Heat = 0
              </div>
              <div className="mt-2 font-mono">
                {formatScientific(enthalpyIn)} - {formatScientific(enthalpyOut)} + {formatScientific(reactionHeat)} = {formatScientific(closureError)} {unit}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
