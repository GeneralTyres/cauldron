import { NextResponse } from 'next/server';

/**
 * API route to log debug messages to the server terminal
 * Only works in development mode
 */
export async function POST(request: Request) {
  if (process.env.NODE_ENV !== 'development') {
    return NextResponse.json({ success: true });
  }

  try {
    const { message, level = 'log' } = await request.json();
    
    // Log to terminal with appropriate method
    switch (level) {
      case 'error':
        console.error(message);
        break;
      case 'warn':
        console.warn(message);
        break;
      default:
        console.log(message);
    }
    
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ success: false, error: String(error) }, { status: 400 });
  }
}
