'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { simulationSubscription, type NodeState } from '@/app/lib/simulationSubscription';

export interface TimeSeriesGraphVariable {
  key: string; // Variable key (e.g., 'temperature', 'A', 'B' for components)
  label: string; // Display label (e.g., 'Temperature (°C)', 'Component A')
  color?: string; // Optional color
  unit?: string; // Optional unit for formatting
}

export interface TimeSeriesGraphProps {
  nodeId: string; // Node ID to subscribe to
  variables: TimeSeriesGraphVariable[];
  title?: string;
  maxDataPoints?: number; // Default: 1000
  height?: number; // Default: 300
}

interface DataPoint {
  time: number; // Simulation time (s)
  [key: string]: number | undefined; // Variable values
}

export function TimeSeriesGraph({
  nodeId,
  variables,
  title,
  maxDataPoints = 1000,
  height = 300,
}: TimeSeriesGraphProps) {
  const [data, setData] = useState<DataPoint[]>([]);

  // Extract variable values from NodeState
  const extractVariableValue = useCallback(
    (nodeState: NodeState, variable: TimeSeriesGraphVariable): number | undefined => {
      if (variable.key === 'temperature') {
        // Convert K to °C
        return nodeState.temperature - 273.15;
      } else {
        // Component fraction
        const concentration = nodeState.outletProperties.concentrations?.find(
          (c) => c.substance === variable.key
        );
        return concentration?.value;
      }
    },
    []
  );

  // Subscribe to simulation updates
  useEffect(() => {
    let currentTime = 0;
    let lastUpdateTime = Date.now();
    const DEFAULT_DT = 0.01; // Default simulation time step (s)

    const unsubscribe = simulationSubscription.subscribe(nodeId, (nodeState: NodeState) => {
      // Estimate time based on update frequency
      // Updates are throttled to ~60 FPS, so each update represents approximately DEFAULT_DT seconds
      // This is an approximation - ideally time would be included in NodeState
      currentTime += DEFAULT_DT;

      // Extract values for all variables
      const newPoint: DataPoint = { time: currentTime };
      for (const variable of variables) {
        const value = extractVariableValue(nodeState, variable);
        if (value !== undefined) {
          newPoint[variable.key] = value;
        }
      }

      // Add new data point
      setData((prevData) => {
        const newData = [...prevData, newPoint];
        // Limit data points
        if (newData.length > maxDataPoints) {
          return newData.slice(-maxDataPoints);
        }
        return newData;
      });
    });

    return () => unsubscribe();
  }, [nodeId, variables, maxDataPoints, extractVariableValue]);

  // Generate colors for variables if not provided
  const colors = [
    '#ef4444', // red
    '#3b82f6', // blue
    '#10b981', // green
    '#f59e0b', // amber
    '#8b5cf6', // purple
    '#ec4899', // pink
    '#06b6d4', // cyan
    '#84cc16', // lime
  ];

  return (
    <div className="w-full">
      {title && (
        <h3 className="mb-2 text-lg font-semibold text-gray-800">{title}</h3>
      )}
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="time"
            label={{ value: 'Time (s)', position: 'insideBottom', offset: -5 }}
          />
          <YAxis />
          <Tooltip />
          <Legend />
          {variables.map((variable, index) => (
            <Line
              key={variable.key}
              type="monotone"
              dataKey={variable.key}
              name={variable.label}
              stroke={variable.color || colors[index % colors.length]}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
