/**
 * Steady-state reactor calculations
 * 
 * This module handles steady-state CSTR calculations including:
 * - Material and energy balances
 * - Reaction rate calculations
 * - Conversion calculations
 */

import type { ReactorComponentData } from '@/app/types/process';
import type { OutletProperties, Concentration, MassBalance, EnergyBalance } from '@/app/types/process';
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from '../../units';
import type { InletProperties } from '../types';
import { loadCompounds, loadReactions, findReaction } from '../../csvLoader';
import { debugLog } from '../../debugLogger';
import { findLimitingReagent, solveCSTRCoupled } from './cstrSolver';
import { getResidenceTime, calculateVolumetricFlow } from './reactorHelpers';
import { calculateMassBalance, calculateEnergyBalance } from './balanceCalculations';
import { calculateMolarFlows } from './reactorUtils';
import type { ReactorOutletProperties } from './reactor';

/**
 * Calculate outlet properties for a reactor component (steady-state)
 * Reactor components calculate reaction rates using Arrhenius kinetics and power law rate expressions
 * Rate law: r = k(T) * Π(C_i^order_i) where k(T) = k0 * exp(-Ea/(R*T))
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

  // Calculate molar flows per species directly (working in molar flow space)
  const { molarFlows: speciesMolarFlows, inletMWs, totalMolarFlow, averageMW } = calculateMolarFlows(inletProperties, compounds);
  const molarFlow = totalMolarFlow; // mol/s
  debugLog('Total molar flow:', molarFlow, 'mol/s');
  debugLog('Per-inlet MWs:', inletMWs, 'kg/mol');
  debugLog('Average MW (fallback):', averageMW, 'kg/mol');

  // Calculate reactor inlet concentrations from total molar flows and volumetric flow
  // SINGLE SOURCE OF TRUTH: Using ideal gas law: V̇ = (ṅ · R · T) / P
  // This is the only place volumetric flow is calculated (per convo.md guidance)
  const volumetricFlow = calculateVolumetricFlow(molarFlow, temperature, pressure);
  if (volumetricFlow <= 0) {
    debugLog('⚠️ WARNING: Cannot calculate volumetric flow (ideal gas law failed). Check T, P, and molar flow.');
    debugLog(`   T=${temperature} K, P=${pressure} Pa, ṅ=${molarFlow} mol/s`);
  } else {
    debugLog('Volumetric flow (ideal gas):', volumetricFlow, 'm³/s');
  }

  // Convert molar flows to concentrations: C_i = n_i / V (mol/m³)
  const inletConcentrations: Concentration[] = [];
  const concentrationMap = new Map<string, number>(); // For later use in rate calculation
  
  // Determine unit from first inlet (assume all inlets use same units)
  const unitMap = new Map<string, string>();
  for (const inlet of inletProperties) {
    for (const conc of inlet.concentrations) {
      if (!unitMap.has(conc.substance)) {
        unitMap.set(conc.substance, conc.unit);
      }
    }
  }

  for (const [substance, molarFlowValue] of speciesMolarFlows.entries()) {
    const concentration = volumetricFlow > 0 ? molarFlowValue / volumetricFlow : 0; // mol/m³
    concentrationMap.set(substance, concentration);
    
    const unit = unitMap.get(substance) || 'fraction';
    inletConcentrations.push({
      substance,
      value: concentration, // Already in mol/m³, will convert to original unit below
      unit,
    });
  }

  // Convert concentrations back to original units for display
  // Note: Concentrations are derived from molar flows, so we convert to mole fractions
  for (const conc of inletConcentrations) {
    const siValue = concentrationMap.get(conc.substance) || 0;
    const total = Array.from(concentrationMap.values()).reduce((sum, v) => sum + v, 0);
    const moleFraction = total > 0 ? siValue / total : 0;
    
    if (conc.unit === 'fraction') {
      conc.value = moleFraction; // Direct mole fraction (0-1)
    } else if (conc.unit === 'percent') {
      conc.value = moleFraction * 100; // Convert to percentage (0-100)
    } else {
      // Unknown unit - default to fraction for display
      debugLog(`  ⚠️ WARNING: Unknown unit "${conc.unit}" for ${conc.substance}. Defaulting to fraction.`);
      conc.value = moleFraction;
      conc.unit = 'fraction'; // Update to supported unit
    }
  }

  debugLog('Inlet concentrations (from molar flows):', inletConcentrations);

  // Find matching reaction based on reagents present
  const reagentNames = inletConcentrations.map(c => c.substance);
  debugLog('Reagent names:', reagentNames);
  const reaction = await findReaction(reagentNames);
  debugLog('Found reaction:', reaction ? {
    reactionId: reaction.reactionId,
    equation: reaction.equation,
    k0: reaction.k0,
    reagents: reaction.reagents,
    products: reaction.products,
    stoichiometry: reaction.stoichiometry
  } : 'null');

  let outletConcentrations: Concentration[] = [...inletConcentrations];
  let conversion = 0;
  let outletMolarFlows = new Map<string, number>(); // Initialize outside for balance calculations
  let residenceTime = 0; // Initialize outside for balance calculations

  // Initialize outlet molar flows with inlet values
  for (const [substance, molarFlowValue] of speciesMolarFlows.entries()) {
    outletMolarFlows.set(substance, molarFlowValue);
  }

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
    // Calculate reaction rate using Arrhenius kinetics and power law
    // Rate law: r = k(T) * Π(C_i^order_i)
    // Where k(T) = k0 * exp(-Ea / (R*T)) (Arrhenius)
    // and order_i are reaction orders (NOT stoichiometric coefficients)
    // Units: r is in mol/(m³·s)

    // Use concentrationMap already calculated from molar flows (in mol/m³)
    debugLog('Concentrations in SI (mol/m³):', Object.fromEntries(concentrationMap));

    // Get residence time
    residenceTime = getResidenceTime(data, molarFlow, temperature, pressure, volumetricFlow);
    debugLog('Residence time:', residenceTime, 's');

    // Calculate conversion and outlet temperature using coupled CSTR solver
    if (residenceTime > 0 && reaction.reagents.length > 0) {
      // Find limiting reagent
      const limiting = findLimitingReagent(reaction, speciesMolarFlows);
      debugLog('Limiting reagent:', limiting.reagent, ', molar flow:', limiting.molarFlow, 'mol/s');
      
      if (limiting.molarFlow > 0) {
        // Solve CSTR material and energy balances simultaneously (molar-flow formulation)
        const result = solveCSTRCoupled(
          reaction,
          speciesMolarFlows,
          residenceTime,
          limiting.reagent,
          limiting.coefficient,
          temperature,
          pressure,
          compounds
        );
        conversion = result.conversion;
        temperature = result.outletTemperature; // Update temperature with calculated outlet temperature
        debugLog('Final conversion:', conversion);
        debugLog('Outlet temperature:', temperature, 'K');
      } else {
        debugLog('Limiting molar flow is zero, cannot calculate conversion');
      }
    } else {
      debugLog('Cannot calculate conversion: residenceTime=', residenceTime, ', reagents.length=', reaction.reagents.length);
    }

    // Calculate outlet molar flows and concentrations based on conversion and stoichiometry
    // Work in molar flow space for physical consistency
    outletConcentrations = [];
    
    // Reset outlet molar flows to inlet values (already initialized above)
    outletMolarFlows.clear();
    for (const [substance, molarFlowValue] of speciesMolarFlows.entries()) {
      outletMolarFlows.set(substance, molarFlowValue);
    }

    // Apply reaction: reduce reagents, increase products (in molar flow space)
    if (conversion > 0) {
      // Find limiting reagent (using inlet molar flows)
      const limiting = findLimitingReagent(reaction, speciesMolarFlows);
      const limitingMolarFlow = outletMolarFlows.get(limiting.reagent) || 0;
      
      // Amount reacted (molar flow consumed) = conversion * limitingMolarFlow (mol/s)
      const molarFlowReacted = conversion * limitingMolarFlow; // mol/s

      // Update reagent molar flows
      for (let i = 0; i < reaction.reagents.length; i++) {
        const reagent = reaction.reagents[i];
        const coeff = reaction.stoichiometry[i];
        const currentMolarFlow = outletMolarFlows.get(reagent) || 0;
        const consumed = molarFlowReacted * (coeff / limiting.coefficient); // mol/s
        outletMolarFlows.set(reagent, Math.max(0, currentMolarFlow - consumed));
      }

      // Update product molar flows
      const productStartIndex = reaction.reagents.length;
      for (let i = 0; i < reaction.products.length; i++) {
        const product = reaction.products[i];
        const coeff = reaction.stoichiometry[productStartIndex + i];
        const currentMolarFlow = outletMolarFlows.get(product) || 0;
        const produced = molarFlowReacted * (coeff / limiting.coefficient); // mol/s
        outletMolarFlows.set(product, currentMolarFlow + produced);
      }
    }

    // Convert outlet molar flows to concentrations: C_i = n_i / V (mol/m³)
    // Units analysis:
    //   n_i: mol/s (molar flow of species i)
    //   V: m³/s (volumetric flow)
    //   C_i = n_i / V: (mol/s) / (m³/s) = mol/m³ ✓
    // Note: volumetricFlow may change slightly due to reaction, but we'll use inlet volumetricFlow as approximation
    // For more accuracy, we could recalculate volumetricFlow from outlet molar flows and temperature
    const outletConcentrationMap = new Map<string, number>();
    for (const [substance, molarFlowValue] of outletMolarFlows.entries()) {
      const concentration = volumetricFlow > 0 ? molarFlowValue / volumetricFlow : 0; // mol/m³
      outletConcentrationMap.set(substance, concentration);
    }

    // Convert to Concentration[] format with original units
    // Note: Concentrations are derived from molar flows, so we convert to mole fractions
    const totalOutletConc = Array.from(outletConcentrationMap.values()).reduce((sum, v) => sum + v, 0);
    outletConcentrations = Array.from(outletConcentrationMap.entries()).map(([substance, siValue]) => {
      const originalConc = inletConcentrations.find(c => c.substance === substance);
      const unit = originalConc?.unit || 'fraction';
      
      // Convert from mol/m³ back to original unit (as mole fraction)
      const moleFraction = totalOutletConc > 0 ? siValue / totalOutletConc : 0;
      let value: number;
      
      if (unit === 'fraction') {
        value = moleFraction; // Direct mole fraction (0-1)
      } else if (unit === 'percent') {
        value = moleFraction * 100; // Convert to percentage (0-100)
      } else {
        // Unknown unit - default to fraction for display
        debugLog(`  ⚠️ WARNING: Unknown unit "${unit}" for ${substance}. Defaulting to fraction.`);
        value = moleFraction;
      }

      return {
        substance,
        value,
        unit,
      };
    });
  }

  // Calculate mass and energy balances
  let massBalance: MassBalance | undefined;
  let energyBalance: EnergyBalance | undefined;

  if (speciesMolarFlows.size > 0 && outletMolarFlows.size > 0) {
    // Calculate mass balance
    massBalance = calculateMassBalance(speciesMolarFlows, outletMolarFlows, compounds);
    // These values already exist on the reactor node/outlets; we store a snapshot for convenience in the UI.
    massBalance.pressure = pressure;

    // Calculate energy balance (only if reaction data is available)
    if (reaction) {
      // Need inlet temperature for energy balance
      const temperatureIn = inletProperties.length > 0 && totalFlow > 0
        ? inletProperties.reduce((sum, inlet) => sum + inlet.temperature * inlet.flow, 0) / totalFlow
        : temperature;

      energyBalance = calculateEnergyBalance(
        speciesMolarFlows,
        outletMolarFlows,
        temperatureIn,
        temperature,
        pressure,
        reaction,
        compounds,
        residenceTime
      );

      if (energyBalance) {
        // These values already exist on the inlet/outlet nodes; we store a snapshot for the energy-balance view.
        energyBalance.temperatureIn = temperatureIn;
        energyBalance.temperatureOut = temperature;
      }
    }
  }

  debugLog('=== REACTOR CALCULATION END ===');
  debugLog('Final results:', {
    temperature,
    pressure,
    flow,
    conversion,
    outletConcentrations,
    massBalance,
    energyBalance
  });

  return {
    temperature,
    pressure,
    flow,
    concentrations: outletConcentrations,
    conversion, // Include conversion in return for storage
    massBalance, // Include mass balance data
    energyBalance, // Include energy balance data
  };
}
