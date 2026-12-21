import { NextResponse } from 'next/server';
import { readJsonObject } from '@/lib/http/jsonBody';
import { query } from '@/lib/db/queries';
import { clockInUser, clockOutUser, stepOutBreakUser } from '@/lib/db/sessions';

export const dynamic = 'force-dynamic';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  context: { params: Promise<{ action: string }> }
) {
  const action = (await context.params).action?.toLowerCase();
  if (!action || !['arrive', 'break', 'leave'].includes(action)) {
    return NextResponse.json(
      { error: 'Invalid webhook action. Use arrive, break, or leave.' },
      { status: 400 }
    );
  }

  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token || !UUID_REGEX.test(token)) {
    return NextResponse.json(
      { error: 'Missing or invalid Bearer webhook token.' },
      { status: 401 }
    );
  }

  let trigger = 'wifi_shortcut';
  const body = await readJsonObject(request, true);
  if (body instanceof Response) return body;
  if (typeof body.trigger === 'string' && ['wifi_shortcut', 'geofence'].includes(body.trigger)) {
    trigger = body.trigger;
  }

  try {
    const userRes = await query<{ user_id: string }>(
      `SELECT user_id FROM user_settings WHERE webhook_token = ?`,
      [token.toLowerCase()]
    );

    const userId = userRes.rows[0]?.user_id;
    if (!userId) {
      return NextResponse.json({ error: 'Invalid webhook token.' }, { status: 401 });
    }

    if (action === 'arrive') {
      const result = await clockInUser(userId, trigger);
      return NextResponse.json(
        { ok: true, action: 'arrive', ...result.data },
        { status: 200 }
      );
    }

    if (action === 'break') {
      const result = await stepOutBreakUser(userId, trigger);
      if (!result.ok) {
        return NextResponse.json(
          { ok: true, action: 'break', skipped: true, message: result.error },
          { status: 200 }
        );
      }
      return NextResponse.json(
        { ok: true, action: 'break', ...result.data },
        { status: 200 }
      );
    }

    const result = await clockOutUser(userId, trigger);
    return NextResponse.json(
      { ok: true, action: 'leave', session: result.data?.session, alreadyOffCampus: result.data?.alreadyOffCampus },
      { status: 200 }
    );
  } catch {
    console.error(`[42 Aura Webhook] ${action} failed:`);
    return NextResponse.json(
      { error: 'Webhook execution failed.' },
      { status: 500 }
    );
  }
}
