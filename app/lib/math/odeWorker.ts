/**
 * Web Worker for ODE integration
 * 
 * CRITICAL: Web Workers cannot receive functions (functions are not serializable).
 * The worker must import the derivative calculation code directly.
 */

// Import derivative calculation code directly (not passed as function)
import { calculateReactorDerivatives } from '../calculations/Reactor/dynamic/reactorDerivatives';
import { integrateStepRK4 } from './odeSolver';
import type { Reaction, Compound } from '../csvLoader';
import { DEFAULT_TEMPERATURE } from '../calculations/Reactor/constants';

/**
 * Message types for worker communication
 */
interface IntegrateStepMessage {
  type: 'INTEGRATE_STEP';
  payload: {
    t: number;
    state: number[];
    dt: number;
    reactorParams: {
      reaction: Reaction | null;
      inletMolarFlows: Record<string, number>; // Serialized Map
      inletTemperature: number;
      volume: number;
      pressure: number;
      thermalMass: number;
      heatExchangeUA: number;
      environmentTemperature: number;
      compounds: Record<string, Compound>; // Serialized Map
    };
  };
}

interface StepResultMessage {
  type: 'STEP_RESULT';
  result: number[];
}

type WorkerMessage = IntegrateStepMessage | StepResultMessage;

// Handle messages from main thread
self.onmessage = function(e: MessageEvent<WorkerMessage>) {
  const { type, payload } = e.data as IntegrateStepMessage;
  
  if (type === 'INTEGRATE_STEP') {
    try {
      const { t, state, dt, reactorParams } = payload;
      
      // Convert serialized data back to Maps
      const inletMolarFlows = new Map<string, number>(
        Object.entries(reactorParams.inletMolarFlows)
      );
      const compounds = new Map<string, Compound>(
        Object.entries(reactorParams.compounds)
      );
      
      // Create derivative function wrapper (not passed from main thread)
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
      const result = integrateStepRK4(derivatives, t, state, dt);
      
      // Send result back to main thread
      self.postMessage({ type: 'STEP_RESULT', result } as StepResultMessage);
    } catch (error) {
      // Send error back to main thread
      self.postMessage({
        type: 'ERROR',
        error: error instanceof Error ? error.message : String(error)
      } as any);
    }
  }
};

// Export empty object to make this a module (required for TypeScript)
export {};
