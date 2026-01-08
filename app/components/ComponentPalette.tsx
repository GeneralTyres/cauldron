'use client';

import { useState } from 'react';
import {
  createFeedComponentData,
  createReactorComponentData,
  createOutletComponentData,
} from '../types/process';

type ComponentTemplate = {
  type: 'feed' | 'reactor' | 'outlet';
  label: string;
  icon: string;
  description: string;
};

const templates: ComponentTemplate[] = [
  {
    type: 'feed',
    label: 'Feed',
    icon: '📥',
    description: '0 inlets, 1 outlet',
  },
  {
    type: 'reactor',
    label: 'Reactor',
    icon: '⚗️',
    description: '1 inlet, 1 outlet',
  },
  {
    type: 'outlet',
    label: 'Outlet',
    icon: '📤',
    description: '1 inlet, 0 outlets',
  },
];

type ComponentPaletteProps = {
  onDragStart: (event: React.DragEvent, componentType: 'feed' | 'reactor' | 'outlet') => void;
  onDragEnd: () => void;
};

export function ComponentPalette({ onDragStart, onDragEnd }: ComponentPaletteProps) {
  const [isCollapsed, setIsCollapsed] = useState(false);

  const handleDragStart = (event: React.DragEvent, componentType: 'feed' | 'reactor' | 'outlet') => {
    // Create a data object that will be used when dropping
    const componentData =
      componentType === 'feed'
        ? createFeedComponentData()
        : componentType === 'reactor'
          ? createReactorComponentData()
          : createOutletComponentData();

    event.dataTransfer.setData('application/reactflow', JSON.stringify({ componentType, componentData }));
    event.dataTransfer.effectAllowed = 'move';
    onDragStart(event, componentType);
  };

  return (
    <div
      className={`absolute left-0 top-0 z-10 h-full bg-white shadow-lg transition-all ${
        isCollapsed ? 'w-12' : 'w-64'
      }`}
    >
      {/* Toggle Button */}
      <button
        onClick={() => setIsCollapsed(!isCollapsed)}
        className="flex h-12 w-full items-center justify-center border-b border-gray-200 bg-gray-50 hover:bg-gray-100"
        aria-label={isCollapsed ? 'Expand palette' : 'Collapse palette'}
      >
        {isCollapsed ? (
          <span className="text-xl">▶</span>
        ) : (
          <span className="text-sm font-medium text-gray-700">Components</span>
        )}
      </button>

      {!isCollapsed && (
        <div className="p-4">
          <div className="mb-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Drag to Canvas
          </div>
          <div className="space-y-2">
            {templates.map((template) => (
              <div
                key={template.type}
                draggable
                onDragStart={(e) => handleDragStart(e, template.type)}
                onDragEnd={onDragEnd}
                className="flex cursor-grab items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 transition-all hover:border-blue-400 hover:shadow-md active:cursor-grabbing"
              >
                <div className="text-2xl">{template.icon}</div>
                <div className="flex-1">
                  <div className="font-medium text-gray-800">{template.label}</div>
                  <div className="text-xs text-gray-500">{template.description}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
