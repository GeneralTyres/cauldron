'use client';

import type { MassBalance, EnergyBalance } from '../../types/process';
import type { Reaction } from '../../lib/csvLoader';
import { fromSI, unit } from '../../lib/units';

type BalanceFlowDiagramProps = {
  massBalance?: MassBalance;
  energyBalance?: EnergyBalance;
  reaction?: Reaction;
  conversion?: number; // Conversion rate (0-1)
};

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

/**
 * Format temperature for display (convert K to °C)
 */
function formatTemperature(kelvin: number): string {
  const tempUnit = unit(kelvin, 'K');
  const tempCelsius = fromSI(tempUnit, 'degC');
  return `${tempCelsius.value?.toFixed(1) ?? kelvin.toFixed(1)} °C`;
}

export function BalanceFlowDiagram({
  massBalance,
  energyBalance,
  reaction,
  conversion,
}: BalanceFlowDiagramProps) {
  const isExothermic = energyBalance?.deltaH_rxn ? energyBalance.deltaH_rxn < 0 : false;
  const reactionHeatKW = energyBalance?.reactionHeat ? energyBalance.reactionHeat / 1000 : 0;

  return (
    <div className="rounded-lg border-2 border-green-500 bg-gray-900 p-6">
      {/* Mass Balance Section */}
      <div className="mb-8">
        <div className="mb-4 flex items-center gap-2">
          <div className="h-1 flex-1 bg-blue-500"></div>
          <h3 className="text-lg font-bold text-white">Mass Balance</h3>
          <div className="h-1 flex-1 bg-blue-500"></div>
        </div>

        <div className="flex items-center gap-4">
          {/* Mass In */}
          <div className="flex-1 rounded-lg border-2 border-blue-500 bg-blue-500/10 p-4">
            <div className="mb-2 text-xs font-semibold uppercase text-blue-300">Mass In</div>
            <div className="text-sm text-white">
              {massBalance ? (
                <div>
                  <div className="font-semibold">
                    {formatScientific(massBalance.totalInletMassFlow ?? 0)} kg/s
                  </div>
                  <div className="mt-1 text-xs text-gray-400">
                    {Object.keys(massBalance.inletMolarFlows).length} components
                  </div>
                </div>
              ) : (
                <div className="text-gray-400">N/A</div>
              )}
            </div>
          </div>

          {/* Flow Arrow */}
          <div className="flex items-center">
            <svg className="h-8 w-12 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
            </svg>
          </div>

          {/* Reaction Box */}
          <div className="rounded-lg border-2 border-green-500 bg-green-500/10 p-4">
            <div className="text-center text-sm font-semibold text-white">
              {reaction?.equation || 'N/A'}
            </div>
            {conversion !== undefined && (
              <div className="mt-2 text-center text-xs font-medium text-green-300">
                Conversion: {(conversion * 100).toFixed(2)}%
              </div>
            )}
          </div>

          {/* Flow Arrow */}
          <div className="flex items-center">
            <svg className="h-8 w-12 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
            </svg>
          </div>

          {/* Mass Out */}
          <div className="flex-1 rounded-lg border-2 border-blue-500 bg-blue-500/10 p-4">
            <div className="mb-2 text-xs font-semibold uppercase text-blue-300">Mass Out</div>
            <div className="text-sm text-white">
              {massBalance ? (
                <div>
                  <div className="font-semibold">
                    {formatScientific(massBalance.totalOutletMassFlow ?? 0)} kg/s
                  </div>
                  <div className="mt-1 text-xs text-gray-400">
                    {Object.keys(massBalance.outletMolarFlows).length} components
                  </div>
                </div>
              ) : (
                <div className="text-gray-400">N/A</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Energy Balance Section */}
      <div>
        <div className="mb-4 flex items-center gap-2">
          <div className="h-1 flex-1 bg-pink-500"></div>
          <h3 className="text-lg font-bold text-white">Energy Balance</h3>
          <div className="h-1 flex-1 bg-pink-500"></div>
        </div>

        <div className="flex items-center gap-4">
          {/* Energy In */}
          <div className="flex-1 rounded-lg border-2 border-pink-500 bg-pink-500/10 p-4">
            <div className="mb-2 text-xs font-semibold uppercase text-pink-300">Energy In</div>
            <div className="text-sm text-white">
              {energyBalance ? (
                <div>
                  <div className="font-semibold">{formatScientific(energyBalance.enthalpyIn / 1000)} kW</div>
                  <div className="mt-1 text-xs text-gray-400">
                    {energyBalance.temperatureIn !== undefined
                      ? `T_in: ${formatTemperature(energyBalance.temperatureIn)}`
                      : 'Component enthalpy'}
                  </div>
                </div>
              ) : (
                <div className="text-gray-400">N/A</div>
              )}
            </div>
          </div>

          {/* Flow Arrow */}
          <div className="flex items-center">
            <svg className="h-8 w-12 text-pink-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
            </svg>
          </div>

          {/* Reaction Energy Boxes */}
          <div className="flex flex-col gap-2">
            {/* Reaction Type */}
            <div className="rounded-lg border-2 border-pink-500 bg-pink-500/10 px-4 py-2">
              <div className="text-center text-sm font-semibold text-pink-300">
                {isExothermic ? 'Exothermic' : 'Endothermic'}
              </div>
            </div>

            {/* Reaction Heat */}
            <div className="rounded-lg border-2 border-pink-500 bg-pink-500/10 p-3">
              <div className="mb-1 text-xs font-semibold uppercase text-pink-300">Reaction Heat</div>
              <div className="text-center text-sm font-semibold text-white">
                {energyBalance ? `${formatScientific(reactionHeatKW)} kW` : 'N/A'}
              </div>
            </div>

            {/* Future Cooling/Heating (placeholder) */}
            <div className="rounded-lg border-2 border-pink-500/50 bg-pink-500/5 p-2">
              <div className="text-center text-xs text-gray-400">For future cooling/heating</div>
            </div>
          </div>

          {/* Flow Arrow */}
          <div className="flex items-center">
            <svg className="h-8 w-12 text-pink-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
            </svg>
          </div>

          {/* Energy Out */}
          <div className="flex-1 rounded-lg border-2 border-blue-500 bg-blue-500/10 p-4">
            <div className="mb-2 text-xs font-semibold uppercase text-blue-300">Energy Out</div>
            <div className="text-sm text-white">
              {energyBalance ? (
                <div>
                  <div className="font-semibold">{formatScientific(energyBalance.enthalpyOut / 1000)} kW</div>
                  <div className="mt-1 text-xs text-gray-400">
                    {energyBalance.temperatureOut !== undefined
                      ? `T_out: ${formatTemperature(energyBalance.temperatureOut)}`
                      : 'Component enthalpy'}
                  </div>
                </div>
              ) : (
                <div className="text-gray-400">N/A</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
