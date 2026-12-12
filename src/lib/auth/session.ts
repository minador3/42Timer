import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { signSessionToken, verifySessionToken, type SessionJwtPayload } from './jwt';

export const SESSION_COOKIE_NAME = 'aura_session';
export const OAUTH_STATE_COOKIE_NAME = 'aura_oauth_state';

const THIRTY_DAYS_SECONDS = 60 * 60 * 24 * 30;

export function isSecureRequest(request?: Request): boolean {
  if (process.env.NODE_ENV !== 'production') return false;
  if (request) {
    const proto = request.headers.get('x-forwarded-proto');
    if (proto) return proto.split(',')[0].trim() === 'https';
    try {
      return new URL(request.url).protocol === 'https:';
    } catch {
      return true;
    }
  }
  return (process.env.NEXT_PUBLIC_APP_URL ?? '').startsWith('https://');
}

export async function setSessionCookie(
  response: NextResponse,
  payload: SessionJwtPayload,
  request?: Request
): Promise<void> {
  const token = await signSessionToken(payload);
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    maxAge: THIRTY_DAYS_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse, request?: Request): void {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    maxAge: 0,
  });
}

export async function getAuthenticatedSession(): Promise<SessionJwtPayload | null> {
  const cookieStore = cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export function getAppOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto') || 'https';
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return new URL(request.url).origin;
}
