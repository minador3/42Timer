import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { undoLastClockOut } from '@/lib/db/sessions';

export const dynamic = 'force-dynamic';

export async function POST() {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await undoLastClockOut(auth.sub);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.data, { status: result.status });
  } catch (error) {
    console.error('[42 Aura] undo failed:', error);
    return NextResponse.json({ error: 'Failed to undo clock-out.' }, { status: 500 });
  }
}
