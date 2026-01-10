import type { MassBalance, EnergyBalance } from '@/app/types/process';
import type { Reaction, Compound } from '../../csvLoader';
import { debugLog } from '../../debugLogger';
import { calculateArrheniusRateConstant, calculateReactionRate, getReactionKinetics } from './reactionRate';
import { calculateVolumetricFlow, getMWKgPerMol } from './reactorHelpers';
import { CONCENTRATION_FLOOR } from './constants';

/**
 * Calculate mass balance from inlet and outlet molar flows
 * 
 * @param inletMolarFlows - Map of inlet molar flows (mol/s)
 * @param outletMolarFlows - Map of outlet molar flows (mol/s)
 * @returns Mass balance data
 */
export function calculateMassBalance(
  inletMolarFlows: Map<string, number>,
  outletMolarFlows: Map<string, number>,
  compounds: Map<string, Compound>
): MassBalance {
  const totalInletFlow = Array.from(inletMolarFlows.values()).reduce((sum: number, f: number) => sum + f, 0);
  const totalOutletFlow = Array.from(outletMolarFlows.values()).reduce((sum: number, f: number) => sum + f, 0);
  const closureError = totalOutletFlow - totalInletFlow;
  const closureErrorPercent = totalInletFlow > 0 ? (Math.abs(closureError) / totalInletFlow) * 100 : 0;

  // Convert to mass flow totals (kg/s): ṁ = Σ(ṅ_i * MW_i)
  let totalInletMassFlow = 0;
  for (const [substance, molarFlow] of inletMolarFlows.entries()) {
    const compound = compounds.get(substance);
    if (!compound) {
      debugLog(`⚠️ WARNING: MW not available for ${substance}. Skipping in mass total.`);
      continue;
    }
    totalInletMassFlow += molarFlow * getMWKgPerMol(compound);
  }

  let totalOutletMassFlow = 0;
  for (const [substance, molarFlow] of outletMolarFlows.entries()) {
    const compound = compounds.get(substance);
    if (!compound) {
      debugLog(`⚠️ WARNING: MW not available for ${substance}. Skipping in mass total.`);
      continue;
    }
    totalOutletMassFlow += molarFlow * getMWKgPerMol(compound);
  }

  const massClosureError = totalOutletMassFlow - totalInletMassFlow;
  const massClosureErrorPercent =
    totalInletMassFlow > 0 ? (Math.abs(massClosureError) / totalInletMassFlow) * 100 : 0;

  debugLog('Mass balance:', {
    totalInletFlow,
    totalOutletFlow,
    closureError,
    closureErrorPercent: `${closureErrorPercent.toFixed(3)}%`,
    totalInletMassFlow,
    totalOutletMassFlow,
    massClosureError,
    massClosureErrorPercent: `${massClosureErrorPercent.toFixed(3)}%`,
  });

  return {
    inletMolarFlows: Object.fromEntries(inletMolarFlows),
    outletMolarFlows: Object.fromEntries(outletMolarFlows),
    totalInletFlow,
    totalOutletFlow,
    closureError,
    closureErrorPercent,
    totalInletMassFlow,
    totalOutletMassFlow,
    massClosureError,
    massClosureErrorPercent,
  };
}

/**
 * Calculate energy balance from inlet/outlet molar flows, temperatures, and reaction data
 * 
 * Energy balance equation:
 *   EnthalpyIn - EnthalpyOut + ReactionHeat = 0
 * 
 * Where:
 *   EnthalpyIn = Σ(F_i,in · Cp_i · T_in)
 *   EnthalpyOut = Σ(F_i,out · Cp_i · T_out)
 *   ReactionHeat = (-ΔH_rxn) · r · V
 * 
 * @param inletMolarFlows - Map of inlet molar flows (mol/s)
 * @param outletMolarFlows - Map of outlet molar flows (mol/s)
 * @param temperatureIn - Inlet temperature (K)
 * @param temperatureOut - Outlet temperature (K)
 * @param pressure - Pressure (Pa)
 * @param reaction - Reaction data (must include deltaH_ref for reaction heat)
 * @param compounds - Map of compound names to compound data (for Cp lookup)
 * @param residenceTime - Residence time (s)
 * @returns Energy balance data, or undefined if reaction data is insufficient
 */
export function calculateEnergyBalance(
  inletMolarFlows: Map<string, number>,
  outletMolarFlows: Map<string, number>,
  temperatureIn: number,
  temperatureOut: number,
  pressure: number,
  reaction: Reaction,
  compounds: Map<string, Compound>,
  residenceTime: number
): EnergyBalance | undefined {
  // Check if reaction enthalpy data is available
  if (reaction.deltaH_ref === undefined) {
    debugLog('⚠️ WARNING: Reaction enthalpy data (deltaH_ref) not available. Cannot calculate energy balance.');
    return undefined;
  }

  const deltaH_rxn = reaction.deltaH_ref; // J/mol

  // Calculate enthalpy in: Σ(F_i,in · Cp_i · T_in)
  let enthalpyIn = 0; // J/s
  for (const [substance, molarFlow] of inletMolarFlows.entries()) {
    const compound = compounds.get(substance);
    if (compound && compound.Cp !== undefined) {
      enthalpyIn += molarFlow * compound.Cp * temperatureIn; // (mol/s) * (J/(mol·K)) * K = J/s
    } else {
      debugLog(`⚠️ WARNING: Cp not available for ${substance}. Skipping in energy balance.`);
    }
  }

  // Calculate enthalpy out: Σ(F_i,out · Cp_i · T_out)
  let enthalpyOut = 0; // J/s
  for (const [substance, molarFlow] of outletMolarFlows.entries()) {
    const compound = compounds.get(substance);
    if (compound && compound.Cp !== undefined) {
      enthalpyOut += molarFlow * compound.Cp * temperatureOut; // (mol/s) * (J/(mol·K)) * K = J/s
    }
  }

  // Calculate reaction heat: (-ΔH_rxn) · r · V
  let reactionHeat = 0; // J/s
  if (deltaH_rxn !== 0 && residenceTime > 0) {
    // Recalculate reaction rate from final concentrations and temperature
    const finalConcentrations = new Map<string, number>();
    const totalMolarFlowOut = Array.from(outletMolarFlows.values()).reduce((sum: number, f: number) => sum + f, 0);
    const volumetricFlowOut = calculateVolumetricFlow(totalMolarFlowOut, temperatureOut, pressure);
    
    for (const [substance, molarFlowValue] of outletMolarFlows.entries()) {
      const concentration = volumetricFlowOut > 0 ? Math.max(molarFlowValue / volumetricFlowOut, CONCENTRATION_FLOOR) : CONCENTRATION_FLOOR;
      finalConcentrations.set(substance, concentration);
    }

    const { k0, Ea } = getReactionKinetics(reaction);
    const kT = calculateArrheniusRateConstant(k0, Ea, temperatureOut);
    const r = calculateReactionRate(kT, reaction, finalConcentrations, temperatureOut); // mol/(m³·s)
    
    const volume = residenceTime * volumetricFlowOut; // m³
    reactionHeat = -deltaH_rxn * r * volume; // (J/mol) * (mol/(m³·s)) * m³ = J/s
  }

  // Energy balance closure: EnthalpyIn - EnthalpyOut + ReactionHeat should be zero
  const energyClosureError = enthalpyIn - enthalpyOut + reactionHeat; // J/s
  const energyClosureErrorPercent = Math.abs(enthalpyIn) > 0 
    ? (Math.abs(energyClosureError) / Math.abs(enthalpyIn)) * 100 
    : 0;

  debugLog('Energy balance:', {
    enthalpyIn: `${(enthalpyIn / 1000).toFixed(3)} kW`,
    enthalpyOut: `${(enthalpyOut / 1000).toFixed(3)} kW`,
    reactionHeat: `${(reactionHeat / 1000).toFixed(3)} kW`,
    closureError: `${(energyClosureError / 1000).toFixed(3)} kW`,
    closureErrorPercent: `${energyClosureErrorPercent.toFixed(3)}%`,
    deltaH_rxn: `${(deltaH_rxn / 1000).toFixed(1)} kJ/mol`
  });

  return {
    enthalpyIn,
    enthalpyOut,
    reactionHeat,
    closureError: energyClosureError,
    closureErrorPercent: energyClosureErrorPercent,
    deltaH_rxn,
  };
}
