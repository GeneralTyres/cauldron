import unitmath from 'unitmath';

// Infer Unit type from the unit function's return type
export type Unit = ReturnType<typeof unitmath>;

const unit = unitmath;

/**
 * Unit handling utilities for process simulator
 * All functions work with unitmath Unit objects and maintain immutability
 */

/**
 * Convert a unit to SI base unit
 * 
 * @param value - The unit value to convert
 * @param baseUnit - The expected SI base unit (e.g., 'K', 'Pa', 'mol/s')
 * @returns A new Unit object in SI base units
 * 
 * @example
 * const temp = unit(25, 'degC');
 * const tempSI = toSI(temp, 'K'); // Returns unit in Kelvin
 */
export function toSI(value: Unit, baseUnit: string): Unit {
  return value.to(baseUnit);
}

/**
 * Convert a unit from SI to a target unit
 * 
 * @param value - The unit value in SI base units
 * @param targetUnit - The target unit to convert to (e.g., 'degC', 'bar', 'mol/s')
 * @returns A new Unit object in the target unit
 * 
 * @example
 * const tempSI = unit(298.15, 'K');
 * const tempC = fromSI(tempSI, 'degC'); // Returns unit in Celsius
 */
export function fromSI(value: Unit, targetUnit: string): Unit {
  return value.to(targetUnit);
}

/**
 * Safe addition of two units
 * Units must be compatible (same dimension)
 * 
 * @param a - First unit value
 * @param b - Second unit value
 * @returns A new Unit object representing the sum
 * 
 * @example
 * const flow1 = unit(10, 'mol/s');
 * const flow2 = unit(5, 'mol/s');
 * const total = add(flow1, flow2); // Returns unit(15, 'mol/s')
 */
export function add(a: Unit, b: Unit): Unit {
  return a.add(b);
}

/**
 * Safe subtraction of two units
 * Units must be compatible (same dimension)
 * 
 * @param a - First unit value (minuend)
 * @param b - Second unit value (subtrahend)
 * @returns A new Unit object representing the difference
 * 
 * @example
 * const pressure1 = unit(5, 'bar');
 * const pressure2 = unit(1, 'bar');
 * const drop = subtract(pressure1, pressure2); // Returns unit(4, 'bar')
 */
export function subtract(a: Unit, b: Unit): Unit {
  return a.subtract(b);
}

/**
 * Safe multiplication of two units
 * 
 * @param a - First unit value
 * @param b - Second unit value
 * @returns A new Unit object representing the product
 * 
 * @example
 * const flow = unit(10, 'mol/s');
 * const time = unit(5, 's');
 * const moles = multiply(flow, time); // Returns unit(50, 'mol')
 */
export function multiply(a: Unit, b: Unit): Unit {
  return a.multiply(b);
}

/**
 * Safe division of two units
 * 
 * @param a - First unit value (dividend)
 * @param b - Second unit value (divisor)
 * @returns A new Unit object representing the quotient
 * 
 * @example
 * const volume = unit(10, 'm^3');
 * const time = unit(5, 's');
 * const flow = divide(volume, time); // Returns unit(2, 'm^3/s')
 */
export function divide(a: Unit, b: Unit): Unit {
  return a.divide(b);
}

/**
 * Convert molar flow to mass flow
 * 
 * @param molarFlow - Molar flow rate (e.g., in mol/s)
 * @param molecularWeight - Molecular weight (e.g., in g/mol or kg/mol)
 * @returns Mass flow rate in compatible units
 * 
 * @example
 * // Convert 10 mol/s of water (MW = 18 g/mol) to mass flow
 * const molarFlow = unit(10, 'mol/s');
 * const mw = unit(18, 'g/mol');
 * const massFlow = molarToMassFlow(molarFlow, mw); // Returns unit(180, 'g/s')
 * 
 * @example
 * // Convert to kg/s
 * const massFlowKg = massFlow.to('kg/s'); // Returns unit(0.18, 'kg/s')
 */
export function molarToMassFlow(molarFlow: Unit, molecularWeight: Unit): Unit {
  return multiply(molarFlow, molecularWeight);
}

/**
 * Convert volumetric flow to mass flow
 * 
 * @param volumetricFlow - Volumetric flow rate (e.g., in m³/s)
 * @param density - Density (e.g., in kg/m³)
 * @returns Mass flow rate in compatible units
 * 
 * @example
 * // Convert 1 m³/s of water (density = 1000 kg/m³) to mass flow
 * const volumetricFlow = unit(1, 'm^3/s');
 * const density = unit(1000, 'kg/m^3');
 * const massFlow = volumetricToMassFlow(volumetricFlow, density); // Returns unit(1000, 'kg/s')
 */
export function volumetricToMassFlow(volumetricFlow: Unit, density: Unit): Unit {
  return multiply(volumetricFlow, density);
}

/**
 * Export the unit function for creating new Unit objects
 */
export { unit };
