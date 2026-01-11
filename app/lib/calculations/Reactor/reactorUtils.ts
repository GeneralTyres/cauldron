/**
 * Shared utilities for reactor calculations
 * Used by both steady-state and dynamic calculations
 */

import type { InletProperties } from '../types';
import type { Compound } from '../../csvLoader';
import type { ReactorComponentData } from '@/app/types/process';
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from '../../units';
import { DEFAULT_TEMPERATURE, DEFAULT_PRESSURE } from './constants';

/**
 * Calculate weighted average inlet properties (temperature and pressure)
 * Weighted by mass flow rate
 * 
 * @param inletProperties - Array of inlet properties
 * @returns Weighted average temperature (K) and pressure (Pa)
 */
export function calculateWeightedInletProperties(
  inletProperties: InletProperties[]
): { temperature: number; pressure: number; totalFlow: number } {
  if (inletProperties.length === 0) {
    return { temperature: DEFAULT_TEMPERATURE, pressure: DEFAULT_PRESSURE, totalFlow: 0 };
  }
  
  let totalFlow = 0;
  let weightedTemp = 0;
  let weightedPressure = 0;
  
  for (const inlet of inletProperties) {
    weightedTemp += inlet.temperature * inlet.flow;
    weightedPressure += inlet.pressure * inlet.flow;
    totalFlow += inlet.flow;
  }
  
  if (totalFlow > 0) {
    return {
      temperature: weightedTemp / totalFlow,
      pressure: weightedPressure / totalFlow,
      totalFlow,
    };
  }
  
  return { temperature: DEFAULT_TEMPERATURE, pressure: DEFAULT_PRESSURE, totalFlow: 0 };
}

/**
 * Extract volume parameter from reactor data (with SI conversion)
 * 
 * @param data - Reactor component data
 * @returns Volume in m³, or 0 if not set
 * @throws Error if volume parameter is invalid
 */
export function getVolume(data: ReactorComponentData): number {
  const volumeParam = getParameterValue(data, 'volume');
  if (!volumeParam) {
    throw new Error('Volume parameter required for reactor. Please set the volume parameter.');
  }
  
  const volumeDef = getParameterDefinition('volume');
  const volumeSI = toSI(volumeParam, volumeDef.siUnit);
  const volume = volumeSI.value ?? 0;
  
  if (volume <= 0) {
    throw new Error(`Invalid volume parameter: ${volume} m³. Volume must be positive.`);
  }
  
  return volume;
}

/**
 * Convert outlet molar flows to total mass flow
 * 
 * @param outletMolarFlows - Map of species to molar flow (mol/s)
 * @param compounds - Map of compound data (for molecular weights)
 * @returns Total mass flow (kg/s)
 */
export function calculateTotalMassFlow(
  outletMolarFlows: Map<string, number>,
  compounds: Map<string, Compound>
): number {
  let totalMassFlow = 0;
  
  for (const [substance, molarFlow] of outletMolarFlows.entries()) {
    const compound = compounds.get(substance);
    if (compound) {
      // Convert molecular weight from g/mol to kg/mol, then multiply by molar flow
      const molecularWeightKgPerMol = compound.molecularWeight / 1000; // kg/mol
      totalMassFlow += molarFlow * molecularWeightKgPerMol; // (mol/s) * (kg/mol) = kg/s
    }
  }
  
  return totalMassFlow;
}

/**
 * Convert mass flow to molar flow
 * 
 * @param massFlow - Mass flow (kg/s)
 * @param molecularWeight - Molecular weight (kg/mol)
 * @returns Molar flow (mol/s)
 */
export function convertMassFlowToMolarFlow(massFlow: number, molecularWeight: number): number {
  if (molecularWeight <= 0) {
    throw new Error(`Invalid molecular weight: ${molecularWeight} kg/mol`);
  }
  return massFlow / molecularWeight; // (kg/s) / (kg/mol) = mol/s
}

/**
 * Convert molar flow to mass flow
 * 
 * @param molarFlow - Molar flow (mol/s)
 * @param molecularWeight - Molecular weight (kg/mol)
 * @returns Mass flow (kg/s)
 */
export function convertMolarFlowToMassFlow(molarFlow: number, molecularWeight: number): number {
  return molarFlow * molecularWeight; // (mol/s) * (kg/mol) = kg/s
}
import { debugLog } from '../../debugLogger';
import { getMWKgPerMol } from './reactorHelpers';

/**
 * Calculate molar flows per species from all inlets
 * Uses mole fractions (from concentrations) + mass flow to calculate molar flows
 * Follows Option B: Single source of truth using ideal gas law
 * 
 * Algorithm:
 * 1. Treat concentrations as relative ratios/mole fractions
 * 2. Calculate mixture MW: MW_mix = Σ(y_i × MW_i)
 * 3. Calculate total molar flow: ṅ_total = ṁ / MW_mix
 * 4. Calculate species molar flows: ṅ_i = y_i × ṅ_total
 * 
 * @param inletProperties - Array of inlet properties with concentrations (as mole fractions) and mass flow
 * @param compounds - Map of compound names to compound data (includes molecular weight)
 * @returns Map of species names to total molar flow (mol/s), and per-inlet MWs
 */
export function calculateMolarFlows(
  inletProperties: InletProperties[],
  compounds: Map<string, Compound>
): { molarFlows: Map<string, number>; inletMWs: number[]; totalMolarFlow: number; averageMW: number } {
  debugLog('=== CALCULATE MOLAR FLOWS (Option B: Mole Fractions + Ideal Gas) ===');
  const molarFlows = new Map<string, number>(); // species -> total molar flow (mol/s)
  const inletMWs: number[] = []; // MW per inlet (kg/mol)
  let totalMassFlow = 0; // kg/s
  let totalMolarFlow = 0; // mol/s

  for (let inletIdx = 0; inletIdx < inletProperties.length; inletIdx++) {
    const inlet = inletProperties[inletIdx];
    const massFlow = inlet.flow; // kg/s
    debugLog(`Inlet ${inletIdx}: massFlow=${massFlow} kg/s, concentrations=`, inlet.concentrations);
    
    if (massFlow <= 0 || inlet.concentrations.length === 0) {
      debugLog(`  Skipping inlet ${inletIdx}: massFlow=${massFlow}, concentrations.length=${inlet.concentrations.length}`);
      inletMWs.push(0);
      continue;
    }

    // Step 1: Convert concentrations to mole fractions
    // Supported units:
    // - "fraction": Direct mole fraction (0-1), use as-is
    // - "percent": Mole fraction percentage (0-100), divide by 100
    const moleFractions = new Map<string, number>();
    let totalRatio = 0;
    
    for (const conc of inlet.concentrations) {
      const compound = compounds.get(conc.substance);
      if (!compound) {
        debugLog(`  ${conc.substance}: compound not found in database, skipping`);
        continue;
      }
      
      const unit = conc.unit.toLowerCase();
      let ratio: number;
      
      if (unit === 'fraction') {
        // Direct mole fraction (0-1), use as-is
        ratio = conc.value;
        debugLog(`  ${conc.substance}: ${conc.value} fraction (direct mole fraction)`);
      } else if (unit === 'percent') {
        // Mole fraction percentage (0-100), convert to fraction
        ratio = conc.value / 100;
        debugLog(`  ${conc.substance}: ${conc.value}% -> ${ratio} mole fraction`);
      } else {
        // Unknown unit - log warning and skip
        debugLog(`  ⚠️ WARNING: Unknown unit "${conc.unit}" for ${conc.substance}. Supported units: fraction, percent. Skipping.`);
        continue;
      }
      
      moleFractions.set(conc.substance, ratio);
      totalRatio += ratio;
    }
    
    // Normalize to get true mole fractions
    if (totalRatio <= 0) {
      debugLog(`  Skipping inlet ${inletIdx}: total ratio is ${totalRatio}`);
      inletMWs.push(0);
      continue;
    }
    
    for (const [substance, ratio] of moleFractions.entries()) {
      const y_i = ratio / totalRatio;
      moleFractions.set(substance, y_i);
      debugLog(`  ${substance}: normalized mole fraction = ${y_i}`);
    }

    // Step 2: Calculate mixture molecular weight: MW_mix = Σ(y_i × MW_i)
    let mixtureMW = 0; // kg/mol
    for (const [substance, y_i] of moleFractions.entries()) {
      const compound = compounds.get(substance);
      if (compound) {
        const mwKgPerMol = getMWKgPerMol(compound); // g/mol -> kg/mol
        mixtureMW += y_i * mwKgPerMol;
        debugLog(`  ${substance}: y_i=${y_i}, MW=${mwKgPerMol} kg/mol, contribution=${y_i * mwKgPerMol} kg/mol`);
      }
    }
    debugLog(`  Mixture MW: ${mixtureMW} kg/mol`);

    if (mixtureMW <= 0) {
      debugLog(`  Skipping inlet ${inletIdx}: mixture MW is ${mixtureMW}`);
      inletMWs.push(0);
      continue;
    }

    // Step 3: Calculate total molar flow: ṅ_total = ṁ / MW_mix
    const inletMolarFlow = massFlow / mixtureMW; // mol/s
    debugLog(`  Total inlet molar flow: ${inletMolarFlow} mol/s`);

    // Step 4: Calculate species molar flows: ṅ_i = y_i × ṅ_total
    const inletMolarFlows = new Map<string, number>(); // species -> molar flow for this inlet
    for (const [substance, y_i] of moleFractions.entries()) {
      const componentMolarFlow = y_i * inletMolarFlow; // mol/s
      inletMolarFlows.set(substance, componentMolarFlow);
      debugLog(`  ${substance}: ṅ_i = ${y_i} × ${inletMolarFlow} = ${componentMolarFlow} mol/s`);
    }

    // Store per-inlet MW
    inletMWs.push(mixtureMW);
    debugLog(`  Inlet ${inletIdx} MW: ${mixtureMW} kg/mol`);

    // Sum molar flows per species across all inlets
    for (const [species, flow] of inletMolarFlows.entries()) {
      const existing = molarFlows.get(species) || 0;
      molarFlows.set(species, existing + flow);
    }

    totalMassFlow += massFlow;
    totalMolarFlow += inletMolarFlow;
  }

  debugLog(`Total mass flow: ${totalMassFlow} kg/s`);
  debugLog(`Total molar flow: ${totalMolarFlow} mol/s`);
  
  // Calculate average MW (should match weighted average of inlet MWs)
  const averageMW = totalMolarFlow > 0 ? totalMassFlow / totalMolarFlow : 0; // kg/mol
  debugLog(`Average MW: ${averageMW} kg/mol`);
  debugLog('Molar flows per species:', Object.fromEntries(molarFlows));

  return { molarFlows, inletMWs, totalMolarFlow, averageMW };
}
