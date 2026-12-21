import { NextResponse } from 'next/server';
import { readJsonObject } from '@/lib/http/jsonBody';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { clockInUser } from '@/lib/db/sessions';

export const dynamic = 'force-dynamic';

const ALLOWED_TRIGGERS = new Set(['manual', 'geofence', 'wifi_shortcut']);

export async function POST(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let trigger = 'manual';
  let note: string | null = null;

  const body = await readJsonObject(request, true);
  if (body instanceof Response) return body;
  if (typeof body.expectedVersion !== 'string' || !body.expectedVersion || body.expectedVersion.length > 512) {
    return NextResponse.json({ error: 'Reload the dashboard to get the current session.' }, { status: 400 });
  }
  if (typeof body.trigger === 'string' && ALLOWED_TRIGGERS.has(body.trigger)) {
    trigger = body.trigger;
  }
  if (body.note != null && (typeof body.note !== 'string' || body.note.length > 8000)) {
    return NextResponse.json({ error: 'Note must be a string of at most 8000 characters.' }, { status: 400 });
  }
  if (typeof body.note === 'string') {
    note = body.note.trim() || null;
  }

  try {
    const result = await clockInUser(auth.sub, trigger, note, body.expectedVersion);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.data, { status: result.status });
  } catch {
    console.error('[42 Aura] clock-in failed:');
    return NextResponse.json({ error: 'Failed to clock in.' }, { status: 500 });
  }
}
