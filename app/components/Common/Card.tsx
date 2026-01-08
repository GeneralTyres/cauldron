import { ReactNode } from 'react';

type CardProps = {
  title: string;
  children: ReactNode;
  className?: string;
};

/**
 * Reusable card component for displaying content in a styled container
 * Optimized for displaying labels and values (detail viewer style)
 */
export function Card({ title, children, className = '' }: CardProps) {
  return (
    <div className={`rounded-lg border border-gray-200 bg-white p-4 shadow-sm ${className}`}>
      <h3 className="mb-3 text-lg font-semibold text-gray-800">{title}</h3>
      <div className="space-y-2 text-sm">{children}</div>
    </div>
  );
}
