'use client';

import { useEffect, useState } from 'react';
import { listProcesses, deleteProcess, type SavedProcess } from '../lib/processStorage';

type LoadProcessDialogProps = {
  isOpen: boolean;
  onClose: () => void;
  onLoad: (processId: string) => void;
};

/**
 * Format timestamp for display
 */
function formatTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function LoadProcessDialog({ isOpen, onClose, onLoad }: LoadProcessDialogProps) {
  const [processes, setProcesses] = useState<Array<{ id: string; name: string; timestamp: number }>>([]);
  const [processToDelete, setProcessToDelete] = useState<string | null>(null);

  // Load processes when dialog opens
  useEffect(() => {
    if (isOpen) {
      setProcesses(listProcesses());
    }
  }, [isOpen]);

  // Handle escape key
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  const handleDelete = (processId: string, processName: string) => {
    if (window.confirm(`Are you sure you want to delete "${processName}"?`)) {
      deleteProcess(processId);
      setProcesses(listProcesses());
      setProcessToDelete(null);
    }
  };

  const handleLoad = (processId: string) => {
    onLoad(processId);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-black bg-opacity-50 transition-opacity"
        onClick={onClose}
      />

      {/* Dialog */}
      <div
        className={`fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 transform overflow-y-auto rounded-lg bg-white shadow-2xl transition-all ${
          isOpen ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-gray-50 px-6 py-4">
          <h2 className="text-xl font-semibold text-gray-800">Load Process</h2>
          <button
            onClick={onClose}
            className="rounded p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-700"
            aria-label="Close dialog"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="px-6 py-6">
          {processes.length === 0 ? (
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-8 text-center">
              <p className="text-gray-600">No saved processes found.</p>
              <p className="mt-2 text-sm text-gray-500">Save a process to get started.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {processes.map((process) => (
                <div
                  key={process.id}
                  className="group flex items-center justify-between rounded-lg border border-gray-200 bg-white p-4 shadow-sm transition-all hover:border-blue-300 hover:shadow-md"
                >
                  <button
                    onClick={() => handleLoad(process.id)}
                    className="flex-1 text-left"
                  >
                    <div className="font-semibold text-gray-800">{process.name}</div>
                    <div className="mt-1 text-sm text-gray-500">
                      {formatTimestamp(process.timestamp)}
                    </div>
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(process.id, process.name);
                    }}
                    className="ml-4 rounded p-2 text-gray-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
                    aria-label={`Delete ${process.name}`}
                    title={`Delete ${process.name}`}
                  >
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
