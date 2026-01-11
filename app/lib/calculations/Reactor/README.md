# Reactor Calculation Module

This module implements a physically correct CSTR (Continuous Stirred-Tank Reactor) model with Arrhenius kinetics, iterative material balance solving, and energy balance. The code is organized into focused modules for maintainability and clarity.

## Modeling Assumptions

### Steady-State Assumptions
- **Non-isothermal CSTR**: Temperature is calculated from energy balance (not fixed)
- **Single CSTR**: Perfect mixing, steady-state operation
- **Ideal gas**: Volumetric flow calculated using ideal gas law: `V̇ = F_total · R · T / P`
- **No shaft work**: No mechanical work input/output
- **Negligible KE/PE**: Kinetic and potential energy changes are negligible
- **Steady state**: All time derivatives are zero
- **Temperature-independent Cp**: Heat capacities assumed constant (approximation)
- **Constant reaction enthalpy**: `ΔH_rxn ≈ deltaH_ref` (evaluated at reference temperature)

### Dynamic Simulation Assumptions
- **Fixed reactor volume**: Volume V is FIXED and REQUIRED (not calculated from state)
- **Fixed pressure**: Pressure P is FIXED (not calculated from state)
- **Outlet flow from ideal gas law**: `V̇_out = (Σ N_i · R · T) / P`, then `F_i,out = C_i · V̇_out`
  - Naturally handles empty reactor startup: when `N_total = 0`, `V̇_out = 0` → `F_i,out = 0`
  - No residence time parameter needed for dynamic simulation
- **Perfect mixing**: CSTR assumption (well-mixed tank, outlet composition equals reactor composition)
- **Time-dependent**: Holdup N_i and temperature T vary with time
- **Thermal properties** (optional):
  - `thermalMass` (C_wall): Reactor wall + internals heat capacity (J/K), default 0
  - `heatExchangeUA` (UA): Heat transfer coefficient × area (W/K), default 0
  - `environmentTemperature` (T_env): Environment/jacket temperature (K), default 300 K
- **Energy balance includes heat exchange**: `dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn + Q̇_heat] / (Σ N_i Cp_i + C_wall)`

## File Structure

### `reactor.ts` - Orchestration Module
**Purpose**: Main entry point and orchestration layer for reactor calculations. Delegates to specialized modules.

**Key Exports**:
- `calculateReactor()` - Steady-state calculation (re-exported from `reactorSteadyState.ts`)
- `calculateOutletFlowsFromHoldup()` - Dynamic outlet flow calculation (re-exported from `dynamic/reactorDynamic.ts`)
- `initializeHoldup()` - Holdup initialization (re-exported from `dynamic/reactorDynamic.ts`)
- `calculateReactorDerivativesWrapper()` - Derivative wrapper (re-exported from `dynamic/reactorDynamic.ts`)
- `integrateReactor()` - ODE integration (re-exported from `dynamic/reactorDynamic.ts`)
- `calculateMolarFlows()` - Shared utility (re-exported from `reactorUtils.ts`)

**Types**:
- `ReactorOutletProperties` - Extended outlet properties with conversion and balances

---

### `reactorSteadyState.ts` - Steady-State Calculations
**Purpose**: Handles steady-state CSTR calculations including material/energy balances and conversion.

**Key Functions**:
- `calculateReactor()` - Main async function that calculates reactor outlet properties
  - Aggregates inlet properties (temperature, pressure, flow, concentrations)
  - Calculates molar flows from all inlets
  - Determines reactor operating conditions
  - Calls helper modules to calculate reaction rates and conversion
  - Computes outlet concentrations and molar flows
  - Returns `ReactorOutletProperties` including conversion

**Dependencies**: Uses `reactionRate`, `cstrSolver`, `reactorHelpers`, `reactorUtils`

---

### `dynamic/` - Dynamic Simulation Module
**Purpose**: Handles time-dependent reactor simulation including holdup tracking, ODE integration, and time derivatives.

**Location**: `app/lib/calculations/Reactor/dynamic/`

**Files**:
- `reactorDynamic.ts` - Main dynamic simulation orchestration
- `reactorDerivatives.ts` - ODE derivative calculations
- `README.md` - Detailed algorithm documentation and debugging guide

**Key Functions** (from `reactorDynamic.ts`):
- `calculateOutletFlowsFromHoldup(holdup, volume, temperature, pressure)` - Calculates outlet molar flows from holdup using ideal gas law
  - Returns: `{ outletFlows: Map<string, number>, volumetricFlowOut: number }`
  - Formula: `V̇_out = (Σ N_i · R · T) / P`, then `F_i,out = C_i · V̇_out = (N_i / V) · V̇_out`
  - Handles empty reactor naturally: `N_total = 0` → `V̇_out = 0` → `F_i,out = 0`
  
- `applyReactorConstraints(state, speciesList, minTemperature, maxTemperature)` - Applies physical constraints to state vector
  - Enforces non-negative holdup: `N_i ≥ 0` for all species
  - Enforces temperature bounds: `T_min ≤ T ≤ T_max`
  - Returns constrained state vector
  - Used after each integration step to maintain physical validity
  
- `initializeHoldup()` - Initializes reactor holdup from initial conditions
  - Modes: `'empty'`, `'prefilled'`, `'steady-state'`
  - Empty: N_i(0) = C_i,inlet · V (inlet composition), T(0) = T_inlet, P(0) = P_inlet
    - Initializes with inlet composition to avoid discontinuity and numerical issues
  - Prefilled: N_i(0) = N_i,initial, T(0) = T_initial
  - Steady-state: Uses `relaxToSteadyState()` for dynamic relaxation to steady-state
  
- `relaxToSteadyState()` - Relaxes reactor to steady-state using dynamic simulation with damping
  - Runs dynamic simulation with damping factor (default 0.1)
  - Detects steady-state using derivative norm tolerance (`STEADY_STATE_TOLERANCE = 1e-6`)
  - Requires persistence (`STEADY_STATE_PERSISTENCE = 10` consecutive steps)
  - Applies constraints after each step via `applyReactorConstraints()`
  - Returns final holdup and temperature after relaxation
  - Falls back to empty mode if relaxation fails
  
- `calculateReactorDerivativesWrapper()` - Wrapper that validates volume and prepares data for derivative calculation
  - Validates volume parameter (required)
  - Validates thermal properties (thermalMass, heatExchangeUA, environmentTemperature)
  - Gets current holdup from reactor data
  - Calls `reactorDerivatives.calculateReactorDerivatives()`
  
- `integrateReactor()` - Integrates reactor forward in time using RK4 ODE solver
  - Validates volume parameter (required)
  - Initializes holdup if needed
  - Creates derivative function closure
  - Integrates using fixed-step RK4 from `math/odeSolver`
  - Returns time series: `{ t: number[], holdup: Map<string, number>[], temperature: number[] }`

**Key Functions** (from `reactorDerivatives.ts`):
- `calculateReactorDerivatives()` - Calculates time derivatives for ODE system
  - Material balance: `dN_i/dt = F_i,in - F_i,out + ν_i · r · V`
  - Energy balance: `dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn + Q̇_heat] / (Σ N_i Cp_i + C_wall)`
  - Includes thermal properties: `Q̇_heat = UA · (T_env - T)`, `C_wall = thermalMass`
  - Clamps temperature derivative: `|dT/dt| ≤ MAX_DT_DT` (100 K/s)

**Dependencies**: 
- Uses `math/odeSolver.ts` for RK4 integration
- Uses `reactorUtils.ts` for molar flow calculations
- Uses `reactorSteadyState.ts` for steady-state initialization
- Uses `reactionRate.ts` and `constants.ts` from parent directory

**Status**: ✅ Phases 1-3 complete (ODE infrastructure, holdup/state, dynamic calculation)
**Status**: ✅ Steady-state initialization via dynamic relaxation implemented
**Status**: ✅ State constraints and thermal properties implemented
**Planned**: Phases 4-6 (process-wide simulation, UI integration, automatic steady-state detection during simulation)

**Documentation**: See `dynamic/README.md` for detailed algorithm explanation and debugging guide.

---

### `reactorUtils.ts` - Shared Utilities
**Purpose**: Provides shared utility functions used by both steady-state and dynamic calculations.

**Key Functions**:
- `calculateMolarFlows()` - Converts inlet mass flows and concentrations (treated as mole fractions) to molar flows (mol/s) per species
  - Uses Option B approach: treats concentrations as relative ratios/mole fractions
  - Calculates mixture MW: `MW_mix = Σ(y_i × MW_i)`
  - Calculates total molar flow: `ṅ_total = ṁ / MW_mix`
  - Calculates species molar flows: `ṅ_i = y_i × ṅ_total`
  - **Single source of truth**: All volumetric flows use ideal gas law (no density-based calculations)

**Usage**: Called by both `reactorSteadyState.ts` and `reactorDynamic.ts`

---

### `reactionRate.ts` - Reaction Rate Dispatcher
**Purpose**: Dispatcher interface that routes to appropriate rate calculation module based on reaction kinetics mode.

**Key Functions**:
- `calculateArrheniusRateConstant(k0, Ea, T)` - Calculates temperature-dependent rate constant (shared utility)
  - Formula: `k(T) = k0 * exp(-Ea / (R*T))`
  - Units: Returns rate constant with same units as k0: (mol/m³)^(1-n)/s where n is total reaction order
  
- `calculateReactionRate(kT, reaction, concentrations, T)` - **Dispatcher function** that routes to mode-specific rate calculation
  - Determines mode from `reaction.kineticsMode` (default: `"irreversible"`)
  - Routes to:
    - `"irreversible"` → `kineticRate.ts` (irreversible power-law)
    - `"reversible"` → `equilibriumRate.ts` (reversible power-law with van't Hoff)
  - Validates reversible mode requirements and falls back to irreversible mode if invalid
  - Units: Returns rate in mol/(m³·s)
  
- `getReactionKinetics(reaction)` - Extracts kinetics parameters (shared utility)
  - Returns: `{ k0, Ea, orders }`
  - Requires `k0` (pre-exponential factor)
  - Falls back to stoichiometry if `orders` not provided (with warning)

**Usage**: Called by `cstrSolver.ts` to calculate reaction rates during iterative solving.

---

### `kineticRate.ts` - Irreversible Rate Calculations
**Purpose**: Handles irreversible power-law rate expressions for irreversible reaction mode.

**Key Functions**:
- `calculateKineticDrivingForce(reaction, concentrations)` - Calculates irreversible driving force
  - Formula: `Π(C_i^order_i)` for reagents only
  - Units: Returns (mol/m³)^n where n = Σ(order_i)
  
- `calculateKineticRate(kT, reaction, concentrations)` - Calculates irreversible reaction rate
  - Formula: `r = k(T) * Π(C_i^order_i)`
  - Units: Returns rate in mol/(m³·s)
  - Uses reaction orders (NOT stoichiometric coefficients)

**Usage**: Called by `reactionRate.ts` dispatcher for `"irreversible"` mode.

---

### `equilibriumRate.ts` - Reversible Rate Calculations
**Purpose**: Handles reversible power-law rate expressions with equilibrium limitations using van't Hoff equation.

**Key Functions**:
- `calculateEquilibriumConstant(reaction, T)` - Calculates temperature-dependent equilibrium constant
  - Formula: `lnKeq(T) = lnKeq_ref - (ΔH° / R) * (1/T - 1/T_ref)` (van't Hoff equation)
  - Uses `deltaH_ref` for first-order approximation
  - Uses `T_ref_Keq` if provided, otherwise falls back to `T_ref`
  - Units: Returns Keq(T) (dimensionless)
  - Requires: `Keq_ref`, `deltaH_ref`, `T_ref_Keq` (or `T_ref`)
  
- `calculateEquilibriumDrivingForce(reaction, concentrations, T)` - Calculates reversible driving force
  - Formula: `Π(C_reactants^order) - Π(C_products^order) / Keq(T)`
  - Forward term: `Π(C_reactants^order_i)` using reagent orders
  - Reverse term: `Π(C_products^order_i) / Keq(T)` using product orders
  - Units: Returns driving force (mol/m³)^n
  
- `calculateEquilibriumRate(kT, reaction, concentrations, T)` - Calculates reversible reaction rate
  - Formula: `r = k(T) * [Π(C_reactants^order) - Π(C_products^order) / Keq(T)]`
  - Units: Returns rate in mol/(m³·s)
  - Rate goes to zero at equilibrium (forward = reverse)

**Usage**: Called by `reactionRate.ts` dispatcher for `"reversible"` mode.

**Reaction Mode Configuration**:
- Set `kineticsMode` in CSV: `"irreversible"` or `"reversible"`
- Reversible mode requires: `Keq_ref`, `deltaH_ref`, `T_ref_Keq` (or `T_ref`)

---

### `cstrSolver.ts` - CSTR Material and Energy Balance Solver
**Purpose**: Solves the CSTR material and energy balance equations iteratively using extent-of-reaction formulation to find conversion and outlet temperature.

**Key Functions**:
- `findLimitingReagent(reaction, molarFlows)` - Identifies the limiting reagent
  - Finds reagent with lowest molar flow/stoichiometric coefficient ratio
  - Uses molar flows (not concentrations) for physical correctness with multiple inlets
  - Returns: `{ reagent, index, coefficient, molarFlow }`
  
- `solveEnergyBalance(inletMolarFlows, outletMolarFlows, reaction, temperatureIn, compounds, reactionRate, volume)` - Solves energy balance
  - Solves: `Σ(F_i,in · Cp_i · T_in) - Σ(F_i,out · Cp_i · T) + (-ΔH_rxn) · r · V = 0`
  - **Important**: In `solveCSTRCoupled`, this is called with `r_eff = ξ/V` (not raw `r`) to maintain consistency with relaxed extent
  - Returns outlet temperature (K), clamped to minimum 250K
  - Requires reaction enthalpy data (`deltaH_ref`, `T_ref`) and compound heat capacities (`Cp`)
  
- `solveCSTRCoupled(reaction, inletMolarFlows, residenceTime, limitingReagent, limitingCoeff, temperatureIn, pressure, compounds)` - **Main coupled iterative solver (extent-based)**
  - Uses **extent-of-reaction ξ** (mol/s) as primary iteration variable
  - Material balance: `F_i,out = F_i,in + ν_i · ξ` (extent-based formulation)
  - Extent related to conversion: `ξ = X · F_LR,in / |ν_LR|` and `X = ξ · |ν_LR| / F_LR,in`
  - Solves CSTR energy balance simultaneously
  - Uses fixed-point iteration with under-relaxation for both extent (α = 0.1) and temperature (β = 0.2)
  - Limits per-iteration progress: `|Δξ| ≤ 0.05 * max(|ξ|, ξ_scale)` where `ξ_scale = F_LR,in / |ν_LR|`
  - Limits per-iteration temperature change: `|ΔT| ≤ 50 K` to prevent adiabatic runaway
  - Energy balance uses `r_eff = ξ/V` (not raw `r`) to maintain consistency with relaxed extent
  - Converges when extent change < 1e-6 * F_LR,in AND temperature change < 1e-3 K
  - Max iterations: 100
  - Returns: `{ conversion, outletTemperature }` (conversion clamped to [0,1] only at final return)
  - Volumetric flow updated each iteration: `V̇ = F_total · R · T / P` (ideal gas law)
  - Concentrations computed from molar flows: `C_i = max(F_i / V̇, 1e-6)` (floor prevents zero)
  - Negative molar flows clamped to zero before concentration calculation
  - Reaction rate: `r = k(T) · drivingForce(state)` where:
    - `k(T) = k0 · exp(-Ea/(R·T))` (Arrhenius)
    - `drivingForce` depends on kinetics mode:
      - Irreversible: `Π(C_i^order_i)` (reagents only)
      - Reversible: `Π(C_reactants^order) - Π(C_products^order) / Keq(T)`
  - Extent calculated from rate: `ξ = r · V` (mol/s)
  - Allows negative ξ (reverse reaction)

**Algorithm**:
1. Initialize: guess `ξ = 0` (no reaction), `T = T_in`
2. **Update outlet molar flows from extent**: `F_i,out = F_i,in + ν_i · ξ`
   - Reagents: `ν_i` is negative (coefficient negated)
   - Products: `ν_i` is positive
3. Compute `V̇` from total outlet molar flow (ideal gas law)
4. Compute concentrations: `C_i = max(F_i,out / V̇, 1e-6)` (with floor and negative flow clamping)
5. Compute `r(T, C)` using Arrhenius kinetics and mode-specific driving force
6. **Calculate new extent**: `ξ_calc = r · V`
7. **Limit per-iteration progress**: `|Δξ| ≤ 0.05 * max(|ξ|, ξ_scale)`
8. **Apply under-relaxation to extent**: `ξ_new = ξ_old + α · clamped(Δξ)`
9. **Rebuild outlet molar flows** using relaxed extent (critical for consistency)
10. Update `T` from energy balance using `r_eff = ξ/V` (not raw `r`) for consistency
11. Cap temperature change: `ΔT_clamped = clamp(ΔT, -50K, +50K)`
12. Apply relaxation to `T`: `T_new = T_old + β · ΔT_clamped` where β = 0.2
13. Check convergence: `|Δξ| < tol_ξ` AND `|ΔT| < tol_T`
13. Derive conversion for reporting: `X = ξ · |ν_LR| / F_LR,in`
14. Repeat until convergence

**Usage**: Called by `reactor.ts` after determining residence time and limiting reagent.

**Backward Compatibility**:
- `solveCSTRConversion()` - Deprecated isothermal version, calls `solveCSTRCoupled()` internally

---

### `reactorHelpers.ts` - Reactor Utility Functions
**Purpose**: Provides helper functions for reactor parameter handling.

**Key Functions**:
- `getResidenceTime(data, molarFlow, temperature, pressure, volumetricFlow?)` - Gets residence time from reactor parameters
  - First tries to get `residenceTime` parameter directly
  - If not available, calculates from `volume` and volumetric flow
  - Volumetric flow calculated using ideal gas law: `V = nRT/P` if not provided
  - Returns residence time in seconds, or 0 if cannot be determined
  - Logs warnings if neither parameter is set

**Usage**: Called by `reactor.ts` to determine residence time for conversion calculations.

---

## Data Flow

### Steady-State Calculation Flow

```
reactor.ts (orchestration)
  └─> reactorSteadyState.ts (calculateReactor)
      ├─> reactorUtils.ts (calculateMolarFlows)
      │   └─> Calculate molar flows from inlets
      ├─> Determine reactor inlet conditions (T_in, P)
      ├─> reactorHelpers.ts (getResidenceTime)
      │   └─> Get or calculate residence time
      ├─> cstrSolver.ts (findLimitingReagent)
      │   └─> Identify limiting reagent (from molar flows)
      └─> cstrSolver.ts (solveCSTRCoupled)
          ├─> Iteratively solve material and energy balances simultaneously (extent-based)
          ├─> Initialize: ξ = 0, T = T_in
          ├─> [Each iteration:]
          │   ├─> Update F_i,out = F_i,in + ν_i · ξ
          │   ├─> Compute V̇ = F_total · R · T / P
          │   ├─> Compute C_i = max(F_i,out / V̇, 1e-6)
          │   ├─> reactionRate.ts (getReactionKinetics) [called once]
          │   ├─> reactionRate.ts (calculateArrheniusRateConstant) [called each iteration]
          │   ├─> reactionRate.ts (calculateReactionRate) [dispatcher, called each iteration]
          │   │   └─> [Mode dispatch based on reaction.kineticsMode]
          │   │       ├─> irreversible → kineticRate.ts (calculateKineticRate)
          │   │       │   └─> calculateKineticDrivingForce → Π(C_i^order_i)
          │   │       └─> reversible → equilibriumRate.ts (calculateEquilibriumRate)
          │   │           ├─> calculateEquilibriumConstant
          │   │           │   └─> van't Hoff: lnKeq(T) = lnKeq_ref - (ΔH°/R)*(1/T - 1/Tref)
          │   │           └─> calculateEquilibriumDrivingForce
          │   │               └─> Π(C_reactants^order) - Π(C_products^order) / Keq(T)
          │   ├─> Calculate ξ_calc = r · V
          │   ├─> Limit progress: |Δξ| ≤ 0.05 * max(|ξ|, ξ_scale)
          │   ├─> Relax extent: ξ_new = ξ_old + α · clamped(Δξ)
          │   ├─> Rebuild F_i,out using relaxed ξ
          │   ├─> cstrSolver.ts (solveEnergyBalance) [called each iteration]
          │   ├─> Relax temperature: T_new = T_old + β · (T_calc - T_old)
          │   └─> Check convergence: |Δξ| < tol_ξ AND |ΔT| < tol_T
          └─> Returns: { conversion = ξ · |ν_LR| / F_LR,in, outletTemperature }
```

### Dynamic Simulation Flow

```
reactor.ts (orchestration)
  └─> dynamic/reactorDynamic.ts (integrateReactor)
      ├─> Validate volume parameter (required)
      ├─> initializeHoldup() [if not already initialized]
      │   ├─> reactorUtils.ts (calculateMolarFlows)
      │   └─> reactorSteadyState.ts (calculateReactor) [for steady-state mode]
      ├─> Build initial state vector: [N₁, N₂, ..., Nₙ, T]
      ├─> Pre-load data (compounds, reactions, inlet conditions)
      ├─> Create derivative function closure
      │   └─> dynamic/reactorDerivatives.ts (calculateReactorDerivatives)
      │       ├─> Calculate concentrations: C_i = N_i / V
      │       ├─> Calculate outlet volumetric flow: V̇_out = (Σ N_i · R · T) / P
      │       ├─> Calculate outlet molar flows: F_i,out = C_i · V̇_out
      │       ├─> Calculate reaction rate: r = k(T) · drivingForce(C)
      │       ├─> Material balance: dN_i/dt = F_i,in - F_i,out + ν_i · r · V
      │       └─> Energy balance: dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn + Q̇_heat] / (Σ N_i Cp_i + C_wall)
      └─> math/odeSolver.ts (integrateRK4)
          └─> Fixed-step RK4 integration
              └─> Returns: { t: number[], holdup: Map<string, number>[], temperature: number[] }
```

## Dynamic Simulation Implementation Status

### ✅ Completed (Phases 1-3)

**Phase 1: Core ODE Infrastructure**
- Fixed-step RK4 ODE solver (`math/odeSolver.ts`)
- Derivative calculation extraction (`dynamic/reactorDerivatives.ts`)
- Web Worker infrastructure (`math/odeWorker.ts`, `math/odeWorkerWrapper.ts`) with main-thread fallback

**Phase 2: Reactor Holdup and State**
- Extended `ReactorComponentData` type with `holdup` and `initialConditions` fields
- Outlet flow coupling: `calculateOutletFlowsFromHoldup()` (in `dynamic/reactorDynamic.ts`)
- Holdup initialization: `initializeHoldup()` with three modes (empty, prefilled, steady-state)

**Phase 3: Dynamic Calculation Function**
- Derivative wrapper: `calculateReactorDerivativesWrapper()` (in `dynamic/reactorDynamic.ts`)
- Integration function: `integrateReactor()` (in `dynamic/reactorDynamic.ts`)
- Volume parameter validation (required and enforced)

### 🔄 Planned (Phases 4-6)

**Phase 4: Process-Wide Dynamic Simulation**
- Extend to multiple reactors
- Handle process topology and state propagation
- Subscription system for state updates

**Phase 5: UI Integration**
- Simulation controls (start/pause/resume/stop)
- Real-time node updates via subscription
- Time-series graph visualization

**Phase 6: Steady-State Detection**
- Automatic steady-state detection with hysteresis
- User feedback and notifications
- Performance optimizations

## Key Design Principles

1. **Separation of Concerns**: 
   - `reactor.ts` - Orchestration layer (thin, delegates to modules)
   - `reactorSteadyState.ts` - Steady-state calculations
   - `dynamic/reactorDynamic.ts` - Dynamic simulation orchestration
   - `dynamic/reactorDerivatives.ts` - ODE derivative calculations
   - `reactorUtils.ts` - Shared utilities

2. **Extent-of-Reaction Formulation**: Core iteration uses extent ξ (mol/s) as primary variable
   - Material balance: `F_i,out = F_i,in + ν_i · ξ`
   - Conversion is derived: `X = ξ · |ν_LR| / F_LR,in` (not iterated directly)
   - Required for gas-phase reactions with changing total moles (e.g., Haber-Bosch)
   - Allows negative ξ (reverse reaction)
   - Prevents bistable oscillation between X=0 and X=1
2. **Molar-Flow Formulation**: All balances use molar flows for physical correctness
   - Concentrations computed from molar flows: `C_i = max(F_i / V̇, 1e-6)` (with floor)
   - Negative flows clamped to zero before concentration calculation
   - Volumetric flow updated each iteration using ideal gas law
3. **Proper Units**: All rates in mol/(m³·s), concentrations in mol/m³, molar flows in mol/s, extent in mol/s, conversion dimensionless
4. **Coupled Solving**: Material and energy balances solved simultaneously
5. **Iterative Solving**: CSTR balances solved iteratively (not linear approximation)
6. **Numerical Stability**: 
   - Under-relaxation for both extent (α = 0.1) and temperature (β = 0.2)
   - Progress limiting: `|Δξ| ≤ 0.05 * max(|ξ|, ξ_scale)` prevents large jumps
   - Concentration floor (1e-6 mol/m³) prevents infinite equilibrium driving forces
   - Temperature clamped to minimum 250K
   - Conversion clamped to [0,1] only at final return (not during iteration)
7. **Separation of Concerns**: Each module has a single, focused responsibility
   - Rate calculations split by mode: `kineticRate.ts` (irreversible), `equilibriumRate.ts` (reversible)
   - `reactionRate.ts` serves as dispatcher interface
   - Steady-state and dynamic calculations separated into dedicated modules
   - Shared utilities extracted to avoid duplication
8. **Required Fields**: 
   - All reactions: `k0` (pre-exponential factor)
   - Reversible mode: `Keq_ref`, `deltaH_ref`, `T_ref_Keq` (or `T_ref`)
9. **Reaction Modes**: Two modes supported via CSV `kineticsMode` field:
   - `"irreversible"`: Irreversible power-law (default)
   - `"reversible"`: Reversible power-law with van't Hoff equilibrium constant

## Feed Input Interpretation (Option B: Mole Fractions)

**Critical**: Feed concentrations are treated as **mole fractions/ratios**, not absolute concentrations.

### How Feed Inputs Are Processed

1. **User Inputs**:
   - Mass flow: `ṁ` (kg/s)
   - Concentrations: Treated as relative ratios (e.g., 1 N2 mol/L, 3 H2 mol/L means 1:3 ratio = 25% N2, 75% H2)
   - Temperature: `T` (K)
   - Pressure: `P` (Pa)

2. **Molar Flow Calculation**:
   - Normalize concentrations to mole fractions: `y_i = ratio_i / Σ(ratio_i)`
   - Calculate mixture MW: `MW_mix = Σ(y_i × MW_i)`
   - Calculate total molar flow: `ṅ_total = ṁ / MW_mix`
   - Calculate species molar flows: `ṅ_i = y_i × ṅ_total`

3. **Volumetric Flow** (single source of truth):
   - `V̇ = ṅ_total × R × T / P` (ideal gas law)
   - **This is the only volumetric flow calculation** - no density-based fallbacks

4. **Concentrations** (derived, never user-defined):
   - `C_i = ṅ_i / V̇ = y_i × P / (R × T)`
   - Concentrations are automatically calculated from molar flows and ideal gas law

### Supported Concentration Units

- **mol/L or mol/m³**: Treated as relative ratios (normalized to mole fractions)
- **mol%**: Treated as mole fraction percentage (divided by 100)

### Why This Approach?

This eliminates the inconsistency where:
- ❌ Feed used density-based volumetric flow: `V̇ = ṁ / ρ` (ignored T, P)
- ❌ Reactor used ideal gas law: `V̇ = nRT/P` (used T, P)
- ❌ Result: Mismatched volumetric flows and concentrations

Now:
- ✅ Single volumetric flow calculation using ideal gas law
- ✅ Concentrations derived consistently from molar flows
- ✅ Pressure and temperature properly affect all calculations

## Important Notes for AI Agents

- **Extent-of-Reaction**: Solver uses extent ξ (mol/s) as primary iteration variable, not conversion X
  - Extent: `ξ = r · V` (from reaction rate)
  - Conversion derived: `X = ξ · |ν_LR| / F_LR,in`
  - Never clamp conversion during iteration (only at final return)
  - Allows negative ξ for reverse reactions
- **Reaction Orders ≠ Stoichiometry**: Always use `reaction.orders` if available, not stoichiometric coefficients
- **Stoichiometric Coupling**: Species balances: `F_i,out = F_i,in + ν_i · ξ` where:
  - For reagents: `ν_i` is negative (coefficient negated)
  - For products: `ν_i` is positive
- **CSTR Material Balance**: Must be solved iteratively because rate depends on outlet concentrations and temperature
- **Energy Balance**: Requires reaction enthalpy (`deltaH_ref`, `T_ref`) and compound heat capacities (`Cp`)
- **Units**: All internal calculations use SI units (mol/m³, mol/s, Pa, K, J/mol)
- **Conversion Calculation**: Derived from extent: `X = ξ · |ν_LR| / F_LR,in` (not calculated from flows during iteration)
- **Relaxation**: Under-relaxation applied to both extent (α = 0.1) and temperature (β = 0.2)
  - Extent: `ξ_new = ξ_old + α · clamped(Δξ)`
  - Temperature: `T_new = T_old + β · clamped(ΔT)` where `|ΔT| ≤ 50 K` per iteration
- **Energy Balance Consistency**: Energy balance uses `r_eff = ξ/V` (not raw `r`) to maintain consistency with relaxed extent
  - This prevents material-energy balance inconsistency that causes temperature runaway
- **Progress Limiting**: `|Δξ| ≤ 0.05 * max(|ξ|, ξ_scale)` prevents large per-iteration jumps
- **Flow Consistency**: After relaxing extent, outlet molar flows must be rebuilt before energy balance and convergence checks
- **Concentration Floor**: `C_i = max(F_i / V̇, 1e-6)` prevents zero concentrations and infinite equilibrium driving forces
- **Negative Flow Handling**: Negative molar flows clamped to zero before concentration calculation
- **Limiting Reagent**: Identified from molar flows, not concentrations: `F_i / |ν_i|`
- **Convergence Criteria**: Based on extent change (`|Δξ| < tol_ξ`) and temperature change (`|ΔT| < tol_T`), NOT conversion change
- **Reaction Modes**: 
  - Mode determined by `reaction.kineticsMode` (defaults to `"irreversible"` for backward compatibility)
  - Reversible mode requires `Keq_ref`, `deltaH_ref`, and `T_ref_Keq` (or `T_ref`)
  - Invalid reversible configuration falls back to irreversible mode with warning
- **Rate Calculation**: Always call `calculateReactionRate(kT, reaction, concentrations, T)` with temperature parameter
  - Dispatcher automatically routes to appropriate module based on mode
  - Temperature required for reversible mode (van't Hoff equation)
- **Equilibrium Constant**: Uses corrected van't Hoff equation: `lnKeq(T) = lnKeq_ref - (ΔH° / R) * (1/T - 1/T_ref)`
  - Keq clamped to [1e-20, 1e+20] for numerical stability
  - Temperature clamped to minimum 250K before Keq calculation
- **Dynamic Simulation** (see `dynamic/README.md` for detailed documentation):
  - Volume parameter is REQUIRED and ENFORCED (throws error if missing)
  - Volume V is FIXED throughout simulation (not calculated from state)
  - Pressure P is FIXED throughout simulation (not calculated from state)
  - Outlet flow from ideal gas law: `V̇_out = (Σ N_i · R · T) / P`, then `F_i,out = C_i · V̇_out`
  - Empty reactor startup: When `N_total = 0`, `V̇_out = 0` → all `F_i,out = 0` (no special handling needed)
  - No residence time parameter needed - outlet flow determined by reactor state
  - State vector: `[N₁, N₂, ..., Nₙ, T]` where Nᵢ are moles in reactor
  - Derivative vector: `[dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]`
  - Fixed-step RK4 integration with constraint application (adaptive/stiff solvers deferred to future phases)
  - ODE system: Material balance `dN_i/dt = F_i,in - F_i,out + ν_i · r · V` and energy balance `dT/dt = [Ḣ_in - Ḣ_out + Q̇_rxn + Q̇_heat] / (Σ N_i Cp_i + C_wall)`
  - Thermal properties: `thermalMass` (C_wall, J/K), `heatExchangeUA` (UA, W/K), `environmentTemperature` (T_env, K)
  - State constraints: `applyReactorConstraints()` enforces `N_i ≥ 0` and `T_min ≤ T ≤ T_max`
  - Steady-state initialization: `relaxToSteadyState()` uses dynamic relaxation with damping and steady-state detection
  - Steady-state detection: Uses derivative norm tolerance (`STEADY_STATE_TOLERANCE = 1e-6`) and persistence (`STEADY_STATE_PERSISTENCE = 10`)
