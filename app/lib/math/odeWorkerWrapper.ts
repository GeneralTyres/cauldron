/**
 * Wrapper for ODE integration in Web Worker
 * 
 * CRITICAL: Only sends serializable data (no functions)
 * The worker imports derivative code directly (see odeWorker.ts)
 */

import type { Reaction, Compound } from '../csvLoader';
import { DEFAULT_TEMPERATURE } from '../calculations/Reactor/constants';

/**
 * Serializable reactor parameters for Web Worker
 * All data must be serializable (no functions, no Maps)
 */
export interface SerializableReactorParams {
  reaction: Reaction | null;
  inletMolarFlows: Record<string, number>; // Serialized Map
  inletTemperature: number;
  volume: number;
  pressure: number;
  thermalMass: number;
  heatExchangeUA: number;
  environmentTemperature: number;
  compounds: Record<string, Compound>; // Serialized Map
}

/**
 * Wrapper for ODE integration in Web Worker
 */
export class ODEWorkerWrapper {
  private worker: Worker | null = null;
  private workerAvailable: boolean = false;
  
  constructor() {
    // Try to create worker
    try {
      // In Next.js, we need to use a different approach for Web Workers
      // We'll use a data URL or check if Worker is available
      if (typeof Worker !== 'undefined') {
        // Create worker from file
        // Note: In Next.js, we may need to use a different approach
        // For now, we'll use a fallback to main thread
        try {
          this.worker = new Worker(
            new URL('./odeWorker.ts', import.meta.url),
            { type: 'module' }
          );
          this.workerAvailable = true;
        } catch (error) {
          console.warn('Web Worker not available, falling back to main thread:', error);
          this.workerAvailable = false;
        }
      } else {
        this.workerAvailable = false;
      }
    } catch (error) {
      console.warn('Web Worker not available, falling back to main thread:', error);
      this.workerAvailable = false;
    }
  }
  
  /**
   * Integrate one time step in Web Worker (or main thread if worker unavailable)
   * 
   * @param t - Current time
   * @param state - Current state vector
   * @param dt - Time step
   * @param reactorParams - Serializable reactor parameters (no functions)
   * @returns Promise resolving to new state vector
   */
  async integrateStep(
    t: number,
    state: number[],
    dt: number,
    reactorParams: SerializableReactorParams
  ): Promise<number[]> {
    if (this.workerAvailable && this.worker) {
      return this.integrateStepWorker(t, state, dt, reactorParams);
    } else {
      // Fallback to main thread
      return this.integrateStepMainThread(t, state, dt, reactorParams);
    }
  }
  
  /**
   * Integrate step in Web Worker
   */
  private integrateStepWorker(
    t: number,
    state: number[],
    dt: number,
    reactorParams: SerializableReactorParams
  ): Promise<number[]> {
    return new Promise((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Worker not available'));
        return;
      }
      
      // Set up one-time message handler
      const messageHandler = (e: MessageEvent) => {
        const { type, result, error } = e.data as any;
        
        if (type === 'STEP_RESULT') {
          this.worker?.removeEventListener('message', messageHandler);
          resolve(result);
        } else if (type === 'ERROR') {
          this.worker?.removeEventListener('message', messageHandler);
          reject(new Error(error || 'Worker error'));
        }
      };
      
      this.worker.addEventListener('message', messageHandler);
      
      // Send integration request
      this.worker.postMessage({
        type: 'INTEGRATE_STEP',
        payload: {
          t,
          state,
          dt,
          reactorParams
        }
      });
      
      // Timeout after 10 seconds
      setTimeout(() => {
        this.worker?.removeEventListener('message', messageHandler);
        reject(new Error('Worker timeout'));
      }, 10000);
    });
  }
  
  /**
   * Integrate step in main thread (fallback)
   */
  private async integrateStepMainThread(
    t: number,
    state: number[],
    dt: number,
    reactorParams: SerializableReactorParams
  ): Promise<number[]> {
    // Import derivative calculation and solver dynamically
    const { calculateReactorDerivatives } = await import('../calculations/Reactor/dynamic/reactorDerivatives');
    const { integrateStepRK4 } = await import('./odeSolver');
    
    // Convert serialized data back to Maps
    const inletMolarFlows = new Map<string, number>(
      Object.entries(reactorParams.inletMolarFlows)
    );
    const compounds = new Map<string, Compound>(
      Object.entries(reactorParams.compounds)
    );
    
    // Create derivative function
    const derivatives = (t: number, state: number[]) => {
      return calculateReactorDerivatives(
        t,
        state,
        reactorParams.reaction,
        inletMolarFlows,
        reactorParams.inletTemperature,
        reactorParams.volume,
        reactorParams.pressure,
        reactorParams.thermalMass ?? 0,
        reactorParams.heatExchangeUA ?? 0,
        reactorParams.environmentTemperature ?? DEFAULT_TEMPERATURE,
        compounds
      );
    };
    
    // Integrate one step
    return integrateStepRK4(derivatives, t, state, dt);
  }
  
  /**
   * Terminate worker (cleanup)
   */
  terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.workerAvailable = false;
    }
  }
}
