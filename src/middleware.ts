import { NextRequest, NextResponse } from 'next/server';

export function middleware(request: NextRequest) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith('/api/webhook/')) return NextResponse.next();

  const expectedOrigin = process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
  if (request.headers.get('origin') !== new URL(expectedOrigin).origin) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: '/api/:path*' };
