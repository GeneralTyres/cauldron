import { Handle, Position } from '@xyflow/react';
import type { Port } from '../types/process';
import type React from 'react';

type PortHandleProps = {
  port: Port;
  type: 'source' | 'target';
  position: Position;
  index: number;
  totalPorts: number;
};

export function PortHandle({ port, type, position, index, totalPorts }: PortHandleProps) {
  // Calculate vertical offset based on index to space ports evenly
  // Ports are distributed evenly across the height, centered
  // For a single port: 50% (center)
  // For multiple ports: evenly spaced from top to bottom
  const spacing = totalPorts > 1 ? 100 / (totalPorts + 1) : 50;
  const offset = totalPorts > 1 ? spacing * (index + 1) : 50;

  // Calculate position offset - move handles outward
  const getPositionStyle = (): React.CSSProperties => {
    const baseStyle: React.CSSProperties = {
      width: '12px',
      height: '12px',
      borderRadius: '50%',
      backgroundColor: type === 'source' ? '#10b981' : '#3b82f6',
      border: '2px solid white',
      cursor: 'crosshair',
    };

    if (position === Position.Left) {
      return {
        ...baseStyle,
        left: '-6px', // Move outward from left edge
        top: `${offset}%`,
        transform: 'translateY(-50%)',
      };
    } else if (position === Position.Right) {
      return {
        ...baseStyle,
        right: '-6px', // Move outward from right edge
        top: `${offset}%`,
        transform: 'translateY(-50%)',
      };
    } else if (position === Position.Top) {
      return {
        ...baseStyle,
        top: '-6px',
        left: `${offset}%`,
        transform: 'translateX(-50%)',
      };
    } else {
      return {
        ...baseStyle,
        bottom: '-6px',
        left: `${offset}%`,
        transform: 'translateX(-50%)',
      };
    }
  };

  return (
    <Handle
      id={`handle-${port.id}`}
      type={type}
      position={position}
      style={getPositionStyle()}
    />
  );
}
