import { NextResponse } from 'next/server';
import { query } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { ok: true, status: 'ready', db: 'unconfigured' },
      { status: 200 }
    );
  }

  try {
    await query('SELECT 1 AS ok');
    return NextResponse.json({ ok: true, status: 'ready', db: 'connected' });
  } catch (error) {
    console.error('[42 Aura Health] Database check failed:', error);
    return NextResponse.json(
      { ok: false, status: 'error', db: 'disconnected' },
      { status: 500 }
    );
  }
}
