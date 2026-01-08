# Components and Parameters Architecture

This document explains how components and parameters work in the Cauldron process simulator. It serves as a reference for understanding the type system, parameter registry, and component architecture.

## Overview

The system uses a **centralized parameter registry** pattern where:
- Parameters are defined once in a central registry
- Components opt-in to which parameters they support
- Type safety is enforced at compile time
- The UI and solver both use the same parameter definitions
- **Unit-aware**: All parameters are stored as `unitmath` Unit objects, enabling automatic unit conversions

## Parameter Registry

### Core Concept

All parameters are defined in `app/types/parameters.ts` using a three-layer architecture:

1. **Parameter Keys** - Canonical string literals that identify parameters
2. **Parameter Definitions** - Metadata (label, unit, description) for each parameter
3. **Component Mapping** - Which components expose which parameters

### Parameter Keys

Parameter keys are defined as a TypeScript union type:

```typescript
type ParameterKey =
  | 'temperature'
  | 'pressure'
  | 'flow'
  | 'pressureDrop'
  | 'conversion'
  | 'residenceTime'
  | 'volume';
```

**Important:** These are the ONLY valid parameter keys in the system. Adding a new parameter requires:
1. Adding it to the `ParameterKey` union type
2. Adding its definition to `PARAMETER_DEFINITIONS`
3. Optionally adding it to `COMPONENT_PARAMETERS` for components that use it

### Parameter Definitions

Each parameter has metadata defined in `PARAMETER_DEFINITIONS`:

```typescript
const PARAMETER_DEFINITIONS: Record<ParameterKey, ParameterDefinition> = {
  temperature: {
    key: 'temperature',
    label: 'Temperature',
    unit: '°C',  // Legacy field (deprecated)
    displayUnit: 'degC',  // Default display unit for UI
    siUnit: 'K',  // SI base unit for calculations
    unitOptions: ['degC', 'degF', 'K'],  // Available units for user selection
    description: 'Operating temperature',
    editable: true,
  },
  // ... more parameters
};
```

This provides:
- **Single source of truth** - Temperature is defined once, not per component
- **UI consistency** - Labels and units are consistent everywhere
- **Unit awareness** - Parameters support multiple unit options with automatic conversion
- **SI base units** - Calculations use SI base units internally for consistency
- **Future extensibility** - Can add `editable: false` for calculated parameters later

**Unit Fields:**
- `displayUnit`: Default unit shown in the UI (e.g., `'degC'` for temperature)
- `siUnit`: SI base unit used internally for calculations (e.g., `'K'` for temperature)
- `unitOptions`: Array of units users can select from (e.g., `['degC', 'degF', 'K']`)

### Component Parameter Mapping

Components declare which parameters they support:

```typescript
const COMPONENT_PARAMETERS: Record<ComponentType, ParameterKey[]> = {
  feed: ['temperature', 'pressure', 'flow'],
  reactor: ['temperature', 'pressure', 'conversion', 'residenceTime', 'volume'],
  outlet: ['pressureDrop'],
};
```

**Key points:**
- A component can only use parameters listed in its array
- Multiple components can share the same parameter (e.g., `temperature`)
- The UI automatically filters available parameters based on component type

## Component Data Structure

### BaseComponentData

All components conform to `BaseComponentData`:

```typescript
import type { Unit } from '../lib/units';

type BaseComponentData = {
  componentType: 'feed' | 'reactor' | 'outlet';
  parameters: Partial<Record<ParameterKey, Unit>>;
  inlets: Port[];
  outlets: Port[];
  calculated: {
    outlets: Record<string, OutletProperties>;
  };
};
```

### Parameters Field

The `parameters` field uses `Partial<Record<ParameterKey, Unit>>`:

- **Type-safe**: Only valid `ParameterKey` values are allowed
- **Partial**: Not all parameters need to be set (hence `Partial<>`)
- **Unit-aware**: Values are `unitmath` Unit objects, not plain numbers
- **Immutable**: Unit objects are immutable - operations return new Unit objects

**Example:**
```typescript
import { unit } from '@/app/lib/units';

const feedData: FeedComponentData = {
  componentType: 'feed',
  parameters: {
    temperature: unit(25, 'degC'),  // ✅ Valid - Unit object with temperature
    pressure: unit(1, 'bar'),       // ✅ Valid - Unit object with pressure
    invalidKey: unit(5, 'm'),       // ❌ TypeScript error - not a ParameterKey
  },
  // ... rest of component data
};
```

**Unit Objects:**
- Created using `unit(value, unitString)` from `app/lib/units.ts`
- Store both the numeric value and the unit
- Support automatic unit conversions via `.to(targetUnit)`
- Extract numeric values using `.value` property

### Ports

Ports (inlets/outlets) are managed separately from parameters:

- **Created/removed**: Through React Flow connections (not in settings drawer)
- **Structure**: Each port has an `id`, `name`, and optional `calculated` properties
- **Purpose**: Represent connection points between components

## Helper Functions

### getEditableParameters()

Returns the list of editable parameters for a component:

```typescript
const params = getEditableParameters(node.data);
// Returns: ParameterDefinition[] for the component's type
```

**Usage in UI:**
- Settings drawer uses this to show available parameters
- Automatically filters based on component type

### getParameterValue()

Safely retrieves a parameter value as a Unit object:

```typescript
const temp = getParameterValue(node.data, 'temperature');
// Returns: Unit | undefined
```

**Benefits:**
- Type-safe key access
- Returns `undefined` if parameter not set (handles `Partial<>`)
- Returns Unit object with both value and unit information

### getParameterValueAsNumber()

Extracts the numeric value from a Unit object:

```typescript
const tempValue = getParameterValueAsNumber(node.data, 'temperature');
// Returns: number | undefined
```

**Usage:**
- Useful when you need just the numeric value for calculations
- Returns `undefined` if parameter not set

### setParameterValue()

Creates a new component data object with updated parameter:

```typescript
import { unit } from '@/app/lib/units';

const updated = setParameterValue(node.data, 'temperature', unit(100, 'degC'));
// Returns: BaseComponentData with updated parameters
```

**Note:** This is immutable - returns a new object, doesn't mutate the original.

### Unit Conversion Helpers (`app/lib/units.ts`)

The system provides unit conversion utilities:

```typescript
import { toSI, fromSI, unit } from '@/app/lib/units';

// Convert to SI base unit
const tempSI = toSI(unit(25, 'degC'), 'K');  // Returns Unit in Kelvin

// Convert from SI to target unit
const tempC = fromSI(tempSI, 'degC');  // Returns Unit in Celsius

// Extract numeric value
const value = tempSI.value;  // number | null
```

**Key Functions:**
- `toSI(value: Unit, baseUnit: string)`: Convert to SI base unit
- `fromSI(value: Unit, targetUnit: string)`: Convert from SI to target unit
- `add/subtract/multiply/divide`: Safe unit arithmetic
- `molarToMassFlow()`: Convert molar flow to mass flow
- `volumetricToMassFlow()`: Convert volumetric flow to mass flow

## Usage Examples

### In the Solver

```typescript
import { getParameterValue, getParameterDefinition } from '@/app/types/parameters';
import { toSI } from '@/app/lib/units';

function calculateProcess(nodes: ProcessNode[]): CalculationResult {
  return nodes.reduce((result, node) => {
    // Get parameter as Unit object
    const tempParam = getParameterValue(node.data, 'temperature');
    
    // Convert to SI base unit for calculations
    let outletTemp = 0;
    if (tempParam) {
      const tempDef = getParameterDefinition('temperature');
      const tempSI = toSI(tempParam, tempDef.siUnit);
      outletTemp = tempSI.value ?? 0;  // Extract numeric value
    }
    
    // Same for pressure
    const pressureParam = getParameterValue(node.data, 'pressure');
    let outletPressure = 0;
    if (pressureParam) {
      const pressureDef = getParameterDefinition('pressure');
      const pressureSI = toSI(pressureParam, pressureDef.siUnit);
      outletPressure = pressureSI.value ?? 0;
    }
    
    result[node.id] = {
      outlets: {
        [node.data.outlets[0].id]: {
          temperature: outletTemp,  // Numbers in SI base units
          pressure: outletPressure,
          flow: 0,
        },
      },
    };
    
    return result;
  }, {} as CalculationResult);
}
```

**Key Points:**
- Parameters are stored as Unit objects
- Convert to SI base units using `toSI()` before calculations
- Extract numeric values using `.value` property
- Calculated results (`OutletProperties`) remain as numbers (SI base units)

### In the UI (Settings Drawer)

```typescript
import { unit } from '@/app/lib/units';
import { getEditableParameters, getParameterDefinition } from '@/app/types/parameters';

// Get available parameters for this component
const editableParams = getEditableParameters(nodeData);

// Render dropdown with available parameters
editableParams.map(param => (
  <option key={param.key} value={param.key}>
    {param.label} ({param.displayUnit})
  </option>
));

// Update parameter value with unit
const handleChange = (key: ParameterKey, value: number, selectedUnit: string) => {
  const unitValue = unit(value, selectedUnit);
  onUpdate(nodeId, {
    parameters: {
      ...node.data.parameters,
      [key]: unitValue,
    },
  });
};

// Display current value in selected unit
const paramDef = getParameterDefinition(key);
const currentUnit = node.data.parameters[key];
if (currentUnit) {
  const displayUnit = currentUnit.to(selectedUnit);
  const displayValue = displayUnit.value ?? 0;
}
```

**Key Points:**
- Parameters are created as Unit objects using `unit(value, unitString)`
- Users can select units from `unitOptions` array
- Display values are converted to selected unit for editing
- When saving, Unit objects are stored directly

### Adding a New Parameter

To add a new parameter (e.g., `heatCapacity`):

1. **Add to ParameterKey union:**
```typescript
type ParameterKey =
  | 'temperature'
  | 'pressure'
  // ... existing
  | 'heatCapacity';  // ← Add here
```

2. **Add to PARAMETER_DEFINITIONS:**
```typescript
const PARAMETER_DEFINITIONS: Record<ParameterKey, ParameterDefinition> = {
  // ... existing
  heatCapacity: {
    key: 'heatCapacity',
    label: 'Heat Capacity',
    unit: 'J/(kg·K)',  // Legacy field (deprecated)
    displayUnit: 'J/(kg K)',  // Default display unit
    siUnit: 'J/(kg K)',  // SI base unit (same in this case)
    unitOptions: ['J/(kg K)', 'kJ/(kg K)', 'cal/(g K)'],  // Available units
    description: 'Specific heat capacity',
    editable: true,
  },
};
```

3. **Add to component(s) that need it:**
```typescript
const COMPONENT_PARAMETERS: Record<ComponentType, ParameterKey[]> = {
  feed: ['temperature', 'pressure', 'flow', 'heatCapacity'],  // ← Add here
  // ... rest unchanged
};
```

That's it! The parameter is now available throughout the system with full type safety.

## Design Principles

### Why This Architecture?

1. **Single Source of Truth**
   - Parameters defined once, used everywhere
   - No duplication or drift between components

2. **Type Safety**
   - Compile-time checks prevent typos and invalid keys
   - IDE autocomplete works everywhere

3. **Scalability**
   - Easy to add new parameters
   - Easy to add new component types
   - Can extend with "specified vs calculated" later

4. **Separation of Concerns**
   - Parameter definitions separate from component logic
   - UI and solver use same definitions
   - Easy to test and maintain

### What NOT to Do

❌ **Don't** put parameters directly on component types:
```typescript
// BAD - creates duplication
type FeedComponentData = {
  temperature: number;
  pressure: number;
  // ...
}
```

❌ **Don't** use `Record<string, number>` for parameters:
```typescript
// BAD - loses type safety and unit awareness
parameters: Record<string, number>
```

❌ **Don't** store parameters as plain numbers:
```typescript
// BAD - loses unit information
parameters: {
  temperature: 25.0  // What unit? Celsius? Kelvin? Fahrenheit?
}
```

❌ **Don't** define parameters per component:
```typescript
// BAD - temperature defined twice, can drift
const FEED_PROPERTIES = [{ key: 'temperature', ... }];
const REACTOR_PROPERTIES = [{ key: 'temperature', ... }];  // Duplicate!
```

✅ **Do** use the centralized registry:
```typescript
// GOOD - single definition
const PARAMETER_DEFINITIONS = {
  temperature: { ... },  // Defined once
};
const COMPONENT_PARAMETERS = {
  feed: ['temperature'],
  reactor: ['temperature'],  // Both reference same definition
};
```

✅ **Do** use Unit objects for parameters:
```typescript
import { unit } from '@/app/lib/units';

// GOOD - unit-aware
parameters: {
  temperature: unit(25, 'degC'),  // Value + unit stored together
  pressure: unit(1, 'bar'),
}
```

## Future Extensions

This architecture supports future enhancements:

### Specified vs Calculated Parameters

```typescript
type ParameterDefinition = {
  // ... existing fields
  mode: 'specified' | 'calculated';  // New field
};

// Solver can check:
if (PARAMETER_DEFINITIONS[key].mode === 'calculated') {
  // Don't allow user to edit
}
```

### Parameter Constraints

```typescript
type ParameterDefinition = {
  // ... existing fields
  min?: number;
  max?: number;
  step?: number;
};

// UI can enforce constraints
<input
  type="number"
  min={param.min}
  max={param.max}
  step={param.step}
/>
```

### Parameter Dependencies

```typescript
type ParameterDefinition = {
  // ... existing fields
  dependsOn?: ParameterKey[];  // Other parameters that must be set first
};

// UI can show dependencies
if (param.dependsOn?.some(key => !(key in parameters))) {
  // Disable this parameter
}
```

## File Structure

```
app/types/
  ├── parameters.ts      # Parameter registry (ParameterKey, PARAMETER_DEFINITIONS, COMPONENT_PARAMETERS)
  ├── process.ts         # Component types (BaseComponentData, Port, etc.)
  └── ...

app/lib/
  ├── units.ts           # Unit conversion utilities (toSI, fromSI, arithmetic, flow conversions)
  └── ...

app/components/
  ├── SettingsDrawer.tsx # Uses getEditableParameters() to show parameters with unit selection
  └── ...
```

## Unit Handling

### Unit Storage

All parameters are stored as `unitmath` Unit objects:
- **Internal storage**: Unit objects maintain both value and unit
- **SI base units**: Calculations convert to SI base units using `toSI()`
- **Display units**: UI converts from SI to display units using `fromSI()`
- **User selection**: Users can choose from `unitOptions` array in parameter definitions

### Unit Conversion Flow

```
User Input (value + unit)
    ↓
Unit Object (stored in node.data.parameters)
    ↓
toSI() → SI Base Unit
    ↓
Extract .value → number
    ↓
Solver Calculations (numbers in SI units)
    ↓
Results (numbers in SI base units)
```

### Example: Temperature Parameter

```typescript
// User sets temperature to 25°C
node.data.parameters.temperature = unit(25, 'degC');

// Solver converts to SI (Kelvin)
const tempDef = getParameterDefinition('temperature');
const tempSI = toSI(node.data.parameters.temperature, tempDef.siUnit);
const tempValue = tempSI.value;  // 298.15 (Kelvin)

// UI displays in selected unit
const displayUnit = tempSI.to('degF');
const displayValue = displayUnit.value;  // 77 (Fahrenheit)
```

## Summary

- **Parameters** are defined centrally in `parameters.ts`
- **Components** opt-in to parameters via `COMPONENT_PARAMETERS`
- **Type safety** is enforced through `ParameterKey` union type
- **Unit-aware**: Parameters are stored as `unitmath` Unit objects
- **Unit conversion**: Automatic conversion between units via `toSI()` and `fromSI()`
- **SI base units**: Calculations use SI base units internally for consistency
- **Helper functions** provide safe access patterns for Unit objects
- **UI and solver** both use the same parameter definitions

This architecture ensures consistency, type safety, unit awareness, and scalability as the system grows.
