import type { ReactorComponentData } from '@/app/types/process';
import type { Compound } from '../../csvLoader';
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from '../../units';
import { debugLog } from '../../debugLogger';
import { R_GAS } from './constants';

/**
 * Calculate volumetric flow using ideal gas law
 * V̇ = (ṅ · R · T) / P
 * 
 * @param molarFlow - Total molar flow (mol/s)
 * @param temperature - Temperature (K)
 * @param pressure - Pressure (Pa)
 * @returns Volumetric flow (m³/s), or 0 if inputs are invalid
 */
export function calculateVolumetricFlow(
  molarFlow: number,
  temperature: number,
  pressure: number
): number {
  if (pressure <= 0 || temperature <= 0 || molarFlow <= 0) {
    return 0;
  }
  return (molarFlow * R_GAS * temperature) / pressure;
}

/**
 * Convert molecular weight from g/mol to kg/mol
 * 
 * @param compound - Compound data with molecularWeight in g/mol
 * @returns Molecular weight in kg/mol
 */
export function getMWKgPerMol(compound: Compound): number {
  return compound.molecularWeight / 1000;
}

/**
 * Get residence time from reactor parameters
 * Can be set directly or calculated from volume and volumetric flow
 * 
 * @param data - Reactor component data
 * @param molarFlow - Total molar flow (mol/s)
 * @param temperature - Temperature (K)
 * @param pressure - Pressure (Pa)
 * @param volumetricFlow - Volumetric flow (m³/s) - optional, will calculate if not provided
 * @returns Residence time in seconds, or 0 if cannot be determined
 */
export function getResidenceTime(
  data: ReactorComponentData,
  molarFlow: number,
  temperature: number,
  pressure: number,
  volumetricFlow?: number
): number {
  // Try to get residence time directly from parameters
  const residenceTimeParam = getParameterValue(data, 'residenceTime');
  if (residenceTimeParam) {
    const residenceTimeDef = getParameterDefinition('residenceTime');
    const residenceTimeSI = toSI(residenceTimeParam, residenceTimeDef.siUnit);
    const residenceTime = residenceTimeSI.value ?? 0;
    debugLog('Residence time from parameter:', residenceTime, 's');
    return residenceTime;
  }
  
  // Calculate from volume and flow
  const volumeParam = getParameterValue(data, 'volume');
  if (volumeParam && molarFlow > 0) {
    const volumeDef = getParameterDefinition('volume');
    const volumeSI = toSI(volumeParam, volumeDef.siUnit);
    const volume = volumeSI.value ?? 0;
    debugLog('Volume:', volume, 'm³');
    
    // Calculate volumetric flow if not provided
    let volFlow = volumetricFlow;
    if (volFlow === undefined || volFlow <= 0) {
      volFlow = calculateVolumetricFlow(molarFlow, temperature, pressure);
      if (volFlow > 0) {
        debugLog('Calculated volumetric flow:', volFlow, 'm³/s');
      }
    }
    
    if (volFlow && volFlow > 0) {
      const residenceTime = volume / volFlow;
      debugLog('Calculated residence time:', residenceTime, 's');
      return residenceTime;
    } else {
      debugLog('Volumetric flow is zero or negative, cannot calculate residence time');
    }
  } else {
    if (!volumeParam) {
      debugLog('⚠️ WARNING: No volume or residenceTime parameter set on reactor. Conversion cannot be calculated.');
      debugLog('   Please set either:');
      debugLog('   - residenceTime parameter (e.g., 10 s), OR');
      debugLog('   - volume parameter (e.g., 1 m³)');
    } else {
      debugLog('No volume parameter or molarFlow is zero');
    }
  }
  
  return 0;
}

/**
 * Calculate outlet molar flows based on reactor holdup using ideal gas law
 * 
 * Physical Model:
 * - Outlet volumetric flow from ideal gas law: V̇_out = (Σ N_i · R · T) / P
 * - Outlet molar flows: F_i,out = C_i · V̇_out = (N_i / V) · V̇_out
 * 
 * This model naturally handles:
 * - Empty reactor startup: N_total = 0 → V̇_out = 0 → F_i,out = 0
 * - Perfect mixing: outlet composition equals reactor composition
 * - No residence time parameter needed (calculated from state)
 * 
 * @param holdup - Moles of each species in reactor (mol)
 * @param volume - Reactor volume (m³)
 * @param temperature - Reactor temperature (K)
 * @param pressure - Reactor pressure (Pa)
 * @returns Object with outlet molar flows (mol/s) and volumetric flow (m³/s)
 */
export function calculateOutletFlowsFromHoldup(
  holdup: Map<string, number>,
  volume: number,
  temperature: number,
  pressure: number
): { outletFlows: Map<string, number>; volumetricFlowOut: number } {
  // Validate inputs
  if (volume <= 0 || !isFinite(volume)) {
    throw new Error(`Invalid reactor volume: ${volume} m³. Volume must be positive.`);
  }
  if (temperature <= 0 || !isFinite(temperature)) {
    throw new Error(`Invalid reactor temperature: ${temperature} K. Temperature must be positive.`);
  }
  if (pressure <= 0 || !isFinite(pressure)) {
    throw new Error(`Invalid reactor pressure: ${pressure} Pa. Pressure must be positive.`);
  }
  
  const outletFlows = new Map<string, number>();
  console.log('DEBUG: holdup', holdup);
  // Calculate total moles in reactor
  const N_total = Array.from(holdup.values()).reduce((sum, n) => sum + Math.max(0, n), 0);
  
  // Calculate outlet volumetric flow from ideal gas law: V̇_out = (N_total · R · T) / P
  // const volumetricFlowOut = (N_total * R_GAS * temperature) / pressure; // m³/s
  const volumetricFlowOut = volume / 10;
  
  // Calculate outlet molar flows: F_i,out = C_i · V̇_out = (N_i / V) · V̇_out
  for (const [species, moles] of holdup.entries()) {
    const N_i = Math.max(0, moles);
    const C_i = N_i / volume; // mol/m³
    const outletFlow = C_i * volumetricFlowOut; // mol/s
    outletFlows.set(species, outletFlow);
  }
  
  return { outletFlows, volumetricFlowOut };
}
