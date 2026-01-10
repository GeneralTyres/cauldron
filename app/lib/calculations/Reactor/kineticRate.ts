import type { Reaction } from '../../csvLoader';
import { debugLog } from '../../debugLogger';

/**
 * Calculate kinetic driving force (irreversible power-law)
 * r = k(T) * Π(C_i^order_i)
 * 
 * Units analysis:
 *   C_i: mol/m³
 *   C_i^order_i: (mol/m³)^order_i
 *   Π(C_i^order_i): (mol/m³)^n where n = Σ(order_i)
 * 
 * @param reaction - Reaction data with reagents and orders
 * @param concentrations - Map of species names to concentrations (mol/m³)
 * @returns Driving force: Π(C_i^order_i) in (mol/m³)^n
 */
export function calculateKineticDrivingForce(
  reaction: Reaction,
  concentrations: Map<string, number>
): number {
  const orders = reaction.orders ?? reaction.stoichiometry.slice(0, reaction.reagents.length);
  
  let drivingForce = 1.0;
  
  for (let i = 0; i < reaction.reagents.length; i++) {
    const reagent = reaction.reagents[i];
    const order = orders[i] ?? 1;
    const conc = concentrations.get(reagent) || 0; // mol/m³
    const term = Math.pow(conc, order); // (mol/m³)^order
    drivingForce *= term;
    debugLog(`  Reagent ${reagent}: C=${conc} mol/m³, order=${order}, term=${term}, drivingForce=${drivingForce} (mol/m³)^n`);
  }
  
  return drivingForce;
}

/**
 * Calculate kinetic reaction rate
 * r = k(T) * Π(C_i^order_i)
 * 
 * Units analysis:
 *   k(T): (mol/m³)^(1-n)/s where n = Σ(order_i)
 *   Π(C_i^order_i): (mol/m³)^n
 *   r = k(T) * Π(C_i^order_i): (mol/(m³·s)) ✓
 * 
 * @param kT - Arrhenius rate constant k(T)
 * @param reaction - Reaction data
 * @param concentrations - Map of species names to concentrations (mol/m³)
 * @returns Reaction rate in mol/(m³·s)
 */
export function calculateKineticRate(
  kT: number,
  reaction: Reaction,
  concentrations: Map<string, number>
): number {
  const drivingForce = calculateKineticDrivingForce(reaction, concentrations);
  const rate = kT * drivingForce;
  debugLog(`Kinetic rate: kT=${kT.toExponential(3)}, drivingForce=${drivingForce.toExponential(3)}, rate=${rate.toExponential(3)} mol/(m³·s)`);
  return rate;
}
