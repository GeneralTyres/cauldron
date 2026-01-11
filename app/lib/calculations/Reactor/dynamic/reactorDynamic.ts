/**
 * Dynamic reactor calculations
 * 
 * This module handles time-dependent reactor simulation including:
 * - Holdup initialization
 * - Outlet flow coupling
 * - Time derivative calculations
 * - ODE integration
 */

import type { ReactorComponentData } from '@/app/types/process';
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from '../../../units';
import type { InletProperties } from '../../types';
import { loadCompounds, loadReactions, findReaction, type Compound } from '../../../csvLoader';
import { debugLog } from '../../../debugLogger';
import { calculateVolumetricFlow } from '../reactorHelpers';
import { calculateMolarFlows } from '../reactorUtils';
import { calculateReactor } from '../reactorSteadyState';
import { calculateReactorDerivatives } from './reactorDerivatives';
import { integrateRK4, integrateStepRK4 } from '../../../math/odeSolver';
import { MIN_TEMPERATURE, MAX_TEMPERATURE, STEADY_STATE_TOLERANCE, STEADY_STATE_PERSISTENCE, R_GAS, DEFAULT_TEMPERATURE, DEFAULT_PRESSURE } from '../constants';
import { calculateDerivativeNorm } from '../../../simulationState';

/**
 * Apply reactor state constraints
 * Enforces physical bounds: N_i >= 0, T_min <= T <= T_max
 * 
 * @param state - State vector [N₁, N₂, ..., Nₙ, T]
 * @param speciesList - List of species names (same order as state)
 * @param minTemperature - Minimum temperature (K)
 * @param maxTemperature - Maximum temperature (K)
 * @returns Constrained state vector
 */
export function applyReactorConstraints(
  state: number[],
  speciesList: string[],
  minTemperature: number = MIN_TEMPERATURE,
  maxTemperature: number = MAX_TEMPERATURE
): number[] {
  const constrainedState = [...state];
  
  // Enforce non-negative holdup for all species
  for (let i = 0; i < speciesList.length; i++) {
    constrainedState[i] = Math.max(0, constrainedState[i]);
  }
  
  // Enforce temperature bounds
  const tempIndex = constrainedState.length - 1;
  constrainedState[tempIndex] = Math.max(
    minTemperature,
    Math.min(maxTemperature, constrainedState[tempIndex])
  );
  
  return constrainedState;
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
  
  // Calculate total moles in reactor
  const N_total = Array.from(holdup.values()).reduce((sum, n) => sum + Math.max(0, n), 0);
  
  // Calculate outlet volumetric flow from ideal gas law: V̇_out = (N_total · R · T) / P
  const volumetricFlowOut = (N_total * R_GAS * temperature) / pressure; // m³/s
  
  // Calculate outlet molar flows: F_i,out = C_i · V̇_out = (N_i / V) · V̇_out
  for (const [species, moles] of holdup.entries()) {
    const N_i = Math.max(0, moles);
    const C_i = N_i / volume; // mol/m³
    const outletFlow = C_i * volumetricFlowOut; // mol/s
    outletFlows.set(species, outletFlow);
  }
  
  return { outletFlows, volumetricFlowOut };
}

/**
 * Initialize reactor holdup from initial conditions
 * 
 * @param data - Reactor component data
 * @param inletProperties - Inlet properties (for steady-state initialization)
 * @param compounds - Compound data
 * @returns Initial holdup state { holdup: Map<string, number>, temperature: number }
 */
export async function initializeHoldup(
  data: ReactorComponentData,
  inletProperties: InletProperties[],
  compounds: Map<string, Compound>
): Promise<{ holdup: Map<string, number>; temperature: number }> {
  // Validate volume parameter (required)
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
  
  // Calculate inlet molar flows
  const { molarFlows: inletMolarFlows } = calculateMolarFlows(inletProperties, compounds);
  
  // Get initial conditions mode (default: 'empty')
  const mode = data.initialConditions?.mode || 'empty';
  
  let holdup = new Map<string, number>();
  let temperature = DEFAULT_TEMPERATURE;
  
  if (mode === 'empty') {
    // Empty mode: Initialize with inlet composition to avoid discontinuity
    // N_i(0) = C_i,inlet * V, T(0) = T_inlet, P(0) = P_inlet
    // This provides smooth startup and avoids numerical issues from zero holdup
    
    // Calculate inlet temperature and pressure (weighted average)
    let inletTemperature = DEFAULT_TEMPERATURE;
    let inletPressure = DEFAULT_PRESSURE;
    console.log('inletProperties', inletProperties);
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
        inletPressure = weightedPressure / totalFlow;
      }
    }
    console.log('inletTemperature', inletTemperature);
    console.log('inletPressure', inletPressure);
    temperature = inletTemperature;
    
    // Calculate total inlet molar flow
    const totalInletMolarFlow = Array.from(inletMolarFlows.values()).reduce((sum, f) => sum + f, 0);
    
    // Calculate inlet volumetric flow using ideal gas law
    const inletVolumetricFlow = totalInletMolarFlow > 0 && inletPressure > 0
      ? (totalInletMolarFlow * R_GAS * inletTemperature) / inletPressure
      : 0;
    
    // Initialize holdup with inlet composition: N_i(0) = C_i,inlet * V
    // where C_i,inlet = F_i,inlet / V̇_inlet
    for (const [species, inletMolarFlow] of inletMolarFlows.entries()) {
      if (inletVolumetricFlow > 0) {
        const inletConcentration = inletMolarFlow / inletVolumetricFlow; // mol/m³
        const initialHoldup = inletConcentration * volume; // mol
        holdup.set(species, Math.max(0, initialHoldup)); // Ensure non-negative
      } else {
        // No inlet flow: start with zero
        holdup.set(species, 0);
      }
    }
    
  } else if (mode === 'prefilled') {
    // Prefilled mode: N_i(0) = N_i,initial, T(0) = T_initial
    const initialHoldup = data.initialConditions?.holdup || {};
    const initialTemp = data.initialConditions?.temperature;
    
    // Convert initial holdup to Map
    for (const [species, moles] of Object.entries(initialHoldup)) {
      holdup.set(species, Math.max(0, moles)); // Ensure non-negative
    }
    
    // Set temperature
    if (initialTemp !== undefined && initialTemp > 0) {
      temperature = initialTemp;
    } else if (inletProperties.length > 0) {
      // Fallback to inlet temperature
      let totalFlow = 0;
      let weightedTemp = 0;
      for (const inlet of inletProperties) {
        weightedTemp += inlet.temperature * inlet.flow;
        totalFlow += inlet.flow;
      }
      temperature = totalFlow > 0 ? weightedTemp / totalFlow : 300;
    } else {
      temperature = 300; // Default temperature
    }
    
  } else if (mode === 'steady-state') {
    // Steady-state mode: Use dynamic relaxation to reach steady-state
    // This ensures model consistency between initialization and simulation
    try {
      const relaxed = await relaxToSteadyState(
        data,
        inletProperties,
        compounds,
        1000, // maxSteps
        0.1   // dampingFactor
      );
      holdup = relaxed.holdup;
      temperature = relaxed.temperature;
    } catch (error) {
      debugLog('Error in dynamic relaxation for initialization:', error);
      // Fallback to empty mode with inlet composition
      const { molarFlows: fallbackInletMolarFlows } = calculateMolarFlows(inletProperties, compounds);
      
      // Calculate inlet temperature and pressure
      let fallbackInletTemperature = DEFAULT_TEMPERATURE;
      let fallbackInletPressure = DEFAULT_PRESSURE;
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
          fallbackInletTemperature = weightedTemp / totalFlow;
          fallbackInletPressure = weightedPressure / totalFlow;
        }
      }
      temperature = fallbackInletTemperature;
      
      // Initialize with inlet composition
      const totalInletMolarFlow = Array.from(fallbackInletMolarFlows.values()).reduce((sum, f) => sum + f, 0);
      const inletVolumetricFlow = totalInletMolarFlow > 0 && fallbackInletPressure > 0
        ? (totalInletMolarFlow * R_GAS * fallbackInletTemperature) / fallbackInletPressure
        : 0;
      
      for (const [species, inletMolarFlow] of fallbackInletMolarFlows.entries()) {
        if (inletVolumetricFlow > 0) {
          const inletConcentration = inletMolarFlow / inletVolumetricFlow;
          const initialHoldup = inletConcentration * volume;
          holdup.set(species, Math.max(0, initialHoldup));
        } else {
          holdup.set(species, 0);
        }
      }
    }
  } else {
    throw new Error(`Unknown initial condition mode: ${mode}`);
  }
  
  return { holdup, temperature };
}

/**
 * Relax reactor to steady-state using dynamic simulation with damping
 * 
 * Runs dynamic simulation with large damping until steady-state is detected.
 * This ensures model consistency between initialization and simulation.
 * 
 * @param data - Reactor component data
 * @param inletProperties - Inlet properties
 * @param compounds - Compound data
 * @param maxSteps - Maximum number of steps (default 1000)
 * @param dampingFactor - Damping factor for derivatives (default 0.1)
 * @returns Final holdup and temperature after relaxation
 */
export async function relaxToSteadyState(
  data: ReactorComponentData,
  inletProperties: InletProperties[],
  compounds: Map<string, Compound>,
  maxSteps: number = 1000,
  dampingFactor: number = 0.1
): Promise<{ holdup: Map<string, number>; temperature: number }> {
  // Validate volume parameter
  const volumeParam = getParameterValue(data, 'volume');
  if (!volumeParam) {
    throw new Error('Volume parameter required for reactor.');
  }
  const volumeDef = getParameterDefinition('volume');
  const volumeSI = toSI(volumeParam, volumeDef.siUnit);
  const volume = volumeSI.value ?? 0;
  
  if (volume <= 0) {
    throw new Error(`Invalid volume parameter: ${volume} m³. Volume must be positive.`);
  }
  
  // Calculate inlet molar flows
  const { molarFlows: inletMolarFlows } = calculateMolarFlows(inletProperties, compounds);
  
  // Get temperature and pressure from inlet properties (or use defaults)
  let temperature = DEFAULT_TEMPERATURE;
  let pressure = DEFAULT_PRESSURE;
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
      temperature = weightedTemp / totalFlow;
      pressure = weightedPressure / totalFlow;
    }
  }
  
  // Initialize with empty holdup
  // Use inletMolarFlows already calculated above
  let holdup = new Map<string, number>();
  for (const [species, _] of inletMolarFlows.entries()) {
    holdup.set(species, 0);
  }
  
  // Temperature and pressure already calculated above (from inlet properties)
  
  // Get thermal properties
  const thermalMass = data.thermalMass ?? 0;
  const heatExchangeUA = data.heatExchangeUA ?? 0;
  const environmentTemperature = data.environmentTemperature ?? 300;
  
  // Pressure already calculated above
  // Temperature already calculated above (from inlet properties), use it as inletTemperature
  const inletTemperature = temperature;
  
  // Find reaction
  const reactions = await loadReactions();
  const reagentNames = Array.from(inletMolarFlows.keys());
  const reaction = await findReaction(reagentNames) || null;
  
  // Build state vector
  const speciesList = Array.from(inletMolarFlows.keys());
  let state: number[] = [];
  for (const species of speciesList) {
    state.push(holdup.get(species) || 0);
  }
  state.push(temperature);
  
  // Create derivative function with damping
  const derivativesFn = (t: number, stateVec: number[]): number[] => {
    const derivatives = calculateReactorDerivatives(
      t,
      stateVec,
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
    // Apply damping: multiply all derivatives by dampingFactor
    return derivatives.map(d => d * dampingFactor);
  };
  
  // Relaxation loop
  const dt = 0.01; // Fixed time step for relaxation
  let t = 0;
  let steadyStateCounter = 0;
  
  for (let step = 0; step < maxSteps; step++) {
    // Calculate derivatives
    const derivatives = derivativesFn(t, state);
    
    // Check for steady-state
    const currentHoldup = new Map<string, number>();
    for (let i = 0; i < speciesList.length; i++) {
      currentHoldup.set(speciesList[i], state[i]);
    }
    const currentTemp = state[state.length - 1];
    
    const norm = calculateDerivativeNorm(derivatives, currentHoldup, currentTemp);
    
    if (norm < STEADY_STATE_TOLERANCE) {
      steadyStateCounter++;
      if (steadyStateCounter >= STEADY_STATE_PERSISTENCE) {
        // Steady-state reached
        debugLog(`Steady-state reached after ${step} steps (norm=${norm.toExponential(2)})`);
        break;
      }
    } else {
      steadyStateCounter = 0;
    }
    
    // Integrate one step
    const constraintsFn = (s: number[]) => applyReactorConstraints(s, speciesList, MIN_TEMPERATURE, MAX_TEMPERATURE);
    state = integrateStepRK4(derivativesFn, t, state, dt, constraintsFn);
    t += dt;
  }
  
  if (steadyStateCounter < STEADY_STATE_PERSISTENCE) {
    debugLog(`Warning: Steady-state not reached after ${maxSteps} steps. Using final state.`);
  }
  
  // Extract final holdup and temperature
  const finalHoldup = new Map<string, number>();
  for (let i = 0; i < speciesList.length; i++) {
    finalHoldup.set(speciesList[i], state[i]);
  }
  const finalTemperature = state[state.length - 1];
  
  return {
    holdup: finalHoldup,
    temperature: finalTemperature,
  };
}

/**
 * Calculate reactor time derivatives for dynamic simulation
 * 
 * This is a wrapper function that validates volume and prepares data for derivative calculation.
 * 
 * @param data - Reactor component data (includes current holdup)
 * @param inletProperties - Inlet properties (may vary with time)
 * @param t - Current time (s)
 * @returns Time derivatives [dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]
 */
export async function calculateReactorDerivativesWrapper(
  data: ReactorComponentData,
  inletProperties: InletProperties[],
  t: number
): Promise<number[]> {
  // Validate volume parameter (required)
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
  
  // Get thermal properties (optional, with defaults)
  const thermalMass = data.thermalMass ?? 0;
  if (thermalMass < 0 || !isFinite(thermalMass)) {
    throw new Error(`Invalid thermal mass: ${thermalMass} J/K. Thermal mass must be non-negative.`);
  }
  
  const heatExchangeUA = data.heatExchangeUA ?? 0;
  if (heatExchangeUA < 0 || !isFinite(heatExchangeUA)) {
    throw new Error(`Invalid heat exchange UA: ${heatExchangeUA} W/K. Heat exchange UA must be non-negative.`);
  }
  
  const environmentTemperature = data.environmentTemperature ?? 300;
  if (environmentTemperature <= 0 || !isFinite(environmentTemperature)) {
    throw new Error(`Invalid environment temperature: ${environmentTemperature} K. Environment temperature must be positive.`);
  }
  
  // Get current holdup from data
  if (!data.holdup) {
    throw new Error('Reactor holdup not initialized. Call initializeHoldup() first.');
  }
  
  const holdupMap = new Map<string, number>(
    Object.entries(data.holdup.species)
  );
  const temperature = data.holdup.temperature;
  
  // Calculate inlet molar flows
  const compounds = await loadCompounds();
  const { molarFlows: inletMolarFlows } = calculateMolarFlows(inletProperties, compounds);
  
  // Get pressure from inlet properties (or use default)
  let pressure = DEFAULT_PRESSURE;
  if (inletProperties.length > 0) {
    let totalFlow = 0;
    let weightedPressure = 0;
    for (const inlet of inletProperties) {
      weightedPressure += inlet.pressure * inlet.flow;
      totalFlow += inlet.flow;
    }
    if (totalFlow > 0) {
      pressure = weightedPressure / totalFlow;
    }
  }
  
  // Calculate inlet temperature (weighted average)
  let inletTemperature = temperature; // Default to reactor temperature
  if (inletProperties.length > 0) {
    let totalFlow = 0;
    let weightedTemp = 0;
    for (const inlet of inletProperties) {
      weightedTemp += inlet.temperature * inlet.flow;
      totalFlow += inlet.flow;
    }
    if (totalFlow > 0) {
      inletTemperature = weightedTemp / totalFlow;
    }
  }
  
  // Find reaction
  const reactions = await loadReactions();
  const reagentNames = Array.from(inletMolarFlows.keys());
  const reaction = await findReaction(reagentNames) || null;
  
  // Build state vector: [N₁, N₂, ..., Nₙ, T]
  const state: number[] = [];
  for (const [species, _] of inletMolarFlows.entries()) {
    const moles = holdupMap.get(species) || 0;
    state.push(moles);
  }
  state.push(temperature);
  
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
}

/**
 * Integrate reactor forward in time
 * 
 * @param data - Reactor component data (must include volume parameter)
 * @param inletProperties - Inlet properties (constant or time-varying)
 * @param t0 - Initial time (s)
 * @param tEnd - End time (s)
 * @param dt - Time step (s) - fixed step size
 * @returns Time series of reactor states
 */
export async function integrateReactor(
  data: ReactorComponentData,
  inletProperties: InletProperties[],
  t0: number,
  tEnd: number,
  dt: number
): Promise<{ t: number[]; holdup: Map<string, number>[]; temperature: number[] }> {
  console.log('integrateReactor', data, inletProperties, t0, tEnd, dt);
  // Validate volume parameter (required)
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
  
  // Validate time parameters
  if (tEnd <= t0) {
    throw new Error(`Invalid time range: tEnd (${tEnd}) must be greater than t0 (${t0})`);
  }
  
  if (dt <= 0 || !isFinite(dt)) {
    throw new Error(`Invalid time step: ${dt} s. Time step must be positive.`);
  }
  
  // Initialize holdup if not already initialized
  const compounds = await loadCompounds();
  let holdup: Map<string, number>;
  let temperature: number;
  
  if (data.holdup) {
    holdup = new Map<string, number>(Object.entries(data.holdup.species));
    temperature = data.holdup.temperature;
  } else {
    const initialized = await initializeHoldup(data, inletProperties, compounds);
    holdup = initialized.holdup;
    temperature = initialized.temperature;
  }
  
  // Get inlet molar flows to determine species order
  const { molarFlows: inletMolarFlows } = calculateMolarFlows(inletProperties, compounds);
  const speciesList = Array.from(inletMolarFlows.keys());
  
  // Build initial state vector: [N₁, N₂, ..., Nₙ, T]
  const state0: number[] = [];
  for (const species of speciesList) {
    state0.push(holdup.get(species) || 0);
  }
  state0.push(temperature);
  
  // Pre-load all data needed for derivative calculation
  const compoundsMap = compounds;
  const reactions = await loadReactions();
  const reagentNames = Array.from(inletMolarFlows.keys());
  const reaction = await findReaction(reagentNames) || null;
  
  // Calculate inlet temperature and pressure (constant for now, can be made time-varying later)
  let inletTemperature = temperature;
  let pressure = DEFAULT_PRESSURE;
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

  // Get thermal properties (optional, with defaults)
  const thermalMass = data.thermalMass ?? 0;
  const heatExchangeUA = data.heatExchangeUA ?? 0;
  const environmentTemperature = data.environmentTemperature ?? DEFAULT_TEMPERATURE;

  // Create synchronous derivative function (closure over pre-loaded data)
  // Outlet flow calculated from state using ideal gas law: V̇_out = (ΣN·R·T)/P
  const derivatives = (t: number, state: number[]): number[] => {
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
      compoundsMap
    );
  };
  
  // Integrate using RK4
  const { t, state: stateSeries } = integrateRK4(
    derivatives,
    t0,
    state0,
    tEnd,
    dt
  );
  
  // Convert state series to holdup maps and temperature array
  // Return format: array of Maps, one per time step
  const holdupSeries: Map<string, number>[] = [];
  const temperatureSeries: number[] = [];
  
  for (let timeIdx = 0; timeIdx < stateSeries.length; timeIdx++) {
    const state = stateSeries[timeIdx];
    const holdupAtTime = new Map<string, number>();
    
    // Extract holdup values for each species
    for (let j = 0; j < speciesList.length; j++) {
      const species = speciesList[j];
      holdupAtTime.set(species, state[j]);
    }
    
    // Extract temperature
    temperatureSeries.push(state[state.length - 1]);
    
    holdupSeries.push(holdupAtTime);
  }
  
  return {
    t,
    holdup: holdupSeries,
    temperature: temperatureSeries
  };
}
