import { SignJWT, jwtVerify } from 'jose';
import type { UndoTarget } from '@/lib/db/sessionState';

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
      requiredClaims: ['sub', 'iat', 'exp'],
    });
    if (payload.aud !== undefined || !payload.sub || typeof payload.login !== 'string') {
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

export async function signUndoReceipt(userId: string, target: UndoTarget): Promise<string> {
  return new SignJWT({ ...target })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setAudience('42timer:undo')
    .setIssuedAt()
    .setExpirationTime('60s')
    .sign(getJwtSecret());
}

export async function verifyUndoReceipt(token: string, userId: string): Promise<UndoTarget | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ['HS256'],
      audience: '42timer:undo',
      subject: userId,
      requiredClaims: ['exp'],
    });
    if (typeof payload.version !== 'string' ||
        (payload.restoreStatus !== 'active' && payload.restoreStatus !== 'on_break') ||
        (payload.restoreTrigger !== null && typeof payload.restoreTrigger !== 'string')) return null;
    return {
      version: payload.version,
      restoreStatus: payload.restoreStatus,
      restoreTrigger: payload.restoreTrigger,
    };
  } catch {
    return null;
  }
}
