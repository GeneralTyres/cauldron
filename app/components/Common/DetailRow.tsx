import { ReactNode } from 'react';

type DetailRowProps = {
  label: string;
  value: ReactNode;
  layout?: 'inline' | 'justified';
};

/**
 * Reusable detail row component for displaying label-value pairs
 * Used in detail viewers and cards to show constant/detail information
 */
export function DetailRow({ label, value, layout = 'justified' }: DetailRowProps) {
  if (layout === 'inline') {
    return (
      <div>
        <span className="font-medium text-gray-600">{label}:</span>{' '}
        <span className="text-gray-800">{value}</span>
      </div>
    );
  }

  return (
    <div className="flex justify-between">
      <span className="font-medium text-gray-600">{label}:</span>
      <span className="text-gray-800">{value}</span>
    </div>
  );
}
