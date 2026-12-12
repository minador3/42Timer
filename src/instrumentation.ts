export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ensureDbInitialized } = await import('@/lib/db/init');
    try {
      await ensureDbInitialized();
    } catch (error) {
      console.error('[42 Aura] Startup database initialization error:', error);
    }
  }
}
