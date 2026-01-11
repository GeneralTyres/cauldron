/**
 * Debug logger that accumulates logs and sends them to server terminal via API route
 * Falls back to console.log if API call fails
 */

const DEBUG_ENABLED = process.env.NODE_ENV === 'development';

interface LogEntry {
  message: string;
  level: 'log' | 'warn' | 'error';
}

// Accumulated logs
const logBuffer: LogEntry[] = [];
// Flag to prevent multiple concurrent print operations
let isPrinting = false;

async function logToServer(message: string, level: 'log' | 'warn' | 'error' = 'log') {
  if (!DEBUG_ENABLED) return;
  
  try {
    await fetch('/api/debug-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, level }),
    });
  } catch (error) {
    // Silently fail - fallback to console
  }
}

/**
 * Log a message to browser console and accumulate for later printing
 */
export function debugLog(message: string, ...args: any[]) {
  const fullMessage = args.length > 0 
    ? `${message} ${args.map(arg => typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg)).join(' ')}`
    : message;
  
  // Always log to browser console
  // console.log(message, ...args);
  
  // Accumulate for later printing
  logBuffer.push({ message: fullMessage, level: 'log' });
}

/**
 * Log a warning to browser console and accumulate for later printing
 */
export function debugWarn(message: string, ...args: any[]) {
  const fullMessage = args.length > 0 
    ? `${message} ${args.map(arg => typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg)).join(' ')}`
    : message;
  
  console.warn(message, ...args);
  logBuffer.push({ message: fullMessage, level: 'warn' });
}

/**
 * Log an error to browser console and accumulate for later printing
 */
export function debugError(message: string, ...args: any[]) {
  const fullMessage = args.length > 0 
    ? `${message} ${args.map(arg => typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg)).join(' ')}`
    : message;
  
  console.error(message, ...args);
  logBuffer.push({ message: fullMessage, level: 'error' });
}

/**
 * Print all accumulated logs to the server terminal
 * This should be called at the end of calculations
 */
export async function printDebugLogs(): Promise<void> {
  if (!DEBUG_ENABLED || logBuffer.length === 0 || isPrinting) return;

  isPrinting = true;

  try {
    // Create a copy of the buffer and clear it immediately to prevent new logs from being added
    const logsToPrint = [...logBuffer];
    logBuffer.length = 0;

    // Concatenate all logs into one string, preserving order
    const combinedMessage = logsToPrint
      .map(entry => entry.message)
      .join('\n');

    // Use 'log' as the level for the combined message
    await logToServer(combinedMessage, 'log');
  } finally {
    isPrinting = false;
  }
}

/**
 * Clear accumulated logs without printing
 */
export function clearDebugLogs(): void {
  logBuffer.length = 0;
  isPrinting = false;
}
