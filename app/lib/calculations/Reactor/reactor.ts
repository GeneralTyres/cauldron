/**
 * Reactor calculation orchestration module
 * 
 * This module serves as the main entry point for reactor calculations.
 * It orchestrates steady-state and dynamic calculations by delegating to specialized modules.
 * 
 * Structure:
 * - reactorSteadyState.ts: Steady-state CSTR calculations
 * - reactorDynamic.ts: Dynamic (time-dependent) simulation
 * - reactorUtils.ts: Shared utilities (molar flow calculations)
 */

import type { OutletProperties, MassBalance, EnergyBalance } from '@/app/types/process';

/**
 * Extended outlet properties that includes conversion and balances for reactors
 */
export type ReactorOutletProperties = OutletProperties & {
  conversion?: number;
  massBalance?: MassBalance;
  energyBalance?: EnergyBalance;
};

// Re-export steady-state calculations
export { calculateReactor } from './reactorSteadyState';

// Re-export dynamic calculations
export {
  initializeHoldup,
  calculateReactorDerivativesWrapper,
} from './dynamic/reactorDynamic';

// Re-export helper functions
export { calculateOutletFlowsFromHoldup } from './reactorHelpers';

// Re-export shared utilities
export { calculateMolarFlows } from './reactorUtils';
