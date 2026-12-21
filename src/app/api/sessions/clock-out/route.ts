import { NextResponse } from 'next/server';
import { readJsonObject } from '@/lib/http/jsonBody';
import { signUndoReceipt } from '@/lib/auth/jwt';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { clockOutUser } from '@/lib/db/sessions';

export const dynamic = 'force-dynamic';

const ALLOWED_TRIGGERS = new Set(['manual', 'geofence', 'wifi_shortcut']);

export async function POST(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let trigger = 'manual';
  const body = await readJsonObject(request, true);
  if (body instanceof Response) return body;
  if (typeof body.expectedVersion !== 'string' || !body.expectedVersion || body.expectedVersion.length > 512) {
    return NextResponse.json({ error: 'Reload the dashboard to get the current session.' }, { status: 400 });
  }
  if (typeof body.trigger === 'string' && ALLOWED_TRIGGERS.has(body.trigger)) {
    trigger = body.trigger;
  }

  try {
    const result = await clockOutUser(auth.sub, trigger, body.expectedVersion);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const { undo, ...data } = result.data!;
    return NextResponse.json({
      ...data,
      ...(undo && { undoToken: await signUndoReceipt(auth.sub, undo) }),
    }, { status: result.status });
  } catch {
    console.error('[42 Aura] clock-out failed:');
    return NextResponse.json({ error: 'Failed to clock out.' }, { status: 500 });
  }
}
