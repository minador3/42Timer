import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { deleteSessionById, updateSessionById } from '@/lib/db/sessions';

export const dynamic = 'force-dynamic';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  request: Request,
  context: { params: { id: string } }
) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sessionId = context.params.id;
  if (!UUID_REGEX.test(sessionId)) {
    return NextResponse.json({ error: 'Invalid session ID.' }, { status: 400 });
  }

  try {
    const body = (await request.json()) as {
      clockInAt?: string;
      clockOutAt?: string | null;
      note?: string | null;
    };

    const result = await updateSessionById(auth.sub, sessionId, {
      clockInAt: body.clockInAt,
      clockOutAt: body.clockOutAt,
      note: body.note,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.data, { status: result.status });
  } catch (error) {
    console.error('[42 Aura] session update failed:', error);
    return NextResponse.json({ error: 'Failed to update session.' }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: { id: string } }
) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sessionId = context.params.id;
  if (!UUID_REGEX.test(sessionId)) {
    return NextResponse.json({ error: 'Invalid session ID.' }, { status: 400 });
  }

  try {
    const result = await deleteSessionById(auth.sub, sessionId);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.data, { status: result.status });
  } catch (error) {
    console.error('[42 Aura] session delete failed:', error);
    return NextResponse.json({ error: 'Failed to delete session.' }, { status: 500 });
  }
}
