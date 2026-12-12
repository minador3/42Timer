import crypto from 'crypto';
import { NextResponse } from 'next/server';
import {
  getAppOrigin,
  isSecureRequest,
  OAUTH_STATE_COOKIE_NAME,
} from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const clientId = process.env.FORTYTWO_CLIENT_ID?.trim();
  const origin = getAppOrigin(request);

  if (!clientId) {
    return NextResponse.redirect(`${origin}/?auth_error=oauth_not_configured`);
  }

  const redirectUri =
    process.env.FORTYTWO_REDIRECT_URI?.trim() || `${origin}/api/auth/42/callback`;
  const state = crypto.randomBytes(24).toString('hex');

  const authorizeUrl = new URL('https://api.intra.42.fr/oauth/authorize');
  authorizeUrl.searchParams.set('client_id', clientId);
  authorizeUrl.searchParams.set('redirect_uri', redirectUri);
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('scope', 'public');
  authorizeUrl.searchParams.set('state', state);

  const response = NextResponse.redirect(authorizeUrl.toString());
  response.cookies.set(OAUTH_STATE_COOKIE_NAME, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    maxAge: 600,
  });

  return response;
}
