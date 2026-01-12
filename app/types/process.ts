import { Node, Edge } from '@xyflow/react';
import type { ParameterKey } from './parameters';
import type { Unit } from '../lib/units';

/**
 * Concentration of a substance (treated as mole fraction)
 */
export type MoleFraction = {
  substance: string;  // e.g., "N2", "H2", "NH3"
  value: number;
  unit: string;       // e.g., "fraction", "percent"
};

/**
 * Port model - represents an inlet or outlet connection point
 */
export type Port = {
  id: string;
  name: string;
  calculated?: {
    temperature: number;
    pressure: number;
    flow: number;
  };
};

/**
 * Outlet properties calculated by the solver
 * 
 * Units:
 * - temperature: K
 * - pressure: Pa
 * - flow: kg/s (mass flow) - converted from molar for UI display
 * - concentrations: mole fractions (dimensionless)
 */
export type OutletProperties = {
  temperature: number; // K
  pressure: number; // Pa
  flow: number; // kg/s (mass flow) - converted from molar for UI
  concentrations: MoleFraction[]; // mole fractions
};

/**
 * Mass balance data for reactors
 */
export type MassBalance = {
  inletMolarFlows: Record<string, number>; // species → molar flow (mol/s)
  outletMolarFlows: Record<string, number>; // species → molar flow (mol/s)
  totalInletFlow: number; // Total inlet molar flow (mol/s)
  totalOutletFlow: number; // Total outlet molar flow (mol/s)
  closureError: number; // Difference between inlet and outlet (mol/s)
  closureErrorPercent: number; // Percentage error
  totalInletMassFlow?: number; // Total inlet mass flow (kg/s)
  totalOutletMassFlow?: number; // Total outlet mass flow (kg/s)
  massClosureError?: number; // Difference between inlet and outlet (kg/s)
  massClosureErrorPercent?: number; // Percentage error (mass basis)
  pressure?: number; // Pressure (Pa)
};

/**
 * Energy balance data for reactors
 */
export type EnergyBalance = {
  enthalpyIn: number; // Total inlet enthalpy (J/s)
  enthalpyOut: number; // Total outlet enthalpy (J/s)
  reactionHeat: number; // Heat from reaction (J/s)
  closureError: number; // Energy balance error (J/s)
  closureErrorPercent: number; // Percentage error
  deltaH_rxn: number; // Reaction enthalpy (J/mol)
  temperatureIn?: number; // Inlet temperature (K)
  temperatureOut?: number; // Outlet temperature (K)
};

/**
 * Base component data - all unit operations must conform to this
 */
export type BaseComponentData = {
  componentType: 'feed' | 'reactor' | 'outlet';
  parameters: Partial<Record<ParameterKey, Unit>>;
  concentrations: MoleFraction[];
  inlets: Port[];
  outlets: Port[];
  calculated: {
    outlets: Record<string, OutletProperties>;
    conversion?: number; // For reactors: reaction conversion rate
    massBalance?: MassBalance; // For reactors: mass balance data
    energyBalance?: EnergyBalance; // For reactors: energy balance data
  };
};

/**
 * Component type specializations
 */
export type FeedComponentData = BaseComponentData & {
  componentType: 'feed';
};

export type ReactorComponentData = BaseComponentData & {
  componentType: 'reactor';
  // Dynamic simulation state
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
  // Thermal properties for energy balance stability
  thermalMass?: number; // Reactor wall + internals heat capacity (J/K), default 0
  heatExchangeUA?: number; // Heat transfer coefficient × area (W/K), default 0
  environmentTemperature?: number; // Environment/jacket temperature (K), default 300
  residenceTime?: number; // Residence time (s)
};

export type OutletComponentData = BaseComponentData & {
  componentType: 'outlet';
};

/**
 * Union type for all component data types
 */
export type ComponentData = FeedComponentData | ReactorComponentData | OutletComponentData;

/**
 * React Flow node with process component data
 */
export type ProcessNode = Node<BaseComponentData>;

/**
 * React Flow edge with port references
 * Edges must reference specific ports, not just nodes
 */
export type ProcessEdge = Edge<{
  fromPortId: string;
  toPortId: string;
}>;

/**
 * Type guards for component types
 */
export function isFeedComponent(data: BaseComponentData): data is FeedComponentData {
  return data.componentType === 'feed';
}

export function isReactorComponent(data: BaseComponentData): data is ReactorComponentData {
  return data.componentType === 'reactor';
}

export function isOutletComponent(data: BaseComponentData): data is OutletComponentData {
  return data.componentType === 'outlet';
}

/**
 * Factory function to create a port with a unique ID
 */
export function createPort(name: string, id?: string): Port {
  return {
    id: id ?? crypto.randomUUID(),
    name,
  };
}

/**
 * Factory function to create default Feed component data
 */
export function createFeedComponentData(id?: string): FeedComponentData {
  return {
    componentType: 'feed',
    parameters: {},
    concentrations: [],
    inlets: [],
    outlets: [createPort('outlet')],
    calculated: {
      outlets: {},
    },
  };
}

/**
 * Factory function to create default Reactor component data
 */
export function createReactorComponentData(id?: string): ReactorComponentData {
  return {
    componentType: 'reactor',
    parameters: {},
    concentrations: [],
    inlets: [createPort('inlet')],
    outlets: [createPort('outlet')],
    calculated: {
      outlets: {},
    },
  };
}

/**
 * Factory function to create default Outlet component data
 */
export function createOutletComponentData(id?: string): OutletComponentData {
  return {
    componentType: 'outlet',
    parameters: {},
    concentrations: [],
    inlets: [createPort('inlet')],
    outlets: [],
    calculated: {
      outlets: {},
    },
  };
}

/**
 * Factory function to create a ProcessNode from component data
 */
export function createProcessNode(
  componentData: ComponentData,
  position: { x: number; y: number },
  id?: string
): ProcessNode {
  return {
    id: id ?? crypto.randomUUID(),
    type: 'process',
    position,
    data: componentData,
  };
}
