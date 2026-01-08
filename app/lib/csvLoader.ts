/**
 * CSV loader utilities for compounds and reactions database
 */

export type Compound = {
  name: string;
  molecularWeight: number; // g/mol
  density?: number; // kg/m³
};

export type Reaction = {
  reactionId: string;
  equation: string;
  k: number; // rate constant
  reagents: string[]; // compound names
  products: string[]; // compound names
  stoichiometry: number[]; // coefficients matching reagents + products in order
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

      if (name && !isNaN(mw)) {
        compounds.set(name, {
          name,
          molecularWeight: mw,
          density,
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
    const kIndex = header.indexOf('k');
    const reagentsIndex = header.indexOf('reagents');
    const productsIndex = header.indexOf('products');
    const stoichiometryIndex = header.indexOf('stoichiometry');

    if (reactionIdIndex === -1 || kIndex === -1 || reagentsIndex === -1 || productsIndex === -1 || stoichiometryIndex === -1) {
      throw new Error('Reactions CSV must have required columns: reactionId, k, reagents, products, stoichiometry');
    }

    const reactions: Reaction[] = [];
    
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (row.length <= Math.max(reactionIdIndex, kIndex, reagentsIndex, productsIndex, stoichiometryIndex)) {
        continue; // Skip incomplete rows
      }

      const reactionId = row[reactionIdIndex];
      const equation = equationIndex >= 0 ? row[equationIndex] : '';
      const k = parseFloat(row[kIndex]);
      const reagents = row[reagentsIndex].split(/\s+/).filter(s => s.length > 0);
      const products = row[productsIndex].split(/\s+/).filter(s => s.length > 0);
      const stoichiometry = row[stoichiometryIndex].split(/\s+/).filter(s => s.length > 0).map(s => parseFloat(s));

      if (reactionId && !isNaN(k) && reagents.length > 0 && products.length > 0 && stoichiometry.length > 0) {
        reactions.push({
          reactionId,
          equation,
          k,
          reagents,
          products,
          stoichiometry,
        });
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
