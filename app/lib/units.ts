import unitmath from 'unitmath';

// Infer Unit type from the unit function's return type
export type Unit = ReturnType<typeof unitmath>;

const unit = unitmath;

/**
 * Unit handling utilities for process simulator
 * All functions work with unitmath Unit objects and maintain immutability
 */

/**
 * Reconstruct a Unit object from a plain object (e.g., from JSON deserialization)
 * 
 * @param plainObject - Plain object with Unit-like structure (has value, unitList, etc.)
 * @returns A reconstructed Unit object with methods
 */
export function reconstructUnit(plainObject: any): Unit {
  // If it already has a .to method, it's already a Unit instance
  if (plainObject && typeof plainObject.to === 'function') {
    return plainObject as Unit;
  }

  // Extract the numeric value
  const numericValue = plainObject?.value ?? 0;

  // Reconstruct unit string from unitList
  if (plainObject?.unitList && Array.isArray(plainObject.unitList) && plainObject.unitList.length > 0) {
    const numeratorParts: string[] = [];
    const denominatorParts: string[] = [];
    
    for (const item of plainObject.unitList) {
      if (item?.unit?.name) {
        const prefix = item.prefix || '';
        const unitName = item.unit.name;
        const power = item.power || 1;
        
        const unitPart = prefix + unitName;
        
        if (power > 0) {
          // Positive power goes in numerator
          if (power === 1) {
            numeratorParts.push(unitPart);
          } else {
            numeratorParts.push(`${unitPart}^${power}`);
          }
        } else if (power < 0) {
          // Negative power goes in denominator
          const absPower = Math.abs(power);
          if (absPower === 1) {
            denominatorParts.push(unitPart);
          } else {
            denominatorParts.push(`${unitPart}^${absPower}`);
          }
        }
      }
    }
    
    // Build unit string: "numerator/denominator" or just "numerator" if no denominator
    let unitString = numeratorParts.join('*');
    if (denominatorParts.length > 0) {
      unitString += '/' + denominatorParts.join('*');
    }
    
    // Try to create unit with reconstructed string
    try {
      return unit(numericValue, unitString);
    } catch (error) {
      console.warn('Failed to reconstruct unit from string:', unitString, error);
    }
  }

  // Fallback: try to use the value directly (dimensionless)
  console.warn('Could not fully reconstruct unit, using value only');
  return unit(numericValue);
}

/**
 * Convert a unit to SI base unit
 * Handles both Unit instances and plain objects (from deserialization)
 * 
 * @param value - The unit value to convert (Unit instance or plain object)
 * @param baseUnit - The expected SI base unit (e.g., 'K', 'Pa', 'mol/s')
 * @returns A new Unit object in SI base units
 * 
 * @example
 * const temp = unit(25, 'degC');
 * const tempSI = toSI(temp, 'K'); // Returns unit in Kelvin
 */
export function toSI(value: Unit | any, baseUnit: string): Unit {
  // Reconstruct if needed
  const unitValue = reconstructUnit(value);
  return unitValue.to(baseUnit);
}

/**
 * Convert a unit from SI to a target unit
 * Handles both Unit instances and plain objects (from deserialization)
 * 
 * @param value - The unit value in SI base units (Unit instance or plain object)
 * @param targetUnit - The target unit to convert to (e.g., 'degC', 'bar', 'mol/s')
 * @returns A new Unit object in the target unit
 * 
 * @example
 * const tempSI = unit(298.15, 'K');
 * const tempC = fromSI(tempSI, 'degC'); // Returns unit in Celsius
 */
export function fromSI(value: Unit | any, targetUnit: string): Unit {
  const unitValue = reconstructUnit(value);
  return unitValue.to(targetUnit);
}

/**
 * Safe addition of two units
 * Units must be compatible (same dimension)
 * Handles both Unit instances and plain objects (from deserialization)
 * 
 * @param a - First unit value (Unit instance or plain object)
 * @param b - Second unit value (Unit instance or plain object)
 * @returns A new Unit object representing the sum
 * 
 * @example
 * const flow1 = unit(10, 'mol/s');
 * const flow2 = unit(5, 'mol/s');
 * const total = add(flow1, flow2); // Returns unit(15, 'mol/s')
 */
export function add(a: Unit | any, b: Unit | any): Unit {
  return reconstructUnit(a).add(reconstructUnit(b));
}

/**
 * Safe subtraction of two units
 * Units must be compatible (same dimension)
 * Handles both Unit instances and plain objects (from deserialization)
 * 
 * @param a - First unit value (minuend) (Unit instance or plain object)
 * @param b - Second unit value (subtrahend) (Unit instance or plain object)
 * @returns A new Unit object representing the difference
 * 
 * @example
 * const pressure1 = unit(5, 'bar');
 * const pressure2 = unit(1, 'bar');
 * const drop = subtract(pressure1, pressure2); // Returns unit(4, 'bar')
 */
export function subtract(a: Unit | any, b: Unit | any): Unit {
  return reconstructUnit(a).sub(reconstructUnit(b));
}

/**
 * Safe multiplication of two units
 * Handles both Unit instances and plain objects (from deserialization)
 * 
 * @param a - First unit value (Unit instance or plain object)
 * @param b - Second unit value (Unit instance or plain object)
 * @returns A new Unit object representing the product
 * 
 * @example
 * const flow = unit(10, 'mol/s');
 * const time = unit(5, 's');
 * const moles = multiply(flow, time); // Returns unit(50, 'mol')
 */
export function multiply(a: Unit | any, b: Unit | any): Unit {
  return reconstructUnit(a).mul(reconstructUnit(b));
}

/**
 * Safe division of two units
 * Handles both Unit instances and plain objects (from deserialization)
 * 
 * @param a - First unit value (dividend) (Unit instance or plain object)
 * @param b - Second unit value (divisor) (Unit instance or plain object)
 * @returns A new Unit object representing the quotient
 * 
 * @example
 * const volume = unit(10, 'm^3');
 * const time = unit(5, 's');
 * const flow = divide(volume, time); // Returns unit(2, 'm^3/s')
 */
export function divide(a: Unit | any, b: Unit | any): Unit {
  return reconstructUnit(a).div(reconstructUnit(b));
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
