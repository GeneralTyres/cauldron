'use client';

import { useEffect, useState } from 'react';

export interface SimulationControlsProps {
  mode: 'steady-state' | 'dynamic';
  onModeChange: (mode: 'steady-state' | 'dynamic') => void;
  // Steady-state props
  onCalculate?: () => void;
  // Dynamic props
  isRunning: boolean;
  isPaused: boolean;
  currentTime: number;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onReset: () => void;
  onSpeedChange?: (speed: number) => void;
}

export function SimulationControls({
  mode,
  onModeChange,
  onCalculate,
  isRunning,
  isPaused,
  currentTime,
  onStart,
  onPause,
  onResume,
  onStop,
  onReset,
  onSpeedChange,
}: SimulationControlsProps) {
  const [speed, setSpeed] = useState(1);

  // Persist mode selection to localStorage
  useEffect(() => {
    localStorage.setItem('simulationMode', mode);
  }, [mode]);

  const handleSpeedChange = (newSpeed: number) => {
    setSpeed(newSpeed);
    onSpeedChange?.(newSpeed);
  };

  return (
    <div className="flex items-center gap-4">
      {/* Mode Selector */}
      <div className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white p-1">
        <button
          onClick={() => onModeChange('steady-state')}
          className={`rounded px-3 py-1.5 text-sm font-medium transition-colors ${
            mode === 'steady-state'
              ? 'bg-blue-600 text-white'
              : 'text-gray-700 hover:bg-gray-100'
          }`}
        >
          Steady-State
        </button>
        <button
          onClick={() => onModeChange('dynamic')}
          className={`rounded px-3 py-1.5 text-sm font-medium transition-colors ${
            mode === 'dynamic'
              ? 'bg-blue-600 text-white'
              : 'text-gray-700 hover:bg-gray-100'
          }`}
        >
          Dynamic
        </button>
      </div>

      {/* Steady-State Mode Controls */}
      {mode === 'steady-state' && (
        <button
          onClick={onCalculate}
          className="rounded-lg px-4 py-2 font-semibold text-white shadow-md transition-colors bg-blue-600 hover:bg-blue-700"
        >
          Calculate
        </button>
      )}

      {/* Dynamic Mode Controls */}
      {mode === 'dynamic' && (
        <>
          {/* Time Display */}
          <div className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700">
            Time: {currentTime.toFixed(2)} s
          </div>

          {/* Control Buttons */}
          <div className="flex items-center gap-2">
            <button
              onClick={onStart}
              disabled={isRunning}
              className="rounded-lg px-4 py-2 font-semibold text-white shadow-md transition-colors disabled:bg-gray-400 disabled:cursor-not-allowed bg-green-600 hover:bg-green-700"
            >
              Start
            </button>
            {isRunning && !isPaused && (
              <button
                onClick={onPause}
                className="rounded-lg px-4 py-2 font-semibold text-white shadow-md transition-colors bg-yellow-600 hover:bg-yellow-700"
              >
                Pause
              </button>
            )}
            {isRunning && isPaused && (
              <button
                onClick={onResume}
                className="rounded-lg px-4 py-2 font-semibold text-white shadow-md transition-colors bg-green-600 hover:bg-green-700"
              >
                Resume
              </button>
            )}
            <button
              onClick={onStop}
              disabled={!isRunning}
              className="rounded-lg px-4 py-2 font-semibold text-white shadow-md transition-colors disabled:bg-gray-400 disabled:cursor-not-allowed bg-red-600 hover:bg-red-700"
            >
              Stop
            </button>
            <button
              onClick={onReset}
              className="rounded-lg px-4 py-2 font-semibold text-white shadow-md transition-colors bg-gray-600 hover:bg-gray-700"
            >
              Reset
            </button>
          </div>

          {/* Speed Control */}
          {onSpeedChange && (
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-700">Speed:</span>
              <div className="flex gap-1">
                {[1, 2, 5, 10].map((s) => (
                  <button
                    key={s}
                    onClick={() => handleSpeedChange(s)}
                    className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                      speed === s
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
