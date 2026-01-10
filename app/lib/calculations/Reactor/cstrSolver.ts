import type { Reaction, Compound } from '../../csvLoader';
import { debugLog } from '../../debugLogger';
import { calculateReactionRate, calculateArrheniusRateConstant, getReactionKinetics } from './reactionRate';
import {
  R_GAS,
  CONCENTRATION_FLOOR,
  MIN_TEMPERATURE,
  MAX_ITERATIONS,
  EXTENT_TOLERANCE,
  TEMP_TOLERANCE,
  EXTENT_RELAXATION,
  TEMP_RELAXATION,
  MAX_DELTA_T,
  PROGRESS_LIMITER
} from './constants';
import { calculateVolumetricFlow } from './reactorHelpers';

/**
 * Update outlet molar flows based on extent-of-reaction
 * F_i,out = F_i,in + ν_i · ξ
 * 
 * @param reaction - Reaction data
 * @param inletMolarFlows - Map of inlet molar flows (mol/s)
 * @param extent - Extent of reaction (mol/s)
 * @returns Map of outlet molar flows (mol/s)
 */
function updateOutletMolarFlows(
  reaction: Reaction,
  inletMolarFlows: Map<string, number>,
  extent: number
): Map<string, number> {
  const outletMolarFlows = new Map<string, number>();
  
  // Process reagents (ν_i negative)
  for (let i = 0; i < reaction.reagents.length; i++) {
    const reagent = reaction.reagents[i];
    const nu_i = -reaction.stoichiometry[i]; // Negative for reagents
    const F_i_in = inletMolarFlows.get(reagent) || 0;
    outletMolarFlows.set(reagent, F_i_in + nu_i * extent);
  }
  
  // Process products (ν_i positive)
  const productStartIndex = reaction.reagents.length;
  for (let i = 0; i < reaction.products.length; i++) {
    const product = reaction.products[i];
    const nu_i = reaction.stoichiometry[productStartIndex + i]; // Positive for products
    const F_i_in = inletMolarFlows.get(product) || 0;
    outletMolarFlows.set(product, F_i_in + nu_i * extent);
  }
  
  return outletMolarFlows;
}

/**
 * Solve steady-state energy balance for CSTR
 * 
 * Energy balance equation:
 *   Σ(F_i,in · Cp_i · T_in) - Σ(F_i,out · Cp_i · T) + (-ΔH_rxn) · r · V = 0
 * 
 * Solving for outlet temperature T:
 *   T = [Σ(F_i,in · Cp_i · T_in) + (-ΔH_rxn) · r · V] / Σ(F_i,out · Cp_i)
 * 
 * Assumptions:
 * - Temperature-independent Cp (approximation)
 * - ΔH_rxn ≈ deltaH_ref (constant approximation)
 * - No shaft work
 * - Negligible KE/PE
 * 
 * @param inletMolarFlows - Map of inlet molar flows (mol/s)
 * @param outletMolarFlows - Map of outlet molar flows (mol/s)
 * @param reaction - Reaction data (must include deltaH_ref and T_ref)
 * @param temperatureIn - Inlet temperature (K)
 * @param compounds - Map of compound names to compound data (for Cp lookup)
 * @param reactionRate - Reaction rate r (mol/(m³·s))
 * @param volume - Reactor volume (m³)
 * @returns Outlet temperature (K), or inlet temperature if energy balance cannot be solved
 */
export function solveEnergyBalance(
  inletMolarFlows: Map<string, number>,
  outletMolarFlows: Map<string, number>,
  reaction: Reaction,
  temperatureIn: number,
  compounds: Map<string, Compound>,
  reactionRate: number,
  volume: number
): number {
  // Check if reaction enthalpy data is available
  if (reaction.deltaH_ref === undefined || reaction.T_ref === undefined) {
    debugLog('⚠️ WARNING: Reaction enthalpy data (deltaH_ref, T_ref) not available. Using isothermal assumption.');
    return temperatureIn;
  }
  
  const deltaH_rxn = reaction.deltaH_ref; // J/mol of reaction (use constant approximation)
  
  // Calculate Σ(F_i,in · Cp_i · T_in)
  let enthalpyIn = 0; // J/s
  for (const [substance, molarFlow] of inletMolarFlows.entries()) {
    const compound = compounds.get(substance);
    if (compound && compound.Cp !== undefined) {
      enthalpyIn += molarFlow * compound.Cp * temperatureIn; // (mol/s) * (J/(mol·K)) * K = J/s
    } else {
      debugLog(`⚠️ WARNING: Cp not available for ${substance}. Skipping in energy balance.`);
    }
  }
  
  // Calculate Σ(F_i,out · Cp_i)
  let cpSumOut = 0; // J/(s·K)
  for (const [substance, molarFlow] of outletMolarFlows.entries()) {
    const compound = compounds.get(substance);
    if (compound && compound.Cp !== undefined) {
      cpSumOut += molarFlow * compound.Cp; // (mol/s) * (J/(mol·K)) = J/(s·K)
    }
  }
  
  // Calculate reaction heat term: (-ΔH_rxn) · r · V
  // Note: deltaH_rxn is negative for exothermic reactions, so -ΔH_rxn is positive
  const reactionHeat = -deltaH_rxn * reactionRate * volume; // (J/mol) * (mol/(m³·s)) * m³ = J/s
  
  // Solve for outlet temperature
  // T = [Σ(F_i,in · Cp_i · T_in) + (-ΔH_rxn) · r · V] / Σ(F_i,out · Cp_i)
  if (cpSumOut > 0) {
    const temperatureOut = (enthalpyIn + reactionHeat) / cpSumOut; // (J/s) / (J/(s·K)) = K
    debugLog(`Energy balance: T_in=${temperatureIn.toFixed(2)} K, T_out=${temperatureOut.toFixed(2)} K, ΔH_rxn=${deltaH_rxn} J/mol, r=${reactionRate.toExponential(3)} mol/(m³·s)`);
    return Math.max(MIN_TEMPERATURE, temperatureOut); // Clamp to minimum to prevent numerical instabilities
  } else {
    debugLog('⚠️ WARNING: Cannot solve energy balance (cpSumOut = 0). Using isothermal assumption.');
    return temperatureIn;
  }
}

/**
 * Find the limiting reagent based on molar flow to stoichiometric coefficient ratio
 * Uses molar flows instead of concentrations for physical correctness with multiple inlets
 * 
 * @param reaction - Reaction data
 * @param molarFlows - Map of species names to molar flows (mol/s)
 * @returns Object with limiting reagent name, index, coefficient, and molar flow
 */
export function findLimitingReagent(
  reaction: Reaction,
  molarFlows: Map<string, number>
): {
  reagent: string;
  index: number;
  coefficient: number;
  molarFlow: number;
} {
  let limitingRatio = Infinity;
  let limitingReagent = reaction.reagents[0];
  let limitingIndex = 0;
  
  for (let i = 0; i < reaction.reagents.length; i++) {
    const reagent = reaction.reagents[i];
    const coeff = reaction.stoichiometry[i];
    const molarFlow = molarFlows.get(reagent) || 0;
    if (coeff > 0 && molarFlow > 0) {
      const ratio = molarFlow / coeff;
      debugLog(`  Reagent ${reagent}: molarFlow=${molarFlow}, coeff=${coeff}, ratio=${ratio}`);
      if (ratio < limitingRatio) {
        limitingRatio = ratio;
        limitingReagent = reagent;
        limitingIndex = i;
      }
    }
  }
  
  const limitingMolarFlow = molarFlows.get(limitingReagent) || 0;
  return {
    reagent: limitingReagent,
    index: limitingIndex,
    coefficient: reaction.stoichiometry[limitingIndex],
    molarFlow: limitingMolarFlow,
  };
}

/**
 * Solve CSTR material and energy balances simultaneously using extent-of-reaction formulation
 * 
 * CSTR material balance at steady state (extent-based):
 *   F_i,out = F_i,in + ν_i · ξ
 * 
 * Where ξ is the extent-of-reaction (mol/s), related to conversion by:
 *   ξ = X · F_LR,in / |ν_LR|
 *   X = ξ · |ν_LR| / F_LR,in
 * 
 * CSTR energy balance at steady state:
 *   Σ(F_i,in · Cp_i · T_in) - Σ(F_i,out · Cp_i · T) + (-ΔH_rxn) · r · V = 0
 * 
 * Where r depends on outlet concentrations and temperature (via Arrhenius), creating a circular dependency.
 * We solve this iteratively using fixed-point iteration with relaxation on both ξ and T.
 * 
 * Volumetric flow is updated each iteration using ideal gas law: V̇ = F_total · R · T / P
 * Concentrations are computed from molar flows: C_i = F_i / V̇
 * Temperature is updated from energy balance each iteration.
 * 
 * @param reaction - Reaction data (must include deltaH_ref and T_ref for energy balance)
 * @param inletMolarFlows - Map of inlet molar flows (mol/s)
 * @param residenceTime - Residence time (s)
 * @param limitingReagent - Limiting reagent name
 * @param limitingCoeff - Limiting reagent stoichiometric coefficient
 * @param temperatureIn - Inlet temperature (K)
 * @param pressure - Pressure (Pa)
 * @param compounds - Map of compound names to compound data (for Cp lookup)
 * @returns Object with conversion (0-1) and outletTemperature (K)
 */
export function solveCSTRCoupled(
  reaction: Reaction,
  inletMolarFlows: Map<string, number>,
  residenceTime: number,
  limitingReagent: string,
  limitingCoeff: number,
  temperatureIn: number,
  pressure: number,
  compounds: Map<string, Compound>
): { conversion: number; outletTemperature: number } {
  // Get reaction kinetics parameters
  const { k0, Ea } = getReactionKinetics(reaction);
  
  const limitingMolarFlowIn = inletMolarFlows.get(limitingReagent) || 0;
  if (limitingMolarFlowIn <= 0) {
    debugLog('Limiting molar flow is zero, cannot calculate conversion');
    return { conversion: 0, outletTemperature: temperatureIn };
  }
  
  if (residenceTime <= 0) {
    debugLog('⚠️ WARNING: Residence time is zero or negative. Cannot calculate conversion.');
    return { conversion: 0, outletTemperature: temperatureIn };
  }
  
  // Calculate reactor volume from residence time and initial volumetric flow
  // V = τ · V̇_in
  const totalMolarFlowIn = Array.from(inletMolarFlows.values()).reduce((sum, f) => sum + f, 0);
  const volumetricFlowIn = calculateVolumetricFlow(totalMolarFlowIn, temperatureIn, pressure);
  const volume = residenceTime * volumetricFlowIn; // m³
  debugLog(`Reactor volume: ${volume} m³ (from τ=${residenceTime} s, V̇_in=${volumetricFlowIn} m³/s)`);
  
  // Calculate extent scale (corresponds to full depletion of limiting reagent)
  const xiScale = limitingMolarFlowIn / Math.abs(limitingCoeff); // F_LR,in / |ν_LR|
  const tol_xi_absolute = EXTENT_TOLERANCE * limitingMolarFlowIn; // Absolute extent tolerance
  
  // Initialize: guess ξ = 0 (no reaction), T = T_in
  let extent = 0; // mol/s - extent-of-reaction
  let temperature = temperatureIn;
  
  // Initialize outlet molar flows with inlet values
  let outletMolarFlows = new Map<string, number>();
  for (const [substance, flow] of inletMolarFlows.entries()) {
    outletMolarFlows.set(substance, flow);
  }
  
  let prevExtent = 0;
  let prevTemperature = temperatureIn;
  
  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    // 1. Update outlet molar flows from extent: F_i,out = F_i,in + ν_i · ξ
    outletMolarFlows = updateOutletMolarFlows(reaction, inletMolarFlows, extent);
    
    // 2. Compute V̇ from total outlet molar flow (ideal gas law)
    const totalMolarFlowOut = Array.from(outletMolarFlows.values()).reduce((sum, f) => sum + f, 0);
    const volumetricFlowOut = calculateVolumetricFlow(totalMolarFlowOut, temperature, pressure);
    
    // 3. Compute concentrations: C_i = F_i,out / V̇ (with floor to prevent zero)
    // Clamp negative flows to zero before concentration calculation to avoid negative concentrations
    const concentrations = new Map<string, number>();
    for (const [substance, molarFlow] of outletMolarFlows.entries()) {
      const effectiveFlow = Math.max(molarFlow, 0); // Clamp negative flows to zero
      const concentration = volumetricFlowOut > 0 ? effectiveFlow / volumetricFlowOut : CONCENTRATION_FLOOR; // mol/m³
      concentrations.set(substance, Math.max(CONCENTRATION_FLOOR, concentration)); // Floor to prevent zero
    }
    
    // 4. Compute r(T, C) using Arrhenius
    const kT = calculateArrheniusRateConstant(k0, Ea, temperature);
    const r = calculateReactionRate(kT, reaction, concentrations, temperature); // mol/(m³·s) - scalar rate
    
    // 5. Calculate new extent from material balance: F_i,out = F_i,in + ν_i · r · V
    // For extent-based formulation: F_i,out = F_i,in + ν_i · ξ
    // Equating: ν_i · ξ = ν_i · r · V, so ξ = r · V
    // The extent ξ (mol/s) represents the rate of reaction in terms of moles per second
    const calculatedExtent = r * volume; // mol/s - extent from reaction rate
    
    // 6. Limit per-iteration reaction progress: |Δξ| ≤ PROGRESS_LIMITER * max(|ξ|, ξ_scale)
    // Use current extent (not prevExtent) for limiter reference
    const deltaExtent = calculatedExtent - extent;
    const maxDeltaExtent = PROGRESS_LIMITER * Math.max(Math.abs(extent), xiScale);
    const clampedDeltaExtent = Math.max(-maxDeltaExtent, Math.min(maxDeltaExtent, deltaExtent));
    
    // 7. Apply under-relaxation to extent
    const relaxedExtent = extent + EXTENT_RELAXATION * clampedDeltaExtent;
    extent = relaxedExtent; // Allow negative (reverse reaction)
    
    // 7b. Rebuild outlet molar flows using relaxed extent (CRITICAL: must be consistent with relaxed ξ)
    outletMolarFlows = updateOutletMolarFlows(reaction, inletMolarFlows, extent);
    
    // 8. Update temperature from energy balance
    // CRITICAL: Use extent/volume instead of raw reaction rate r for consistency
    // The extent ξ was relaxed, so we must use r_eff = ξ/V to maintain material-energy balance consistency
    const r_eff = extent / volume; // mol/(m³·s) - effective reaction rate from relaxed extent
    const newTemperature = solveEnergyBalance(
      inletMolarFlows,
      outletMolarFlows,
      reaction,
      temperatureIn,
      compounds,
      r_eff,
      volume
    );
    
    // 9. Apply relaxation to temperature with change cap
    const rawDeltaT = newTemperature - prevTemperature;
    const clampedDeltaT = Math.max(-MAX_DELTA_T, Math.min(MAX_DELTA_T, rawDeltaT)); // Cap temperature change
    const relaxedTemperature = prevTemperature + TEMP_RELAXATION * clampedDeltaT;
    temperature = Math.max(MIN_TEMPERATURE, relaxedTemperature); // Clamp to minimum to prevent numerical instabilities
    
    // 10. Check convergence: |Δξ| < tol_ξ AND |ΔT| < tol_T
    const deltaXi = Math.abs(extent - prevExtent);
    const deltaT = Math.abs(temperature - prevTemperature);
    
    // Derive conversion from extent for logging and return
    const conversion = extent * Math.abs(limitingCoeff) / limitingMolarFlowIn; // X = ξ * |ν_LR| / F_LR,in
    
    if (deltaXi < tol_xi_absolute && deltaT < TEMP_TOLERANCE) {
      debugLog(`Coupled solver converged after ${iter + 1} iterations: ξ=${extent.toExponential(3)} mol/s, X=${conversion.toFixed(6)}, T=${temperature.toFixed(2)} K`);
      // Clamp conversion only at final return (after convergence)
      return {
        conversion: Math.min(1, Math.max(0, conversion)),
        outletTemperature: temperature
      };
    }
    
    prevExtent = extent;
    prevTemperature = temperature;
    
    const limitingConc = concentrations.get(limitingReagent) || CONCENTRATION_FLOOR;
    debugLog(`Iteration ${iter + 1}: ξ=${extent.toExponential(3)} mol/s (Δξ=${deltaXi.toExponential(2)}), X=${conversion.toFixed(6)}, T=${temperature.toFixed(2)} K (ΔT=${deltaT.toExponential(2)} K), r=${r.toExponential(3)} mol/(m³·s), C_LR=${limitingConc.toFixed(4)} mol/m³`);
  }
  
  // If didn't converge, return last calculated values
  const finalConversion = extent * Math.abs(limitingCoeff) / limitingMolarFlowIn;
  debugLog(`⚠️ Coupled solver did not converge after ${MAX_ITERATIONS} iterations. Using last values: ξ=${extent.toExponential(3)} mol/s, X=${finalConversion}, T=${temperature} K`);
  // Clamp conversion only at final return (after convergence attempt)
  return {
    conversion: Math.min(1, Math.max(0, finalConversion)),
    outletTemperature: temperature
  };
}

