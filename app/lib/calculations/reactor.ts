import type { ReactorComponentData } from '@/app/types/process';
import type { OutletProperties, Concentration } from '@/app/types/process';
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from '../units';
import type { InletProperties } from './types';
import { loadCompounds, loadReactions, findReaction, getCompound, type Compound } from '../csvLoader';
import { debugLog } from '../debugLogger';

/**
 * Extended outlet properties that includes conversion for reactors
 */
export type ReactorOutletProperties = OutletProperties & {
  conversion?: number;
};

/**
 * Calculate average molecular weight from inlet concentrations
 * 
 * For each inlet, calculates molar flow of each component using:
 *   molarFlow_i = concentration_i * volumetricFlow
 *   where volumetricFlow = massFlow / density
 *   and density = Σ(concentration_j * MW_j) / 1000 (converting mol/m³ to kg/m³)
 * 
 * Then calculates average MW as: MW_avg = totalMassFlow / totalMolarFlow
 * 
 * @param inletProperties - Array of inlet properties with concentrations and mass flow
 * @param compounds - Map of compound names to compound data (includes molecular weight)
 * @returns Average molecular weight in kg/mol, or 0 if calculation fails
 */
function calculateAverageMolecularWeight(
  inletProperties: InletProperties[],
  compounds: Map<string, Compound>
): number {
  debugLog('=== CALCULATE AVERAGE MW ===');
  if (inletProperties.length === 0) {
    debugLog('No inlet properties, returning 0');
    return 0;
  }

  let totalMassFlow = 0; // kg/s
  let totalMolarFlow = 0; // mol/s

  for (let inletIdx = 0; inletIdx < inletProperties.length; inletIdx++) {
    const inlet = inletProperties[inletIdx];
    const massFlow = inlet.flow; // kg/s
    debugLog(`Inlet ${inletIdx}: massFlow=${massFlow} kg/s, concentrations=`, inlet.concentrations);
    
    if (massFlow <= 0 || inlet.concentrations.length === 0) {
      debugLog(`  Skipping inlet ${inletIdx}: massFlow=${massFlow}, concentrations.length=${inlet.concentrations.length}`);
      continue;
    }

    // Calculate density from concentrations
    // density = Σ(C_i * MW_i), where C_i is in mol/m³ and MW_i is in kg/mol
    // Result is in kg/m³
    let density = 0; // kg/m³
    for (const conc of inlet.concentrations) {
      const compound = compounds.get(conc.substance);
      if (compound) {
        const siConc = convertConcentrationToSI(conc); // mol/m³
        const mwKgPerMol = compound.molecularWeight / 1000; // Convert g/mol to kg/mol
        const contribution = siConc * mwKgPerMol;
        density += contribution; // (mol/m³) * (kg/mol) = kg/m³
        debugLog(`  ${conc.substance}: conc=${conc.value} ${conc.unit} -> ${siConc} mol/m³, MW=${compound.molecularWeight} g/mol -> ${mwKgPerMol} kg/mol, contribution=${contribution} kg/m³`);
      } else {
        debugLog(`  ${conc.substance}: compound not found in database`);
      }
    }
    debugLog(`  Total density: ${density} kg/m³`);

    // If density is zero or very small, skip this inlet
    if (density <= 0) {
      debugLog(`  Skipping inlet ${inletIdx}: density is ${density}`);
      continue;
    }

    // Calculate volumetric flow: V = m / ρ
    const volumetricFlow = massFlow / density; // m³/s
    debugLog(`  Volumetric flow: ${volumetricFlow} m³/s`);

    // Calculate molar flow of each component and sum
    let inletMolarFlow = 0; // mol/s
    for (const conc of inlet.concentrations) {
      const siConc = convertConcentrationToSI(conc); // mol/m³
      const componentMolarFlow = siConc * volumetricFlow; // mol/s
      inletMolarFlow += componentMolarFlow;
      debugLog(`  ${conc.substance}: componentMolarFlow=${componentMolarFlow} mol/s`);
    }
    debugLog(`  Total inlet molar flow: ${inletMolarFlow} mol/s`);

    totalMassFlow += massFlow;
    totalMolarFlow += inletMolarFlow;
  }

  debugLog(`Total mass flow: ${totalMassFlow} kg/s`);
  debugLog(`Total molar flow: ${totalMolarFlow} mol/s`);

  // Average MW = totalMassFlow / totalMolarFlow
  if (totalMolarFlow > 0) {
    const avgMW = totalMassFlow / totalMolarFlow; // Returns kg/mol
    debugLog(`Average MW: ${avgMW} kg/mol`);
    return avgMW;
  }

  debugLog('Total molar flow is zero, returning 0');
  return 0;
}

/**
 * Convert concentration to mol/m³ (SI units for calculations)
 */
function convertConcentrationToSI(conc: Concentration): number {
  const value = conc.value;
  const unit = conc.unit.toLowerCase();

  // Convert to mol/m³
  if (unit === 'mol/m^3' || unit === 'mol/m³') {
    return value;
  } else if (unit === 'mol/l' || unit === 'mol/l') {
    return value * 1000; // 1 mol/L = 1000 mol/m³
  } else if (unit === 'mol%' || unit === 'mol percent') {
    // For mol%, we need total concentration - assume ideal gas or use flow
    // For now, treat as fraction (will need flow for proper conversion)
    return value; // This is approximate - proper conversion needs total moles
  }
  
  return value; // Default: assume already in mol/m³
}

/**
 * Calculate outlet properties for a reactor component
 * Reactor components calculate reaction rates using kCaCbTP equation
 */
export async function calculateReactor(
  data: ReactorComponentData,
  inletProperties: InletProperties[]
): Promise<ReactorOutletProperties> {
  debugLog('=== REACTOR CALCULATION START ===');
  debugLog('Inlet properties:', JSON.stringify(inletProperties, null, 2));
  
  // Sum flow from all inlets
  let flow = 0;
  for (const inlet of inletProperties) {
    flow += inlet.flow;
  }
  debugLog('Total mass flow (sum):', flow, 'kg/s');

  // Get pressure from inlet (as specified: pressure in reactor = inlet pressure)
  let pressure = 0;
  let totalFlow = 0;
  let weightedPressure = 0;

  for (const inlet of inletProperties) {
    weightedPressure += inlet.pressure * inlet.flow;
    totalFlow += inlet.flow;
  }

  if (totalFlow > 0) {
    pressure = weightedPressure / totalFlow;
  }
  debugLog('Total mass flow (weighted):', totalFlow, 'kg/s');
  debugLog('Average pressure:', pressure, 'Pa');

  // Get temperature from reactor parameters (user-set)
  let temperature = 0;
  const tempParam = getParameterValue(data, 'temperature');
  if (tempParam) {
    const tempDef = getParameterDefinition('temperature');
    const tempSI = toSI(tempParam, tempDef.siUnit);
    temperature = tempSI.value ?? 0;
  } else if (inletProperties.length > 0) {
    // Fallback to inlet temperature if not set
    let weightedTemp = 0;
    for (const inlet of inletProperties) {
      weightedTemp += inlet.temperature * inlet.flow;
    }
    if (totalFlow > 0) {
      temperature = weightedTemp / totalFlow;
    }
  }
  debugLog('Temperature:', temperature, 'K');

  // Load CSV data early - needed for MW calculation
  const compounds = await loadCompounds();
  const reactions = await loadReactions();
  debugLog('Loaded compounds:', Array.from(compounds.keys()));
  debugLog('Loaded reactions:', reactions.length);

  // Calculate average molecular weight from inlet concentrations
  const averageMW = calculateAverageMolecularWeight(inletProperties, compounds);
  debugLog('Average molecular weight:', averageMW, 'kg/mol');
  
  // Convert mass flow (kg/s) to molar flow (mol/s)
  let molarFlow = 0; // mol/s
  if (averageMW > 0 && totalFlow > 0) {
    molarFlow = totalFlow / averageMW; // kg/s / (kg/mol) = mol/s
  }
  debugLog('Molar flow:', molarFlow, 'mol/s');

  // Combine concentrations from all inlets, weighted by molar flow
  // First, we need to calculate molar flow for each inlet individually
  const inletConcentrationMap = new Map<string, { total: number; molarFlow: number; unit: string }>();
  
  for (const inlet of inletProperties) {
    // Calculate molar flow for this inlet
    let inletMolarFlow = 0;
    if (averageMW > 0 && inlet.flow > 0) {
      // For each inlet, calculate its molar flow using the same approach
      // We can approximate using averageMW, or calculate per-inlet
      // Using averageMW is simpler and should be close enough
      inletMolarFlow = inlet.flow / averageMW; // kg/s / (kg/mol) = mol/s
    }
    
    for (const conc of inlet.concentrations) {
      const existing = inletConcentrationMap.get(conc.substance);
      if (existing) {
        existing.total += conc.value * inletMolarFlow;
        existing.molarFlow += inletMolarFlow;
      } else {
        inletConcentrationMap.set(conc.substance, {
          total: conc.value * inletMolarFlow,
          molarFlow: inletMolarFlow,
          unit: conc.unit,
        });
      }
    }
  }

  // Calculate average inlet concentrations using molar flow
  const inletConcentrations: Concentration[] = [];
  for (const [substance, data] of inletConcentrationMap.entries()) {
    inletConcentrations.push({
      substance,
      value: molarFlow > 0 ? data.total / molarFlow : 0,
      unit: data.unit,
    });
  }
  debugLog('Average inlet concentrations:', inletConcentrations);

  // Find matching reaction based on reagents present
  const reagentNames = inletConcentrations.map(c => c.substance);
  debugLog('Reagent names:', reagentNames);
  const reaction = await findReaction(reagentNames);
  debugLog('Found reaction:', reaction ? {
    reactionId: reaction.reactionId,
    equation: reaction.equation,
    k: reaction.k,
    reagents: reaction.reagents,
    products: reaction.products,
    stoichiometry: reaction.stoichiometry
  } : 'null');

  let outletConcentrations: Concentration[] = [...inletConcentrations];
  let conversion = 0;

  debugLog('Reaction condition check:', {
    hasReaction: !!reaction,
    temperature: temperature,
    pressure: pressure,
    totalFlow: totalFlow,
    molarFlow: molarFlow,
    allConditionsMet: !!(reaction && temperature > 0 && pressure > 0 && totalFlow > 0 && molarFlow > 0)
  });

  // Reaction calculation requires valid molar flow for residence time and conversion calculations
  if (reaction && temperature > 0 && pressure > 0 && totalFlow > 0 && molarFlow > 0) {
    // Calculate reaction rate using kCaCbTP equation
    // Rate = k * C_a^a * C_b^b * T * P
    // Where a, b are stoichiometric coefficients, T is temperature (K), P is pressure (Pa)

    // Get concentrations in SI units (mol/m³)
    const concentrationMap = new Map<string, number>();
    for (const conc of inletConcentrations) {
      const siValue = convertConcentrationToSI(conc);
      concentrationMap.set(conc.substance, siValue);
    }
    debugLog('Concentrations in SI (mol/m³):', Object.fromEntries(concentrationMap));

    // Calculate rate = k * product(C_i^coeff_i) * T * P
    let rateProduct = reaction.k;
    debugLog('Initial rate product (k):', rateProduct);
    
    // Multiply by concentration terms raised to stoichiometric coefficients
    for (let i = 0; i < reaction.reagents.length; i++) {
      const reagent = reaction.reagents[i];
      const coeff = reaction.stoichiometry[i];
      const conc = concentrationMap.get(reagent) || 0;
      const term = Math.pow(conc, coeff);
      rateProduct *= term;
      debugLog(`  Reagent ${reagent}: C=${conc} mol/m³, coeff=${coeff}, term=${term}, rateProduct=${rateProduct}`);
    }
    
    // Multiply by temperature and pressure
    rateProduct *= temperature * pressure;
    debugLog(`Final rate product after T*P: ${rateProduct} (T=${temperature} K, P=${pressure} Pa)`);

    // Calculate conversion based on residence time or volume
    // For now, use a simple approach: conversion = rate * residenceTime / initialConcentration
    // Get residence time parameter if available
    const residenceTimeParam = getParameterValue(data, 'residenceTime');
    let residenceTime = 0;
    if (residenceTimeParam) {
      const residenceTimeDef = getParameterDefinition('residenceTime');
      const residenceTimeSI = toSI(residenceTimeParam, residenceTimeDef.siUnit);
      residenceTime = residenceTimeSI.value ?? 0;
      debugLog('Residence time from parameter:', residenceTime, 's');
    } else {
      // Calculate from volume and flow if volume is set
      const volumeParam = getParameterValue(data, 'volume');
      debugLog('Volume parameter:', volumeParam);
      if (volumeParam && molarFlow > 0) {
        const volumeDef = getParameterDefinition('volume');
        const volumeSI = toSI(volumeParam, volumeDef.siUnit);
        const volume = volumeSI.value ?? 0;
        debugLog('Volume:', volume, 'm³');
        // residenceTime = volume / volumetricFlow
        // Calculate volumetric flow from molar flow using ideal gas law
        // V = nRT/P, where n is molar flow (mol/s)
        const R = 8.314; // J/(mol·K) = Pa·m³/(mol·K)
        const volumetricFlow = (molarFlow * R * temperature) / pressure; // m³/s
        debugLog('Volumetric flow:', volumetricFlow, 'm³/s (molarFlow=', molarFlow, ', R=', R, ', T=', temperature, ', P=', pressure, ')');
        if (volumetricFlow > 0) {
          residenceTime = volume / volumetricFlow;
          debugLog('Calculated residence time:', residenceTime, 's');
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
    }

    // Calculate conversion (simplified: conversion = rate * residenceTime / limitingReagentConcentration)
    debugLog('Residence time check:', residenceTime, '(must be > 0)');
    if (residenceTime > 0 && reaction.reagents.length > 0) {
      // Find limiting reagent (lowest concentration / stoichiometric coefficient ratio)
      let limitingRatio = Infinity;
      let limitingReagent = reaction.reagents[0];
      
      for (let i = 0; i < reaction.reagents.length; i++) {
        const reagent = reaction.reagents[i];
        const coeff = reaction.stoichiometry[i];
        const conc = concentrationMap.get(reagent) || 0;
        if (coeff > 0 && conc > 0) {
          const ratio = conc / coeff;
          debugLog(`  Reagent ${reagent}: conc=${conc}, coeff=${coeff}, ratio=${ratio}`);
          if (ratio < limitingRatio) {
            limitingRatio = ratio;
            limitingReagent = reagent;
          }
        }
      }

      const limitingConcentration = concentrationMap.get(limitingReagent) || 0;
      debugLog('Limiting reagent:', limitingReagent, ', concentration:', limitingConcentration, 'mol/m³');
      if (limitingConcentration > 0) {
        // Conversion = (rate * residenceTime) / limitingConcentration
        // Clamp between 0 and 1
        const rawConversion = (rateProduct * residenceTime) / limitingConcentration;
        debugLog('Raw conversion calculation:', `(${rateProduct} * ${residenceTime}) / ${limitingConcentration} = ${rawConversion}`);
        conversion = Math.min(1, Math.max(0, rawConversion));
        debugLog('Final conversion (clamped):', conversion);
      } else {
        debugLog('Limiting concentration is zero, cannot calculate conversion');
      }
    } else {
      debugLog('Cannot calculate conversion: residenceTime=', residenceTime, ', reagents.length=', reaction.reagents.length);
    }

    // Calculate outlet concentrations based on conversion and stoichiometry
    outletConcentrations = [];
    
    // Start with inlet concentrations
    const outletConcentrationMap = new Map<string, number>();
    for (const conc of inletConcentrations) {
      const siValue = convertConcentrationToSI(conc);
      outletConcentrationMap.set(conc.substance, siValue);
    }

    // Apply reaction: reduce reagents, increase products
    if (conversion > 0) {
      // Find limiting reagent index
      let limitingIndex = 0;
      let limitingRatio = Infinity;
      for (let i = 0; i < reaction.reagents.length; i++) {
        const reagent = reaction.reagents[i];
        const coeff = reaction.stoichiometry[i];
        const conc = outletConcentrationMap.get(reagent) || 0;
        if (coeff > 0 && conc > 0) {
          const ratio = conc / coeff;
          if (ratio < limitingRatio) {
            limitingRatio = ratio;
            limitingIndex = i;
          }
        }
      }

      const limitingReagent = reaction.reagents[limitingIndex];
      const limitingCoeff = reaction.stoichiometry[limitingIndex];
      const limitingConcentration = outletConcentrationMap.get(limitingReagent) || 0;
      
      // Amount reacted = conversion * limitingConcentration
      const amountReacted = conversion * limitingConcentration;

      // Update reagent concentrations
      for (let i = 0; i < reaction.reagents.length; i++) {
        const reagent = reaction.reagents[i];
        const coeff = reaction.stoichiometry[i];
        const currentConc = outletConcentrationMap.get(reagent) || 0;
        const consumed = amountReacted * (coeff / limitingCoeff);
        outletConcentrationMap.set(reagent, Math.max(0, currentConc - consumed));
      }

      // Update product concentrations
      const productStartIndex = reaction.reagents.length;
      for (let i = 0; i < reaction.products.length; i++) {
        const product = reaction.products[i];
        const coeff = reaction.stoichiometry[productStartIndex + i];
        const currentConc = outletConcentrationMap.get(product) || 0;
        const produced = amountReacted * (coeff / limitingCoeff);
        outletConcentrationMap.set(product, currentConc + produced);
      }
    }

    // Convert back to original units
    outletConcentrations = Array.from(outletConcentrationMap.entries()).map(([substance, siValue]) => {
      const originalConc = inletConcentrations.find(c => c.substance === substance);
      const unit = originalConc?.unit || 'mol/m^3';
      
      // Convert from mol/m³ back to original unit
      let value = siValue;
      if (unit === 'mol/L' || unit === 'mol/l') {
        value = siValue / 1000;
      } else if (unit === 'mol%' || unit === 'mol percent') {
        // For mol%, need total - approximate for now
        const total = Array.from(outletConcentrationMap.values()).reduce((sum, v) => sum + v, 0);
        value = total > 0 ? (siValue / total) * 100 : 0;
      }

      return {
        substance,
        value,
        unit,
      };
    });
  }

  debugLog('=== REACTOR CALCULATION END ===');
  debugLog('Final results:', {
    temperature,
    pressure,
    flow,
    conversion,
    outletConcentrations
  });

  return {
    temperature,
    pressure,
    flow,
    concentrations: outletConcentrations,
    conversion, // Include conversion in return for storage
  };
}
