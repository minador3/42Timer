import { NextResponse } from 'next/server';
import { ensureDbInitialized } from '@/lib/db/init';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await ensureDbInitialized();
    return NextResponse.json({ ok: true, status: 'ready', db: 'connected', release: process.env.RELEASE_SHA ?? null });
  } catch {
    return NextResponse.json({ ok: false, status: 'unavailable' }, { status: 503 });
  }
}
