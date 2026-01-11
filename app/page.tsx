'use client';

import { useCallback, useState, useRef, useEffect, useMemo } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  reconnectEdge,
  applyNodeChanges,
  applyEdgeChanges,
  type Node,
  type Edge,
  type Connection,
  type OnNodesChange,
  type OnEdgesChange,
  type OnConnect,
  type OnReconnect,
  ReactFlowProvider,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import type { ProcessNode, ProcessEdge, ReactorComponentData } from '@/app/types/process';
import type { BaseComponentData } from '@/app/types/process';
import { createProcessNode } from '@/app/types/process';
import { ProcessNode as ProcessNodeComponent } from '@/app/components/ProcessNode';
import { ComponentPalette } from '@/app/components/ComponentPalette';
import { SettingsDrawer } from '@/app/components/SettingsDrawer';
import { ValidationPanel } from '@/app/components/ValidationPanel';
import { ReactorResultsDialog } from '@/app/components/Reactor/ReactorResultsDialog';
import { DynamicSimulationDialog } from '@/app/components/Reactor/DynamicSimulationDialog';
import { LoadProcessDialog } from '@/app/components/LoadProcessDialog';
import { SimulationControls } from '@/app/components/SimulationControls';
import { calculateProcess, startDynamicSimulation, type SimulationController } from '@/app/lib/calculate';
import { validateProcess, logValidationWarnings, type ProcessValidation } from '@/app/lib/validation';
import { saveProcess, loadProcess } from '@/app/lib/processStorage';
import type { SimulationState } from '@/app/lib/simulationState';

// Note: createNodeTypes is now defined inside the component and memoized

export default function Home() {
  const [nodes, setNodes] = useState<ProcessNode[]>([]);
  const [edges, setEdges] = useState<ProcessEdge[]>([]);
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const [reactFlowInstance, setReactFlowInstance] = useState<any>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedReactorNodeId, setSelectedReactorNodeId] = useState<string | null>(null);
  const [selectedDynamicSimulationNodeId, setSelectedDynamicSimulationNodeId] = useState<string | null>(null);
  const [validation, setValidation] = useState<ProcessValidation | null>(null);
  const [isLoadDialogOpen, setIsLoadDialogOpen] = useState(false);
  const [loadedProcessId, setLoadedProcessId] = useState<string | null>(null);
  const [loadedProcessName, setLoadedProcessName] = useState<string | null>(null);
  const edgeReconnectSuccessful = useRef(true);
  
  // Dynamic simulation state - initialize to steady-state, then load from localStorage after mount
  const [simulationMode, setSimulationMode] = useState<'steady-state' | 'dynamic'>('steady-state');
  
  // Load mode from localStorage after mount (client-side only)
  useEffect(() => {
    const savedMode = localStorage.getItem('simulationMode');
    if (savedMode === 'steady-state' || savedMode === 'dynamic') {
      setSimulationMode(savedMode);
    }
  }, []);
  const [simulationController, setSimulationController] = useState<SimulationController | null>(null);
  const [currentSimulationTime, setCurrentSimulationTime] = useState(0);
  const [isSimulationRunning, setIsSimulationRunning] = useState(false);
  const [isSimulationPaused, setIsSimulationPaused] = useState(false);

  // Initialize validation on mount and when nodes/edges change
  useEffect(() => {
    setValidation(validateProcess(nodes, edges));
  }, [nodes, edges]);

  // Clear loaded process tracking when canvas is cleared
  useEffect(() => {
    if (nodes.length === 0 && edges.length === 0) {
      setLoadedProcessId(null);
      setLoadedProcessName(null);
    }
  }, [nodes.length, edges.length]);

  // Handle node changes (drag, position updates, etc.)
  const onNodesChange: OnNodesChange = useCallback((changes) => {
    // Find IDs of nodes being removed
    const removedNodeIds = new Set<string>();
    changes.forEach((change) => {
      if (change.type === 'remove' && change.id) {
        removedNodeIds.add(change.id);
      }
    });

    // Remove edges connected to deleted nodes
    if (removedNodeIds.size > 0) {
      setEdges((eds) =>
        eds.filter(
          (edge) => !removedNodeIds.has(edge.source) && !removedNodeIds.has(edge.target)
        ) as ProcessEdge[]
      );
    }

    // Apply node changes
    setNodes((nds) => {
      const newNodes = applyNodeChanges(changes, nds) as ProcessNode[];
      // Validation will be updated by useEffect when nodes/edges change
      return newNodes;
    });
  }, []);

  // Handle edge changes (delete, etc.)
  const onEdgesChange: OnEdgesChange = useCallback((changes) => {
    setEdges((eds) => {
      const newEdges = applyEdgeChanges(changes, eds) as ProcessEdge[];
      // Update validation when edges change
      setValidation(validateProcess(nodes, newEdges));
      return newEdges;
    });
  }, [nodes]);

  // Handle new connections between ports
  const onConnect: OnConnect = useCallback(
    (params: Connection) => {
      if (!params.source || !params.target || !params.sourceHandle || !params.targetHandle) {
        return;
      }

      // Extract port IDs from handle IDs (format: "handle-{portId}")
      const fromPortId = params.sourceHandle.replace('handle-', '');
      const toPortId = params.targetHandle.replace('handle-', '');

      // Create edge with port references
      const newEdge: ProcessEdge = {
        ...params,
        id: `edge-${params.source}-${params.target}-${crypto.randomUUID()}`,
        data: {
          fromPortId,
          toPortId,
        },
      };

      setEdges((eds) => {
        const newEdges = addEdge(newEdge, eds) as ProcessEdge[];
        // Update validation when edges change
        setValidation(validateProcess(nodes, newEdges));
        return newEdges;
      });
    },
    [nodes]
  );

  // Handle drag start from palette
  const onDragStart = useCallback((_event: React.DragEvent, _componentType: 'feed' | 'reactor' | 'outlet') => {
    // Visual feedback can be added here if needed
  }, []);

  // Handle drag end
  const onDragEnd = useCallback(() => {
    // Cleanup if needed
  }, []);

  // Handle drop from palette onto canvas
  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      if (!reactFlowWrapper.current || !reactFlowInstance) {
        return;
      }

      const reactFlowBounds = reactFlowWrapper.current.getBoundingClientRect();
      const data = event.dataTransfer.getData('application/reactflow');

      if (!data) {
        return;
      }

      try {
        const { componentType, componentData } = JSON.parse(data);

        // Get position relative to React Flow viewport
        const position = reactFlowInstance.screenToFlowPosition({
          x: event.clientX - reactFlowBounds.left,
          y: event.clientY - reactFlowBounds.top,
        });

        // Create new node
        const newNode = createProcessNode(componentData, position);
        setNodes((nds) => {
          const newNodes = nds.concat(newNode);
          // Update validation when nodes change
          setValidation(validateProcess(newNodes, edges));
          return newNodes;
        });
      } catch (error) {
        console.error('Error parsing drag data:', error);
      }
    },
    [reactFlowInstance]
  );

  // Prevent default drag behavior on canvas
  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  // Handle edge reconnect start - track that reconnect hasn't succeeded yet
  const onReconnectStart = useCallback(() => {
    edgeReconnectSuccessful.current = false;
  }, []);

  // Handle edge reconnect - update edge with new connection
  const onReconnect: OnReconnect = useCallback(
    (oldEdge, newConnection) => {
      if (!newConnection.source || !newConnection.target || !newConnection.sourceHandle || !newConnection.targetHandle) {
        return;
      }

      // Extract port IDs from handle IDs (format: "handle-{portId}")
      const fromPortId = newConnection.sourceHandle.replace('handle-', '');
      const toPortId = newConnection.targetHandle.replace('handle-', '');

      // Create updated edge with new port references
      const updatedEdge: ProcessEdge = {
        ...oldEdge,
        ...newConnection,
        data: {
          fromPortId,
          toPortId,
        },
      };

      edgeReconnectSuccessful.current = true;
      setEdges((els) => {
        const newEdges = reconnectEdge(updatedEdge, newConnection, els) as ProcessEdge[];
        // Update validation when edges change
        setValidation(validateProcess(nodes, newEdges));
        return newEdges;
      });
    },
    [nodes]
  );

  // Handle edge reconnect end - delete edge if dropped on pane (not reconnected)
  const onReconnectEnd = useCallback(
    (_event: MouseEvent | TouchEvent, edge: ProcessEdge) => {
      if (!edgeReconnectSuccessful.current) {
        setEdges((eds) => {
          const newEdges = eds.filter((e) => e.id !== edge.id);
          // Update validation when edges change
          setValidation(validateProcess(nodes, newEdges));
          return newEdges;
        });
      }

      edgeReconnectSuccessful.current = true;
    },
    [nodes]
  );

  // Handle node settings click (replaces right-click)
  const handleNodeSettingsClick = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
  }, []);

  // Handle reactor results click
  const handleReactorResultsClick = useCallback((nodeId: string) => {
    setSelectedReactorNodeId(nodeId);
  }, []);

  // Handle dynamic simulation click
  const handleDynamicSimulationClick = useCallback((nodeId: string) => {
    setSelectedDynamicSimulationNodeId(nodeId);
  }, []);

  // Handle node data updates from settings drawer
  const handleNodeUpdate = useCallback(
    (nodeId: string, updates: Partial<BaseComponentData>) => {
      setNodes((nds) =>
        nds.map((node) =>
          node.id === nodeId ? { ...node, data: { ...node.data, ...updates } } : node
        )
      );
    },
    []
  );

  // Remove edges that reference a deleted port
  const handlePortRemove = useCallback(
    (portId: string) => {
      setEdges((eds) =>
        eds.filter(
          (edge) =>
            edge.data?.fromPortId !== portId && edge.data?.toPortId !== portId
        )
      );
    },
    []
  );

  // Handle calculation trigger (steady-state)
  const handleCalculate = useCallback(async () => {
    // Run validation and log warnings
    const currentValidation = validateProcess(nodes, edges);
    setValidation(currentValidation);
    logValidationWarnings(currentValidation);
    
    // Calculate process
    const result = await calculateProcess(nodes, edges);
    
    // Apply results back to nodes
    setNodes((nds) =>
      nds.map((node) => ({
        ...node,
        data: {
          ...node.data,
          calculated: result[node.id] ?? node.data.calculated,
        },
      }))
    );
  }, [nodes, edges]);

  // Handle simulation mode change
  const handleModeChange = useCallback((mode: 'steady-state' | 'dynamic') => {
    setSimulationMode(mode);
    // Stop dynamic simulation if switching to steady-state
    if (mode === 'steady-state' && simulationController) {
      simulationController.stop();
      setSimulationController(null);
      setIsSimulationRunning(false);
      setIsSimulationPaused(false);
      setCurrentSimulationTime(0);
    }
  }, [simulationController]);

  // Handle dynamic simulation start
  const handleSimulationStart = useCallback(() => {
    if (simulationController) {
      return; // Already running
    }

    // Run validation
    const currentValidation = validateProcess(nodes, edges);
    setValidation(currentValidation);
    logValidationWarnings(currentValidation);

    if (currentValidation.hasFlowErrors) {
      return; // Don't start if there are flow errors
    }

    const controller = startDynamicSimulation(
      nodes,
      edges,
      0, // t0
      null, // tEnd (indefinite)
      (state: SimulationState) => {
        setCurrentSimulationTime(state.time);
        setIsSimulationRunning(state.isRunning);
        setIsSimulationPaused(state.isPaused);
      }
    );

    setSimulationController(controller);
    setIsSimulationRunning(true); // Set immediately when starting
    setIsSimulationPaused(false);
    controller.start();
  }, [nodes, edges, simulationController]);

  // Handle simulation pause
  const handleSimulationPause = useCallback(() => {
    simulationController?.pause();
  }, [simulationController]);

  // Handle simulation resume
  const handleSimulationResume = useCallback(() => {
    simulationController?.resume();
  }, [simulationController]);

  // Handle simulation stop
  const handleSimulationStop = useCallback(() => {
    if (simulationController) {
      simulationController.stop();
      setSimulationController(null);
      setIsSimulationRunning(false);
      setIsSimulationPaused(false);
      setCurrentSimulationTime(0);
    }
  }, [simulationController]);

  // Handle simulation reset
  const handleSimulationReset = useCallback(() => {
    if (simulationController) {
      simulationController.stop();
      setSimulationController(null);
    }
    setIsSimulationRunning(false);
    setIsSimulationPaused(false);
    setCurrentSimulationTime(0);
  }, [simulationController]);

  // Handle node navigation from validation panel
  const handleNodeNavigation = useCallback(
    (nodeId: string) => {
      if (!reactFlowInstance) return;

      // Select the node
      setSelectedNodeId(nodeId);

      // Focus on the node using fitView
      reactFlowInstance.fitView({
        nodes: [{ id: nodeId }],
        padding: 0.2,
        duration: 300,
      });
    },
    [reactFlowInstance]
  );

  // Handle save process
  const handleSaveProcess = useCallback(() => {
    const defaultName = loadedProcessName || '';
    const name = window.prompt('Enter a name for this process:', defaultName);
    if (!name || name.trim() === '') {
      return; // User cancelled or entered empty name
    }

    try {
      saveProcess(name.trim(), nodes, edges, loadedProcessId);
      // If we have a loaded process ID, we're updating that process (even if name changed)
      if (loadedProcessId) {
        // Keep tracking the same process, update the name
        setLoadedProcessName(name.trim());
      } else {
        // Saved as new process - clear tracking since we don't know the new ID
        setLoadedProcessId(null);
        setLoadedProcessName(null);
      }
      alert('Process saved successfully!');
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Failed to save process.');
    }
  }, [nodes, edges, loadedProcessId, loadedProcessName]);

  // Handle load process
  const handleLoadProcess = useCallback(() => {
    setIsLoadDialogOpen(true);
  }, []);

  // Memoize node types to prevent React Flow warning
  const nodeTypes = useMemo(() => {
    const validationMap = new Map<string, import('@/app/lib/validation').NodeValidation>();
    if (validation) {
      for (const nodeValidation of validation.nodes) {
        validationMap.set(nodeValidation.nodeId, nodeValidation);
      }
    }

    return {
      process: (props: NodeProps<ProcessNode>) => (
        <ProcessNodeComponent
          {...props}
          validation={validationMap.get(props.id) ?? null}
          onSettingsClick={() => handleNodeSettingsClick(props.id)}
          onResultsClick={
            props.data.componentType === 'reactor' && handleReactorResultsClick
              ? () => handleReactorResultsClick(props.id)
              : undefined
          }
          onDynamicSimulationClick={
            props.data.componentType === 'reactor' && handleDynamicSimulationClick
              ? () => handleDynamicSimulationClick(props.id)
              : undefined
          }
          isSimulationRunning={simulationMode === 'dynamic' ? isSimulationRunning : false}
        />
      ),
    };
  }, [validation, handleNodeSettingsClick, handleReactorResultsClick, handleDynamicSimulationClick, simulationMode, isSimulationRunning]);

  // Handle process loaded from dialog
  const handleProcessLoaded = useCallback(
    (processId: string) => {
      const loaded = loadProcess(processId);
      if (!loaded) {
        alert('Failed to load process.');
        return;
      }

      // Replace nodes and edges
      setNodes(loaded.nodes);
      setEdges(loaded.edges);
      
      // Track the loaded process ID and name
      setLoadedProcessId(loaded.id);
      setLoadedProcessName(loaded.name);
      
      // Close any open dialogs/drawers
      setSelectedNodeId(null);
      setSelectedReactorNodeId(null);
      
      // Fit view to show all nodes
      if (reactFlowInstance && loaded.nodes.length > 0) {
        setTimeout(() => {
          reactFlowInstance.fitView({ padding: 0.2, duration: 300 });
        }, 100);
      }
    },
    [reactFlowInstance]
  );

  return (
    <ReactFlowProvider>
      <div className="relative h-screen w-screen bg-gray-50">
        {/* Action Buttons */}
        <div className="absolute top-4 right-4 z-10 flex flex-col items-end gap-2">
          <div className="flex gap-2">
            <button
              onClick={handleSaveProcess}
              className="rounded-lg px-4 py-2 font-semibold text-white shadow-md transition-colors bg-green-600 hover:bg-green-700"
            >
              Save Process
            </button>
            <button
              onClick={handleLoadProcess}
              className="rounded-lg px-4 py-2 font-semibold text-white shadow-md transition-colors bg-purple-600 hover:bg-purple-700"
            >
              Load Process
            </button>
          </div>
          <SimulationControls
            mode={simulationMode}
            onModeChange={handleModeChange}
            onCalculate={handleCalculate}
            isRunning={isSimulationRunning}
            isPaused={isSimulationPaused}
            currentTime={currentSimulationTime}
            onStart={handleSimulationStart}
            onPause={handleSimulationPause}
            onResume={handleSimulationResume}
            onStop={handleSimulationStop}
            onReset={handleSimulationReset}
          />
        </div>

        {/* Component Palette */}
        <ComponentPalette onDragStart={onDragStart} onDragEnd={onDragEnd} />

        {/* Settings Drawer */}
        <SettingsDrawer
          nodeId={selectedNodeId}
          nodeData={selectedNodeId ? nodes.find((n) => n.id === selectedNodeId)?.data ?? null : null}
          onClose={() => setSelectedNodeId(null)}
          onUpdate={handleNodeUpdate}
        />

        {/* Reactor Results Dialog */}
        <ReactorResultsDialog
          nodeId={selectedReactorNodeId}
          nodeData={selectedReactorNodeId ? nodes.find((n) => n.id === selectedReactorNodeId)?.data ?? null : null}
          nodes={nodes}
          edges={edges}
          onClose={() => setSelectedReactorNodeId(null)}
        />

        {/* Dynamic Simulation Dialog */}
        <DynamicSimulationDialog
          nodeId={selectedDynamicSimulationNodeId ?? ''}
          open={!!selectedDynamicSimulationNodeId}
          onClose={() => setSelectedDynamicSimulationNodeId(null)}
          nodeData={
            selectedDynamicSimulationNodeId
              ? (nodes.find((n) => n.id === selectedDynamicSimulationNodeId)?.data as ReactorComponentData | undefined)
              : undefined
          }
        />

        {/* Load Process Dialog */}
        <LoadProcessDialog
          isOpen={isLoadDialogOpen}
          onClose={() => setIsLoadDialogOpen(false)}
          onLoad={handleProcessLoaded}
        />

        {/* React Flow Canvas */}
        <div ref={reactFlowWrapper} className="h-full w-full" onDrop={onDrop} onDragOver={onDragOver}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onReconnect={onReconnect}
            onReconnectStart={onReconnectStart}
            onReconnectEnd={onReconnectEnd}
            onInit={setReactFlowInstance}
            nodeTypes={nodeTypes}
            fitView
            className="bg-gray-50"
          >
            <Background />
            <Controls />
            <MiniMap />
          </ReactFlow>
        </div>

        {/* Validation Panel */}
        <ValidationPanel validation={validation} onNodeClick={handleNodeNavigation} />
      </div>
    </ReactFlowProvider>
  );
}
