'use client';

import type { Reaction } from '../../lib/csvLoader';
import { Card } from '../Common/Card';
import { DetailRow } from '../Common/DetailRow';

type ReactionInfoProps = {
  reaction: Reaction;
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

export function ReactionInfo({ reaction }: ReactionInfoProps) {
  return (
    <Card title="Reaction Information">
      <DetailRow label="Equation" value={reaction.equation || 'N/A'} layout="inline" />
      <DetailRow label="Pre-exponential (k₀)" value={formatScientific(reaction.k0)} layout="inline" />
      <DetailRow 
        label="Activation Energy (Ea)" 
        value={reaction.Ea !== undefined ? `${(reaction.Ea / 1000).toFixed(1)} kJ/mol` : 'N/A'} 
        layout="inline" 
      />
      <DetailRow label="Reagents" value={reaction.reagents.join(', ')} layout="inline" />
      <DetailRow label="Products" value={reaction.products.join(', ')} layout="inline" />
      <DetailRow label="Stoichiometry" value={reaction.stoichiometry.join(' : ')} layout="inline" />
      {reaction.orders && (
        <DetailRow label="Reaction Orders" value={reaction.orders.join(' : ')} layout="inline" />
      )}
      {reaction.deltaH_ref !== undefined && (
        <DetailRow 
          label="Reaction Enthalpy (ΔH)" 
          value={`${(reaction.deltaH_ref / 1000).toFixed(1)} kJ/mol`} 
          layout="inline" 
        />
      )}
    </Card>
  );
}
