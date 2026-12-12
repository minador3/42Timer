import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { getDashboardData, isValidYearMonth } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(request.url);
  const month = url.searchParams.get('month');

  if (month && !isValidYearMonth(month)) {
    return NextResponse.json(
      { error: 'Invalid month format. Expected YYYY-MM.' },
      { status: 400 }
    );
  }

  try {
    const data = await getDashboardData(auth.sub, month);
    if (!data) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }
    return NextResponse.json(data);
  } catch (error) {
    console.error('[42 Aura Dashboard] GET failed:', error);
    return NextResponse.json(
      { error: 'Failed to load dashboard data.' },
      { status: 500 }
    );
  }
}
