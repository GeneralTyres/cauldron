import type { ProcessNode, OutletProperties } from '@/app/types/process';
import { isReactorComponent } from '@/app/types/process';
import type { InletProperties } from './calculations/types';
import type { SimulationState, NodeState } from './simulationState';
import { collectInletProperties } from './simulationHelpers';
import { calculateReactorDerivativesWrapper } from './calculations/Reactor/dynamic/reactorDynamic';
import { calculateMolarFlows } from './calculations/Reactor/reactorUtils';
import { calculateOutletFlowsFromHoldup } from './calculations/Reactor/dynamic/reactorDynamic';
import { loadCompounds, loadReactions, findReaction } from './csvLoader';
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from './units';
import { CONCENTRATION_FLOOR } from './calculations/Reactor/constants';
import { calculateReactorDerivatives } from './calculations/Reactor/dynamic/reactorDerivatives';
import { getReactionKinetics, calculateArrheniusRateConstant, calculateReactionRate } from './calculations/Reactor/reactionRate';

export interface ReactorUpdateConfig {
  currentTime: number;
  dtSim: number;
  dtSimMin: number;
  dtSimMax: number;
  adaptiveTolerance: number;
  inletToOutletMap: Map<string, string>;
  outletToNodeMap: Map<string, ProcessNode>;
  onPause?: () => void;
}

/**
 * Update a single reactor for one time step
 */
export async function updateReactor(
  node: ProcessNode,
  state: SimulationState,
  config: ReactorUpdateConfig
): Promise<{ nodeState: NodeState; newDtSim: number }> {
  if (!isReactorComponent(node.data)) {
    throw new Error(`Node ${node.id} is not a reactor`);
  }

  const reactorData = node.data;
  const currentState = state.nodeStates.get(node.id);
  
  if (!currentState || !currentState.holdup) {
    throw new Error(`Reactor ${node.id} has no holdup state`);
  }

  // Collect inlet properties from upstream nodes
  const inletProperties = collectInletProperties(
    node,
    state,
    config.inletToOutletMap,
    config.outletToNodeMap
  );

  // Get current holdup and temperature
  const holdupMap = currentState.holdup;
  const temperature = currentState.temperature;

  // Update reactor data with current holdup for derivative calculation
  const updatedReactorData: typeof reactorData = {
    ...reactorData,
    holdup: {
      species: Object.fromEntries(holdupMap),
      temperature,
      time: config.currentTime,
    },
  };

  // Pre-load all data needed for calculations
  const compounds = await loadCompounds();
  const { molarFlows: inletMolarFlows } = calculateMolarFlows(inletProperties, compounds);
  
  // Collect species from multiple sources:
  // 1. Inlet flows (primary source)
  // 2. Existing holdup (fallback if no inlet flows)
  // 3. Reaction definition (if no inlet flows and no holdup)
  const speciesSet = new Set<string>();
  
  // Add species from inlet flows
  for (const species of inletMolarFlows.keys()) {
    speciesSet.add(species);
  }
  
  // Add species from existing holdup
  for (const species of holdupMap.keys()) {
    speciesSet.add(species);
  }
  
  // If still no species, try to get from reaction definition
  let reactionFromSpecies = null;
  if (speciesSet.size === 0) {
    const reactions = await loadReactions();
    const reagentNames = Array.from(inletMolarFlows.keys());
    reactionFromSpecies = await findReaction(reagentNames) || null;
    
    // If no reaction found and we have no reagent names, use reactions as fallback
    if (!reactionFromSpecies && reagentNames.length === 0) {
      if (reactions.length === 1) {
        // Single reaction: use it directly
        reactionFromSpecies = reactions[0];
      } else if (reactions.length > 0) {
        // Multiple reactions: collect all species from all reactions
        for (const rxn of reactions) {
          for (const reagent of rxn.reagents) {
            speciesSet.add(reagent);
          }
          for (const product of rxn.products) {
            speciesSet.add(product);
          }
        }
      }
    }
    
    if (reactionFromSpecies) {
      // Add all reagents and products from reaction
      for (const reagent of reactionFromSpecies.reagents) {
        speciesSet.add(reagent);
      }
      for (const product of reactionFromSpecies.products) {
        speciesSet.add(product);
      }
    }
  }
  
  const speciesList = Array.from(speciesSet);
  
  // Validate we have at least one species
  if (speciesList.length === 0) {
    throw new Error(`Reactor ${node.id} has no species. Ensure reactor has connected inlets with concentrations, is initialized with holdup, or has a reaction defined.`);
  }
  
  // Ensure holdup map has entries for all species (initialize to 0 if missing)
  for (const species of speciesList) {
    if (!holdupMap.has(species)) {
      holdupMap.set(species, 0);
    }
  }
  
  // Ensure inletMolarFlows has entries for all species (initialize to 0 if missing)
  // This is needed for derivative calculation
  for (const species of speciesList) {
    if (!inletMolarFlows.has(species)) {
      inletMolarFlows.set(species, 0);
    }
  }

  // CRITICAL: Build ordered species list from inletMolarFlows to match calculateReactorDerivatives expectations
  // calculateReactorDerivatives iterates through inletMolarFlows.entries() in insertion order,
  // so the state vector must match this order exactly
  const orderedSpeciesList = Array.from(inletMolarFlows.keys());

  // Get reactor volume (required)
  const volumeParam = getParameterValue(reactorData, 'volume');
  if (!volumeParam) {
    throw new Error(`Volume parameter required for reactor ${node.id}`);
  }
  const volumeDef = getParameterDefinition('volume');
  const volumeSI = toSI(volumeParam, volumeDef.siUnit);
  const volume = volumeSI.value ?? 0;

  if (volume <= 0) {
    throw new Error(`Invalid volume parameter for reactor ${node.id}: ${volume} m³`);
  }

  // Get inlet temperature and pressure
  let inletTemperature = temperature;
  let pressure = 101325;
  if (inletProperties.length > 0) {
    let totalFlow = 0;
    let weightedTemp = 0;
    let weightedPressure = 0;
    for (const inlet of inletProperties) {
      weightedTemp += inlet.temperature * inlet.flow;
      weightedPressure += inlet.pressure * inlet.flow;
      totalFlow += inlet.flow;
    }
    if (totalFlow > 0) {
      inletTemperature = weightedTemp / totalFlow;
      pressure = weightedPressure / totalFlow;
    }
  }

  // Load reaction data (reuse if we already found one during species detection)
  let reaction = reactionFromSpecies;
  if (!reaction) {
    const reactions = await loadReactions();
    reaction = await findReaction(Array.from(inletMolarFlows.keys())) || null;
  }

  // Build state vector: [N₁, N₂, ..., Nₙ, T]
  // IMPORTANT: Must match inletMolarFlows.entries() order for calculateReactorDerivatives
  const stateVector: number[] = [];
  for (const species of orderedSpeciesList) {
    stateVector.push(holdupMap.get(species) || 0);
  }
  stateVector.push(temperature);

  // Calculate derivatives for NodeState (for steady-state detection)
  const derivatives = await calculateReactorDerivativesWrapper(
    updatedReactorData,
    inletProperties,
    config.currentTime
  );
  
  // Validate mass conservation
  // IMPORTANT: Use the same species list that was used to build derivatives
  // Derivatives are built from orderedSpeciesList (matching inletMolarFlows.entries() order)
  // So we need to ensure inletMolarFlows and outletMolarFlows match this species list
  const { validateMassConservation } = await import('./calculations/Reactor/dynamic/reactorDerivatives');
  const { MASS_CONSERVATION_TOLERANCE, MASS_CONSERVATION_CRITICAL } = await import('./calculations/Reactor/constants');
  
  // Build inlet flows map for validation - use orderedSpeciesList to match derivative calculation
  const inletMolarFlowsForValidation = new Map<string, number>();
  for (const species of orderedSpeciesList) {
    inletMolarFlowsForValidation.set(species, inletMolarFlows.get(species) || 0);
  }
  
  // Calculate outlet flows for validation (using current holdup, not new)
  const { outletFlows: outletMolarFlowsForValidation } = calculateOutletFlowsFromHoldup(holdupMap, volume, temperature, pressure);
  
  // Ensure outlet flows map includes all species in orderedSpeciesList
  const outletMolarFlowsForValidationComplete = new Map<string, number>();
  for (const species of orderedSpeciesList) {
    outletMolarFlowsForValidationComplete.set(species, outletMolarFlowsForValidation.get(species) || 0);
  }
  
  // Get reaction for validation (use same reaction that was used for derivatives)
  const reactionForValidation = reaction;
  
  // Calculate reaction rate for validation (simplified - use current state)
  let reactionRateForValidation = 0;
  if (reactionForValidation) {
    try {
      const compounds = await loadCompounds();
      const { k0, Ea } = getReactionKinetics(reactionForValidation);
      const kT = calculateArrheniusRateConstant(k0, Ea, temperature);
      
      // Calculate concentrations for validation
      const concentrationsForValidation = new Map<string, number>();
      for (const species of orderedSpeciesList) {
        const moles = holdupMap.get(species) || 0;
        const concentration = volume > 0 ? moles / volume : CONCENTRATION_FLOOR;
        concentrationsForValidation.set(species, Math.max(CONCENTRATION_FLOOR, concentration));
      }
      
      reactionRateForValidation = calculateReactionRate(kT, reactionForValidation, concentrationsForValidation, temperature);
    } catch (error) {
      // Ignore errors in validation
    }
  }
  
  const massConservationResult = validateMassConservation(
    derivatives,
    inletMolarFlowsForValidation,
    outletMolarFlowsForValidationComplete,
    reactionForValidation,
    reactionRateForValidation,
    volume,
    MASS_CONSERVATION_TOLERANCE
  );
  
  // Log warning if residual exceeds tolerance
  if (!massConservationResult.isValid) {
    console.warn(`Mass conservation error for reactor ${node.id}: residual=${massConservationResult.residual.toExponential(2)} mol/s, tolerance=${massConservationResult.tolerance.toExponential(2)} mol/s`);
    
    // Pause simulation if error exceeds critical threshold
    if (massConservationResult.residual > MASS_CONSERVATION_CRITICAL && config.onPause) {
      console.error(`Critical mass conservation error for reactor ${node.id}: ${massConservationResult.residual.toExponential(2)} mol/s. Pausing simulation.`);
      config.onPause();
    }
  }

  // Get thermal properties (optional, with defaults)
  const thermalMass = reactorData.thermalMass ?? 0;
  const heatExchangeUA = reactorData.heatExchangeUA ?? 0;
  const environmentTemperature = reactorData.environmentTemperature ?? 300;

  // Create synchronous derivative function for RK4
  // Outlet flow calculated from state using ideal gas law: V̇_out = (ΣN·R·T)/P
  const derivativesFn = (t: number, state: number[]): number[] => {
    return calculateReactorDerivatives(
      t,
      state,
      reaction,
      inletMolarFlows,
      inletTemperature,
      volume,
      pressure,
      thermalMass,
      heatExchangeUA,
      environmentTemperature,
      compounds
    );
  };

  // Integrate one step using adaptive RK4 with constraints
  const { integrateStepRK4Adaptive } = await import('./math/odeSolver');
  const { applyReactorConstraints } = await import('./calculations/Reactor/dynamic/reactorDynamic');
  const { MIN_TEMPERATURE, MAX_TEMPERATURE } = await import('./calculations/Reactor/constants');
  
  const constraintsFn = (state: number[]) => applyReactorConstraints(state, orderedSpeciesList, MIN_TEMPERATURE, MAX_TEMPERATURE);
  
  // Use adaptive stepping with current dtSim
  // Relax tolerance if dt becomes very small (system might be stiff)
  let effectiveTolerance = config.adaptiveTolerance;
  let dtSim = config.dtSim;
  console.log('stateVector', stateVector);
  let stepResult = integrateStepRK4Adaptive(
    derivativesFn,
    config.currentTime,
    stateVector,
    dtSim,
    effectiveTolerance,
    constraintsFn
  );
  
  // If step rejected, retry with smaller dt
  let retries = 0;
  const maxRetries = 5;
  while (!stepResult.success && retries < maxRetries) {
    dtSim = Math.max(config.dtSimMin, stepResult.suggestedDt);
    
    // Relax tolerance if dt is very small (likely stiff system)
    // This prevents infinite retries due to numerical precision limits
    if (dtSim < config.dtSimMin * 10) {
      effectiveTolerance = Math.max(config.adaptiveTolerance * 10, 1e-5);
    }
    
    // Log diagnostic info if error is very large
    if (stepResult.error !== undefined && stepResult.error > 100) {
      console.warn(`Large integration error for reactor ${node.id} at t=${config.currentTime}: error=${stepResult.error?.toExponential(2)}, dt=${dtSim.toExponential(2)}, tolerance=${effectiveTolerance.toExponential(2)}`);
    }
    
    stepResult = integrateStepRK4Adaptive(
      derivativesFn,
      config.currentTime,
      stateVector,
      dtSim,
      effectiveTolerance,
      constraintsFn
    );
    retries++;
  }
  
  if (!stepResult.success) {
    // Provide more diagnostic information
    const errorInfo = stepResult.error !== undefined 
      ? `error=${stepResult.error.toExponential(2)}`
      : 'unknown error';
    const stateInfo = stateVector.map((v, i) => 
      i < orderedSpeciesList.length ? `${orderedSpeciesList[i]}=${v.toExponential(2)}` : `T=${v.toFixed(2)}`
    ).join(', ');
    
    throw new Error(
      `Failed to integrate reactor ${node.id} after ${maxRetries} retries. ` +
      `dtSim=${dtSim.toExponential(2)}, ${errorInfo}. ` +
      `State: [${stateInfo}]`
    );
  }
  
  // Update dtSim based on suggestion (clamped to bounds)
  const newDtSim = Math.max(config.dtSimMin, Math.min(config.dtSimMax, stepResult.suggestedDt));
  
  const newStateVector = stepResult.state;

  // Extract new holdup and temperature (already constrained by applyReactorConstraints)
  // IMPORTANT: Use orderedSpeciesList to match state vector order
  const newHoldup = new Map<string, number>();
  for (let i = 0; i < orderedSpeciesList.length; i++) {
    newHoldup.set(orderedSpeciesList[i], newStateVector[i]);
  }
  const newTemperature = newStateVector[newStateVector.length - 1];

  // Calculate outlet properties from new holdup using ideal gas law
  // V̇_out = (ΣN·R·T)/P, F_i,out = C_i · V̇_out
  // Returns molar flows (mol/s) - INTERNAL UNIT
  const { outletFlows: outletMolarFlows } = calculateOutletFlowsFromHoldup(
    newHoldup,
    volume,
    newTemperature,
    pressure
  );

  // Convert to OutletProperties
  // Calculate total molar flow (mol/s)
  const totalOutletMolarFlow = Array.from(outletMolarFlows.values()).reduce((sum, f) => sum + f, 0);
  
  // Convert to mass flow (kg/s) for UI display
  // Use compound molecular weights for conversion
  let totalMassFlow = 0;
  for (const [substance, molarFlow] of outletMolarFlows.entries()) {
    const compound = compounds.get(substance);
    if (compound) {
      // Convert molecular weight from g/mol to kg/mol, then multiply by molar flow
      const molecularWeightKgPerMol = compound.molecularWeight / 1000; // kg/mol
      totalMassFlow += molarFlow * molecularWeightKgPerMol; // (mol/s) * (kg/mol) = kg/s
    }
  }

  const outletConcentrations = Array.from(outletMolarFlows.entries()).map(([substance, flow]) => ({
    substance,
    value: totalOutletMolarFlow > 0 ? flow / totalOutletMolarFlow : 0,
    unit: 'fraction' as const,
  }));

  const outletProperties: OutletProperties = {
    temperature: newTemperature,
    pressure,
    flow: totalMassFlow,
    concentrations: outletConcentrations,
  };

  // Calculate steady-state detection
  const { calculateDerivativeNorm } = await import('./simulationState');
  const { STEADY_STATE_TOLERANCE, STEADY_STATE_PERSISTENCE } = await import('./calculations/Reactor/constants');
  
  const currentNorm = calculateDerivativeNorm(derivatives, holdupMap, temperature);
  const previousCounter = currentState.steadyStateCounter ?? 0;
  
  let steadyStateCounter = previousCounter;
  let isSteadyState = false;
  
  if (currentNorm < STEADY_STATE_TOLERANCE) {
    steadyStateCounter = previousCounter + 1;
    if (steadyStateCounter >= STEADY_STATE_PERSISTENCE) {
      isSteadyState = true;
    }
  } else {
    steadyStateCounter = 0;
  }
  
  return {
    nodeState: {
      holdup: newHoldup,
      temperature: newTemperature,
      outletProperties,
      derivatives,
      massConservationError: massConservationResult.isValid ? undefined : massConservationResult.residual,
      steadyStateCounter,
      steadyStateNorm: currentNorm,
      isSteadyState,
    },
    newDtSim,
  };
}
