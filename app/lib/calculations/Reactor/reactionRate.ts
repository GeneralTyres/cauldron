import type { Reaction } from '../../csvLoader';
import { debugLog } from '../../debugLogger';
import { calculateKineticRate } from './kineticRate';
import { calculateEquilibriumRate } from './equilibriumRate';
import { R_GAS, MIN_RATE_CONSTANT, MAX_RATE_CONSTANT, MAX_REACTION_RATE } from './constants';

/**
 * Calculate Arrhenius rate constant
 * k(T) = k0 * exp(-Ea / (R * T))
 * 
 * Units:
 *   k0: (mol/m³)^(1-n)/s where n is total reaction order
 *   Ea: J/mol
 *   T: K
 *   R: 8.314 J/(mol·K)
 *   Returns: k(T) with same units as k0
 * 
 * @param k0 - Pre-exponential factor (units depend on reaction order)
 * @param Ea - Activation energy (J/mol) or undefined
 * @param T - Temperature (K)
 * @returns Rate constant k(T) with same units as k0, clamped to reasonable bounds
 */
export function calculateArrheniusRateConstant(k0: number, Ea: number | undefined, T: number): number {
  // Guard against invalid inputs
  if (!isFinite(T) || T <= 0 || !isFinite(k0)) {
    debugLog(`⚠️ Invalid inputs to calculateArrheniusRateConstant: k0=${k0}, T=${T}`);
    return 0;
  }
  
  const Ea_val = Ea ?? 0;
  
  // No temperature dependence if Ea is zero or invalid
  if (!isFinite(Ea_val) || Ea_val === 0) {
    const kT = k0;
    debugLog(`k(T)=${kT.toExponential(3)}, Ea=${Ea_val}, k0=${k0.toExponential(3)} (no temp dependence)`);
    return Math.min(MAX_RATE_CONSTANT, Math.max(MIN_RATE_CONSTANT, kT));
  }
  
  // Calculate with safe exponent and clamp to reasonable numeric bounds
  const raw = k0 * Math.exp(-Ea_val / (R_GAS * T));
  const kT = Math.min(MAX_RATE_CONSTANT, Math.max(MIN_RATE_CONSTANT, raw));
  
  debugLog(`k(T)=${kT.toExponential(3)}, Ea=${Ea_val}, k0=${k0.toExponential(3)}, T=${T.toFixed(2)} K`);
  
  return kT;
}

/**
 * Calculate reaction rate based on kinetics mode
 * Dispatches to appropriate rate calculation module
 * 
 * Units analysis:
 *   k(T): (mol/m³)^(1-n)/s where n is total reaction order
 *   Returns: r in mol/(m³·s)
 * 
 * @param kT - Arrhenius rate constant k(T)
 * @param reaction - Reaction data
 * @param concentrations - Map of species names to concentrations (mol/m³)
 * @param T - Temperature (K)
 * @returns Reaction rate in mol/(m³·s)
 */
export function calculateReactionRate(
  kT: number,
  reaction: Reaction,
  concentrations: Map<string, number>,
  T: number
): number {
  // Determine mode from reaction.kineticsMode (default: "irreversible" for backward compatibility)
  const mode = reaction.kineticsMode ?? "irreversible";
  
  debugLog(`Calculating reaction rate: mode=${mode}, reactionId=${reaction.reactionId}`);
  
  // Validate reversible mode requirements
  if (mode === "reversible") {
    if (reaction.Keq_ref === undefined || reaction.Keq_ref <= 0) {
      debugLog('⚠️ WARNING: Reversible mode requires Keq_ref. Falling back to irreversible mode.');
      return calculateKineticRate(kT, reaction, concentrations);
    }
    if (reaction.deltaH_ref === undefined) {
      debugLog('⚠️ WARNING: Reversible mode requires deltaH_ref for van\'t Hoff equation. Falling back to irreversible mode.');
      return calculateKineticRate(kT, reaction, concentrations);
    }
    const T_ref = reaction.T_ref_Keq ?? reaction.T_ref;
    if (T_ref === undefined || T_ref <= 0) {
      debugLog('⚠️ WARNING: Reversible mode requires T_ref_Keq or T_ref. Falling back to irreversible mode.');
      return calculateKineticRate(kT, reaction, concentrations);
    }
    
    // Debug output for reversible mode
    debugLog(`Reversible mode: Keq_ref=${reaction.Keq_ref}, deltaH_ref=${reaction.deltaH_ref} J/mol, T_ref=${T_ref} K, T=${T.toFixed(2)} K`);
  }
  
  // Dispatch to appropriate rate calculation module
  let rate: number;
  
  if (mode === "irreversible") {
    rate = calculateKineticRate(kT, reaction, concentrations);
  } else if (mode === "reversible") {
    rate = calculateEquilibriumRate(kT, reaction, concentrations, T);
  } else {
    debugLog(`⚠️ WARNING: Unknown kinetics mode "${mode}". Falling back to irreversible mode.`);
    rate = calculateKineticRate(kT, reaction, concentrations);
  }
  
  // Clamp extreme values to prevent numerical instabilities
  if (!isFinite(rate)) {
    debugLog(`⚠️ Non-finite reaction rate computed (${rate}), clamping to 0`);
    return 0;
  }
  if (Math.abs(rate) > MAX_REACTION_RATE) {
    debugLog(`⚠️ Reaction rate magnitude ${rate.toExponential(3)} > ${MAX_REACTION_RATE}, clamping.`);
    return Math.sign(rate) * MAX_REACTION_RATE;
  }
  
  return rate;
}

/**
 * Get reaction kinetics parameters
 * 
 * @param reaction - Reaction data
 * @returns Object with k0, Ea, and orders
 */
export function getReactionKinetics(reaction: Reaction): {
  k0: number;
  Ea: number;
  orders: number[];
} {
  // Ensure k0 is numeric and validate
  const k0 = Number(reaction.k0 ?? 0);
  if (!isFinite(k0) || k0 <= 0) {
    debugLog(`⚠️ k0 missing or non-positive (${reaction.k0}) — setting k0=0 to disable reaction.`);
    return { k0: 0, Ea: 0, orders: [] };
  }
  
  const Ea = reaction.Ea ?? 0;
  const orders = reaction.orders ?? reaction.stoichiometry.slice(0, reaction.reagents.length);
  
  if (!reaction.orders) {
    console.warn('⚠️ WARNING: Using stoichiometric coefficients as reaction orders. This is physically incorrect. Please provide "orders" in reactions.csv');
    debugLog('⚠️ WARNING: Using stoichiometric coefficients as reaction orders. This is physically incorrect. Please provide "orders" in reactions.csv');
  }
  
  return { k0, Ea, orders };
}
