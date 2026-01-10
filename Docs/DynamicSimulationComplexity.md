# Dynamic Simulation Complexity Report

## Executive Summary

This document analyzes the complexities and implementation approach for transitioning the reactor calculation system from steady-state to dynamic (time-dependent) simulation. The goal is to enable startup transient analysis, real-time process observation, and visualization of reactor behavior as it approaches steady-state conditions.

**Key Finding**: Approximately 80% of the current codebase can be reused. The transition requires adding ODE integration capabilities, reactor holdup tracking, and real-time visualization infrastructure, but the core physics (reaction rates, energy balances, extent formulation) remain unchanged.

---

## Current State: Steady-State Operation

### Fundamental Assumption

The current implementation assumes **steady-state operation**, where all time derivatives are zero:

```
dNᵢ/dt = 0  (material balance)
dU/dt = 0   (energy balance)
```

### Current Architecture

1. **Material Balance**: Solved iteratively using extent-of-reaction formulation
   - `F_i,out = F_i,in + ν_i · ξ`
   - Extent `ξ` (mol/s) is the primary iteration variable
   - Conversion derived: `X = ξ · |ν_LR| / F_LR,in`

2. **Energy Balance**: Coupled with material balance
   - `Σ(F_i,in · Cp_i · T_in) - Σ(F_i,out · Cp_i · T) + (-ΔH_rxn) · r · V = 0`
   - Temperature updated iteratively with relaxation

3. **Reaction Rate**: Arrhenius kinetics with power-law driving force
   - `r = k(T) · drivingForce(C, T)`
   - Supports both irreversible and reversible modes

4. **Solving Method**: Fixed-point iteration with under-relaxation
   - Extent relaxation: `α = 0.1`
   - Temperature relaxation: `β = 0.2`
   - Progress limiting to prevent numerical instabilities

### Key Design Principles (Preserved in Dynamic Mode)

- **Extent-of-reaction formulation**: Core iteration uses extent `ξ` (mol/s)
- **Molar-flow formulation**: All balances use molar flows for physical correctness
- **Coupled solving**: Material and energy balances solved simultaneously
- **Proper units**: SI units throughout (mol/m³, mol/s, Pa, K, J/mol)

---

## Desired State: Dynamic Simulation

### User Experience Goals

1. **"Start" Button**: Replace single "Calculate" with "Start" button that begins time integration
2. **Real-Time Observation**: Watch reactor nodes update as simulation progresses
3. **Interactive Details**: Open reactor details dialog and see graphs update over time
4. **Steady-State Detection**: Automatically detect when steady-state is reached
5. **Process Visualization**: Observe entire process flow diagram updating in real-time

### Fundamental Changes

#### Material Balance (Dynamic)

**Steady-state**:
```
F_i,out = F_i,in + ν_i · ξ
```

**Dynamic**:
```
dNᵢ/dt = Fᵢ,in − Fᵢ,out + νᵢ r V
```

Where:
- `Nᵢ` = moles of species `i` in reactor (holdup)
- `Fᵢ,in` = inlet molar flow (mol/s)
- `Fᵢ,out` = outlet molar flow (mol/s) - **now tied to inventory**
- `r` = reaction rate (mol/(m³·s))
- `V` = reactor volume (m³)

#### Energy Balance (Dynamic)

**Steady-state**:
```
Σ(F_i,in · Cp_i · T_in) - Σ(F_i,out · Cp_i · T) + (-ΔH_rxn) · r · V = 0
```

**Dynamic**:
```
dU/dt = Ḣ_in − Ḣ_out + Q̇_rxn − Q̇_removed
```

Where:
- `U` = internal energy of reactor contents (J)
- `Ḣ_in` = inlet enthalpy flow (J/s)
- `Ḣ_out` = outlet enthalpy flow (J/s)
- `Q̇_rxn` = heat generation from reaction (J/s)
- `Q̇_removed` = heat removal (cooling/heating, J/s)

---

## Technical Complexities

### 1. ODE Integration

#### Requirement

Need to solve a system of coupled ordinary differential equations:

```
dNᵢ/dt = Fᵢ,in(t) − Fᵢ,out(t) + νᵢ r(N, T) V
dT/dt = [Ḣ_in − Ḣ_out + Q̇_rxn − Q̇_removed] / (Σ Nᵢ Cpᵢ)
```

#### Integration Methods

**Option A: Runge-Kutta 4th Order (RK4)**
- Simple, explicit method
- Fixed time step
- Good for non-stiff systems
- **Pros**: Easy to implement, predictable performance
- **Cons**: May require very small time steps for stiff kinetics

**Option B: Adaptive RK45 (Dormand-Prince)**
- Adaptive time stepping
- Error control
- Handles stiffness better
- **Pros**: Automatic step size control, more robust
- **Cons**: More complex implementation, requires error estimation

**Recommendation**: Start with RK4, upgrade to adaptive RK45 if stiffness issues arise.

#### Implementation with math.js

```typescript
import { ode45 } from 'mathjs';

// State vector: [N₁, N₂, ..., Nₙ, T]
const state = [N1, N2, ..., Nn, T];

// Derivative function
function derivatives(t: number, state: number[]): number[] {
  const [N1, N2, ..., Nn, T] = state;
  
  // Calculate concentrations from holdup
  const V = calculateVolume(N_total, T, P);
  const C_i = N_i / V;
  
  // Calculate reaction rate (reuse existing code!)
  const r = calculateReactionRate(kT, reaction, C_i, T);
  
  // Material balance derivatives
  const dN_i_dt = F_i_in - F_i_out + nu_i * r * V;
  
  // Energy balance derivative
  const dT_dt = calculateTemperatureDerivative(...);
  
  return [dN1_dt, dN2_dt, ..., dNn_dt, dT_dt];
}

// Integrate forward in time
const solution = ode45(derivatives, t0, state, t_end);
```

### 2. Reactor Holdup (Inventory)

#### New State Variables

Currently, the reactor has **no holdup** - it's a pure flow-through device. For dynamic simulation, we need:

- `Nᵢ(t)` = moles of species `i` in reactor at time `t` (mol)
- `N_total(t)` = total moles in reactor (mol)
- `V(t)` = reactor volume (m³) - may vary with temperature/pressure

#### Initial Conditions

**Cold Start** (empty reactor):
```
Nᵢ(0) = 0  for all species
T(0) = T_inlet  (or ambient)
```

**Hot Start** (pre-filled):
```
Nᵢ(0) = Nᵢ,initial  (user-specified)
T(0) = T_initial
```

**Steady-State Start**:
```
Nᵢ(0) = Nᵢ,ss  (from steady-state calculation)
T(0) = T_ss
```

### 3. Outlet Flow Coupling

#### Critical Change

In steady-state: `F_i,out` is independent (determined by inlet + reaction)

In dynamic: `F_i,out` must be **tied to reactor inventory**

#### Outlet Flow Models

**Option A: Constant Volumetric Flow**
```
V̇_out = constant (user-specified or inlet flow)
F_i,out = C_i · V̇_out = (N_i / V) · V̇_out
```
- Simple, common in industry
- Requires level control assumption

**Option B: Proportional to Inventory**
```
F_i,out = k · N_i  (first-order decay)
```
- Natural for well-mixed reactor
- `k = 1/τ` where `τ` is residence time

**Option C: Level-Controlled Flow**
```
F_i,out = f(level, setpoint, controller)
```
- Most realistic
- Requires control system modeling

**Recommendation**: Start with Option B (proportional), add Option A/C later.

### 4. Time Step Selection

#### Stiffness Considerations

Reaction kinetics can be **very stiff** (fast reactions, large activation energies):

```
k(T) = k0 · exp(-Ea / (R·T))
```

For large `Ea`, small temperature changes cause huge rate changes → requires very small time steps.

#### Adaptive Time Stepping

**Benefits**:
- Large steps when system is slow-changing
- Small steps during fast transients
- Automatic error control

**Implementation**:
- Use adaptive RK45 or similar
- Monitor local truncation error
- Adjust step size to keep error below tolerance

#### Typical Time Scales

- **Fast kinetics**: `τ_reaction ~ 0.1 - 1 s`
- **Moderate kinetics**: `τ_reaction ~ 1 - 100 s`
- **Slow kinetics**: `τ_reaction ~ 100 - 10000 s`
- **Thermal transients**: `τ_thermal ~ 10 - 1000 s`

**Time step**: Should be `Δt << min(τ_reaction, τ_thermal)`

### 5. Real-Time Visualization

#### State Management

**Current**: Single calculation → single result → static display

**Dynamic**: Continuous time integration → stream of results → animated display

#### Architecture Requirements

1. **Time Loop**: Separate thread/worker for ODE integration
2. **State Updates**: Push state updates to UI at regular intervals
3. **Graph Updates**: Update charts/plots in real-time
4. **Node Updates**: Update React Flow nodes with current values
5. **Dialog Updates**: Update reactor detail dialogs with live data

#### Implementation Approach

```typescript
// Simulation state
interface SimulationState {
  time: number;
  nodeStates: Map<string, NodeState>;
  isRunning: boolean;
  isPaused: boolean;
}

// Start simulation
async function startSimulation() {
  const initialState = initializeFromSteadyState();
  let state = initialState;
  
  while (isRunning && !isPaused) {
    // Integrate one time step
    state = integrateStep(state, dt);
    
    // Update UI (throttled to ~30-60 FPS)
    if (shouldUpdateUI(state.time)) {
      updateReactFlowNodes(state);
      updateDetailDialogs(state);
      updateGraphs(state);
    }
    
    // Check for steady-state
    if (isSteadyState(state)) {
      pauseSimulation();
      notifyUser('Steady-state reached');
    }
  }
}
```

#### Performance Considerations

- **UI Updates**: Throttle to 30-60 FPS (don't update every integration step)
- **Graph Rendering**: Use efficient charting library (e.g., Recharts, Plotly)
- **State Batching**: Batch multiple state updates together
- **Web Workers**: Consider moving ODE integration to Web Worker

### 6. Steady-State Detection

#### Criteria

System is at steady-state when:

```
|dNᵢ/dt| < ε_N  for all species
|dT/dt| < ε_T
```

Where `ε_N` and `ε_T` are small tolerances.

#### Implementation

```typescript
function isSteadyState(state: SimulationState, derivatives: number[]): boolean {
  const [dN1_dt, dN2_dt, ..., dNn_dt, dT_dt] = derivatives;
  
  // Check material balance derivatives
  for (const dN_dt of dN_derivatives) {
    if (Math.abs(dN_dt) > TOL_N) return false;
  }
  
  // Check energy balance derivative
  if (Math.abs(dT_dt) > TOL_T) return false;
  
  return true;
}
```

#### User Control

- **Auto-detect**: Automatically pause when steady-state detected
- **Manual stop**: User can stop simulation at any time
- **Reset**: Reset to initial conditions

---

## Code Reuse Analysis

### Highly Reusable (~80% of codebase)

#### ✅ Reaction Rate Calculation
- **File**: `reactionRate.ts`, `kineticRate.ts`, `equilibriumRate.ts`
- **Reuse**: 100% - no changes needed
- **Usage**: Called during ODE derivative evaluation

#### ✅ Energy Balance
- **File**: `cstrSolver.ts` → `solveEnergyBalance()`
- **Reuse**: ~90% - adapt to dynamic form
- **Changes**: Extract enthalpy calculation, use in `dT/dt`

#### ✅ Extent Formulation
- **File**: `cstrSolver.ts`
- **Reuse**: Conceptually reusable, but implementation changes
- **Changes**: Extent becomes `ξ = r · V` (same), but `V` now depends on `N_i(t)`

#### ✅ Compound/Reaction Data Loading
- **File**: `csvLoader.ts`
- **Reuse**: 100% - no changes needed

#### ✅ Unit Conversions
- **File**: `units.ts`
- **Reuse**: 100% - no changes needed

#### ✅ Molar Flow Calculations
- **File**: `reactor.ts` → `calculateMolarFlows()`
- **Reuse**: 100% - no changes needed (for inlet flows)

### Requires Modification (~15% of codebase)

#### 🔧 Main Reactor Calculation
- **File**: `reactor.ts` → `calculateReactor()`
- **Changes**: 
  - Split into `calculateReactorSteady()` and `calculateReactorDynamic()`
  - Dynamic version returns time derivatives instead of outlet properties
  - Add holdup state management

#### 🔧 CSTR Solver
- **File**: `cstrSolver.ts` → `solveCSTRCoupled()`
- **Changes**:
  - Extract derivative calculation logic
  - Create `calculateDerivatives()` function for ODE integration
  - Remove iteration loop (replaced by ODE integrator)

#### 🔧 Process Calculation Orchestration
- **File**: `calculate.ts` → `calculateProcess()`
- **Changes**:
  - Add `startDynamicSimulation()` function
  - Manage time loop
  - Handle state updates and UI synchronization

### New Code Required (~5% of codebase)

#### 🆕 ODE Integration Module
- **File**: `app/lib/calculations/Reactor/odeSolver.ts` (new)
- **Purpose**: Wrapper around math.js ODE solver
- **Functions**:
  - `integrateStep(state, dt)` - single time step
  - `integrateAdaptive(state, t_end)` - adaptive integration
  - `calculateDerivatives(t, state)` - ODE right-hand side

#### 🆕 Simulation State Management
- **File**: `app/lib/simulationState.ts` (new)
- **Purpose**: Manage dynamic simulation state
- **Functions**:
  - `initializeState()` - set initial conditions
  - `updateState()` - apply state updates
  - `isSteadyState()` - detect convergence

#### 🆕 Real-Time Visualization
- **Files**: 
  - `app/components/SimulationControls.tsx` (new)
  - `app/components/Reactor/TimeSeriesGraph.tsx` (new)
- **Purpose**: UI components for simulation control and visualization

---

## Implementation Plan

### Phase 1: Core ODE Infrastructure

1. **Add math.js dependency**
   ```bash
   npm install mathjs
   ```

2. **Create ODE solver module**
   - Implement RK4 integrator
   - Create derivative function wrapper
   - Test with simple ODE

3. **Extract derivative calculation**
   - Refactor `solveCSTRCoupled()` to extract derivative logic
   - Create `calculateReactorDerivatives()` function
   - Test derivative calculation independently

### Phase 2: Reactor Holdup and State

1. **Add holdup state to reactor**
   - Extend `ReactorComponentData` with `holdup` field
   - Initialize holdup from initial conditions
   - Update outlet flow calculation to use holdup

2. **Implement outlet flow coupling**
   - Choose outlet flow model (proportional to inventory)
   - Update material balance to use coupled outlet flow
   - Test with simple startup scenario

### Phase 3: Dynamic Calculation Function

1. **Create `calculateReactorDynamic()`**
   - Takes current state (holdup, temperature)
   - Returns time derivatives
   - Reuses existing reaction rate and energy balance code

2. **Integrate with ODE solver**
   - Connect derivative function to ODE integrator
   - Implement time loop
   - Test single reactor startup

### Phase 4: Process-Wide Dynamic Simulation

1. **Extend `calculateProcess()`**
   - Add `startDynamicSimulation()` function
   - Handle multiple reactors in sequence
   - Manage state propagation through process

2. **Topological integration**
   - Ensure reactors update in correct order
   - Handle feedback loops (if any)

### Phase 5: UI Integration

1. **Add simulation controls**
   - "Start" button replaces "Calculate"
   - "Pause" / "Resume" buttons
   - "Reset" button
   - Time display

2. **Real-time node updates**
   - Update React Flow nodes during simulation
   - Throttle updates for performance
   - Smooth animations

3. **Graph visualization**
   - Add time-series graphs to reactor details
   - Update graphs in real-time
   - Support multiple variables (conversion, temperature, concentrations)

### Phase 6: Steady-State Detection

1. **Implement detection logic**
   - Monitor derivatives
   - Detect convergence
   - Auto-pause on steady-state

2. **User feedback**
   - Visual indicator when steady-state reached
   - Display final steady-state values
   - Option to continue or reset

---

## Challenges and Considerations

### 1. Numerical Stability

**Challenge**: Stiff kinetics can cause numerical instabilities

**Mitigation**:
- Use adaptive time stepping
- Implement stability checks
- Add damping for fast transients
- Monitor for negative concentrations/temperatures

### 2. Performance

**Challenge**: Real-time simulation requires efficient computation

**Mitigation**:
- Throttle UI updates (don't update every integration step)
- Use Web Workers for ODE integration
- Optimize derivative calculations
- Cache expensive computations (e.g., compound lookups)

### 3. State Synchronization

**Challenge**: Multiple reactors updating simultaneously

**Mitigation**:
- Update reactors in topological order
- Use consistent time step across all reactors
- Handle edge cases (zero flow, empty reactor)

### 4. User Experience

**Challenge**: Making dynamic simulation intuitive

**Mitigation**:
- Clear visual feedback (loading states, progress indicators)
- Smooth animations (don't jump between states)
- Responsive controls (pause/resume should be instant)
- Helpful error messages

### 5. Backward Compatibility

**Challenge**: Maintain steady-state calculation capability

**Mitigation**:
- Keep `calculateReactor()` for steady-state
- Add `calculateReactorDynamic()` for dynamic
- Use feature flag or mode selector
- Ensure existing tests still pass

---

## Benefits of Dynamic Simulation

### 1. Realistic Process Modeling

- **Startup transients**: Model reactor startup from cold/empty state
- **Shutdown behavior**: Observe how system responds to shutdown
- **Disturbance response**: Test system response to inlet changes
- **Thermal runaway**: Detect and visualize thermal instabilities

### 2. Educational Value

- **Visual learning**: See how reactors evolve over time
- **Parameter sensitivity**: Observe effect of changing parameters
- **Process understanding**: Understand time scales and dynamics

### 3. Industrial Relevance

- **Process design**: Design startup procedures
- **Safety analysis**: Identify potential hazards (thermal runaway, pressure buildup)
- **Control system design**: Test control strategies
- **Optimization**: Optimize startup time, minimize waste

### 4. Enhanced User Experience

- **Interactive exploration**: "What happens if I change this?"
- **Real-time feedback**: Immediate visual feedback on changes
- **Process monitoring**: Monitor process as it evolves

---

## Engineering Reality

Dynamic simulation is **standard practice** in chemical engineering:

- **Aspen Plus Dynamics**: Industry-standard dynamic process simulator
- **gPROMS**: Advanced dynamic modeling platform
- **COMSOL**: Multiphysics simulation with time-dependent capabilities

The transition from steady-state to dynamic is a **natural evolution**, not a fundamental rewrite. The physics remain the same; we're simply removing the `d/dt = 0` assumption and integrating forward in time.

---

## Conclusion

Adding dynamic functionality to the reactor calculations is **feasible and valuable**. The core physics (reaction rates, energy balances, extent formulation) are already implemented and can be reused with minimal modification. The main additions required are:

1. **ODE integration** (using math.js)
2. **Reactor holdup tracking** (new state variables)
3. **Outlet flow coupling** (tied to inventory)
4. **Real-time visualization** (UI updates during simulation)

The implementation can be done incrementally, maintaining backward compatibility with steady-state calculations. The result will be a more realistic, educational, and industrially relevant simulation tool.

---

## Appendix: Key Equations Summary

### Steady-State (Current)

**Material Balance**:
```
F_i,out = F_i,in + ν_i · ξ
```

**Energy Balance**:
```
Σ(F_i,in · Cp_i · T_in) - Σ(F_i,out · Cp_i · T) + (-ΔH_rxn) · r · V = 0
```

**Reaction Rate**:
```
r = k(T) · drivingForce(C, T)
k(T) = k0 · exp(-Ea / (R·T))
```

### Dynamic (Target)

**Material Balance**:
```
dNᵢ/dt = Fᵢ,in − Fᵢ,out + νᵢ r V
Fᵢ,out = (Nᵢ / V) · V̇_out  (proportional to inventory)
```

**Energy Balance**:
```
dT/dt = [Ḣ_in − Ḣ_out + Q̇_rxn − Q̇_removed] / (Σ Nᵢ Cpᵢ)
```

**Reaction Rate** (unchanged):
```
r = k(T) · drivingForce(C, T)
k(T) = k0 · exp(-Ea / (R·T))
Cᵢ = Nᵢ / V  (concentration from holdup)
```

---

## References

- Current implementation: `app/lib/calculations/Reactor/`
- Reactor calculation README: `app/lib/calculations/Reactor/README.md`
- math.js documentation: https://mathjs.org/docs/reference/functions/ode45.html
- Chemical reaction engineering principles: Levenspiel, O. "Chemical Reaction Engineering"
