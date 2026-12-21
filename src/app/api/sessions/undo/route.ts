import { NextResponse } from 'next/server';
import { verifyUndoReceipt } from '@/lib/auth/jwt';
import { readJsonObject } from '@/lib/http/jsonBody';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { undoLastClockOut } from '@/lib/db/sessions';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await readJsonObject(request);
    if (body instanceof Response) return body;
    const undo = typeof body.undoToken === 'string' ? await verifyUndoReceipt(body.undoToken, auth.sub) : null;
    if (!undo) return NextResponse.json({ error: 'This clock-out can no longer be undone.' }, { status: 409 });
    const result = await undoLastClockOut(auth.sub, undo);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.data, { status: result.status });
  } catch {
    console.error('[42 Aura] undo failed:');
    return NextResponse.json({ error: 'Failed to undo clock-out.' }, { status: 500 });
  }
}
