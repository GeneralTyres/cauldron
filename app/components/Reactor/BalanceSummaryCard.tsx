'use client';

type BalanceSummaryCardProps = {
  title: string;
  totalIn: number;
  totalOut: number;
  closureError: number;
  closureErrorPercent: number;
  unit: string;
  icon?: React.ReactNode;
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
 * Get color class based on closure error percentage
 */
function getClosureColor(errorPercent: number): string {
  if (errorPercent < 0.1) return 'text-green-600 bg-green-50';
  if (errorPercent < 1.0) return 'text-yellow-600 bg-yellow-50';
  return 'text-red-600 bg-red-50';
}

export function BalanceSummaryCard({
  title,
  totalIn,
  totalOut,
  closureError,
  closureErrorPercent,
  unit,
  icon,
}: BalanceSummaryCardProps) {
  const colorClass = getClosureColor(closureErrorPercent);

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        {icon && <div className="text-gray-600">{icon}</div>}
        <h3 className="text-lg font-semibold text-gray-800">{title}</h3>
      </div>

      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-xs font-medium text-gray-500">Total In</div>
            <div className="text-lg font-semibold text-gray-800">
              {formatScientific(totalIn)} {unit}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-gray-500">Total Out</div>
            <div className="text-lg font-semibold text-gray-800">
              {formatScientific(totalOut)} {unit}
            </div>
          </div>
        </div>

        <div className="border-t border-gray-200 pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-gray-600">Closure Error</span>
            <span className={`rounded px-2 py-1 text-xs font-semibold ${colorClass}`}>
              {formatScientific(Math.abs(closureError))} {unit}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-gray-500">Error Percentage</span>
            <span className={`text-sm font-semibold ${colorClass.replace('bg-', 'text-')}`}>
              {closureErrorPercent.toFixed(3)}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
