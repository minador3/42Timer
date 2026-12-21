import { SignJWT, jwtVerify } from 'jose';

export interface SessionJwtPayload {
  sub: string; // users.id UUID
  login: string;
  intraId: number;
}

const DEFAULT_DEV_SECRET = '42-aura-local-dev-secret-change-me-in-production';

function getJwtSecret(): Uint8Array {
  const configured = process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === 'production' && (!configured || configured.length < 32 || configured === DEFAULT_DEV_SECRET)) {
    throw new Error('A strong SESSION_SECRET is required.');
  }
  const secret = configured || DEFAULT_DEV_SECRET;
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionJwtPayload): Promise<string> {
  return new SignJWT({
    login: payload.login,
    intraId: payload.intraId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(getJwtSecret());
}

export async function verifySessionToken(
  token: string
): Promise<SessionJwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ['HS256'],
    });
    if (!payload.sub || typeof payload.login !== 'string') {
      return null;
    }
    return {
      sub: payload.sub,
      login: payload.login,
      intraId: Number(payload.intraId ?? 0),
    };
  } catch {
    return null;
  }
}
