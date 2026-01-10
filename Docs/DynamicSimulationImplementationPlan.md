# Dynamic Simulation Implementation Plan

This document outlines the step-by-step plan for implementing dynamic (time-dependent) simulation functionality in the reactor calculation system.

---

## Overview

**Goal**: Transition from steady-state calculations to dynamic simulation with real-time visualization.

**Approach**: Incremental implementation in 6 phases, maintaining backward compatibility with steady-state calculations.

**Estimated Code Changes**: 
- ~80% reusable (reaction rates, energy balances, extent formulation)
- ~15% requires modification (reactor calculation, CSTR solver, process orchestration)
- ~5% new code (ODE integration, state management, UI components)

---

## Phase 1: Core ODE Infrastructure

### Objectives
- Set up ODE integration capabilities
- Extract derivative calculation logic from existing code
- Establish foundation for time-dependent calculations

### Tasks

#### 1.1 Add math.js Dependency
```bash
npm install mathjs
npm install --save-dev @types/mathjs  # if TypeScript types needed
```

**Files**: `package.json`

**Acceptance Criteria**: 
- math.js installed and importable
- Can import `ode45` or equivalent ODE solver

#### 1.2 Create ODE Solver Module
**New File**: `app/lib/calculations/Reactor/odeSolver.ts`

**Functions to Implement**:
```typescript
/**
 * Single time step integration using RK4
 */
function integrateStep(
  derivatives: (t: number, state: number[]) => number[],
  t: number,
  state: number[],
  dt: number
): number[]

/**
 * Adaptive integration using RK45 (Dormand-Prince)
 */
function integrateAdaptive(
  derivatives: (t: number, state: number[]) => number[],
  t0: number,
  state0: number[],
  tEnd: number,
  options?: { tolerance?: number; maxStep?: number }
): { t: number[]; state: number[][] }

/**
 * Wrapper for math.js ODE solver
 */
export function solveODE(...)
```

**Acceptance Criteria**:
- Can integrate simple ODE (e.g., `dy/dt = -y`)
- Returns correct solution
- Handles errors gracefully

#### 1.3 Create Web Worker for ODE Integration
**New File**: `app/lib/calculations/Reactor/odeWorker.ts` (Web Worker)
**New File**: `app/lib/calculations/Reactor/odeWorkerWrapper.ts` (Main thread wrapper)

**Purpose**: Move ODE integration to Web Worker to prevent blocking UI thread

**Web Worker Implementation** (`odeWorker.ts`):
```typescript
// Web Worker script
self.onmessage = function(e) {
  const { type, payload } = e.data;
  
  if (type === 'INTEGRATE_STEP') {
    const { derivatives, t, state, dt } = payload;
    const result = integrateStep(derivatives, t, state, dt);
    self.postMessage({ type: 'STEP_RESULT', result });
  } else if (type === 'INTEGRATE_ADAPTIVE') {
    const { derivatives, t0, state0, tEnd, options } = payload;
    const result = integrateAdaptive(derivatives, t0, state0, tEnd, options);
    self.postMessage({ type: 'ADAPTIVE_RESULT', result });
  }
};
```

**Main Thread Wrapper** (`odeWorkerWrapper.ts`):
```typescript
/**
 * Wrapper for ODE integration in Web Worker
 */
export class ODEWorkerWrapper {
  private worker: Worker;
  
  async integrateStep(...): Promise<number[]>
  async integrateAdaptive(...): Promise<{ t: number[]; state: number[][] }>
}
```

**Implementation Notes**:
- Web Worker runs ODE integration in background thread
- Main thread sends derivative function and state
- Worker returns integrated state
- Prevents UI blocking during intensive calculations

**Acceptance Criteria**:
- ODE integration runs in Web Worker
- UI remains responsive during integration
- Results correctly communicated between threads
- Graceful error handling if Worker unavailable

#### 1.4 Extract Derivative Calculation
**File**: `app/lib/calculations/Reactor/cstrSolver.ts`

**Refactoring**:
- Extract derivative calculation logic from `solveCSTRCoupled()`
- Create new function: `calculateReactorDerivatives()`

**Function Signature**:
```typescript
/**
 * Calculate time derivatives for reactor ODE system
 * 
 * @param t - Current time (s)
 * @param state - State vector [N₁, N₂, ..., Nₙ, T] where Nᵢ are moles in reactor
 * @param reaction - Reaction data
 * @param inletMolarFlows - Inlet molar flows (mol/s)
 * @param volume - Reactor volume (m³)
 * @param pressure - Reactor pressure (Pa)
 * @param compounds - Compound data for Cp lookup
 * @returns Derivative vector [dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]
 */
function calculateReactorDerivatives(
  t: number,
  state: number[],
  reaction: Reaction,
  inletMolarFlows: Map<string, number>,
  volume: number,
  pressure: number,
  compounds: Map<string, Compound>
): number[]
```

**Implementation Notes**:
- Reuse existing `calculateReactionRate()` function
- Reuse existing `solveEnergyBalance()` logic (extract enthalpy calculations)
- Calculate concentrations from holdup: `C_i = N_i / V`
- Calculate outlet flows: `F_i,out = (N_i / V) · V̇_out` (proportional model)

**Acceptance Criteria**:
- Function returns derivatives for all species and temperature
- Derivatives match expected values for known test cases
- Can be called independently (no side effects)

**Test Cases**:
- Empty reactor (N_i = 0) → derivatives should be positive (filling)
- Steady-state conditions → derivatives should be near zero
- Fast reaction → derivatives should be large

---

## Phase 2: Reactor Holdup and State

### Objectives
- Add holdup (inventory) tracking to reactors
- Implement outlet flow coupling to inventory
- Establish initial condition handling

### Tasks

#### 2.1 Extend Reactor Component Data
**File**: `app/types/process.ts`

**Changes**:
```typescript
export type ReactorComponentData = BaseComponentData & {
  componentType: 'reactor';
  // Add dynamic simulation state
  holdup?: {
    species: Record<string, number>; // species → moles in reactor (mol)
    temperature: number; // Reactor temperature (K)
    time: number; // Current simulation time (s)
  };
  initialConditions?: {
    mode: 'empty' | 'prefilled' | 'steady-state';
    holdup?: Record<string, number>; // For 'prefilled' mode
    temperature?: number; // Initial temperature (K)
  };
};
```

**Acceptance Criteria**:
- Type definitions compile without errors
- Existing code still works (holdup is optional)

#### 2.2 Implement Outlet Flow Coupling
**File**: `app/lib/calculations/Reactor/reactor.ts`

**New Function**:
```typescript
/**
 * Calculate outlet molar flows based on reactor holdup
 * Uses proportional model: F_i,out = (N_i / V) · V̇_out
 * 
 * @param holdup - Moles of each species in reactor (mol)
 * @param temperature - Reactor temperature (K)
 * @param pressure - Reactor pressure (Pa)
 * @param volumetricFlowOut - Outlet volumetric flow (m³/s)
 * @returns Map of outlet molar flows (mol/s)
 */
function calculateOutletFlowsFromHoldup(
  holdup: Map<string, number>,
  temperature: number,
  pressure: number,
  volumetricFlowOut: number
): Map<string, number>
```

**Implementation Notes**:
- Calculate reactor volume: `V = Σ(N_i) · R · T / P` (ideal gas)
- Calculate concentrations: `C_i = N_i / V`
- Calculate outlet flows: `F_i,out = C_i · V̇_out`
- Handle empty reactor case (V = 0)

**Acceptance Criteria**:
- Outlet flows are proportional to holdup
- Empty reactor → zero outlet flows
- Steady-state holdup → outlet flows match inlet + reaction

#### 2.3 Initialize Holdup State
**File**: `app/lib/calculations/Reactor/reactor.ts`

**New Function**:
```typescript
/**
 * Initialize reactor holdup from initial conditions
 * 
 * @param data - Reactor component data
 * @param inletProperties - Inlet properties (for steady-state initialization)
 * @param compounds - Compound data
 * @returns Initial holdup state
 */
function initializeHoldup(
  data: ReactorComponentData,
  inletProperties: InletProperties[],
  compounds: Map<string, Compound>
): { holdup: Map<string, number>; temperature: number }
```

**Initialization Modes**:
1. **Empty**: `N_i(0) = 0`, `T(0) = T_inlet`
2. **Prefilled**: `N_i(0) = N_i,initial` (from user input), `T(0) = T_initial`
3. **Steady-State**: Calculate steady-state first, use as initial condition

**Acceptance Criteria**:
- Empty mode sets all holdups to zero
- Prefilled mode uses specified values
- Steady-state mode calculates correct initial holdup

---

## Phase 3: Dynamic Calculation Function

### Objectives
- Create dynamic reactor calculation function
- Integrate with ODE solver
- Test single reactor startup

### Tasks

#### 3.1 Create `calculateReactorDynamic()`
**File**: `app/lib/calculations/Reactor/reactor.ts`

**Function Signature**:
```typescript
/**
 * Calculate reactor time derivatives for dynamic simulation
 * 
 * @param data - Reactor component data (includes current holdup)
 * @param inletProperties - Inlet properties (may vary with time)
 * @param t - Current time (s)
 * @returns Time derivatives [dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]
 */
export async function calculateReactorDerivatives(
  data: ReactorComponentData,
  inletProperties: InletProperties[],
  t: number
): Promise<number[]>
```

**Implementation**:
- Get current holdup from `data.holdup`
- Calculate inlet molar flows (reuse `calculateMolarFlows()`)
- Calculate outlet flows (use `calculateOutletFlowsFromHoldup()`)
- Calculate reaction rate (reuse existing `calculateReactionRate()`)
- Calculate derivatives:
  - `dN_i/dt = F_i,in - F_i,out + ν_i · r · V`
  - `dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn] / (Σ N_i Cp_i)`

**Acceptance Criteria**:
- Returns derivatives for all species and temperature
- Reuses existing reaction rate and energy balance code
- Handles edge cases (empty reactor, zero flow, etc.)

#### 3.2 Integrate with ODE Solver
**File**: `app/lib/calculations/Reactor/reactor.ts`

**New Function**:
```typescript
/**
 * Integrate reactor forward in time
 * 
 * @param data - Reactor component data
 * @param inletProperties - Inlet properties (constant or time-varying)
 * @param t0 - Initial time (s)
 * @param tEnd - End time (s)
 * @param dt - Time step (s) - optional, uses adaptive if not provided
 * @returns Time series of reactor states
 */
export async function integrateReactor(
  data: ReactorComponentData,
  inletProperties: InletProperties[],
  t0: number,
  tEnd: number,
  dt?: number
): Promise<{ t: number[]; holdup: Map<string, number[]>[]; temperature: number[] }>
```

**Implementation**:
- Initialize holdup from `data.holdup` or `initializeHoldup()`
- Create derivative function wrapper
- Call ODE solver (`integrateStep()` or `integrateAdaptive()`)
- Return time series

**Acceptance Criteria**:
- Can integrate single reactor forward in time
- Returns correct time series
- Handles time-varying inlets (if implemented)

#### 3.3 Test Single Reactor Startup
**Test File**: `app/lib/calculations/Reactor/__tests__/reactorDynamic.test.ts` (new)

**Test Cases**:
1. **Empty Reactor Startup**
   - Initial: `N_i = 0`, `T = T_inlet`
   - Expected: Reactor fills up, temperature changes, conversion increases
   - Verify: Holdup increases, approaches steady-state

2. **Steady-State Verification**
   - Start from steady-state
   - Expected: Derivatives near zero, state remains constant
   - Verify: `|dN_i/dt| < tolerance`, `|dT/dt| < tolerance`

3. **Fast Reaction**
   - Use reaction with large `k0` and `Ea`
   - Expected: Fast transient, small time steps required
   - Verify: Adaptive time stepping handles stiffness

**Acceptance Criteria**:
- All test cases pass
- Numerical accuracy verified (compare to analytical solutions if available)

---

## Phase 4: Process-Wide Dynamic Simulation

### Objectives
- Extend to multiple reactors
- Handle process topology
- Manage state propagation

### Tasks

#### 4.1 Extend `calculateProcess()`
**File**: `app/lib/calculate.ts`

**New Function**:
```typescript
/**
 * Start dynamic simulation of entire process
 * 
 * @param nodes - Process nodes
 * @param edges - Process edges
 * @param t0 - Initial time (s)
 * @param tEnd - End time (s) or null for indefinite
 * @param onUpdate - Callback for state updates (called at regular intervals)
 * @returns Simulation controller (start, pause, resume, stop)
 */
export function startDynamicSimulation(
  nodes: ProcessNode[],
  edges: ProcessEdge[],
  t0: number,
  tEnd: number | null,
  onUpdate: (state: SimulationState) => void
): SimulationController
```

**Simulation Controller Interface**:
```typescript
interface SimulationController {
  start(): void;
  pause(): void;
  resume(): void;
  stop(): void;
  reset(): void;
  getState(): SimulationState;
}

interface SimulationState {
  time: number;
  nodeStates: Map<string, NodeState>;
  isRunning: boolean;
  isPaused: boolean;
}

interface NodeState {
  holdup?: Map<string, number>;
  temperature: number;
  outletProperties: OutletProperties;
}
```

**Implementation**:
- Topologically sort nodes (reuse existing `topologicalSort()`)
- Initialize all reactors (empty or steady-state)
- Time loop:
  - Update reactors in topological order
  - Propagate outlet properties to downstream inlets
  - Publish updates via `simulationSubscription.publish(nodeId, nodeState)` for each node
  - Throttle publications (don't publish every integration step, target ~30-60 FPS)
- Handle pause/resume/stop

**Acceptance Criteria**:
- Can simulate multiple reactors in sequence
- State propagates correctly through process
- Callback called at regular intervals (~30-60 FPS)

#### 4.2 Handle Topological Dependencies
**File**: `app/lib/calculate.ts`

**Implementation Notes**:
- Reactors update in topological order (upstream first)
- Outlet properties from upstream reactors become inlet properties for downstream
- Handle feedback loops (if any) - may require iterative solving

**Acceptance Criteria**:
- Sequential reactors work correctly
- Parallel reactors update independently
- Feedback loops handled (if applicable)

#### 4.3 State Synchronization and Subscription System
**File**: `app/lib/simulationState.ts` (new)
**File**: `app/lib/simulationSubscription.ts` (new)

**Purpose**: Centralized state management and pub/sub system for dynamic simulation

**Subscription System** (`simulationSubscription.ts`):
```typescript
/**
 * Pub/sub system for simulation state updates
 * Components subscribe to node IDs and receive updates
 */
export class SimulationSubscription {
  private subscribers: Map<string, Set<(data: NodeState) => void>>;
  
  /**
   * Subscribe to updates for a specific node ID
   */
  subscribe(nodeId: string, callback: (data: NodeState) => void): () => void
  
  /**
   * Publish update for a specific node ID
   */
  publish(nodeId: string, data: NodeState): void
  
  /**
   * Unsubscribe all listeners for a node
   */
  unsubscribe(nodeId: string): void
}

// Singleton instance
export const simulationSubscription = new SimulationSubscription();
```

**State Management** (`simulationState.ts`):
```typescript
/**
 * Initialize simulation state from process nodes
 */
function initializeSimulationState(
  nodes: ProcessNode[],
  edges: ProcessEdge[]
): SimulationState

/**
 * Update simulation state after one time step
 * Publishes updates to subscribers
 */
function updateSimulationState(
  state: SimulationState,
  nodeUpdates: Map<string, NodeState>
): SimulationState

/**
 * Check if system has reached steady-state
 */
function isSteadyState(
  state: SimulationState,
  derivatives: Map<string, number[]>,
  tolerance?: { material?: number; energy?: number }
): boolean
```

**Implementation Notes**:
- State updates are published via subscription system
- Components (nodes, dialogs) subscribe to specific node IDs
- Each component handles its own updates (decoupled)
- No direct node manipulation from simulation code

**Acceptance Criteria**:
- State initialized correctly
- Updates published to subscribers
- Components receive updates for subscribed nodes
- Steady-state detection works

---

## Phase 5: UI Integration

### Objectives
- Add simulation controls
- Real-time node updates
- Graph visualization

### Tasks

#### 5.1 Add Simulation Controls and Mode Selection
**New File**: `app/components/SimulationControls.tsx`
**File**: `app/page.tsx` (or main component)

**Components**:
- **Mode Selector**: Toggle between "Steady-State" and "Dynamic" modes
- **Steady-State Mode**: 
  - "Calculate" button (existing functionality)
- **Dynamic Mode**:
  - "Start" button (new - starts dynamic simulation)
  - "Pause" / "Resume" buttons
  - "Stop" button
  - "Reset" button
  - Time display (current simulation time)
  - Speed control (simulation speed multiplier)

**Props**:
```typescript
interface SimulationControlsProps {
  mode: 'steady-state' | 'dynamic';
  onModeChange: (mode: 'steady-state' | 'dynamic') => void;
  // Steady-state props
  onCalculate?: () => void; // Existing calculate function
  // Dynamic props
  isRunning: boolean;
  isPaused: boolean;
  currentTime: number;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onReset: () => void;
  onSpeedChange?: (speed: number) => void;
}
```

**Implementation Notes**:
- Mode selector persists selection (localStorage or state)
- Steady-state mode shows "Calculate" button (existing behavior)
- Dynamic mode shows simulation controls
- Both modes can coexist - user chooses which to use

**Acceptance Criteria**:
- Mode selector works correctly
- Steady-state "Calculate" button still works
- Dynamic controls work correctly
- Time updates in real-time (dynamic mode)
- Visual feedback for running/paused states

#### 5.2 Real-Time Node Updates via Subscription
**File**: `app/components/ProcessNode.tsx`

**Changes**:
- Subscribe to simulation state updates for this node's ID
- Update node display with current values from subscription
- Smooth animations (don't jump between states)

**Implementation**:
```typescript
// In ProcessNode component
useEffect(() => {
  // Subscribe to this node's ID
  const unsubscribe = simulationSubscription.subscribe(
    node.id,
    (nodeState: NodeState) => {
      // Update local state with received data
      setCurrentState(nodeState);
    }
  );
  
  return () => unsubscribe();
}, [node.id]);
```

**Key Points**:
- Node subscribes to its own ID (from `node.id`)
- Simulation code publishes updates via `simulationSubscription.publish(nodeId, data)`
- No direct node manipulation - decoupled architecture
- Each node handles its own subscription lifecycle
- Throttle updates internally if needed (don't update every integration step)
- Use CSS transitions for smooth animations

**Acceptance Criteria**:
- Nodes subscribe to their own ID
- Nodes receive updates via subscription
- Nodes update smoothly during simulation
- Values reflect current simulation state
- Performance acceptable (60 FPS target)
- No direct coupling between simulation and node components

#### 5.3 Add Recharts Dependency
```bash
npm install recharts
```

**Files**: `package.json`

**Acceptance Criteria**: 
- Recharts installed and importable

#### 5.4 Create Time-Series Graph Component
**New File**: `app/components/Reactor/TimeSeriesGraph.tsx`

**Purpose**: Reusable component for displaying time-series data

**Features**:
- Multiple variables (conversion, temperature, concentrations)
- Real-time updates via subscription
- Zoom/pan controls (Recharts built-in)
- Legend
- Configurable colors

**Props**:
```typescript
interface TimeSeriesGraphProps {
  nodeId: string; // Node ID to subscribe to
  variables: string[]; // Which variables to display (e.g., ['conversion', 'temperature'])
  colors?: Record<string, string>;
  title?: string;
  maxDataPoints?: number; // Limit data points for performance (default: 1000)
}
```

**Implementation**:
- Use Recharts `LineChart` component
- Subscribe to node ID via `simulationSubscription`
- Accumulate time-series data as updates arrive
- Limit data points (keep last N points) for performance
- Update chart data reactively

**Acceptance Criteria**:
- Graphs update smoothly via subscription
- Multiple variables can be displayed
- Performance acceptable with large datasets
- Zoom/pan works correctly

#### 5.5 Create Dynamic Simulation Dialog
**New File**: `app/components/Reactor/DynamicSimulationDialog.tsx`

**Purpose**: Dedicated dialog for viewing dynamic simulation graphs and data

**Features**:
- Multiple time-series graphs (conversion, temperature, concentrations)
- Real-time updates during simulation
- Tabbed interface for different variable groups
- Current values display
- Comparison with steady-state (if available)

**Props**:
```typescript
interface DynamicSimulationDialogProps {
  nodeId: string;
  open: boolean;
  onClose: () => void;
  nodeData?: ReactorComponentData; // For initial setup
}
```

**Implementation**:
- Subscribe to node ID for real-time updates
- Use `TimeSeriesGraph` component for each variable group
- Organize graphs in tabs (e.g., "Material", "Energy", "Concentrations")
- Display current values alongside graphs
- Show steady-state comparison if available

**Acceptance Criteria**:
- Dialog opens/closes correctly
- Graphs display and update in real-time
- Can switch between tabs without issues
- Performance acceptable with multiple graphs

#### 5.6 Keep Reactor Results Dialog Unchanged
**File**: `app/components/Reactor/ReactorResultsDialog.tsx`

**Changes**: None - keep existing steady-state dialog as-is

**Rationale**:
- Steady-state dialog remains for steady-state calculations
- Dynamic simulation uses separate dialog
- User can open both dialogs if needed (different use cases)

**Acceptance Criteria**:
- Existing dialog still works for steady-state
- No breaking changes to existing functionality

---

## Phase 6: Steady-State Detection

### Objectives
- Automatically detect steady-state
- User feedback
- Optimization

### Tasks

#### 6.1 Implement Detection Logic
**File**: `app/lib/simulationState.ts`

**Function**:
```typescript
/**
 * Check if system has reached steady-state
 * 
 * @param state - Current simulation state
 * @param derivatives - Current time derivatives
 * @param tolerance - Tolerances for steady-state detection
 * @returns true if steady-state reached
 */
function isSteadyState(
  state: SimulationState,
  derivatives: Map<string, number[]>,
  tolerance: { material?: number; energy?: number } = {
    material: 1e-6, // mol/s
    energy: 1e-3    // K/s
  }
): boolean
```

**Criteria**:
- All material balance derivatives: `|dN_i/dt| < tolerance.material`
- Energy balance derivative: `|dT/dt| < tolerance.energy`
- Check for multiple consecutive time steps (avoid false positives)

**Acceptance Criteria**:
- Correctly detects steady-state
- Avoids false positives (transient pauses)
- Configurable tolerances

#### 6.2 User Feedback
**File**: `app/components/SimulationControls.tsx`

**Features**:
- Visual indicator when steady-state reached (e.g., green checkmark)
- Notification/toast message
- Display final steady-state values
- Option to continue simulation or reset

**Acceptance Criteria**:
- Clear visual feedback
- User can choose to continue or stop
- Final values displayed correctly

#### 6.3 Performance Optimization
**Files**: Various

**Optimizations**:
- **Web Worker**: ODE integration runs in Web Worker (prevents UI blocking)
- **Throttle Publications**: Don't publish every integration step (target ~30-60 FPS)
- **Subscription Throttling**: Components can throttle their own updates if needed
- **Cache Expensive Computations**: Compound lookups, reaction rate calculations
- **Limit Graph Data Points**: Keep last N points (e.g., 1000) for performance
- **Debounce Heavy Operations**: Batch multiple updates if needed

**Acceptance Criteria**:
- Simulation runs smoothly (60 FPS UI updates)
- UI remains responsive during intensive calculations (Web Worker)
- No lag or stuttering
- Memory usage reasonable
- Web Worker gracefully falls back if unavailable

---

## Testing Strategy

### Unit Tests
- ODE solver: Test with known analytical solutions
- Derivative calculation: Test with simple cases
- Outlet flow coupling: Test proportional model
- Steady-state detection: Test with various scenarios

### Integration Tests
- Single reactor startup: Verify approaches steady-state
- Multiple reactors: Verify state propagation
- UI updates: Verify real-time updates work

### Manual Testing
- User workflow: Start → observe → pause → resume → stop
- Graph updates: Verify smooth updates
- Steady-state detection: Verify auto-pause works

---

## Backward Compatibility

### Requirements
- Existing steady-state calculations must continue to work
- No breaking changes to existing APIs
- Feature flag or mode selector for steady-state vs. dynamic

### Implementation
- Keep `calculateReactor()` for steady-state (no changes)
- Add `calculateReactorDynamic()` for dynamic (new function)
- Keep "Calculate" button for steady-state mode
- Add "Start" button for dynamic mode (separate button, not replacement)
- Use mode selector in UI (toggle between "Steady-State" and "Dynamic")
- Default to steady-state mode
- Both modes can coexist - user chooses which to use

---

## Success Criteria

### Functional
- ✅ Can start dynamic simulation from empty reactor
- ✅ Can observe reactor approaching steady-state
- ✅ Can pause/resume/stop simulation
- ✅ Steady-state automatically detected
- ✅ Multiple reactors work correctly
- ✅ Real-time visualization updates smoothly

### Performance
- ✅ UI updates at 30-60 FPS
- ✅ No lag or stuttering
- ✅ Memory usage reasonable

### Quality
- ✅ Code follows existing patterns
- ✅ Well-documented
- ✅ Tested (unit + integration)
- ✅ Backward compatible

---

## Timeline Estimate

- **Phase 1**: 2-3 days (ODE infrastructure)
- **Phase 2**: 2-3 days (holdup and state)
- **Phase 3**: 3-4 days (dynamic calculation)
- **Phase 4**: 3-4 days (process-wide)
- **Phase 5**: 4-5 days (UI integration)
- **Phase 6**: 2-3 days (steady-state detection)

**Total**: ~16-22 days (3-4 weeks)

---

## Dependencies

### External
- `mathjs` - ODE solver
- `recharts` - Charting library for time-series graphs

### Internal
- Existing reactor calculation code (reuse ~80%)
- React Flow for node visualization
- Existing type definitions

---

## Architecture Decisions

### Subscription Pattern
- **Decision**: Use pub/sub pattern instead of direct node updates
- **Rationale**: 
  - Decouples simulation code from UI components
  - Components subscribe to node IDs and handle updates themselves
  - More flexible and maintainable
  - Easier to add new subscribers (dialogs, graphs, etc.)

### Separate Dialogs
- **Decision**: Create new `DynamicSimulationDialog` instead of modifying `ReactorResultsDialog`
- **Rationale**:
  - Keeps steady-state dialog unchanged (backward compatibility)
  - Different use cases (steady-state analysis vs. dynamic observation)
  - Can coexist - user can open both if needed

### Dual Mode Support
- **Decision**: Keep both steady-state and dynamic modes, add new button instead of replacing
- **Rationale**:
  - Users may want both capabilities
  - Steady-state is faster for quick calculations
  - Dynamic is better for understanding transients
  - Mode selector lets user choose

### Web Worker for ODE
- **Decision**: Use Web Worker for ODE integration from the start
- **Rationale**:
  - Prevents UI blocking during intensive calculations
  - Better user experience
  - Can handle stiff systems without freezing UI
  - Graceful fallback if Worker unavailable

## Notes

- Start with simple cases (single reactor, empty startup)
- Incrementally add complexity (multiple reactors, feedback loops)
- Web Worker implementation in Phase 1 (foundational)
- Subscription system in Phase 4 (before UI integration)
- Keep steady-state as default mode for backward compatibility
