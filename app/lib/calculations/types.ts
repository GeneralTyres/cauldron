import type { Concentration } from '@/app/types/process';

/**
 * Inlet properties from connected sources
 * 
 * Units:
 * - temperature: K
 * - pressure: Pa
 * - flow: mol/s (molar flow) - INTERNAL UNIT, all flows are molar
 * - concentrations: mole fractions (dimensionless)
 */
export type InletProperties = {
  temperature: number; // K
  pressure: number; // Pa
  flow: number; // mol/s (molar flow) - INTERNAL UNIT
  concentrations: Concentration[]; // mole fractions
};

/**
 * Convert mass flow to molar flow
 * 
 * @param massFlow - Mass flow (kg/s)
 * @param molecularWeight - Molecular weight (kg/mol)
 * @returns Molar flow (mol/s)
 */
export function convertMassToMolar(massFlow: number, molecularWeight: number): number {
  if (molecularWeight <= 0) {
    throw new Error(`Invalid molecular weight: ${molecularWeight} kg/mol`);
  }
  return massFlow / molecularWeight; // (kg/s) / (kg/mol) = mol/s
}

/**
 * Convert molar flow to mass flow
 * 
 * @param molarFlow - Molar flow (mol/s)
 * @param molecularWeight - Molecular weight (kg/mol)
 * @returns Mass flow (kg/s)
 */
export function convertMolarToMass(molarFlow: number, molecularWeight: number): number {
  return molarFlow * molecularWeight; // (mol/s) * (kg/mol) = kg/s
}
