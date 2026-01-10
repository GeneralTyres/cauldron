import type { OutletProperties, MassBalance, EnergyBalance } from './process';

/**
 * Calculation result returned by the solver
 * Maps node IDs to their calculated outlet properties
 */
export type CalculationResult = {
  [nodeId: string]: {
    outlets: {
      [portId: string]: OutletProperties;
    };
    conversion?: number; // For reactors: reaction conversion rate
    massBalance?: MassBalance; // For reactors: mass balance data
    energyBalance?: EnergyBalance; // For reactors: energy balance data
  };
};
