import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { stepOutBreakUser } from '@/lib/db/sessions';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let trigger = 'break';
  try {
    const body = (await request.json()) as { trigger?: string };
    if (body.trigger && ['manual', 'geofence', 'wifi_shortcut', 'break'].includes(body.trigger)) {
      trigger = body.trigger;
    }
  } catch {
    // Allow empty body
  }

  try {
    const result = await stepOutBreakUser(auth.sub, trigger);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.data, { status: result.status });
  } catch (error) {
    console.error('[42 Aura] break failed:', error);
    return NextResponse.json({ error: 'Failed to mark break.' }, { status: 500 });
  }
}
