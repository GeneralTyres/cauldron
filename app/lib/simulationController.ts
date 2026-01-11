import type { ProcessNode, ProcessEdge } from '@/app/types/process';
import { isFeedComponent, isReactorComponent, isOutletComponent } from '@/app/types/process';
import type { SimulationState, NodeState } from './simulationState';
import { initializeSimulationState, updateSimulationState } from './simulationState';
import { simulationSubscription } from './simulationSubscription';
import { buildTopologyMaps } from './topologyUtils';
import { topologicalSort, detectCycles } from './topologicalSort';
import { collectInletProperties, createPublishUpdates } from './simulationHelpers';
import { updateReactor, type ReactorUpdateConfig } from './reactorUpdater';
import { calculateFeed } from './calculations/feed';
import { calculateOutlet } from './calculations/outlet';

/**
 * Simulation controller interface
 */
export interface SimulationController {
  start(): void;
  pause(): void;
  resume(): void;
  stop(): void;
  reset(): void;
  getState(): SimulationState;
}

/**
 * Start dynamic simulation of entire process
 * 
 * @param nodes - Process nodes
 * @param edges - Process edges
 * @param t0 - Initial time (s)
 * @param tEnd - End time (s) or null for indefinite
 * @param onUpdate - Callback for state updates (called at regular intervals)
 * @returns Simulation controller (start, pause, resume, stop, reset)
 */
export function startDynamicSimulation(
  nodes: ProcessNode[],
  edges: ProcessEdge[],
  t0: number,
  tEnd: number | null,
  onUpdate: (state: SimulationState) => void
): SimulationController {
  // Throttle configuration
  const THROTTLE_INTERVAL = 1000 / 60; // ~60 FPS
  const DEFAULT_DT = 0.01; // Default time step (s)
  
  // Adaptive time stepping configuration
  let dtSim = DEFAULT_DT; // Internal simulation time step (s)
  const dtSimMin = 1e-6; // Minimum allowed dt (s)
  const dtSimMax = 1.0; // Maximum allowed dt (s)
  const ADAPTIVE_TOLERANCE = 1e-6; // Error tolerance for adaptive stepping

  // Simulation state
  let simulationState: SimulationState | null = null;
  let currentTime = t0;
  let isRunning = false;
  let isPaused = false;
  let animationFrameId: number | null = null;
  const pendingUpdates = new Map<string, NodeState>();

  // Build topology maps
  const { inletToOutletMap, outletToNodeMap } = buildTopologyMaps(nodes, edges);

  // Detect cycles before starting simulation
  const cycleResult = detectCycles(nodes, edges);
  if (cycleResult.hasCycles) {
    const cyclePaths = cycleResult.cycles.map(cycle => cycle.join(' → ')).join('; ');
    throw new Error(
      `Cannot start simulation: cycles detected in process topology.\n` +
      `Current implementation does not support recycle loops.\n` +
      `Cycles: ${cyclePaths}\n` +
      `Please remove cycles from your process topology.`
    );
  }
  
  // Topologically sort nodes
  const sortedNodes = topologicalSort(nodes, edges);

  // Initialize simulation state
  let initialStatePromise: Promise<SimulationState> | null = null;
  
  // Generate unique simulation ID for lifecycle management
  const simulationId = crypto.randomUUID();

  // Create publish updates function
  const publishUpdates = createPublishUpdates(
    THROTTLE_INTERVAL,
    pendingUpdates,
    () => simulationState,
    onUpdate,
    simulationSubscription
  );

  /**
   * Simulation time step
   */
  async function simulationStep() {
    if (!isRunning || isPaused || !simulationState) {
      return;
    }

    // Check if simulation should end
    if (tEnd !== null && currentTime >= tEnd) {
      stop();
      return;
    }

    // Run multiple simulation steps per frame if needed
    // Accumulate real time while staying within frame budget
    const frameStartTime = Date.now();
    const maxFrameTime = 16; // ~60 FPS budget (ms)
    let stepsThisFrame = 0;
    const maxStepsPerFrame = 10; // Safety limit
    
    while (stepsThisFrame < maxStepsPerFrame) {
      // Check if we've exceeded frame budget
      if (Date.now() - frameStartTime > maxFrameTime) {
        break;
      }
      
      // Check if simulation should end
      if (tEnd !== null && currentTime >= tEnd) {
        stop();
        return;
      }
      
      // Update nodes in topological order, applying updates immediately
      // so downstream nodes see fresh upstream values in the same step
      for (const node of sortedNodes) {
        if (isReactorComponent(node.data)) {
          try {
            const reactorConfig: ReactorUpdateConfig = {
              currentTime,
              dtSim,
              dtSimMin,
              dtSimMax,
              adaptiveTolerance: ADAPTIVE_TOLERANCE,
              inletToOutletMap,
              outletToNodeMap,
              onPause: pause,
            };
            
            const { nodeState, newDtSim } = await updateReactor(node, simulationState, reactorConfig);
            
            // Update dtSim from reactor's suggestion
            dtSim = newDtSim;
            
            // Update state immediately so downstream nodes see fresh values
            const nodeUpdates = new Map<string, NodeState>();
            nodeUpdates.set(node.id, nodeState);
            simulationState = updateSimulationState(simulationState, nodeUpdates);
            
            // Accumulate for throttled publishing
            pendingUpdates.set(node.id, nodeState);
          } catch (error) {
            console.error(`Error updating reactor ${node.id}:`, error);
            // Continue with other reactors
          }
        } else if (isFeedComponent(node.data)) {
          // Feed nodes: calculate outlet properties (constant)
          const outletProperties = calculateFeed(node.data);
          const nodeState: NodeState = {
            temperature: outletProperties.temperature,
            outletProperties,
          };
          
          // Update state immediately
          const nodeUpdates = new Map<string, NodeState>();
          nodeUpdates.set(node.id, nodeState);
          simulationState = updateSimulationState(simulationState, nodeUpdates);
          
          // Accumulate for throttled publishing
          pendingUpdates.set(node.id, nodeState);
        } else if (isOutletComponent(node.data)) {
          // Outlet nodes: pass through inlet properties
          const inletProperties = collectInletProperties(
            node,
            simulationState,
            inletToOutletMap,
            outletToNodeMap
          );
          if (inletProperties.length > 0) {
            const outletProperties = calculateOutlet(node.data, inletProperties);
            const nodeState: NodeState = {
              temperature: outletProperties.temperature,
              outletProperties,
            };
            
            // Update state immediately
            const nodeUpdates = new Map<string, NodeState>();
            nodeUpdates.set(node.id, nodeState);
            simulationState = updateSimulationState(simulationState, nodeUpdates);
            
            // Accumulate for throttled publishing
            pendingUpdates.set(node.id, nodeState);
          }
        }
      }

      // Advance time by dtSim (may vary due to adaptive stepping)
      currentTime += dtSim;
      if (simulationState) {
        simulationState = {
          ...simulationState,
          time: currentTime,
        };
      }
      
      stepsThisFrame++;
    }
    
    // Publish updates (throttled) - once per frame
    publishUpdates();

    // Schedule next step
    if (isRunning && !isPaused) {
      animationFrameId = requestAnimationFrame(() => {
        simulationStep().catch(error => {
          console.error('Error in simulation step:', error);
          stop();
        });
      });
    }
  }

  /**
   * Start simulation
   */
  function start() {
    if (isRunning) {
      return;
    }

    // Initialize state if not already initialized
    if (!simulationState) {
      initialStatePromise = initializeSimulationState(nodes, edges);
      initialStatePromise.then(state => {
        simulationState = {
          ...state,
          isRunning: true,
          isPaused: false,
        };
        currentTime = t0;
        isRunning = true;
        isPaused = false;
        // Call onUpdate immediately to notify UI
        onUpdate(simulationState);
        simulationStep();
      }).catch(error => {
        console.error('Error initializing simulation:', error);
      });
    } else {
      isRunning = true;
      isPaused = false;
      simulationState = {
        ...simulationState,
        isRunning: true,
        isPaused: false,
      };
      // Call onUpdate immediately to notify UI
      onUpdate(simulationState);
      simulationStep();
    }
  }

  /**
   * Pause simulation
   */
  function pause() {
    isPaused = true;
    if (simulationState) {
      simulationState = {
        ...simulationState,
        isPaused: true,
      };
      // Call onUpdate immediately to notify UI
      onUpdate(simulationState);
    }
  }

  /**
   * Resume simulation
   */
  function resume() {
    if (!isRunning) {
      return;
    }
    isPaused = false;
    if (simulationState) {
      simulationState = {
        ...simulationState,
        isPaused: false,
      };
      // Call onUpdate immediately to notify UI
      onUpdate(simulationState);
    }
    simulationStep();
  }

  /**
   * Stop simulation
   */
  function stop() {
    isRunning = false;
    isPaused = false;
    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }
    
    // Unsubscribe all subscriptions for this simulation
    simulationSubscription.unsubscribeSimulation(simulationId);
    
    // Clear pending updates
    pendingUpdates.clear();
    
    if (simulationState) {
      simulationState = {
        ...simulationState,
        isRunning: false,
        isPaused: false,
      };
      // Call onUpdate immediately to notify UI
      onUpdate(simulationState);
    }
  }

  /**
   * Reset simulation to initial state
   */
  function reset() {
    stop();
    simulationState = null;
    currentTime = t0;
    pendingUpdates.clear();
  }

  /**
   * Get current simulation state
   */
  function getState(): SimulationState {
    if (!simulationState) {
      throw new Error('Simulation state not initialized. Call start() first.');
    }
    return simulationState;
  }

  return {
    start,
    pause,
    resume,
    stop,
    reset,
    getState,
  };
}
