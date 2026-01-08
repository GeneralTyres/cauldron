import type { BaseComponentData } from './process';
import type { Unit } from '../lib/units';

/**
 * Canonical parameter keys - global and stable
 * These are the only valid parameter keys in the system
 */
export type ParameterKey =
  | 'temperature'
  | 'pressure'
  | 'flow'
  | 'pressureDrop'
  | 'conversion'
  | 'residenceTime'
  | 'volume';

/**
 * Parameter definition - metadata about each parameter
 */
export type ParameterDefinition = {
  key: ParameterKey;
  label: string;
  unit?: string; // Legacy display unit (deprecated, use displayUnit)
  displayUnit: string; // Default display unit for UI
  siUnit: string; // SI base unit for calculations
  unitOptions: string[]; // Available units for user selection
  description?: string;
  editable: boolean;
};

/**
 * Central parameter definitions registry
 * Single source of truth for all parameter metadata
 */
export const PARAMETER_DEFINITIONS: Record<ParameterKey, ParameterDefinition> = {
  temperature: {
    key: 'temperature',
    label: 'Temperature',
    unit: '°C', // Legacy
    displayUnit: 'degC',
    siUnit: 'K',
    unitOptions: ['degC', 'degF', 'K'],
    description: 'Operating temperature',
    editable: true,
  },
  pressure: {
    key: 'pressure',
    label: 'Pressure',
    unit: 'bar', // Legacy
    displayUnit: 'bar',
    siUnit: 'Pa',
    unitOptions: ['bar', 'Pa', 'kPa', 'MPa', 'atm', 'psi'],
    description: 'Operating pressure',
    editable: true,
  },
  flow: {
    key: 'flow',
    label: 'Flow',
    unit: 'mol/s', // Legacy
    displayUnit: 'kg/s',
    siUnit: 'kg/s',
    unitOptions: ['mol/s', 'kmol/s', 'mol/min', 'mol/h', 'kg/s', 'kg/min', 'kg/h', 'g/s'],
    description: 'Molar flow',
    editable: true,
  },
  pressureDrop: {
    key: 'pressureDrop',
    label: 'Pressure Drop',
    unit: 'bar', // Legacy
    displayUnit: 'bar',
    siUnit: 'Pa',
    unitOptions: ['bar', 'Pa', 'kPa', 'MPa', 'atm', 'psi'],
    description: 'Pressure drop across component',
    editable: true,
  },
  conversion: {
    key: 'conversion',
    label: 'Conversion',
    unit: '%', // Legacy
    displayUnit: '%',
    siUnit: '%',
    unitOptions: ['%', '1'], // 1 = dimensionless (0-1 range)
    description: 'Reaction conversion',
    editable: true,
  },
  residenceTime: {
    key: 'residenceTime',
    label: 'Residence Time',
    unit: 's', // Legacy
    displayUnit: 's',
    siUnit: 's',
    unitOptions: ['s', 'min', 'h'],
    description: 'Residence time',
    editable: true,
  },
  volume: {
    key: 'volume',
    label: 'Volume',
    unit: 'm³', // Legacy
    displayUnit: 'm^3',
    siUnit: 'm^3',
    unitOptions: ['m^3', 'L', 'mL', 'cm^3'],
    description: 'Component volume',
    editable: true,
  },
};

/**
 * Component → parameter mapping
 * Defines which parameters each component type exposes
 */
export const COMPONENT_PARAMETERS: Record<BaseComponentData['componentType'], ParameterKey[]> = {
  feed: ['temperature', 'pressure', 'flow'],
  reactor: ['temperature', 'pressure', 'conversion', 'residenceTime', 'volume'],
  outlet: ['pressureDrop'],
};

/**
 * Get editable parameters for a component
 * Returns parameter definitions that can be edited for the given component type
 */
export function getEditableParameters(data: BaseComponentData): ParameterDefinition[] {
  return COMPONENT_PARAMETERS[data.componentType]
    .filter((key) => PARAMETER_DEFINITIONS[key].editable)
    .map((key) => PARAMETER_DEFINITIONS[key]);
}

/**
 * Get parameter value safely
 * Returns the Unit object if it exists, undefined otherwise
 */
export function getParameterValue(data: BaseComponentData, key: ParameterKey): Unit | undefined {
  return data.parameters[key];
}

/**
 * Get parameter value as number (extracts numeric value from Unit)
 * Useful for calculations that need raw numeric values
 * Returns undefined if parameter doesn't exist
 */
export function getParameterValueAsNumber(data: BaseComponentData, key: ParameterKey): number | undefined {
  const unitValue = data.parameters[key];
  return unitValue?.value ?? undefined;
}

/**
 * Set parameter value
 * Returns a new BaseComponentData with the parameter updated
 */
export function setParameterValue(
  data: BaseComponentData,
  key: ParameterKey,
  value: Unit
): BaseComponentData {
  return {
    ...data,
    parameters: {
      ...data.parameters,
      [key]: value,
    },
  };
}

/**
 * Get parameter definition by key
 */
export function getParameterDefinition(key: ParameterKey): ParameterDefinition {
  return PARAMETER_DEFINITIONS[key];
}
