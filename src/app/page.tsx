import { getAuthenticatedSession } from '@/lib/auth/session';
import { getDashboardData } from '@/lib/db/queries';
import { AuraDashboard } from '@/components/AuraDashboard';
import { LoginScreen } from '@/components/LoginScreen';

export const dynamic = 'force-dynamic';

export default async function HomePage({
  searchParams: params,
}: {
  searchParams: Promise<{ auth_error?: string }>;
}) {
  const searchParams = await params;
  const devDemoEnabled = process.env.NODE_ENV !== 'production' && process.env.DEV_DEMO_LOGIN === 'true';
  const auth = await getAuthenticatedSession();

  if (!auth) {
    return (
      <LoginScreen
        devDemoEnabled={devDemoEnabled}
        authError={searchParams?.auth_error ?? null}
      />
    );
  }

  let initialData = null;
  try {
    initialData = await getDashboardData(auth.sub);
  } catch {
    console.error('[42 Aura] Failed to load dashboard on SSR:');
  }

  if (!initialData) {
    return (
      <LoginScreen
        devDemoEnabled={devDemoEnabled}
        authError={searchParams?.auth_error ?? null}
      />
    );
  }

  return <AuraDashboard initialData={initialData} />;
}
