import { NextResponse } from 'next/server';
import { readJsonObject } from '@/lib/http/jsonBody';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { createManualSession } from '@/lib/db/sessions';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await readJsonObject(request);
    if (body instanceof Response) return body;

    if (typeof body.clockInAt !== 'string' || typeof body.clockOutAt !== 'string') {
      return NextResponse.json(
        { error: 'Both clockInAt and clockOutAt are required.' },
        { status: 400 }
      );
    }

    if (body.note != null && (typeof body.note !== 'string' || body.note.length > 8000)) {
      return NextResponse.json({ error: 'Note must be a string of at most 8000 characters.' }, { status: 400 });
    }
    const result = await createManualSession(
      auth.sub,
      body.clockInAt,
      body.clockOutAt,
      body.note ?? null
    );

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(result.data, { status: result.status });
  } catch {
    console.error('[42 Aura] manual session creation failed:');
    return NextResponse.json(
      { error: 'Failed to save manual session.' },
      { status: 500 }
    );
  }
}
