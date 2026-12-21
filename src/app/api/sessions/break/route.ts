import { NextResponse } from 'next/server';
import { readJsonObject } from '@/lib/http/jsonBody';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { stepOutBreakUser } from '@/lib/db/sessions';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let trigger = 'break';
  const body = await readJsonObject(request, true);
  if (body instanceof Response) return body;
  if (typeof body.expectedVersion !== 'string' || !body.expectedVersion || body.expectedVersion.length > 512) {
    return NextResponse.json({ error: 'Reload the dashboard to get the current session.' }, { status: 400 });
  }
  if (typeof body.trigger === 'string' && ['manual', 'geofence', 'wifi_shortcut', 'break'].includes(body.trigger)) {
    trigger = body.trigger;
  }

  try {
    const result = await stepOutBreakUser(auth.sub, trigger, body.expectedVersion);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.data, { status: result.status });
  } catch {
    console.error('[42 Aura] break failed:');
    return NextResponse.json({ error: 'Failed to mark break.' }, { status: 500 });
  }
}
