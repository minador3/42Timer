import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { signSessionToken, verifySessionToken, type SessionJwtPayload } from './jwt';

export const SESSION_COOKIE_NAME = 'aura_session';
export const OAUTH_STATE_COOKIE_NAME = 'aura_oauth_state';

const THIRTY_DAYS_SECONDS = 60 * 60 * 24 * 30;

export function isSecureRequest(): boolean {
  return process.env.NODE_ENV === 'production';
}

export async function setSessionCookie(
  response: NextResponse,
  payload: SessionJwtPayload
): Promise<void> {
  const token = await signSessionToken(payload);
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(),
    path: '/',
    maxAge: THIRTY_DAYS_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(),
    path: '/',
    maxAge: 0,
  });
}

export async function getAuthenticatedSession(): Promise<SessionJwtPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export function getAppOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('NEXT_PUBLIC_APP_URL is required.');
  }
  return new URL(request.url).origin;
}
