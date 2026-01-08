'use client';

import { useState, useMemo } from 'react';
import type { ProcessValidation, NodeValidation } from '../lib/validation';

type ValidationPanelProps = {
  validation: ProcessValidation | null;
  onNodeClick: (nodeId: string) => void;
};

export function ValidationPanel({ validation, onNodeClick }: ValidationPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  // Calculate total issue count
  const issueCount = useMemo(() => {
    if (!validation) return 0;
    
    let count = 0;
    for (const nodeValidation of validation.nodes) {
      count += nodeValidation.unconnectedInlets.length;
      count += nodeValidation.unconnectedOutlets.length;
      count += nodeValidation.inletsWithoutFlow.length;
      count += nodeValidation.parameterErrors.length;
    }
    return count;
  }, [validation]);

  // Get nodes with issues
  const nodesWithIssues = useMemo(() => {
    if (!validation) return [];
    
    return validation.nodes.filter(
      (nodeValidation) =>
        nodeValidation.unconnectedInlets.length > 0 ||
        nodeValidation.unconnectedOutlets.length > 0 ||
        nodeValidation.inletsWithoutFlow.length > 0 ||
        nodeValidation.parameterErrors.length > 0
    );
  }, [validation]);

  // Don't show panel if no issues
  if (!validation || issueCount === 0) {
    return null;
  }

  const hasErrors = validation.hasFlowErrors || validation.hasParameterErrors;
  const hasWarnings = validation.hasWarnings;

  return (
    <div
      className={`fixed bottom-0 left-0 right-0 z-30 bg-white border-t-2 border-gray-300 shadow-lg transition-all duration-300 ease-in-out ${
        isExpanded ? 'h-[300px]' : 'h-[60px]'
      }`}
    >
      {/* Header/Badge */}
      <div
        className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-gray-50 transition-colors border-b border-gray-200"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="flex items-center gap-3">
          <div
            className={`rounded-full px-3 py-1 text-sm font-semibold text-white shadow-sm ${
              hasErrors ? 'bg-red-500' : 'bg-yellow-500'
            }`}
          >
            {issueCount} {issueCount === 1 ? 'Issue' : 'Issues'}
          </div>
          <span className="text-sm font-medium text-gray-700">
            {hasErrors ? 'Validation Errors' : 'Validation Warnings'}
          </span>
        </div>
        <button
          className="rounded p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-700 transition-colors"
          aria-label={isExpanded ? 'Collapse' : 'Expand'}
          onClick={(e) => {
            e.stopPropagation();
            setIsExpanded(!isExpanded);
          }}
        >
          <svg
            className={`h-5 w-5 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      </div>

      {/* Expanded Content */}
      {isExpanded && (
        <div className="h-[calc(100%-60px)] overflow-y-auto px-4 pb-4">
          <div className="space-y-3">
            {nodesWithIssues.map((nodeValidation) => (
              <NodeIssueGroup
                key={nodeValidation.nodeId}
                nodeValidation={nodeValidation}
                onNodeClick={onNodeClick}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

type NodeIssueGroupProps = {
  nodeValidation: NodeValidation;
  onNodeClick: (nodeId: string) => void;
};

function NodeIssueGroup({ nodeValidation, onNodeClick }: NodeIssueGroupProps) {
  const nodeTypeLabel =
    nodeValidation.nodeType.charAt(0).toUpperCase() + nodeValidation.nodeType.slice(1);

  const hasErrors = nodeValidation.inletsWithoutFlow.length > 0 || nodeValidation.parameterErrors.length > 0;
  const hasWarnings =
    nodeValidation.unconnectedInlets.length > 0 || nodeValidation.unconnectedOutlets.length > 0;

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 hover:border-gray-300 transition-colors">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-gray-800">{nodeTypeLabel}</span>
          <span className="text-xs text-gray-500 font-mono">({nodeValidation.nodeId.slice(0, 8)}...)</span>
        </div>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onNodeClick(nodeValidation.nodeId);
          }}
          className="rounded px-2 py-1 text-xs text-blue-600 hover:text-blue-800 hover:bg-blue-50 font-medium transition-colors"
        >
          Focus
        </button>
      </div>

      <div className="space-y-1.5">
        {/* Errors */}
        {(nodeValidation.inletsWithoutFlow.length > 0 || nodeValidation.parameterErrors.length > 0) && (
          <div>
            <div className="flex items-center gap-1 mb-1">
              <span className="text-xs font-semibold text-red-600">Errors:</span>
            </div>
            {nodeValidation.inletsWithoutFlow.map((port) => (
              <div key={port.portId} className="ml-4 text-xs text-red-600 flex items-center gap-1">
                <span className="text-red-500">●</span>
                <span>Inlet "{port.portName}" has no flow</span>
              </div>
            ))}
            {nodeValidation.parameterErrors.map((error, index) => (
              <div key={index} className="ml-4 text-xs text-red-600 flex items-center gap-1">
                <span className="text-red-500">●</span>
                <span>{error}</span>
              </div>
            ))}
          </div>
        )}

        {/* Warnings */}
        {nodeValidation.unconnectedInlets.length > 0 && (
          <div>
            <div className="flex items-center gap-1 mb-1">
              <span className="text-xs font-semibold text-yellow-600">Warnings:</span>
            </div>
            {nodeValidation.unconnectedInlets.map((port) => (
              <div key={port.portId} className="ml-4 text-xs text-yellow-600 flex items-center gap-1">
                <span className="text-yellow-500">●</span>
                <span>Inlet "{port.portName}" is not connected</span>
              </div>
            ))}
          </div>
        )}

        {nodeValidation.unconnectedOutlets.length > 0 && (
          <div>
            {nodeValidation.unconnectedInlets.length === 0 && (
              <div className="flex items-center gap-1 mb-1">
                <span className="text-xs font-semibold text-yellow-600">Warnings:</span>
              </div>
            )}
            {nodeValidation.unconnectedOutlets.map((port) => (
              <div key={port.portId} className="ml-4 text-xs text-yellow-600 flex items-center gap-1">
                <span className="text-yellow-500">●</span>
                <span>Outlet "{port.portName}" is not connected</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
