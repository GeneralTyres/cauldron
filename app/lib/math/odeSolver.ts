/**
 * Fixed-step RK4 (Runge-Kutta 4th order) ODE solver
 * 
 * This module provides ODE integration capabilities for dynamic reactor simulation.
 * Uses fixed time step RK4 method, which is sufficient for non-stiff systems.
 */

/**
 * Single time step integration using RK4 (Runge-Kutta 4th order)
 * 
 * RK4 algorithm:
 *   k1 = dt * f(t, y)
 *   k2 = dt * f(t + dt/2, y + k1/2)
 *   k3 = dt * f(t + dt/2, y + k2/2)
 *   k4 = dt * f(t + dt, y + k3)
 *   y_new = y + (k1 + 2*k2 + 2*k3 + k4) / 6
 * 
 * @param derivatives - Function that calculates derivatives: (t, state) => dstate/dt
 * @param t - Current time (s)
 * @param state - Current state vector
 * @param dt - Time step (s)
 * @param constraints - Optional function to apply constraints: (state) => constrainedState
 * @returns New state vector after one step
 */
export function integrateStepRK4(
  derivatives: (t: number, state: number[]) => number[],
  t: number,
  state: number[],
  dt: number,
  constraints?: (state: number[]) => number[]
): number[] {
  // Validate inputs
  if (!isFinite(t) || !isFinite(dt) || dt <= 0) {
    throw new Error(`Invalid inputs to integrateStepRK4: t=${t}, dt=${dt}`);
  }
  
  if (!Array.isArray(state) || state.length === 0) {
    throw new Error(`Invalid state vector: ${state}`);
  }
  
  // Check for non-finite values in state
  for (let i = 0; i < state.length; i++) {
    if (!isFinite(state[i])) {
      throw new Error(`Non-finite value in state vector at index ${i}: ${state[i]}`);
    }
  }
  
  // Calculate k1
  const k1 = derivatives(t, state);
  if (k1.length !== state.length) {
    throw new Error(`Derivative vector length mismatch: expected ${state.length}, got ${k1.length}`);
  }
  
  // Calculate k2
  const state2 = state.map((y, i) => y + (dt / 2) * k1[i]);
  const k2 = derivatives(t + dt / 2, state2);
  
  // Calculate k3
  const state3 = state.map((y, i) => y + (dt / 2) * k2[i]);
  const k3 = derivatives(t + dt / 2, state3);
  
  // Calculate k4
  const state4 = state.map((y, i) => y + dt * k3[i]);
  const k4 = derivatives(t + dt, state4);
  
  // Calculate new state: y_new = y + (k1 + 2*k2 + 2*k3 + k4) / 6
  let newState = state.map((y, i) => {
    const weightedSum = k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i];
    const result = y + (dt / 6) * weightedSum;
    
    // Check for non-finite results
    if (!isFinite(result)) {
      throw new Error(`Non-finite result at index ${i}: state[${i}]=${y}, k1=${k1[i]}, k2=${k2[i]}, k3=${k3[i]}, k4=${k4[i]}`);
    }
    
    return result;
  });
  
  // Apply constraints if provided
  if (constraints) {
    newState = constraints(newState);
  }
  
  return newState;
}

/**
 * Integrate over multiple time steps
 * 
 * @param derivatives - Derivative function
 * @param t0 - Initial time (s)
 * @param state0 - Initial state vector
 * @param tEnd - End time (s)
 * @param dt - Time step (s)
 * @returns Time series: { t: number[], state: number[][] }
 */
export function integrateRK4(
  derivatives: (t: number, state: number[]) => number[],
  t0: number,
  state0: number[],
  tEnd: number,
  dt: number
): { t: number[]; state: number[][] } {
  // Validate inputs
  if (!isFinite(t0) || !isFinite(tEnd) || !isFinite(dt) || dt <= 0) {
    throw new Error(`Invalid inputs to integrateRK4: t0=${t0}, tEnd=${tEnd}, dt=${dt}`);
  }
  
  if (tEnd <= t0) {
    throw new Error(`Invalid time range: tEnd (${tEnd}) must be greater than t0 (${t0})`);
  }
  
  if (!Array.isArray(state0) || state0.length === 0) {
    throw new Error(`Invalid initial state vector: ${state0}`);
  }
  
  const t: number[] = [t0];
  const state: number[][] = [[...state0]];
  
  let currentTime = t0;
  let currentState = [...state0];
  
  // Integrate step by step
  while (currentTime < tEnd) {
    // Adjust dt to not overshoot tEnd
    const stepSize = Math.min(dt, tEnd - currentTime);
    
    try {
      currentState = integrateStepRK4(derivatives, currentTime, currentState, stepSize);
      currentTime += stepSize;
      
      // Store results
      t.push(currentTime);
      state.push([...currentState]);
    } catch (error) {
      // If integration fails, return what we have so far
      console.error(`Integration failed at t=${currentTime}:`, error);
      break;
    }
  }
  
  return { t, state };
}

/**
 * Adaptive RK4 step with error estimation using step-doubling
 * 
 * Uses step-doubling: compute two steps of size dt/2, compare with one step of size dt
 * Error estimate: error = ||state_double - state_single|| / tolerance
 * 
 * @param derivatives - Function that calculates derivatives: (t, state) => dstate/dt
 * @param t - Current time (s)
 * @param state - Current state vector
 * @param dt - Time step (s)
 * @param tolerance - Error tolerance (default 1e-6)
 * @param constraints - Optional function to apply constraints: (state) => constrainedState
 * @returns Result with success flag, new state, and suggested dt
 */
export function integrateStepRK4Adaptive(
  derivatives: (t: number, state: number[]) => number[],
  t: number,
  state: number[],
  dt: number,
  tolerance: number = 1e-6,
  constraints?: (state: number[]) => number[]
): { success: boolean; state: number[]; suggestedDt: number; error?: number } {
  // Validate inputs
  if (!isFinite(t) || !isFinite(dt) || dt <= 0 || tolerance <= 0) {
    throw new Error(`Invalid inputs to integrateStepRK4Adaptive: t=${t}, dt=${dt}, tolerance=${tolerance}`);
  }
  
  if (!Array.isArray(state) || state.length === 0) {
    throw new Error(`Invalid state vector: ${state}`);
  }
  
  // Check if state is near-zero (empty reactor startup)
  // If so, use a more lenient tolerance to avoid false rejections
  const stateMagnitude = Math.max(...state.map(Math.abs));
  const isNearZero = stateMagnitude < tolerance * 1000; // Very small state values
  const effectiveTolerance = isNearZero ? tolerance * 10 : tolerance; // Relax tolerance for near-zero states
  
  try {
    // Single step of size dt
    const stateSingle = integrateStepRK4(derivatives, t, state, dt, constraints);

    for (let i = 0; i < stateSingle.length; i++) {
      if (!Number.isFinite(stateSingle[i])) {
        console.error('BAD stateSingle', { i, stateSingle });
        throw new Error('Non-finite stateSingle');
      }
    }
    
    // Two steps of size dt/2
    const stateHalf1 = integrateStepRK4(derivatives, t, state, dt / 2, constraints);
    const stateHalf2 = integrateStepRK4(derivatives, t + dt / 2, stateHalf1, dt / 2, constraints);

    console.log('RK4 COMPARE', {
      stateSingle,
      stateHalf2,
    });
    

    for (let i = 0; i < stateHalf2.length; i++) {
      if (!Number.isFinite(stateHalf2[i])) {
        console.error('BAD stateHalf2', { i, stateHalf2 });
        throw new Error('Non-finite stateHalf2');
      }
    }
    
    // Calculate error estimate: ||state_double - state_single||
    // Use mixed absolute/relative error for better robustness with near-zero states
    let error = 0;
    for (let i = 0; i < state.length; i++) {
      const diff = Math.abs(stateHalf2[i] - stateSingle[i]);

      if (!Number.isFinite(diff)) {
        console.error('BAD DIFF', {
          i,
          stateSingle: stateSingle[i],
          stateHalf2: stateHalf2[i],
          diff,
        });
      }
      
      // For near-zero states, use absolute error with a minimum scale
      // For larger states, use relative error
      // This prevents false rejections when starting from empty reactor
      const stateMagnitude = Math.max(
        Math.abs(state[i]),
        Math.abs(stateHalf2[i]),
        Math.abs(stateSingle[i])
      );
      
      // Use a minimum scale that's appropriate for the problem
      // For holdup (mol), use a scale based on expected inlet flow * dt
      // For temperature (K), use a scale based on temperature range
      // Minimum scale should be much larger than tolerance to avoid false rejections
      const minScale = i < state.length - 1 
        ? Math.max(1e-9, tolerance * 1000) // For holdup: use larger minimum (mol)
        : Math.max(1.0, tolerance * 1000); // For temperature: use 1K minimum
      
      const scale = Math.max(stateMagnitude, minScale);
      const relativeError = diff / scale;
      error = Math.max(error, relativeError);
    }
    
    // Normalize error by effective tolerance (relaxed for near-zero states)
    const normalizedError = error / effectiveTolerance;
    
    // Determine if step should be accepted and suggest new dt
    if (normalizedError > 1) {
      // Reject step, suggest smaller dt
      return {
        success: false,
        state: state, // Return original state
        suggestedDt: dt * 0.5,
        error: normalizedError,
      };
    } else if (normalizedError < 0.1) {
      // Accept step, suggest larger dt
      return {
        success: true,
        state: stateHalf2, // Use more accurate double-step result
        suggestedDt: dt * 1.2,
        error: normalizedError,
      };
    } else {
      // Accept step, keep dt
      return {
        success: true,
        state: stateHalf2, // Use more accurate double-step result
        suggestedDt: dt,
        error: normalizedError,
      };
    }
  } catch (error) {
    // If integration throws an error, return failure with diagnostic info
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      state: state, // Return original state
      suggestedDt: dt * 0.1, // Suggest much smaller dt
      error: Infinity, // Indicate catastrophic failure
    };
  }
}
