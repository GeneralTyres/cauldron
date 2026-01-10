import type { Reaction } from '../../csvLoader';
import { debugLog } from '../../debugLogger';
import { R_GAS, MIN_TEMPERATURE, MIN_KEQ, MAX_KEQ } from './constants';

/**
 * Calculate equilibrium constant using van't Hoff equation
 * lnKeq(T) = lnKeq_ref - (ΔH° / R) * (1/T - 1/T_ref)
 * 
 * Uses deltaH_ref (first-order approximation)
 * 
 * Units:
 *   Keq_ref: dimensionless
 *   deltaH_ref: J/mol
 *   T, T_ref: K
 *   R: 8.314 J/(mol·K)
 *   Returns: Keq(T) (dimensionless)
 * 
 * @param reaction - Reaction data with Keq_ref, deltaH_ref, T_ref_Keq (or T_ref)
 * @param T - Temperature (K)
 * @returns Equilibrium constant Keq(T) (dimensionless)
 */
export function calculateEquilibriumConstant(reaction: Reaction, T: number): number {
  // Validate required fields
  if (reaction.Keq_ref === undefined || reaction.Keq_ref <= 0) {
    debugLog('⚠️ WARNING: Keq_ref not available or invalid. Cannot calculate equilibrium constant.');
    return 1.0; // Return 1.0 as fallback (no equilibrium effect)
  }
  
  if (reaction.deltaH_ref === undefined) {
    debugLog('⚠️ WARNING: deltaH_ref not available. Cannot calculate temperature-dependent equilibrium constant.');
    return reaction.Keq_ref; // Return reference value as fallback
  }
  
  // Use T_ref_Keq if provided, otherwise fall back to T_ref
  const T_ref = reaction.T_ref_Keq ?? reaction.T_ref;
  if (T_ref === undefined || T_ref <= 0) {
    debugLog('⚠️ WARNING: T_ref_Keq and T_ref not available. Cannot calculate temperature-dependent equilibrium constant.');
    return reaction.Keq_ref; // Return reference value as fallback
  }
  
  // Clamp temperature to minimum to prevent numerical instabilities
  const T_clamped = Math.max(MIN_TEMPERATURE, T);
  if (T < MIN_TEMPERATURE) {
    debugLog(`⚠️ WARNING: Temperature ${T} K is below minimum (${MIN_TEMPERATURE} K). Clamping for equilibrium calculation.`);
  }
  
  if (T_clamped <= 0) {
    debugLog('⚠️ WARNING: Invalid temperature T <= 0. Cannot calculate equilibrium constant.');
    return reaction.Keq_ref; // Return reference value as fallback
  }
  
  // van't Hoff equation: lnKeq(T) = lnKeq_ref - (ΔH° / R) * (1/T - 1/T_ref)
  const lnKeq_ref = Math.log(reaction.Keq_ref);
  const deltaH_term = reaction.deltaH_ref / R_GAS; // (J/mol) / (J/(mol·K)) = K
  const temp_term = (1 / T_clamped) - (1 / T_ref); // 1/K
  const lnKeq_T = lnKeq_ref - deltaH_term * temp_term;
  
  // Clamp Keq to prevent numerical blow-ups
  const Keq_T_raw = Math.exp(lnKeq_T);
  const Keq_T = Math.max(MIN_KEQ, Math.min(MAX_KEQ, Keq_T_raw));
  
  if (Keq_T_raw !== Keq_T) {
    debugLog(`⚠️ WARNING: Keq value ${Keq_T_raw.toExponential(3)} was clamped to ${Keq_T.toExponential(3)} to prevent numerical issues.`);
  }
  
  debugLog(`Equilibrium constant: Keq_ref=${reaction.Keq_ref}, T_ref=${T_ref} K, T=${T_clamped} K, deltaH_ref=${reaction.deltaH_ref} J/mol, Keq(T)=${Keq_T.toExponential(3)}`);
  
  return Keq_T;
}

/**
 * Calculate equilibrium driving force (reversible power-law)
 * r = k(T) * [Π(C_reactants^order) - Π(C_products^order) / Keq(T)]
 * 
 * Units analysis:
 *   Forward term: Π(C_reactants^order_i) in (mol/m³)^n_forward
 *   Reverse term: Π(C_products^order_i) / Keq(T) in (mol/m³)^n_reverse
 *   Driving force: forwardTerm - reverseTerm
 * 
 * @param reaction - Reaction data
 * @param concentrations - Map of species names to concentrations (mol/m³)
 * @param T - Temperature (K)
 * @returns Driving force: forwardTerm - reverseTerm
 */
export function calculateEquilibriumDrivingForce(
  reaction: Reaction,
  concentrations: Map<string, number>,
  T: number
): number {
  // Get reagent orders (for forward term)
  const reagentOrders = reaction.orders ?? reaction.stoichiometry.slice(0, reaction.reagents.length);
  
  // Calculate forward term: Π(C_reactants^order_i)
  let forwardTerm = 1.0;
  for (let i = 0; i < reaction.reagents.length; i++) {
    const reagent = reaction.reagents[i];
    const order = reagentOrders[i] ?? 1;
    const conc = concentrations.get(reagent) || 0; // mol/m³
    const term = Math.pow(conc, order); // (mol/m³)^order
    forwardTerm *= term;
    debugLog(`  Forward reagent ${reagent}: C=${conc} mol/m³, order=${order}, term=${term}, forwardTerm=${forwardTerm}`);
  }
  
  // Calculate reverse term: Π(C_products^order_i) / Keq(T)
  // For product orders, assume same as reagent orders if not specified
  // (This is a simplification - in practice, product orders might differ)
  const productOrders = reagentOrders; // Use same orders for products (simplification)
  
  // Get equilibrium constant
  const Keq_T = calculateEquilibriumConstant(reaction, T);
  
  let reverseTerm = 1.0;
  for (let i = 0; i < reaction.products.length; i++) {
    const product = reaction.products[i];
    const order = productOrders[i] ?? 1; // Use corresponding reagent order
    const conc = concentrations.get(product) || 0; // mol/m³
    const term = Math.pow(conc, order); // (mol/m³)^order
    reverseTerm *= term;
    debugLog(`  Reverse product ${product}: C=${conc} mol/m³, order=${order}, term=${term}, reverseTerm=${reverseTerm}`);
  }
  
  // Divide by equilibrium constant
  const reverseTermDivided = reverseTerm / Keq_T;
  
  // Driving force = forward - reverse
  const drivingForce = forwardTerm - reverseTermDivided;
  
  debugLog(`Equilibrium driving force: forwardTerm=${forwardTerm.toExponential(3)}, reverseTerm=${reverseTerm.toExponential(3)}, Keq(T)=${Keq_T.toExponential(3)}, reverseTerm/Keq=${reverseTermDivided.toExponential(3)}, drivingForce=${drivingForce.toExponential(3)}`);
  
  return drivingForce;
}

/**
 * Calculate equilibrium reaction rate
 * r = k(T) * [Π(C_reactants^order) - Π(C_products^order) / Keq(T)]
 * 
 * Units analysis:
 *   k(T): (mol/m³)^(1-n)/s where n is total reaction order
 *   Driving force: (mol/m³)^n (forward) - (mol/m³)^n (reverse)
 *   r = k(T) * drivingForce: (mol/(m³·s)) ✓
 * 
 * @param kT - Arrhenius rate constant k(T)
 * @param reaction - Reaction data
 * @param concentrations - Map of species names to concentrations (mol/m³)
 * @param T - Temperature (K)
 * @returns Reaction rate in mol/(m³·s)
 */
export function calculateEquilibriumRate(
  kT: number,
  reaction: Reaction,
  concentrations: Map<string, number>,
  T: number
): number {
  const drivingForce = calculateEquilibriumDrivingForce(reaction, concentrations, T);
  const rate = kT * drivingForce;
  debugLog(`Equilibrium rate: kT=${kT.toExponential(3)}, drivingForce=${drivingForce.toExponential(3)}, rate=${rate.toExponential(3)} mol/(m³·s)`);
  return rate;
}
