# Dynamic Simulation System Overview

This document provides a comprehensive overview of how the dynamic simulation system works, including the function call flow, mathematical equations, and the pub/sub system that enables live data viewing.

## Table of Contents

1. [System Architecture](#system-architecture)
2. [Simulation Initialization](#simulation-initialization)
3. [Simulation Loop](#simulation-loop)
4. [Mathematical Equations](#mathematical-equations)
5. [Pub/Sub System](#pubsub-system)
6. [Data Flow to UI](#data-flow-to-ui)

---

## System Architecture

The dynamic simulation system consists of three main layers:

1. **Simulation Controller** (`app/lib/calculate.ts`): Manages the simulation loop, state updates, and UI callbacks
2. **Reactor Calculation** (`app/lib/calculations/Reactor/dynamic/reactorDynamic.ts`, `app/lib/calculations/Reactor/dynamic/reactorDerivatives.ts`): Performs ODE integration and derivative calculations
3. **Pub/Sub System** (`app/lib/simulationSubscription.ts`): Decouples simulation from UI, enabling real-time updates

```
┌─────────────────────────────────────────────────────────────┐
│                    UI Components                            │
│  (ProcessNode, DynamicSimulationDialog, TimeSeriesGraph)   │
└────────────────────┬────────────────────────────────────────┘
                      │ Subscribe to nodeId
                      ▼
┌─────────────────────────────────────────────────────────────┐
│           SimulationSubscription (Pub/Sub)                  │
│  - Subscribers: Map<nodeId, Set<callback>>                 │
│  - publish(nodeId, NodeState) → notify all subscribers      │
└────────────────────┬────────────────────────────────────────┘
                      │ Publish updates
                      ▼
┌─────────────────────────────────────────────────────────────┐
│         Simulation Controller (calculate.ts)                │
│  - startDynamicSimulation()                                 │
│  - simulationStep() → updateReactor() → publish            │
└────────────────────┬────────────────────────────────────────┘
                      │ Calls
                      ▼
┌─────────────────────────────────────────────────────────────┐
│      Reactor Dynamic Calculation (reactorDynamic.ts)         │
│  - updateReactor() → calculateReactorDerivativesWrapper()   │
│  - Uses RK4 integration (odeSolver.ts)                    │
└────────────────────┬────────────────────────────────────────┘
                      │ Calls
                      ▼
┌─────────────────────────────────────────────────────────────┐
│    Reactor Derivatives (reactorDerivatives.ts)             │
│  - calculateReactorDerivatives()                           │
│  - Material & Energy Balance Equations                     │
└─────────────────────────────────────────────────────────────┘
```

---

## Simulation Initialization

### Entry Point: `startDynamicSimulation()`

**Location**: `app/lib/calculate.ts`

**Parameters**:
- `nodes: ProcessNode[]` - Process nodes (feed, reactor, outlet)
- `edges: ProcessEdge[]` - Connections between nodes
- `t0: number` - Initial time (s)
- `tEnd: number | null` - End time (s) or null for indefinite
- `onUpdate: (state: SimulationState) => void` - Callback for state updates

**Returns**: `SimulationController` with methods: `start()`, `pause()`, `resume()`, `stop()`, `reset()`, `getState()`

**Purpose**: Creates and configures the simulation controller, builds topology maps, and initializes simulation state.

**Key Functions Called**:
- `topologicalSort()` - Sorts nodes in dependency order (feed → reactor → outlet)
- `initializeSimulationState()` - Initializes state for all nodes

### `initializeSimulationState()`

**Location**: `app/lib/simulationState.ts`

**Parameters**:
- `nodes: ProcessNode[]` - Process nodes
- `edges: ProcessEdge[]` - Process edges

**Returns**: `Promise<SimulationState>` - Initialized simulation state with node states

**Purpose**: Initializes simulation state for all nodes. **Feed nodes are initialized first** to ensure reactors have proper inlet properties during initialization. For reactors, initializes holdup; for other nodes, uses calculated outlet properties.

**Key Functions Called**:
- `calculateFeed()` - Calculates feed outlet properties (for feed nodes, initialized first)
- `initializeHoldup()` - Initializes reactor holdup (for reactor nodes, uses feed states)
- `calculateMolarFlows()` - Converts inlet properties to molar flows
- `calculateOutletFlowsFromHoldup()` - Calculates outlet properties from holdup

### `initializeHoldup()`

**Location**: `app/lib/calculations/Reactor/dynamic/reactorDynamic.ts`

**Parameters**:
- `data: ReactorComponentData` - Reactor component data
- `inletProperties: InletProperties[]` - Inlet properties (for steady-state mode)
- `compounds: Map<string, Compound>` - Compound data

**Returns**: `Promise<{ holdup: Map<string, number>; temperature: number }>`

**Purpose**: Initializes reactor holdup based on initialization mode:
- **Empty mode** (`'empty'`): `N_i(0) = C_i,inlet · V` (inlet composition), `T(0) = T_inlet`, `P(0) = P_inlet`
  - Initializes with inlet composition to avoid discontinuity and numerical issues from zero holdup
- **Prefilled mode** (`'prefilled'`): `N_i(0) = N_i,initial`, `T(0) = T_initial`
- **Steady-state mode** (`'steady-state'`): Uses `relaxToSteadyState()` for dynamic relaxation to steady-state

**Key Functions Called**:
- `calculateMolarFlows()` - Converts inlet properties to molar flows
- `relaxToSteadyState()` - Dynamic relaxation to steady-state (for steady-state mode)

### `relaxToSteadyState()`

**Location**: `app/lib/calculations/Reactor/dynamic/reactorDynamic.ts`

**Parameters**:
- `data: ReactorComponentData` - Reactor component data
- `inletProperties: InletProperties[]` - Inlet properties
- `compounds: Map<string, Compound>` - Compound data
- `maxSteps: number` - Maximum number of steps (default 1000)
- `dampingFactor: number` - Damping factor for derivatives (default 0.1)

**Returns**: `Promise<{ holdup: Map<string, number>; temperature: number }>`

**Purpose**: Relaxes reactor to steady-state using dynamic simulation with damping. This ensures model consistency between initialization and simulation.

**Algorithm**:
1. Initializes with empty holdup
2. Creates derivative function with damping (multiplies derivatives by `dampingFactor`)
3. Integrates step-by-step using RK4 with constraint application
4. Detects steady-state using derivative norm tolerance (`STEADY_STATE_TOLERANCE = 1e-6`)
5. Requires persistence (`STEADY_STATE_PERSISTENCE = 10` consecutive steps)
6. Returns final holdup and temperature after relaxation

**Key Functions Called**:
- `calculateReactorDerivatives()` - Calculates derivatives
- `integrateStepRK4()` - RK4 integration with constraints
- `applyReactorConstraints()` - Applies physical constraints
- `calculateDerivativeNorm()` - Calculates derivative norm for steady-state detection

### `applyReactorConstraints()`

**Location**: `app/lib/calculations/Reactor/dynamic/reactorDynamic.ts`

**Parameters**:
- `state: number[]` - State vector `[N₁, N₂, ..., Nₙ, T]`
- `speciesList: string[]` - List of species names (same order as state)
- `minTemperature: number` - Minimum temperature (K, default `MIN_TEMPERATURE = 250`)
- `maxTemperature: number` - Maximum temperature (K, default `MAX_TEMPERATURE = 2000`)

**Returns**: `number[]` - Constrained state vector

**Purpose**: Applies physical constraints to reactor state:
- Enforces non-negative holdup: `N_i ≥ 0` for all species
- Enforces temperature bounds: `T_min ≤ T ≤ T_max`

**Usage**: Called after each integration step to maintain physical validity.

---

## Simulation Loop

### `simulationStep()`

**Location**: `app/lib/calculate.ts` (internal function)

**Parameters**: None (uses closure variables)

**Purpose**: Main simulation loop that:
1. Checks if simulation should continue
2. Updates each node in topological order
3. Updates simulation state and publishes updates
4. Advances time
5. Schedules next step using `requestAnimationFrame`

**Key Functions Called**:
- `updateReactor()` - Updates reactor nodes
- `calculateFeed()` - Calculates feed outlet properties
- `collectInletProperties()` - Collects inlet properties from upstream nodes
- `calculateOutlet()` - Calculates outlet node properties
- `updateSimulationState()` - Updates state and publishes (called immediately after each node update)
- `publishUpdates()` - Throttled publishing to UI

**Important**: Nodes are updated **immediately** after each calculation (not batched), so downstream nodes see fresh upstream values in the same step. This prevents reactors from seeing stale/zero inlet flows.

### `updateReactor()`

**Location**: `app/lib/calculate.ts` (internal function)

**Parameters**:
- `node: ProcessNode` - Reactor node to update
- `state: SimulationState` - Current simulation state
- `dt: number` - Time step (s)

**Returns**: `Promise<NodeState>` - Updated node state

**Purpose**: Updates a single reactor for one time step by:
1. Collecting inlet properties from upstream nodes
2. Calculating derivatives
3. Integrating one step using RK4
4. Calculating outlet properties from new holdup

**Key Functions Called**:
- `collectInletProperties()` - Collects inlet properties from upstream
- `calculateReactorDerivativesWrapper()` - Calculates time derivatives
- `integrateStepRK4()` - RK4 integration step
- `calculateOutletFlowsFromHoldup()` - Calculates outlet properties

### `collectInletProperties()`

**Location**: `app/lib/calculate.ts` (internal function)

**Parameters**:
- `node: ProcessNode` - Node to collect inlets for
- `state: SimulationState` - Current simulation state

**Returns**: `InletProperties[]` - Array of inlet properties from upstream nodes

**Purpose**: Collects inlet properties from all upstream nodes connected to this node's inlets.

### `calculateReactorDerivativesWrapper()`

**Location**: `app/lib/calculations/Reactor/dynamic/reactorDynamic.ts`

**Parameters**:
- `data: ReactorComponentData` - Reactor component data (includes current holdup)
- `inletProperties: InletProperties[]` - Inlet properties
- `t: number` - Current time (s)

**Returns**: `Promise<number[]>` - Time derivatives `[dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]`

**Purpose**: Wrapper that validates volume parameter and prepares data for derivative calculation.

**Key Functions Called**:
- `calculateMolarFlows()` - Converts inlet properties to molar flows
- `calculateReactorDerivatives()` - Calculates derivatives

### `calculateReactorDerivatives()`

**Location**: `app/lib/calculations/Reactor/dynamic/reactorDerivatives.ts`

**Parameters**:
- `t: number` - Current time (s)
- `state: number[]` - State vector `[N₁, N₂, ..., Nₙ, T]`
- `reaction: Reaction | null` - Reaction data
- `inletMolarFlows: Map<string, number>` - Inlet molar flows (mol/s)
- `inletTemperature: number` - Inlet temperature (K)
- `volume: number` - Reactor volume (m³)
- `pressure: number` - Reactor pressure (Pa)
- `thermalMass: number` - Reactor wall + internals heat capacity (J/K), default 0
- `heatExchangeUA: number` - Heat transfer coefficient × area (W/K), default 0
- `environmentTemperature: number` - Environment/jacket temperature (K), default 300
- `compounds: Map<string, Compound>` - Compound data

**Returns**: `number[]` - Derivative vector `[dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]`

**Purpose**: Calculates time derivatives for reactor ODE system:
- Material balance: `dN_i/dt = F_i,in - F_i,out + ν_i · r · V`
- Energy balance: `dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn + Q̇_heat] / (Σ N_i Cp_i + C_wall)`
  - `Q̇_heat = UA · (T_env - T)` (heat exchange with environment)
  - `C_wall = thermalMass` (thermal mass of reactor wall + internals)

**Key Functions Called**:
- `calculateArrheniusRateConstant()` - Calculates `k(T) = k0 · exp(-Ea / (R·T))`
- `calculateReactionRate()` - Calculates reaction rate `r = k(T) · drivingForce(C, T)`
- `getReactionKinetics()` - Extracts kinetics parameters

### `integrateStepRK4()`

**Location**: `app/lib/math/odeSolver.ts`

**Parameters**:
- `derivatives: (t: number, state: number[]) => number[]` - Derivative function
- `t: number` - Current time (s)
- `state: number[]` - Current state vector
- `dt: number` - Time step (s)
- `constraints?: (state: number[]) => number[]` - Optional constraint function

**Returns**: `number[]` - New state vector after one RK4 step

**Purpose**: Performs one step of RK4 (Runge-Kutta 4th order) integration:
```
k1 = dt · f(t, y)
k2 = dt · f(t + dt/2, y + k1/2)
k3 = dt · f(t + dt/2, y + k2/2)
k4 = dt · f(t + dt, y + k3)
y_new = y + (k1 + 2·k2 + 2·k3 + k4) / 6
```

**Constraint Application**: If `constraints` function is provided, it is applied after the RK4 step to enforce physical bounds (e.g., non-negative holdup, temperature bounds).

### `calculateOutletFlowsFromHoldup()`

**Location**: `app/lib/calculations/Reactor/dynamic/reactorDynamic.ts`

**Parameters**:
- `holdup: Map<string, number>` - Moles of each species in reactor (mol)
- `volume: number` - Reactor volume (m³)
- `temperature: number` - Reactor temperature (K)
- `pressure: number` - Reactor pressure (Pa)

**Returns**: `{ outletFlows: Map<string, number>; volumetricFlowOut: number }` - Outlet molar flows (mol/s) and volumetric flow (m³/s)

**Purpose**: Calculates outlet molar flows using ideal gas law for volumetric flow:
- `V̇_out = (Σ N_i) · R · T / P` (ideal gas law from total moles in reactor)
- `F_i,out = C_i · V̇_out = (N_i / V) · V̇_out`
- Naturally handles empty reactor startup: when `N_total = 0`, `V̇_out = 0` → `F_i,out = 0`

### `updateSimulationState()`

**Location**: `app/lib/simulationState.ts`

**Parameters**:
- `state: SimulationState` - Current simulation state
- `nodeUpdates: Map<string, NodeState>` - Map of node ID to updated node state

**Returns**: `SimulationState` - Updated simulation state

**Purpose**: Updates simulation state and publishes updates to subscribers via `simulationSubscription.publish()`.

**Key Functions Called**:
- `simulationSubscription.publish()` - Publishes updates to subscribers

### `publishUpdates()`

**Location**: `app/lib/calculate.ts` (internal function)

**Parameters**: None (uses closure variables)

**Purpose**: Throttled publishing of updates to UI (~60 FPS). Publishes all pending node updates and calls `onUpdate` callback for simulation state (isRunning, isPaused, time).

**Key Functions Called**:
- `simulationSubscription.publish()` - Publishes node updates
- `onUpdate()` - UI callback for simulation state

---

## Mathematical Equations

### State Vector

The reactor state is represented as a vector:

```
state = [N₁, N₂, ..., Nₙ, T]
```

Where:
- `N₁, N₂, ..., Nₙ`: Moles of each species in reactor (mol)
- `T`: Reactor temperature (K)

### Material Balance (for each species i)

**Equation**:
```
dN_i/dt = F_i,in - F_i,out + ν_i · r · V
```

**Key Variables**:
- `F_i,in`: Inlet molar flow of species i (mol/s)
- `F_i,out`: Outlet molar flow of species i (mol/s) = `(N_i / V) · V̇_out`
- `ν_i`: Stoichiometric coefficient (negative for reagents, positive for products)
- `r`: Reaction rate (mol/(m³·s))
- `V`: Reactor volume (m³) - **FIXED**, not calculated from state
- `C_i`: Concentration of species i (mol/m³) = `N_i / V`
- `V̇_out`: Outlet volumetric flow (m³/s) = `(Σ N_i) · R · T / P`

**Calculation Steps** (in `calculateReactorDerivatives()`):
1. Calculate concentrations: `C_i = N_i / V`
2. Calculate outlet volumetric flow: `V̇_out = (Σ N_i) · R · T / P`
3. Calculate outlet flows: `F_i,out = C_i · V̇_out`
4. Calculate reaction rate: `r = k(T) · drivingForce(C, T)` where `k(T) = k0 · exp(-Ea / (R·T))`
5. Calculate material balance derivative: `dN_i/dt = F_i,in - F_i,out + ν_i · r · V`

### Energy Balance

**Equation**:
```
dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn] / (Σ N_i Cp_i)
```

**Key Variables**:
- `Ḣ_in`: Inlet enthalpy flow (J/s) = `Σ(F_i,in · Cp_i · T_in)`
- `Ḣ_out`: Outlet enthalpy flow (J/s) = `Σ(F_i,out · Cp_i · T)`
- `Q̇_rxn`: Reaction heat generation (J/s) = `(-ΔH_rxn) · r · V`
- `Q̇_heat`: Heat exchange with environment (J/s) = `UA · (T_env - T)`
- `Σ N_i Cp_i + C_wall`: Total heat capacity (J/K)
- `Cp_i`: Heat capacity of species i (J/(mol·K))
- `C_wall`: Thermal mass of reactor wall + internals (J/K)

**Calculation Steps** (in `calculateReactorDerivatives()`):
1. Calculate inlet enthalpy: `Ḣ_in = Σ(F_i,in · Cp_i · T_in)`
2. Calculate outlet enthalpy: `Ḣ_out = Σ(F_i,out · Cp_i · T)`
3. Calculate reaction heat: `Q̇_rxn = (-ΔH_rxn) · r · V`
4. Calculate heat exchange: `Q̇_heat = UA · (T_env - T)` (optional, defaults to 0)
5. Calculate total heat capacity: `Σ N_i Cp_i + C_wall` (includes thermal mass)
6. Calculate temperature derivative: `dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn + Q̇_heat] / (Σ N_i Cp_i + C_wall)`
7. Clamp to prevent numerical instability: `|dT/dt| ≤ MAX_DT_DT` (100 K/s)

---

## Pub/Sub System

### Architecture

The pub/sub system (`app/lib/simulationSubscription.ts`) decouples the simulation engine from UI components, enabling real-time updates without tight coupling.

**Key Components**:

1. **SimulationSubscription Class**: Singleton pub/sub manager
2. **NodeState Interface**: Standardized state format for each node
3. **Subscribe/Publish Pattern**: Components subscribe to node IDs, simulation publishes updates

### `SimulationSubscription.subscribe()`

**Location**: `app/lib/simulationSubscription.ts`

**Parameters**:
- `nodeId: string` - Node ID to subscribe to
- `callback: (data: NodeState) => void` - Callback function called when node state updates

**Returns**: `() => void` - Unsubscribe function

**Purpose**: Subscribes a callback to receive updates for a specific node ID. Returns an unsubscribe function for cleanup.

### `SimulationSubscription.publish()`

**Location**: `app/lib/simulationSubscription.ts`

**Parameters**:
- `nodeId: string` - Node ID to publish update for
- `data: NodeState` - Node state data

**Returns**: `void`

**Purpose**: Publishes an update for a specific node ID, notifying all subscribers by calling their callback functions.

### NodeState Interface

**Location**: `app/lib/simulationSubscription.ts`

**Definition**:
```typescript
interface NodeState {
  holdup?: Map<string, number>; // species → moles in reactor (mol)
  temperature: number; // Reactor temperature (K)
  outletProperties: OutletProperties; // Temperature, pressure, flow, concentrations
  derivatives?: number[]; // [dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt] for steady-state detection
}
```

**OutletProperties** (`app/types/process.ts`):
```typescript
interface OutletProperties {
  temperature: number; // K
  pressure: number; // Pa
  flow: number; // kg/s (mass flow)
  concentrations: Array<{
    substance: string;
    value: number; // mole fraction
    unit: 'fraction' | 'mol/L' | 'mol%';
  }>;
}
```

---

## Data Flow to UI

### Complete Flow

```
1. Simulation Step (calculate.ts)
   └─> updateReactor() → calculateReactorDerivativesWrapper()
       └─> calculateReactorDerivatives() → derivatives [dN₁/dt, ..., dT/dt]
       └─> integrateStepRK4() → new state [N₁, ..., T]
       └─> calculateOutletFlowsFromHoldup() → outletProperties
       └─> Returns NodeState { holdup, temperature, outletProperties }

2. updateSimulationState() (simulationState.ts)
   └─> simulationSubscription.publish(nodeId, nodeState)

3. SimulationSubscription.publish() (simulationSubscription.ts)
   └─> Calls all subscriber callbacks for nodeId

4. UI Components Receive Updates
   ├─> ProcessNode (app/components/ProcessNode.tsx)
   │   └─> Updates simulationState → displays T, y
   ├─> DynamicSimulationDialog (app/components/Reactor/DynamicSimulationDialog.tsx)
   │   └─> Updates currentState → displays values and graphs
   └─> TimeSeriesGraph (app/components/Reactor/TimeSeriesGraph.tsx)
       └─> Extracts variables from NodeState → plots time series
```

### UI Component Subscription Pattern

**ProcessNode Component** (`app/components/ProcessNode.tsx`):
- **Subscribes**: `simulationSubscription.subscribe(nodeId, callback)`
- **Updates**: Local state with temperature and component fractions
- **Displays**: Current temperature and concentrations on node

**DynamicSimulationDialog Component** (`app/components/Reactor/DynamicSimulationDialog.tsx`):
- **Subscribes**: `simulationSubscription.subscribe(nodeId, callback)`
- **Updates**: Local state with full NodeState
- **Displays**: Current values panel and time series graphs

**TimeSeriesGraph Component** (`app/components/Reactor/TimeSeriesGraph.tsx`):
- **Subscribes**: `simulationSubscription.subscribe(nodeId, callback)`
- **Updates**: Extracts specific variables (temperature, concentrations) from NodeState
- **Displays**: Time series plots

### Update Frequency

- **Simulation Step**: Runs at `dt = 0.01 s` (100 Hz)
- **UI Updates**: Throttled to `THROTTLE_INTERVAL = 1000/60 ms` (~60 FPS)
- **Graph Updates**: Same throttled rate, ensuring smooth visualization

---

## Key Design Principles

1. **Decoupling**: Pub/sub system separates simulation engine from UI
2. **Efficiency**: Throttled updates prevent UI overload while maintaining responsiveness
3. **Topological Order**: Nodes updated in dependency order (feed → reactor → outlet)
4. **Immediate State Updates**: Each node update is applied immediately so downstream nodes see fresh values in the same step (prevents stale/zero inlet flows)
5. **State Consistency**: All state updates go through `updateSimulationState()` which publishes atomically
6. **Error Handling**: Subscription callbacks wrapped in try-catch to prevent one error from breaking all subscribers
7. **Physical Constraints**: State constraints applied after each integration step to maintain physical validity
8. **Smooth Startup**: Empty mode initializes with inlet composition (`N_i(0) = C_i,inlet · V`) to avoid discontinuity and numerical issues
9. **Thermal Properties**: Optional thermal mass and heat exchange support for realistic reactor modeling
10. **Steady-State Initialization**: Dynamic relaxation ensures model consistency between initialization and simulation

---

## Summary

The dynamic simulation system:

1. **Initializes** reactor holdup and state from initial conditions
2. **Integrates** ODEs using RK4 to advance time step by step
3. **Calculates** derivatives using material and energy balance equations
4. **Publishes** state updates via pub/sub system
5. **Updates** UI components in real-time through subscriptions

This architecture enables:
- ✅ Real-time visualization of reactor state
- ✅ Multiple UI components viewing the same data
- ✅ Decoupled simulation and UI code
- ✅ Efficient updates (throttled to ~60 FPS)
- ✅ Easy addition of new UI components without modifying simulation code
