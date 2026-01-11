import { NextResponse } from 'next/server';
import { appendFile } from 'fs/promises';
import { join } from 'path';

/**
 * API route to log debug messages to a file
 * Only works in development mode
 * Appends to the log file with timestamps
 */
export async function POST(request: Request) {
  if (process.env.NODE_ENV !== 'development') {
    return NextResponse.json({ success: true });
  }

  try {
    const { message, level = 'log' } = await request.json();
    
    // Append to file with timestamp
    const logPath = join(process.cwd(), 'debug.log');
    const timestamp = new Date().toISOString();
    const logEntry = `[${timestamp}] [${level.toUpperCase()}]\n${message}\n\n`;
    
    await appendFile(logPath, logEntry, 'utf-8');
    
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ success: false, error: String(error) }, { status: 400 });
  }
}
