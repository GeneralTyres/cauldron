/**
 * CSV loader utilities for compounds and reactions database
 */

export type Compound = {
  name: string;
  molecularWeight: number; // g/mol
  density?: number; // kg/m³
  Cp?: number; // J/(mol·K) - heat capacity at constant pressure
};

export type Reaction = {
  reactionId: string;
  equation: string;
  reagents: string[]; // compound names
  products: string[]; // compound names
  stoichiometry: number[]; // coefficients matching reagents + products in order
  // Arrhenius kinetics parameters
  k0: number; // pre-exponential factor (units: (mol/m³)^(1-n)/s where n is total reaction order)
  Ea?: number; // activation energy (J/mol)
  orders?: number[]; // reaction orders for each reagent (separate from stoichiometry)
  rateLawType?: string; // rate law type (default: "powerLaw")
  // Energy balance parameters
  deltaH_ref?: number; // reaction enthalpy at reference temperature (J/mol of reaction)
  T_ref?: number; // reference temperature (K)
  // Reaction kinetics mode
  kineticsMode?: "irreversible" | "reversible"; // reaction kinetics mode
  // Equilibrium parameters (for reversible mode)
  Keq_ref?: number; // reference equilibrium constant (required for reversible mode)
  deltaG_ref?: number; // reference Gibbs free energy change (J/mol) - optional, can use deltaH_ref instead
  T_ref_Keq?: number; // reference temperature for Keq (K) - defaults to T_ref if not provided
};

// Cache for loaded data
let compoundsCache: Map<string, Compound> | null = null;
let reactionsCache: Reaction[] | null = null;

/**
 * Simple CSV parser
 */
function parseCSV(csvText: string): string[][] {
  const lines: string[][] = [];
  let currentLine: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentField += '"';
        i++; // Skip next quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      currentLine.push(currentField.trim());
      currentField = '';
    } else if (char === '\n' && !inQuotes) {
      currentLine.push(currentField.trim());
      currentField = '';
      if (currentLine.length > 0 && currentLine.some(f => f.length > 0)) {
        lines.push(currentLine);
      }
      currentLine = [];
    } else {
      currentField += char;
    }
  }

  // Add last field and line
  if (currentField.length > 0 || currentLine.length > 0) {
    currentLine.push(currentField.trim());
    if (currentLine.some(f => f.length > 0)) {
      lines.push(currentLine);
    }
  }

  return lines;
}

/**
 * Load compounds from CSV file
 */
export async function loadCompounds(): Promise<Map<string, Compound>> {
  if (compoundsCache) {
    return compoundsCache;
  }

  try {
    const response = await fetch('/compounds.csv');
    if (!response.ok) {
      throw new Error(`Failed to load compounds.csv: ${response.statusText}`);
    }
    const csvText = await response.text();
    const rows = parseCSV(csvText);
    
    if (rows.length < 2) {
      throw new Error('Compounds CSV must have at least a header and one data row');
    }

    const header = rows[0];
    const nameIndex = header.indexOf('name');
    const mwIndex = header.indexOf('molecularWeight');
    const densityIndex = header.indexOf('density');
    const cpIndex = header.indexOf('Cp');

    if (nameIndex === -1 || mwIndex === -1) {
      throw new Error('Compounds CSV must have "name" and "molecularWeight" columns');
    }

    const compounds = new Map<string, Compound>();
    
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (row.length <= nameIndex || row.length <= mwIndex) {
        continue; // Skip incomplete rows
      }

      const name = row[nameIndex];
      const mw = parseFloat(row[mwIndex]);
      const density = densityIndex >= 0 && row[densityIndex] ? parseFloat(row[densityIndex]) : undefined;
      const cp = cpIndex >= 0 && row[cpIndex] ? parseFloat(row[cpIndex]) : undefined;

      if (name && !isNaN(mw)) {
        compounds.set(name, {
          name,
          molecularWeight: mw,
          density,
          Cp: cp,
        });
      }
    }

    compoundsCache = compounds;
    return compounds;
  } catch (error) {
    console.error('Error loading compounds:', error);
    throw error;
  }
}

/**
 * Load reactions from CSV file
 */
export async function loadReactions(): Promise<Reaction[]> {
  if (reactionsCache) {
    return reactionsCache;
  }

  try {
    const response = await fetch('/reactions.csv');
    if (!response.ok) {
      throw new Error(`Failed to load reactions.csv: ${response.statusText}`);
    }
    const csvText = await response.text();
    const rows = parseCSV(csvText);
    
    if (rows.length < 2) {
      throw new Error('Reactions CSV must have at least a header and one data row');
    }

    const header = rows[0];
    const reactionIdIndex = header.indexOf('reactionId');
    const equationIndex = header.indexOf('equation');
    const reagentsIndex = header.indexOf('reagents');
    const productsIndex = header.indexOf('products');
    const stoichiometryIndex = header.indexOf('stoichiometry');
    const k0Index = header.indexOf('k0');
    const eaIndex = header.indexOf('Ea');
    const ordersIndex = header.indexOf('orders');
    const rateLawTypeIndex = header.indexOf('rateLawType');
    const deltaHRefIndex = header.indexOf('deltaH_ref');
    const tRefIndex = header.indexOf('T_ref');
    const kineticsModeIndex = header.indexOf('kineticsMode');
    const keqRefIndex = header.indexOf('Keq_ref');
    const deltaGRefIndex = header.indexOf('deltaG_ref');
    const tRefKeqIndex = header.indexOf('T_ref_Keq');

    if (reactionIdIndex === -1 || k0Index === -1 || reagentsIndex === -1 || productsIndex === -1 || stoichiometryIndex === -1) {
      throw new Error('Reactions CSV must have required columns: reactionId, k0, reagents, products, stoichiometry');
    }

    const reactions: Reaction[] = [];
    
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (row.length <= Math.max(reactionIdIndex, k0Index, reagentsIndex, productsIndex, stoichiometryIndex)) {
        continue; // Skip incomplete rows
      }

      const reactionId = row[reactionIdIndex];
      const equation = equationIndex >= 0 ? row[equationIndex] : '';
      const reagents = row[reagentsIndex].split(/\s+/).filter(s => s.length > 0);
      const products = row[productsIndex].split(/\s+/).filter(s => s.length > 0);
      const stoichiometry = row[stoichiometryIndex].split(/\s+/).filter(s => s.length > 0).map(s => parseFloat(s));

      // Parse Arrhenius kinetics parameters (k0 is required)
      const k0 = k0Index >= 0 && row[k0Index] ? parseFloat(row[k0Index]) : undefined;
      const Ea = eaIndex >= 0 && row[eaIndex] ? parseFloat(row[eaIndex]) : undefined;
      const orders = ordersIndex >= 0 && row[ordersIndex] 
        ? row[ordersIndex].split(/\s+/).filter(s => s.length > 0).map(s => parseFloat(s))
        : undefined;
      const rateLawType = rateLawTypeIndex >= 0 && row[rateLawTypeIndex] ? row[rateLawTypeIndex] : undefined;
      const deltaH_ref = deltaHRefIndex >= 0 && row[deltaHRefIndex] ? parseFloat(row[deltaHRefIndex]) : undefined;
      const T_ref = tRefIndex >= 0 && row[tRefIndex] ? parseFloat(row[tRefIndex]) : undefined;
      const kineticsMode = kineticsModeIndex >= 0 && row[kineticsModeIndex] ? row[kineticsModeIndex] : undefined;
      const Keq_ref = keqRefIndex >= 0 && row[keqRefIndex] ? parseFloat(row[keqRefIndex]) : undefined;
      const deltaG_ref = deltaGRefIndex >= 0 && row[deltaGRefIndex] ? parseFloat(row[deltaGRefIndex]) : undefined;
      const T_ref_Keq = tRefKeqIndex >= 0 && row[tRefKeqIndex] ? parseFloat(row[tRefKeqIndex]) : undefined;

      if (reactionId && k0 !== undefined && !isNaN(k0) && reagents.length > 0 && products.length > 0 && stoichiometry.length > 0) {
        const reaction: Reaction = {
          reactionId,
          equation,
          reagents,
          products,
          stoichiometry,
          k0,
        };
        if (Ea !== undefined && !isNaN(Ea)) {
          reaction.Ea = Ea;
        }
        if (orders !== undefined && orders.length > 0 && orders.every(o => !isNaN(o))) {
          reaction.orders = orders;
        }
        if (rateLawType) {
          reaction.rateLawType = rateLawType;
        }
        if (deltaH_ref !== undefined && !isNaN(deltaH_ref)) {
          reaction.deltaH_ref = deltaH_ref;
        }
        if (T_ref !== undefined && !isNaN(T_ref)) {
          reaction.T_ref = T_ref;
        }
        // Parse kinetics mode (default to "irreversible" for backward compatibility)
        if (kineticsMode && (kineticsMode === 'irreversible' || kineticsMode === 'reversible')) {
          reaction.kineticsMode = kineticsMode as "irreversible" | "reversible";
        } else {
          reaction.kineticsMode = "irreversible"; // Default for backward compatibility
        }
        if (Keq_ref !== undefined && !isNaN(Keq_ref)) {
          reaction.Keq_ref = Keq_ref;
        }
        if (deltaG_ref !== undefined && !isNaN(deltaG_ref)) {
          reaction.deltaG_ref = deltaG_ref;
        }
        if (T_ref_Keq !== undefined && !isNaN(T_ref_Keq)) {
          reaction.T_ref_Keq = T_ref_Keq;
        }

        reactions.push(reaction);
      }
    }

    reactionsCache = reactions;
    return reactions;
  } catch (error) {
    console.error('Error loading reactions:', error);
    throw error;
  }
}

/**
 * Get a compound by name
 */
export async function getCompound(name: string): Promise<Compound | undefined> {
  const compounds = await loadCompounds();
  return compounds.get(name);
}

/**
 * Find a reaction that matches the given reagents (exact match required)
 */
export async function findReaction(reagents: string[]): Promise<Reaction | undefined> {
  const reactions = await loadReactions();
  const sortedReagents = [...reagents].sort().join(',');
  
  return reactions.find(reaction => {
    const sortedReactionReagents = [...reaction.reagents].sort().join(',');
    return sortedReactionReagents === sortedReagents;
  });
}

/**
 * Clear the cache (useful for testing or reloading data)
 */
export function clearCache(): void {
  compoundsCache = null;
  reactionsCache = null;
}
