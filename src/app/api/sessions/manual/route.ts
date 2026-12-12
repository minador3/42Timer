import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { createManualSession } from '@/lib/db/sessions';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      clockInAt?: string;
      clockOutAt?: string;
      note?: string | null;
    };

    if (!body.clockInAt || !body.clockOutAt) {
      return NextResponse.json(
        { error: 'Both clockInAt and clockOutAt are required.' },
        { status: 400 }
      );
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
  } catch (error) {
    console.error('[42 Aura] manual session creation failed:', error);
    return NextResponse.json(
      { error: 'Failed to save manual session.' },
      { status: 500 }
    );
  }
}
