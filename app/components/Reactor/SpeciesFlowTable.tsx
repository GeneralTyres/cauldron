'use client';

type SpeciesFlowTableProps = {
  flows: Record<string, number>;
  title: string;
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

export function SpeciesFlowTable({ flows, title }: SpeciesFlowTableProps) {
  const entries = Object.entries(flows).sort(([a], [b]) => a.localeCompare(b));

  if (entries.length === 0) {
    return (
      <div className="text-sm text-gray-500 italic">No species data available</div>
    );
  }

  return (
    <div className="mt-4">
      <h4 className="mb-2 text-sm font-semibold text-gray-700">{title}</h4>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200">
              <th className="px-3 py-2 text-left font-medium text-gray-700">Species</th>
              <th className="px-3 py-2 text-right font-medium text-gray-700">Molar Flow (mol/s)</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([species, flow]) => (
              <tr key={species} className="border-b border-gray-100 hover:bg-gray-50">
                <td className="px-3 py-2 font-medium text-gray-800">{species}</td>
                <td className="px-3 py-2 text-right text-gray-600">{formatScientific(flow)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
