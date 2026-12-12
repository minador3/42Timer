import { NextResponse } from 'next/server';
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

  try {
    const body = (await request.json()) as { trigger?: string; note?: string };
    if (body.trigger && ALLOWED_TRIGGERS.has(body.trigger)) {
      trigger = body.trigger;
    }
    if (typeof body.note === 'string') {
      note = body.note.trim() || null;
    }
  } catch {
    // Allow empty body
  }

  try {
    const result = await clockInUser(auth.sub, trigger, note);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.data, { status: result.status });
  } catch (error) {
    console.error('[42 Aura] clock-in failed:', error);
    return NextResponse.json({ error: 'Failed to clock in.' }, { status: 500 });
  }
}
