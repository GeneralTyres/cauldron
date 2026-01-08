/**
 * Debug logger that sends logs to server terminal via API route
 * Falls back to console.log if API call fails
 */

const DEBUG_ENABLED = process.env.NODE_ENV === 'development';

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
 * Log a message to both browser console and server terminal
 */
export function debugLog(message: string, ...args: any[]) {
  const fullMessage = args.length > 0 
    ? `${message} ${args.map(arg => typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg)).join(' ')}`
    : message;
  
  // Always log to browser console
  console.log(message, ...args);
  
  // Also send to server terminal
  logToServer(fullMessage, 'log');
}

/**
 * Log a warning to both browser console and server terminal
 */
export function debugWarn(message: string, ...args: any[]) {
  const fullMessage = args.length > 0 
    ? `${message} ${args.map(arg => typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg)).join(' ')}`
    : message;
  
  console.warn(message, ...args);
  logToServer(fullMessage, 'warn');
}

/**
 * Log an error to both browser console and server terminal
 */
export function debugError(message: string, ...args: any[]) {
  const fullMessage = args.length > 0 
    ? `${message} ${args.map(arg => typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg)).join(' ')}`
    : message;
  
  console.error(message, ...args);
  logToServer(fullMessage, 'error');
}
