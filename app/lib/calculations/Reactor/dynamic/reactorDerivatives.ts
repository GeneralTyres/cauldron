/**
 * Reactor derivative calculation for dynamic simulation
 * 
 * This module calculates time derivatives for reactor ODE system:
 *   dN_i/dt = F_i,in - F_i,out + ν_i · r · V
 *   dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn] / (Σ N_i Cp_i)
 * 
 * Where:
 *   N_i: moles of species i in reactor (mol)
 *   F_i,in: inlet molar flow of species i (mol/s)
 *   F_i,out: outlet molar flow of species i (mol/s) = N_i / τ (residence time control)
 *   r: reaction rate (mol/(m³·s))
 *   V: reactor volume (m³) - FIXED, not calculated from state
 *   τ: residence time (s) - FIXED, controls outlet flow
 *   T: reactor temperature (K)
 */

import type { Reaction, Compound } from '../../../csvLoader';
import { debugLog } from '../../../debugLogger';
import { calculateReactionRate, calculateArrheniusRateConstant, getReactionKinetics } from '../reactionRate';
import { CONCENTRATION_FLOOR, MIN_TEMPERATURE, R_GAS, MASS_CONSERVATION_TOLERANCE } from '../constants';

/**
 * Calculate time derivatives for reactor ODE system
 * 
 * State vector: [N₁, N₂, ..., Nₙ, T] where Nᵢ are moles in reactor (mol) and T is temperature (K)
 * Returns: [dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]
 * 
 * @param t - Current time (s)
 * @param state - State vector [N₁, N₂, ..., Nₙ, T] where Nᵢ are moles (mol) and T is temperature (K)
 * @param reaction - Reaction data (null if no reaction)
 * @param inletMolarFlows - Inlet molar flows (mol/s)
 * @param inletTemperature - Inlet temperature (K)
 * @param volume - Reactor volume (m³)
 * @param pressure - Reactor pressure (Pa)
 * @param thermalMass - Reactor wall + internals heat capacity (J/K), default 0
 * @param heatExchangeUA - Heat transfer coefficient × area (W/K), default 0
 * @param environmentTemperature - Environment/jacket temperature (K), default 300
 * @param compounds - Compound data for Cp lookup
 * @returns Derivative vector [dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]
 */
export function calculateReactorDerivatives(
  t: number,
  state: number[],
  reaction: Reaction | null,
  inletMolarFlows: Map<string, number>,
  inletTemperature: number,
  volume: number,
  pressure: number,
  thermalMass: number,
  heatExchangeUA: number,
  environmentTemperature: number,
  compounds: Map<string, Compound>
): number[] {
  // Allow state.length === 1 if no inlet flows (empty reactor with just temperature)
  // Require state.length >= 2 if we have species to track
  const minRequiredLength = inletMolarFlows.size > 0 ? inletMolarFlows.size + 1 : 1;
  if (state.length < minRequiredLength) {
    throw new Error(`State vector must have at least ${minRequiredLength} element(s) (${inletMolarFlows.size > 0 ? `${inletMolarFlows.size} species + ` : ''}temperature), got ${state.length}`);
  }
  
  if (volume <= 0 || !isFinite(volume)) {
    throw new Error(`Invalid reactor volume: ${volume} m³`);
  }
  
  if (pressure <= 0 || !isFinite(pressure)) {
    throw new Error(`Invalid reactor pressure: ${pressure} Pa`);
  }
  
  // Extract temperature (last element of state vector)
  const temperature = state[state.length - 1];
  if (temperature < MIN_TEMPERATURE || !isFinite(temperature)) {
    throw new Error(`Invalid reactor temperature: ${temperature} K`);
  }
  
  // Extract holdup (all elements except last)
  const holdup = new Map<string, number>();
  const speciesList: string[] = [];
  
  // Get species list from inlet flows (assumes state order matches inlet flow order)
  let speciesIndex = 0;
  for (const [species, _] of inletMolarFlows.entries()) {
    if (speciesIndex >= state.length - 1) {
      throw new Error(`State vector length mismatch: expected ${inletMolarFlows.size + 1} elements, got ${state.length}`);
    }
    holdup.set(species, Math.max(0, state[speciesIndex])); // Ensure non-negative
    speciesList.push(species);
    speciesIndex++;
  }
  
  // Ensure all species from inlet flows are accounted for
  // Only check if we have inlet flows (empty reactor with no flows is valid)
  if (inletMolarFlows.size > 0 && speciesIndex !== state.length - 1) {
    throw new Error(`State vector length mismatch: expected ${inletMolarFlows.size + 1} elements (${inletMolarFlows.size} species + temperature), got ${state.length}`);
  }
  
  // Calculate concentrations from holdup: C_i = N_i / V (where V is fixed)
  const concentrations = new Map<string, number>();
  for (const [species, moles] of holdup.entries()) {
    const concentration = volume > 0 ? moles / volume : CONCENTRATION_FLOOR; // mol/m³
    concentrations.set(species, Math.max(CONCENTRATION_FLOOR, concentration));
  }
  
  // Calculate total moles in reactor
  const N_total = Array.from(holdup.values()).reduce((sum, n) => sum + Math.max(0, n), 0);
  console.log('DEBUG: N_total, temperature, pressure', N_total, temperature, pressure);

  // Calculate outlet volumetric flow from ideal gas law: V̇_out = (N_total · R · T) / P
  // This naturally handles empty reactor (N_total = 0 → V̇_out = 0 → F_out = 0)
  const volumetricFlowOut = (N_total * R_GAS * temperature) / pressure; // m³/s
  
  // Calculate outlet molar flows: F_i,out = C_i · V̇_out = (N_i / V) · V̇_out
  const outletMolarFlows = new Map<string, number>();
  for (const [species, moles] of holdup.entries()) {
    if (!Number.isFinite(moles)) {
      console.error('BAD holdup in RK4 stage', {
        t,
        species,
        moles,
        state
      });
    }
    if (!Number.isFinite(volumetricFlowOut)) {
      console.error('BAD volumetricFlowOut', {
        N_total,
        temperature,
        pressure
      });
    }
    const N_i = Math.max(0, moles);
    const C_i = N_i / volume; // mol/m³
    const outletFlow = C_i * volumetricFlowOut; // mol/s
    outletMolarFlows.set(species, outletFlow);
  }
  
  // Calculate reaction rate if reaction is available
  // First check if all required reactants have non-zero concentrations
  let reactionRate = 0; // mol/(m³·s)
  if (reaction) {
    // Check if any required reactant has zero or negative concentration
    let hasAllReactants = true;
    for (const reagent of reaction.reagents) {
      const reagentConc = concentrations.get(reagent) ?? 0;
      if (reagentConc <= CONCENTRATION_FLOOR) {
        hasAllReactants = false;
        break;
      }
    }
    
    // Only calculate reaction rate if all reactants are present
    if (hasAllReactants) {
      try {
        // Ensure all concentrations used in rate calculation are >= CONCENTRATION_FLOOR
        const validConcentrations = new Map<string, number>();
        for (const [species, conc] of concentrations.entries()) {
          validConcentrations.set(species, Math.max(CONCENTRATION_FLOOR, conc));
        }
        
        const { k0, Ea } = getReactionKinetics(reaction);
        const kT = calculateArrheniusRateConstant(k0, Ea, temperature);
        reactionRate = calculateReactionRate(kT, reaction, validConcentrations, temperature);
      } catch (error) {
        debugLog(`Error calculating reaction rate at t=${t}:`, error);
        reactionRate = 0;
      }
    } else {
      // No reaction if reactants are missing
      reactionRate = 0;
    }
  }
  
  // Calculate material balance derivatives: dN_i/dt = F_i,in - F_i,out + ν_i · r · V
  const derivatives: number[] = [];
  
  for (const species of speciesList) {
    const F_in = inletMolarFlows.get(species) || 0;
    const F_out = outletMolarFlows.get(species) || 0;
    
    // Find stoichiometric coefficient for this species
    let nu_i = 0;
    if (reaction) {
      // Check if species is a reagent (negative coefficient)
      const reagentIndex = reaction.reagents.indexOf(species);
      if (reagentIndex >= 0) {
        nu_i = -reaction.stoichiometry[reagentIndex]; // Negative for reagents
      } else {
        // Check if species is a product (positive coefficient)
        const productIndex = reaction.products.indexOf(species);
        if (productIndex >= 0) {
          const productStartIndex = reaction.reagents.length;
          nu_i = reaction.stoichiometry[productStartIndex + productIndex]; // Positive for products
        }
      }
    }
    
    // Material balance: dN_i/dt = F_i,in - F_i,out + ν_i · r · V
    const dN_dt = F_in - F_out + nu_i * reactionRate * volume;
    derivatives.push(dN_dt);
  }
  
  // Calculate energy balance derivative: dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn] / (Σ N_i Cp_i)
  // We'll use the solveEnergyBalance function logic but calculate the derivative
  
  // Calculate inlet enthalpy: Ḣ_in = Σ(F_i,in · Cp_i · T_in)
  let enthalpyIn = 0; // J/s
  
  for (const [species, F_in] of inletMolarFlows.entries()) {
    const compound = compounds.get(species);
    if (compound && compound.Cp !== undefined) {
      enthalpyIn += F_in * compound.Cp * inletTemperature; // (mol/s) * (J/(mol·K)) * K = J/s
    }
  }
  
  // Calculate outlet enthalpy: Ḣ_out = Σ(F_i,out · Cp_i · T)
  let enthalpyOut = 0; // J/s
  console.log('DEBUG: outletMolarFlows', outletMolarFlows);
  for (const [species, F_out] of outletMolarFlows.entries()) {
    const compound = compounds.get(species);
    console.log('DEBUG: species, F_out, compound', species, F_out, compound);
    if (compound && compound.Cp !== undefined) {
      enthalpyOut += F_out * compound.Cp * temperature; // (mol/s) * (J/(mol·K)) * K = J/s
    }
  }
  
  // Calculate reaction heat: Q̇_rxn = (-ΔH_rxn) · r · V
  // Note: For exothermic reactions (ΔH < 0), forward rate (r > 0) produces heat (Q̇ > 0)
  //       For endothermic reactions (ΔH > 0), forward rate (r > 0) consumes heat (Q̇ < 0)
  //       For reversible reactions, negative r (reverse reaction) flips the sign appropriately
  let reactionHeat = 0; // J/s
  if (reaction && reaction.deltaH_ref !== undefined) {
    const deltaH_rxn = reaction.deltaH_ref; // J/mol
    reactionHeat = -deltaH_rxn * reactionRate * volume; // (J/mol) * (mol/(m³·s)) * m³ = J/s
  }
  
  // Calculate total heat capacity: Σ N_i Cp_i + C_wall (thermal mass)
  let totalCp = thermalMass; // Start with thermal mass (J/K)
  for (const [species, moles] of holdup.entries()) {
    const compound = compounds.get(species);
    if (compound && compound.Cp !== undefined) {
      totalCp += moles * compound.Cp; // mol * (J/(mol·K)) = J/K
    }
  }
  console.log('DEBUG: reactor volume', volume);
  console.log('DEBUG: totalCp', totalCp);
  
  
  // Calculate heat exchange: Q̇_heat = UA (T_env - T)
  const heatExchange = heatExchangeUA * (environmentTemperature - temperature); // W = J/s

  const numerator = enthalpyIn - enthalpyOut + reactionHeat + heatExchange;
  console.log('DEBUG: energy numerator', numerator);
  console.log('DEBUG: H_in, H_out, Q_rxn, Q_heat', enthalpyIn, enthalpyOut, reactionHeat, heatExchange);

  
  // Energy balance derivative: dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn + Q̇_heat] / (Σ N_i Cp_i + C_wall)
  let dT_dt = 0;
  if (totalCp > 0) {
    dT_dt = (enthalpyIn - enthalpyOut + reactionHeat + heatExchange) / totalCp; // (J/s) / (J/K) = K/s
  } else {
    // If no heat capacity (including thermal mass), temperature doesn't change
    dT_dt = 0;
  }
  
  // Clamp temperature derivative to prevent numerical instabilities
  const MAX_DT_DT = 100; // K/s - maximum temperature change rate
  dT_dt = Math.max(-MAX_DT_DT, Math.min(MAX_DT_DT, dT_dt));
  
  derivatives.push(dT_dt);
  
  // Calculate total moles for diagnostic logging
  const totalMoles = Array.from(holdup.values()).reduce((sum, moles) => sum + moles, 0);
  
  // Diagnostic logging
  debugLog('Reactor derivatives:', {
    t,
    totalMoles,
    Vdot_out: volumetricFlowOut,
    reactionRate,
    reactionHeat,
    heatExchange,
    thermalMass,
    totalCp,
    dT_dt,
    enthalpyIn,
    enthalpyOut
  });
  
  return derivatives;
}

/**
 * Validate mass conservation for reactor
 * Checks that material balance is satisfied: Σ(dN_i/dt) = ΣF_in - ΣF_out + Σν_i r V
 * 
 * @param derivatives - Derivative vector [dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]
 * @param inletMolarFlows - Inlet molar flows (mol/s)
 * @param outletMolarFlows - Outlet molar flows (mol/s)
 * @param reaction - Reaction data (null if no reaction)
 * @param reactionRate - Reaction rate (mol/(m³·s))
 * @param volume - Reactor volume (m³)
 * @param tolerance - Mass conservation tolerance (mol/s)
 * @returns Validation result with residual and validity flag
 */
export function validateMassConservation(
  derivatives: number[],
  inletMolarFlows: Map<string, number>,
  outletMolarFlows: Map<string, number>,
  reaction: Reaction | null,
  reactionRate: number,
  volume: number,
  tolerance: number = MASS_CONSERVATION_TOLERANCE
): { isValid: boolean; residual: number; tolerance: number } {
  // Sum of all material balance derivatives (exclude temperature derivative)
  const sumDerivatives = derivatives.slice(0, -1).reduce((sum, d) => sum + d, 0);
  
  // Sum of inlet flows
  const sumInlet = Array.from(inletMolarFlows.values()).reduce((sum, f) => sum + f, 0);
  
  // Sum of outlet flows
  const sumOutlet = Array.from(outletMolarFlows.values()).reduce((sum, f) => sum + f, 0);
  
  // Sum of reaction terms: Σ(ν_i · r · V) for all species
  let sumReaction = 0;
  if (reaction) {
    // Get all species from inlet flows (assumes same order as derivatives)
    const speciesList = Array.from(inletMolarFlows.keys());
    for (const species of speciesList) {
      // Find stoichiometric coefficient for this species
      let nu_i = 0;
      const reagentIndex = reaction.reagents.indexOf(species);
      if (reagentIndex >= 0) {
        nu_i = -reaction.stoichiometry[reagentIndex]; // Negative for reagents
      } else {
        const productIndex = reaction.products.indexOf(species);
        if (productIndex >= 0) {
          const productStartIndex = reaction.reagents.length;
          nu_i = reaction.stoichiometry[productStartIndex + productIndex]; // Positive for products
        }
      }
      sumReaction += nu_i * reactionRate * volume;
    }
  }
  
  // Calculate residual: ε_mass = |sumDerivatives - (sumInlet - sumOutlet + sumReaction)|
  const residual = Math.abs(sumDerivatives - (sumInlet - sumOutlet + sumReaction));
  
  return {
    isValid: residual <= tolerance,
    residual,
    tolerance,
  };
}
