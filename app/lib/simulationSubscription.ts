/**
 * Pub/sub system for simulation state updates
 * 
 * Components subscribe to node IDs and receive updates when simulation state changes.
 * This decouples simulation code from UI components.
 */

import type { OutletProperties } from '@/app/types/process';

/**
 * State of a single node during simulation
 */
export interface NodeState {
  holdup?: Map<string, number>; // species → moles in reactor (mol)
  temperature: number; // Reactor temperature (K)
  outletProperties: OutletProperties;
  derivatives?: number[]; // For steady-state detection: [dN₁/dt, dN₂/dt, ..., dNₙ/dt, dT/dt]
  massConservationError?: number; // Mass conservation residual (mol/s)
  steadyStateCounter?: number; // Consecutive steps below tolerance
  steadyStateNorm?: number; // Current normalized derivative norm
  isSteadyState?: boolean; // Whether steady-state detected
  residenceTime?: number; // Residence time (s)
}

/**
 * Pub/sub system for simulation state updates
 * 
 * Components subscribe to specific node IDs and receive updates when simulation
 * publishes new state for those nodes.
 */
export class SimulationSubscription {
  private subscribers: Map<string, Set<(data: NodeState) => void>>;
  private simulationSubscriptions: Map<string, Set<string>>; // simulationId → Set of nodeIds

  constructor() {
    this.subscribers = new Map();
    this.simulationSubscriptions = new Map();
  }

  /**
   * Subscribe to updates for a specific node ID
   * 
   * @param nodeId - Node ID to subscribe to
   * @param callback - Callback function called when node state updates
   * @param simulationId - Optional simulation ID for lifecycle management
   * @returns Unsubscribe function
   */
  subscribe(nodeId: string, callback: (data: NodeState) => void, simulationId?: string): () => void {
    if (!this.subscribers.has(nodeId)) {
      this.subscribers.set(nodeId, new Set());
    }
    
    const callbacks = this.subscribers.get(nodeId)!;
    callbacks.add(callback);

    // Track subscription by simulation ID if provided
    if (simulationId) {
      if (!this.simulationSubscriptions.has(simulationId)) {
        this.simulationSubscriptions.set(simulationId, new Set());
      }
      this.simulationSubscriptions.get(simulationId)!.add(nodeId);
    }

    // Return unsubscribe function
    return () => {
      const callbacks = this.subscribers.get(nodeId);
      if (callbacks) {
        callbacks.delete(callback);
        // Clean up empty sets
        if (callbacks.size === 0) {
          this.subscribers.delete(nodeId);
        }
      }
      
      // Remove from simulation tracking if simulationId provided
      if (simulationId) {
        const simSubs = this.simulationSubscriptions.get(simulationId);
        if (simSubs) {
          simSubs.delete(nodeId);
          if (simSubs.size === 0) {
            this.simulationSubscriptions.delete(simulationId);
          }
        }
      }
    };
  }

  /**
   * Publish update for a specific node ID
   * 
   * @param nodeId - Node ID to publish update for
   * @param data - Node state data
   * @param simulationId - Optional simulation ID for validation
   */
  publish(nodeId: string, data: NodeState, simulationId?: string): void {
    const callbacks = this.subscribers.get(nodeId);
    if (callbacks) {
      // Call all subscribers
      for (const callback of callbacks) {
        try {
          callback(data);
        } catch (error) {
          console.error(`Error in subscription callback for node ${nodeId}:`, error);
        }
      }
    }
  }
  
  /**
   * Unsubscribe all listeners for a simulation
   * 
   * @param simulationId - Simulation ID to unsubscribe
   */
  unsubscribeSimulation(simulationId: string): void {
    const nodeIds = this.simulationSubscriptions.get(simulationId);
    if (nodeIds) {
      // Remove all subscriptions for nodes in this simulation
      for (const nodeId of nodeIds) {
        this.subscribers.delete(nodeId);
      }
      // Remove simulation tracking
      this.simulationSubscriptions.delete(simulationId);
    }
  }

  /**
   * Unsubscribe all listeners for a node
   * 
   * @param nodeId - Node ID to unsubscribe from
   */
  unsubscribe(nodeId: string): void {
    this.subscribers.delete(nodeId);
  }

  /**
   * Clear all subscriptions
   */
  clear(): void {
    this.subscribers.clear();
  }

  /**
   * Get number of subscribers for a node
   * 
   * @param nodeId - Node ID
   * @returns Number of subscribers
   */
  getSubscriberCount(nodeId: string): number {
    return this.subscribers.get(nodeId)?.size ?? 0;
  }
}

// Singleton instance for global access
export const simulationSubscription = new SimulationSubscription();
