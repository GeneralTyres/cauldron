# Dynamic Reactor Simulation

This module implements time-dependent (dynamic) simulation of a Continuous Stirred-Tank Reactor (CSTR) using numerical integration of ordinary differential equations (ODEs).

## Overview

The dynamic simulation tracks how reactor state (species holdup and temperature) evolves over time by solving a system of coupled ODEs. This enables analysis of:
- Transient startup behavior
- Response to disturbances
- Approach to steady-state
- Dynamic stability

## Mathematical Formulation

### ODE System

The reactor is modeled as a system of coupled ODEs:

**Material Balance (for each species i):**
```
dN_i/dt = F_i,in - F_i,out + ν_i · r · V
```

**Energy Balance:**
```
dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn + Q̇_heat] / (Σ N_i Cp_i + C_wall)
```

Where:
- `N_i`: Moles of species i in reactor (mol)
- `F_i,in`: Inlet molar flow of species i (mol/s)
- `F_i,out`: Outlet molar flow of species i (mol/s)
- `ν_i`: Stoichiometric coefficient for species i (negative for reagents, positive for products)
- `r`: Reaction rate (mol/(m³·s))
- `V`: Reactor volume (m³) - **FIXED**, not calculated from state
- `T`: Reactor temperature (K)
- `Ḣ_in`: Inlet enthalpy flow (J/s) = Σ(F_i,in · Cp_i · T_in)
- `Ḣ_out`: Outlet enthalpy flow (J/s) = Σ(F_i,out · Cp_i · T)
- `Q̇_rxn`: Reaction heat generation (J/s) = (-ΔH_rxn) · r · V
- `Q̇_heat`: Heat exchange with environment (J/s) = UA · (T_env - T)
- `Cp_i`: Heat capacity of species i (J/(mol·K))
- `C_wall`: Thermal mass of reactor wall + internals (J/K) - optional, defaults to 0
- `UA`: Heat transfer coefficient × area (W/K) - optional, defaults to 0
- `T_env`: Environment/jacket temperature (K) - optional, defaults to 300 K

### Key Assumptions

1. **Fixed Reactor Volume**: Volume V is a **FIXED parameter** (required, not calculated from state)
2. **Fixed Pressure**: Pressure P is **FIXED** (not calculated from state)
3. **Perfect Mixing**: CSTR assumption - reactor composition equals outlet composition
4. **Outlet Flow from Ideal Gas Law**: 
   - Outlet volumetric flow: `V̇_out = (Σ N_i) · R · T / P` (from total moles in reactor)
   - Outlet molar flows: `F_i,out = C_i · V̇_out = (N_i / V) · V̇_out`
   - **Empty mode initialization**: Initializes with inlet composition (`N_i(0) = C_i,inlet · V`) to avoid discontinuity; if `N_total = 0`, `V̇_out = 0` → `F_i,out = 0` (handled naturally)
5. **Ideal Gas**: Volumetric flow calculated using ideal gas law
6. **Temperature-Dependent Reaction Rate**: Arrhenius kinetics with temperature-dependent rate constant
7. **No Residence Time Parameter**: Outlet flow is calculated from reactor state, not from a fixed residence time

## State Vector

The state vector represents the complete reactor state at any time:

```
state = [N₁, N₂, ..., Nₙ, T]
```

Where:
- `N₁, N₂, ..., Nₙ`: Moles of each species in reactor (mol)
- `T`: Reactor temperature (K)

The derivative vector has the same structure:

```
derivatives = [dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]
```

## Algorithm Flow

### 1. Initialization (`initializeHoldup`)

Three initialization modes are supported:

**Empty Mode** (`'empty'`):
- `N_i(0) = C_i,inlet · V` (initialized with inlet composition to avoid discontinuity)
- `T(0) = T_inlet` (weighted average of inlet temperatures)
- `P(0) = P_inlet` (weighted average of inlet pressures)
- **Rationale**: Starting with inlet composition eliminates the discontinuity at t=0, provides smooth numerical behavior for adaptive RK4, and avoids numerical issues from zero holdup (kink in derivatives at zero)

**Prefilled Mode** (`'prefilled'`):
- `N_i(0) = N_i,initial` (from `initialConditions.holdup`)
- `T(0) = T_initial` (from `initialConditions.temperature`)

**Steady-State Mode** (`'steady-state'`):
- Uses dynamic relaxation to reach steady-state (`relaxToSteadyState()`)
- Runs dynamic simulation with damping until steady-state is detected
- Ensures model consistency between initialization and simulation
- Uses steady-state detection with tolerance and persistence checks
- Falls back to empty mode if relaxation fails

### 2. Derivative Calculation (`calculateReactorDerivatives`)

For each time step, derivatives are calculated as follows:

**Step 1: Extract State**
- Extract holdup `N_i` and temperature `T` from state vector
- Validate state vector length and values

**Step 2: Calculate Concentrations**
```
C_i = N_i / V  (mol/m³)
```
- Apply concentration floor: `C_i = max(C_i, CONCENTRATION_FLOOR)` to prevent zero concentrations

**Step 3: Calculate Outlet Flows (Ideal Gas Law)**
- Total moles in reactor: `N_total = Σ N_i`
- Outlet volumetric flow from ideal gas law: `V̇_out = N_total · R · T / P`
- Outlet molar flows: `F_i,out = C_i · V̇_out = (N_i / V) · V̇_out`
- **Empty reactor handling**: When `N_total = 0`, `V̇_out = 0` → all `F_i,out = 0` automatically
- No residence time parameter needed - outlet flow determined by reactor state

**Step 4: Calculate Reaction Rate**
- Rate constant: `k(T) = k0 · exp(-Ea / (R·T))` (Arrhenius)
- Driving force: Depends on kinetics mode (irreversible or reversible)
- Reaction rate: `r = k(T) · drivingForce(C, T)`

**Step 5: Material Balance Derivatives**
```
dN_i/dt = F_i,in - F_i,out + ν_i · r · V
```
- `ν_i` is negative for reagents, positive for products
- Reaction term: `ν_i · r · V` adds/removes moles due to reaction

**Step 6: Energy Balance Derivative**
- Inlet enthalpy: `Ḣ_in = Σ(F_i,in · Cp_i · T_in)`
- Outlet enthalpy: `Ḣ_out = Σ(F_i,out · Cp_i · T)`
- Reaction heat: `Q̇_rxn = (-ΔH_rxn) · r · V`
- Heat exchange: `Q̇_heat = UA · (T_env - T)` (optional, defaults to 0)
- Total heat capacity: `Σ N_i Cp_i + C_wall` (includes thermal mass)
- Temperature derivative: `dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn + Q̇_heat] / (Σ N_i Cp_i + C_wall)`
- Clamp to prevent numerical instability: `|dT/dt| ≤ MAX_DT_DT` (100 K/s)

### 3. Integration (`integrateReactor`)

The ODE system is integrated using **RK4 (Runge-Kutta 4th order)** method:

**RK4 Algorithm:**
```
k1 = dt · f(t, y)
k2 = dt · f(t + dt/2, y + k1/2)
k3 = dt · f(t + dt/2, y + k2/2)
k4 = dt · f(t + dt, y + k3)
y_new = y + (k1 + 2·k2 + 2·k3 + k4) / 6
```

Where `f(t, y)` is the derivative function (`calculateReactorDerivatives`).

**Integration Process:**
1. Validate inputs (volume, time range, time step)
2. Initialize holdup if not already initialized
3. Build initial state vector `[N₁, N₂, ..., Nₙ, T]`
4. Pre-load data (compounds, reactions, inlet conditions)
5. Create derivative function closure
6. Integrate step-by-step using RK4
7. Convert state series to holdup maps and temperature array

## File Organization

### `reactorDynamic.ts`
Main orchestration module for dynamic simulation.

**Key Functions:**
- `calculateOutletFlowsFromHoldup(holdup, volume, temperature, pressure)`: Calculates outlet flows from holdup using ideal gas law
  - Returns `{ outletFlows, volumetricFlowOut }`
  - `V̇_out = (Σ N_i · R · T) / P`, `F_i,out = C_i · V̇_out`
- `applyReactorConstraints(state, speciesList, minTemperature, maxTemperature)`: Applies physical constraints to state vector
  - Enforces non-negative holdup: `N_i ≥ 0`
  - Enforces temperature bounds: `T_min ≤ T ≤ T_max`
  - Returns constrained state vector
- `initializeHoldup()`: Initializes reactor holdup from initial conditions
  - Modes: `'empty'`, `'prefilled'`, `'steady-state'`
  - Steady-state mode uses `relaxToSteadyState()` for dynamic relaxation
- `relaxToSteadyState()`: Relaxes reactor to steady-state using dynamic simulation with damping
  - Runs dynamic simulation with damping factor (default 0.1)
  - Detects steady-state using derivative norm tolerance
  - Returns final holdup and temperature after relaxation
- `calculateReactorDerivativesWrapper()`: Wrapper that validates inputs and calls derivative calculation
  - Validates volume parameter (required)
  - Validates thermal properties (thermalMass, heatExchangeUA, environmentTemperature)
  - Prepares data for derivative calculation
- `integrateReactor()`: Integrates reactor forward in time using RK4

**Dependencies:**
- `reactorDerivatives.ts`: Derivative calculation
- `math/odeSolver.ts`: RK4 integration
- `reactorUtils.ts`: Molar flow calculations
- `reactorSteadyState.ts`: Steady-state initialization

### `reactorDerivatives.ts`
Core derivative calculation module.

**Key Function:**
- `calculateReactorDerivatives()`: Calculates time derivatives for ODE system

**Algorithm Steps:**
1. Extract and validate state
2. Calculate concentrations from holdup
3. Calculate outlet flows (well-mixed proportional model)
4. Calculate reaction rate (Arrhenius kinetics)
5. Calculate material balance derivatives
6. Calculate energy balance derivative

**Dependencies:**
- `reactionRate.ts`: Reaction rate calculation
- `constants.ts`: Physical constants

## Debugging Guide

### Common Issues

**1. State Vector Length Mismatch**
- **Symptom**: Error "State vector length mismatch"
- **Cause**: State vector doesn't match number of species + temperature
- **Fix**: Ensure state vector is `[N₁, N₂, ..., Nₙ, T]` with correct length

**2. Non-Finite Values**
- **Symptom**: Error "Non-finite value in state vector"
- **Cause**: NaN or Infinity in state vector
- **Fix**: Check for division by zero, invalid inputs, or numerical instability

**3. Negative Holdup**
- **Symptom**: Negative moles in reactor
- **Cause**: Large time step or numerical instability
- **Fix**: Reduce time step, check reaction rate calculation, ensure concentration floor

**4. Temperature Runaway**
- **Symptom**: Temperature increases rapidly without bound
- **Cause**: Exothermic reaction with insufficient cooling
- **Fix**: Check energy balance, verify heat capacity data, reduce time step

**5. Integration Failure**
- **Symptom**: Integration stops early with error
- **Cause**: Derivative calculation fails or returns invalid values
- **Fix**: Check derivative calculation, validate inputs, add error handling

**6. Empty Reactor Startup Issues**
- **Symptom**: Large integration errors at t≈0, mass conservation errors, integration failures
- **Cause**: Starting with `N_i(0) = 0` creates discontinuity and numerical kink at zero holdup
- **Fix**: Empty mode now initializes with inlet composition (`N_i(0) = C_i,inlet · V`) to provide smooth startup
- **Note**: This eliminates the discontinuity and avoids adaptive RK4 step rejection from zero-state kinks

### Debugging Strategies

**1. Enable Debug Logging**
- Check `debugLogger.ts` for diagnostic information
- Logs include: derivatives, reaction rates, flows, temperatures

**2. Validate Inputs**
- Ensure volume parameter is set and positive
- Verify inlet properties are valid
- Check compound and reaction data

**3. Check State Evolution**
- Monitor state vector values over time
- Verify holdup remains non-negative
- Check temperature stays within reasonable bounds

**4. Verify Derivative Calculation**
- Check individual terms in material balance
- Verify energy balance components
- Ensure reaction rate is reasonable

**5. Test with Simple Cases**
- Start with empty reactor, no reaction
- Add reaction gradually
- Test each initialization mode separately

## Performance Considerations

### Time Step Selection

- **Too Large**: Numerical instability, inaccurate results
- **Too Small**: Slow integration, unnecessary computation
- **Guideline**: Start with `dt ≈ 0.01 · τ` where `τ = V / V̇` (residence time)

### Web Worker Support

- ODE integration can be offloaded to Web Worker (`math/odeWorker.ts`)
- Worker imports derivative code directly (functions not serializable)
- Falls back to main thread if Worker unavailable

### Optimization Opportunities

1. **Pre-load Data**: Compounds and reactions loaded once, reused
2. **Closure Optimization**: Derivative function closure captures pre-loaded data
3. **State Vector Reuse**: Minimize array allocations
4. **Map Operations**: Efficient species lookup using Maps

## Numerical Stability

### Concentration Floor
- Minimum concentration: `CONCENTRATION_FLOOR = 1e-6 mol/m³`
- Prevents division by zero and infinite equilibrium driving forces

### Temperature Clamping
- Minimum temperature: `MIN_TEMPERATURE = 250 K`
- Maximum temperature: `MAX_TEMPERATURE = 2000 K`
- Maximum temperature derivative: `MAX_DT_DT = 100 K/s`
- Prevents numerical instability from rapid temperature changes
- Applied via `applyReactorConstraints()` after each integration step

### Flow Clamping
- Outlet flows clamped to non-negative values
- Prevents negative flows from numerical errors

## Integration Method

### RK4 (Runge-Kutta 4th Order)

**Advantages:**
- 4th order accuracy (error ~ O(dt⁴))
- Stable for non-stiff systems
- Single-step method (no history required)
- Supports constraint application after each step

**Limitations:**
- Fixed time step (no adaptive stepping)
- May be slow for stiff systems
- Requires smooth derivatives

**Constraint Application:**
- `integrateStepRK4()` accepts optional `constraints` function
- Applied after each RK4 step to enforce physical bounds
- Used in `relaxToSteadyState()` to maintain state validity

**Future Enhancements:**
- Adaptive time stepping
- Stiff solver (e.g., BDF methods)
- Error estimation and control

## Steady-State Detection

### Detection Algorithm

Steady-state is detected using derivative norm:
- **Norm calculation**: `norm = ||derivatives|| / max(||state||, scale)`
- **Tolerance**: `STEADY_STATE_TOLERANCE = 1e-6` (normalized)
- **Persistence**: `STEADY_STATE_PERSISTENCE = 10` (consecutive steps)

**Process:**
1. Calculate derivative norm at each step
2. If norm < tolerance, increment steady-state counter
3. If counter ≥ persistence, steady-state reached
4. Reset counter if norm exceeds tolerance

**Usage:**
- Used in `relaxToSteadyState()` for steady-state initialization mode
- Can be extended for automatic steady-state detection during simulation

## Example Usage

```typescript
import { integrateReactor } from './reactorDynamic';

// Reactor data with volume parameter
const reactorData: ReactorComponentData = {
  // ... component data
  parameters: {
    volume: { value: 1.0, unit: 'm³' }
  }
};

// Inlet properties
const inletProperties: InletProperties[] = [
  {
    flow: 0.1, // kg/s
    temperature: 500, // K
    pressure: 101325, // Pa
    concentrations: { 'N2': 1, 'H2': 3 }
  }
];

// Integrate from t=0 to t=100s with dt=0.1s
const result = await integrateReactor(
  reactorData,
  inletProperties,
  0,    // t0
  100,  // tEnd
  0.1   // dt
);

// Result contains time series
console.log(result.t);           // [0, 0.1, 0.2, ..., 100]
console.log(result.holdup);      // Array of Maps, one per time step
console.log(result.temperature); // [T(0), T(0.1), ..., T(100)]
```

## References

- Main Reactor README: `../README.md`
- ODE Solver: `../../math/odeSolver.ts`
- Steady-State Calculations: `../reactorSteadyState.ts`
- Reaction Rate Calculations: `../reactionRate.ts`
