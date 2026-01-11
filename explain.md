# Dynamic Simulation Flow

## Overview

This document explains the flow of the dynamic simulation from button push to reactor updates.

## Main Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│ 1. USER ACTION: Button Push (SimulationControls.tsx)           │
└───────────────────────┬─────────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│ 2. handleSimulationStart (page.tsx:339)                         │
│    - Validates process                                           │
│    - Calls startDynamicSimulation()                              │
└───────────────────────┬─────────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│ 3. startDynamicSimulation (simulationController.ts:18)          │
│    - Creates SimulationController                                │
│    - Builds topology maps (inletToOutletMap, outletToNodeMap)    │
│    - Detects cycles                                              │
│    - Topologically sorts nodes                                  │
│    - Returns controller with: start, pause, resume, stop, reset │
└───────────────────────┬─────────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│ 4. controller.start() (simulationController.ts:228)            │
│    - Checks if already running                                   │
│    - If simulationState is null:                                │
│      └─> Calls initializeSimulationState()                      │
│    - Sets isRunning = true                                       │
│    - Calls simulationStep()                                     │
└───────────────────────┬─────────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│ 5. initializeSimulationState (simulationState.ts:51)            │
│                                                                  │
│    ┌──────────────────────────────────────────────────────────┐ │
│    │ FIRST PASS: Initialize Feed Nodes                       │ │
│    │ - Loop through all nodes                                 │ │
│    │ - For feed nodes:                                        │ │
│    │   └─> calculateFeed() → outletProperties                 │ │
│    │   └─> Store in nodeStates                                │ │
│    └──────────────────────────────────────────────────────────┘ │
│                        │                                         │
│                        ▼                                         │
│    ┌──────────────────────────────────────────────────────────┐ │
│    │ SECOND PASS: Initialize Reactors                         │ │
│    │ - Loop through all nodes                                  │ │
│    │ - For reactor nodes:                                      │ │
│    │                                                           │ │
│    │   1. Collect Inlet Properties:                            │ │
│    │      - Look up source nodes via inletToOutletMap         │ │
│    │      - Get outletProperties from nodeStates (feeds)       │ │
│    │        OR from node.data.calculated (fallback)            │ │
│    │      - Convert to InletProperties[]                       │ │
│    │                                                           │ │
│    │   2. Initialize Holdup:                                   │ │
│    │      - If reactorData.holdup exists: use it               │ │
│    │      - Otherwise:                                         │ │
│    │        └─> initializeHoldup(reactorData, inletProperties) │ │
│    │                                                           │ │
│    │   3. Calculate Outlet Properties:                        │ │
│    │      - From holdup using ideal gas law                    │ │
│    │      - Store in nodeStates                                │ │
│    └──────────────────────────────────────────────────────────┘ │
│                                                                  │
│    Returns: SimulationState with initialized nodeStates        │
└───────────────────────┬─────────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│ 6. initializeHoldup (reactorDynamic.ts:120)                     │
│    - Gets initialConditions.mode (default: 'empty')              │
│    - Mode 'empty':                                              │
│      └─> Calculates inlet temperature/pressure (weighted avg)   │
│      └─> Initializes holdup from inlet composition              │
│      └─> Sets temperature = inletTemperature                   │
│    - Mode 'prefilled':                                          │
│      └─> Uses provided initial holdup and temperature          │
│    - Mode 'steady-state':                                       │
│      └─> Calls relaxToSteadyState()                            │
│    - Returns: { holdup: Map, temperature: number }             │
└───────────────────────┬─────────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│ 7. simulationStep() (simulationController.ts:95)               │
│    - Runs in animation frame loop                               │
│    - Checks if running/paused                                   │
│    - Runs multiple steps per frame (up to maxStepsPerFrame)     │
│    - For each step:                                             │
│      └─> Loop through sortedNodes (topological order)           │
│          ├─> Feed nodes: calculateFeed() → update state         │
│          ├─> Reactor nodes: updateReactor() → update state      │
│          └─> Outlet nodes: calculateOutlet() → update state     │
│      └─> Advance time by dtSim                                  │
│    - Publish updates (throttled)                                │
│    - Schedule next frame                                        │
└───────────────────────┬─────────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────────┐
│ 8. updateReactor (reactorUpdater.ts:30)                        │
│    - Gets current holdup and temperature from state             │
│    - Collects inlet properties from upstream nodes             │
│    - Calculates derivatives using calculateReactorDerivatives()  │
│    - Validates mass conservation                                │
│    - Creates derivativesFn for ODE solver                       │
│    - Integrates one step:                                       │
│      └─> integrateStepRK4Adaptive()                            │
│          (NOT integrateReactor - that's a different function!)  │
│    - Extracts new holdup and temperature                        │
│    - Calculates outlet properties from new holdup               │
│    - Returns: { nodeState, newDtSim }                           │
└─────────────────────────────────────────────────────────────────┘
```

## Key Functions Explained

### `initializeHoldup`
**Location:** `app/lib/calculations/Reactor/dynamic/reactorDynamic.ts:120`

**Called from:** `initializeSimulationState` (line 132)

**Purpose:** Initializes the reactor's holdup (moles of each species) and temperature based on initial conditions mode.

**Modes:**
- `'empty'`: Initializes with inlet composition to avoid discontinuity
- `'prefilled'`: Uses provided initial holdup values
- `'steady-state'`: Relaxes to steady-state using dynamic simulation

**Issue:** When `totalFlow === 0`, it defaults to `DEFAULT_TEMPERATURE` (300 K) instead of using inlet temperature.

### `updateReactor`
**Location:** `app/lib/reactorUpdater.ts:30`

**Called from:** `simulationStep` (simulationController.ts:142)

**Purpose:** Updates a reactor for one time step by:
1. Collecting inlet properties from upstream nodes
2. Calculating derivatives (rate of change)
3. Integrating one step using adaptive RK4
4. Updating holdup and temperature
5. Calculating outlet properties

**Uses:** `integrateStepRK4Adaptive` (NOT `integrateReactor`)

### `integrateReactor`
**Location:** `app/lib/calculations/Reactor/dynamic/reactorDynamic.ts:563`

**Called from:** NOT used in dynamic simulation flow!

**Purpose:** Standalone function for integrating a single reactor over a time range. This is likely used in:
- ReactorResultsDialog (for plotting time series)
- DynamicSimulationDialog (for single-reactor simulations)
- Other analysis tools

**Note:** This is a different function from what's used in the main simulation loop.

## The Problem: Empty Inlet Properties

When you see:
```json
[
    {
        "temperature": 300,
        "pressure": 101325,
        "flow": 0,
        "concentrations": []
    }
]
```

This happens because:

1. **In `initializeSimulationState` (line 93-120):**
   - It tries to collect inlet properties from source nodes
   - For feeds: Gets from `nodeStates` (should work)
   - For other nodes: Falls back to `node.data.calculated` (might be empty)
   - If no source found or source has no outlet properties, creates empty inlet

2. **The issue:** When a reactor is initialized before its feed node has outlet properties, or when the connection isn't properly established, it gets empty inlet properties.

3. **Result:** `initializeHoldup` receives empty/zero-flow inlet properties, so it defaults to 300 K.

## Solution

The fix should be in `initializeSimulationState` to ensure:
1. Feed nodes are always initialized first (already done)
2. Reactors wait for their upstream nodes to be initialized
3. Better error handling when inlet properties are missing

Also, `initializeHoldup` should use inlet temperature even when flow is zero (if inlet properties exist).
