/**
 * Physical and numerical constants for reactor calculations
 * Centralized to avoid DRY violations and ensure consistency
 */

// ============================================================================
// Physical Constants
// ============================================================================

/** Universal gas constant in J/(mol·K) = Pa·m³/(mol·K) */
export const R_GAS = 8.314;

/** Default temperature (K) - used when no inlet flow */
export const DEFAULT_TEMPERATURE = 300;

/** Default/atmospheric pressure (Pa) */
export const DEFAULT_PRESSURE = 101325;

/** Small epsilon for division safety and numerical comparisons */
export const EPSILON = 1e-10;

// ============================================================================
// Numerical Stability Bounds
// ============================================================================

/** Minimum concentration to prevent zero/negative values (mol/m³) */
export const CONCENTRATION_FLOOR = 1e-6;

/** Minimum temperature for numerical stability (K) */
export const MIN_TEMPERATURE = 250;

/** Minimum rate constant bound */
export const MIN_RATE_CONSTANT = 1e-30;

/** Maximum rate constant bound */
export const MAX_RATE_CONSTANT = 1e30;

/** Maximum reaction rate to prevent numerical instabilities (mol/(m³·s)) */
export const MAX_REACTION_RATE = 1e6;

/** Minimum equilibrium constant bound */
export const MIN_KEQ = 1e-20;

/** Maximum equilibrium constant bound */
export const MAX_KEQ = 1e20;

// ============================================================================
// Solver Parameters
// ============================================================================

/** Under-relaxation factor for extent (α) */
export const EXTENT_RELAXATION = 0.1;

/** Under-relaxation factor for temperature (β) */
export const TEMP_RELAXATION = 0.2;

/** Maximum temperature change per iteration (K) - prevents runaway */
export const MAX_DELTA_T = 50;

/** Progress limiter for extent changes per iteration */
export const PROGRESS_LIMITER = 0.05;

/** Maximum iterations for CSTR solver */
export const MAX_ITERATIONS = 100;

/** Extent tolerance (relative to scale) */
export const EXTENT_TOLERANCE = 1e-6;

/** Temperature tolerance (K) */
export const TEMP_TOLERANCE = 1e-3;

/** Maximum temperature for state constraints (K) */
export const MAX_TEMPERATURE = 2000;

/** Mass conservation tolerance (mol/s) */
export const MASS_CONSERVATION_TOLERANCE = 1e-6;

/** Mass conservation critical threshold (mol/s) - pause simulation if exceeded */
export const MASS_CONSERVATION_CRITICAL = 1e-3;

/** Steady-state tolerance (normalized derivative norm) */
export const STEADY_STATE_TOLERANCE = 1e-6;

/** Steady-state persistence (number of consecutive steps below tolerance) */
export const STEADY_STATE_PERSISTENCE = 10;
