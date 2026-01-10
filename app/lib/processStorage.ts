import type { ProcessNode, ProcessEdge, Port } from '../types/process';
import { reconstructUnit } from './units';

/**
 * Saved process structure stored in localStorage
 */
export type SavedProcess = {
  id: string; // UUID
  name: string; // User-provided name
  timestamp: number; // Date.now()
  nodes: ProcessNode[];
  edges: ProcessEdge[];
};

const STORAGE_KEY = 'cauldron-saved-processes';

/**
 * Sanitize a port by removing calculated values
 */
function sanitizePort(port: Port): Port {
  const { calculated, ...sanitized } = port;
  return sanitized;
}

/**
 * Sanitize node data by removing calculated values
 * Preserves all other data including componentType, parameters, concentrations, ports, etc.
 */
function sanitizeNodeData(node: ProcessNode): ProcessNode {
  return {
    ...node,
    data: {
      ...node.data,
      calculated: {
        outlets: {},
      },
      inlets: node.data.inlets.map(sanitizePort),
      outlets: node.data.outlets.map(sanitizePort),
    },
  };
}

/**
 * Get all saved processes from localStorage
 */
function getSavedProcesses(): SavedProcess[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    return JSON.parse(stored) as SavedProcess[];
  } catch (error) {
    console.error('Error reading saved processes from localStorage:', error);
    return [];
  }
}

/**
 * Save processes array to localStorage
 */
function saveProcesses(processes: SavedProcess[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(processes));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') {
      throw new Error('Storage quota exceeded. Please delete some saved processes.');
    }
    throw new Error('Failed to save process to localStorage.');
  }
}

/**
 * Save a process with the given name
 * Sanitizes nodes to remove calculated values before saving
 * If loadedProcessId is provided and matches a process with the same name, updates that process
 */
export function saveProcess(
  name: string,
  nodes: ProcessNode[],
  edges: ProcessEdge[],
  loadedProcessId?: string | null
): void {
  if (!name || name.trim() === '') {
    throw new Error('Process name cannot be empty.');
  }

  const sanitizedName = name.trim();
  const processes = getSavedProcesses();

  // Sanitize nodes (remove calculated values)
  const sanitizedNodes = nodes.map(sanitizeNodeData);

  // If we have a loaded process ID, try to update that specific process
  if (loadedProcessId) {
    const loadedProcessIndex = processes.findIndex((p) => p.id === loadedProcessId);
    if (loadedProcessIndex >= 0) {
      const loadedProcess = processes[loadedProcessIndex];
      // Update the loaded process (preserve ID and timestamp)
      processes[loadedProcessIndex] = {
        ...loadedProcess,
        name: sanitizedName,
        nodes: sanitizedNodes,
        edges: [...edges],
      };
      saveProcesses(processes);
      return;
    }
  }

  // Check for existing process with this name (fallback)
  const existingIndex = processes.findIndex((p) => p.name === sanitizedName);
  const existingProcess = existingIndex >= 0 ? processes[existingIndex] : null;

  const savedProcess: SavedProcess = {
    id: existingProcess?.id ?? crypto.randomUUID(),
    name: sanitizedName,
    timestamp: existingProcess?.timestamp ?? Date.now(), // Keep original timestamp if updating
    nodes: sanitizedNodes,
    edges: [...edges], // Edges don't have calculated values, just copy
  };

  if (existingIndex >= 0) {
    // Update existing process (preserve ID and timestamp)
    processes[existingIndex] = savedProcess;
  } else {
    // Add new process
    processes.push(savedProcess);
  }

  saveProcesses(processes);
}

/**
 * Reconstruct Unit objects in node parameters
 */
function reconstructNodeParameters(node: ProcessNode): ProcessNode {
  const reconstructedParameters: Record<string, any> = {};
  
  // Reconstruct all parameter Unit objects
  if (node.data.parameters) {
    for (const [key, value] of Object.entries(node.data.parameters)) {
      if (value) {
        reconstructedParameters[key] = reconstructUnit(value);
      }
    }
  }
  
  return {
    ...node,
    data: {
      ...node.data,
      parameters: reconstructedParameters,
    },
  };
}

/**
 * Load a process by ID
 * Returns null if process not found
 * Reconstructs Unit objects from plain objects after deserialization
 */
export function loadProcess(id: string): { nodes: ProcessNode[]; edges: ProcessEdge[]; id: string; name: string } | null {
  const processes = getSavedProcesses();
  const process = processes.find((p) => p.id === id);

  if (!process) {
    return null;
  }

  // Reconstruct Unit objects in parameters and ensure calculated values are initialized
  const nodes = process.nodes.map((node) => {
    const reconstructed = reconstructNodeParameters(node);
    return {
      ...reconstructed,
      data: {
        ...reconstructed.data,
        calculated: {
          outlets: {},
        },
      },
    };
  });

  return {
    nodes,
    edges: process.edges,
    id: process.id,
    name: process.name,
  };
}

/**
 * List all saved processes (metadata only)
 */
export function listProcesses(): Array<{ id: string; name: string; timestamp: number }> {
  const processes = getSavedProcesses();
  return processes.map((p) => ({
    id: p.id,
    name: p.name,
    timestamp: p.timestamp,
  }));
}

/**
 * Delete a process by ID
 */
export function deleteProcess(id: string): void {
  const processes = getSavedProcesses();
  const filtered = processes.filter((p) => p.id !== id);
  saveProcesses(filtered);
}
