'use client';

import { useState } from 'react';
import type { MassBalance } from '../../types/process';
import { BalanceSummaryCard } from './BalanceSummaryCard';
import { SpeciesFlowTable } from './SpeciesFlowTable';
import { fromSI, unit } from '../../lib/units';

type MassBalanceSectionProps = {
  massBalance: MassBalance;
};

export function MassBalanceSection({ massBalance }: MassBalanceSectionProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const pressureBar = massBalance.pressure !== undefined 
    ? fromSI(unit(massBalance.pressure, 'Pa'), 'bar').value ?? undefined
    : undefined;

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <svg
            className="h-6 w-6 text-blue-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3"
            />
          </svg>
          <h2 className="text-xl font-bold text-gray-800">Mass Balance</h2>
          {pressureBar !== undefined && (
            <span className="ml-2 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
              P: {pressureBar.toFixed(2)} bar
            </span>
          )}
        </div>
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

      <BalanceSummaryCard
        title="Summary"
        totalIn={massBalance.totalInletMassFlow ?? 0}
        totalOut={massBalance.totalOutletMassFlow ?? 0}
        closureError={massBalance.massClosureError ?? 0}
        closureErrorPercent={massBalance.massClosureErrorPercent ?? 0}
        unit="kg/s"
        icon={
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
            />
          </svg>
        }
      />

      {isExpanded && (
        <div className="mt-6 space-y-4">
          <SpeciesFlowTable flows={massBalance.inletMolarFlows} title="Inlet Molar Flows" />
          <SpeciesFlowTable flows={massBalance.outletMolarFlows} title="Outlet Molar Flows" />
        </div>
      )}
    </div>
  );
}
