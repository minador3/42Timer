import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  getAppOrigin,
  OAUTH_STATE_COOKIE_NAME,
  setSessionCookie,
} from '@/lib/auth/session';
import { ensureUserSettings, runTransaction } from '@/lib/db/queries';

export const dynamic = 'force-dynamic';

interface IntraCampus {
  id: number;
  name: string;
  time_zone?: string;
}

interface IntraCampusUser {
  campus_id: number;
  is_primary?: boolean;
}

interface IntraMeResponse {
  id: number;
  login: string;
  email?: string;
  usual_full_name?: string;
  displayname?: string;
  first_name?: string;
  last_name?: string;
  campus?: IntraCampus[];
  campus_users?: IntraCampusUser[];
}

export async function GET(request: Request) {
  const origin = getAppOrigin(request);
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');

  if (oauthError) {
    const notice = oauthError === 'access_denied' ? 'access_denied' : 'callback_exception';
    return NextResponse.redirect(`${origin}/?auth_error=${notice}`);
  }

  const cookieStore = await cookies();
  const storedState = cookieStore.get(OAUTH_STATE_COOKIE_NAME)?.value;
  if (!code || !state || !storedState || state !== storedState) {
    return NextResponse.redirect(`${origin}/?auth_error=invalid_oauth_state`);
  }

  cookieStore.delete(OAUTH_STATE_COOKIE_NAME);

  const clientId = process.env.FORTYTWO_CLIENT_ID?.trim();
  const clientSecret = process.env.FORTYTWO_CLIENT_SECRET?.trim();
  const redirectUri =
    process.env.FORTYTWO_REDIRECT_URI?.trim() || `${origin}/api/auth/42/callback`;

  if (!clientId || !clientSecret) {
    return NextResponse.redirect(`${origin}/?auth_error=oauth_not_configured`);
  }

  try {
    const tokenRes = await fetch('https://api.intra.42.fr/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });

    if (!tokenRes.ok) {
      console.error('[42 Aura OAuth] Token exchange failed:', tokenRes.status);
      return NextResponse.redirect(`${origin}/?auth_error=token_exchange_failed`);
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return NextResponse.redirect(`${origin}/?auth_error=missing_access_token`);
    }

    const meRes = await fetch('https://api.intra.42.fr/v2/me', {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
      },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });

    if (!meRes.ok) {
      console.error('[42 Aura OAuth] /v2/me failed:', meRes.status);
      return NextResponse.redirect(`${origin}/?auth_error=profile_fetch_failed`);
    }

    const me = (await meRes.json()) as IntraMeResponse;
    if (!me || !Number.isSafeInteger(me.id) || me.id <= 0 ||
        typeof me.login !== 'string' || !me.login.trim() || me.login.length > 191) {
      return NextResponse.redirect(`${origin}/?auth_error=profile_fetch_failed`);
    }

    const primaryCampusId =
      me.campus_users?.find((cu) => cu.is_primary)?.campus_id ??
      me.campus?.[0]?.id ??
      43;
    const intraCampus = me.campus?.find((c) => c.id === primaryCampusId) ?? me.campus?.[0];

    const displayName =
      me.usual_full_name ||
      me.displayname ||
      [me.first_name, me.last_name].filter(Boolean).join(' ') ||
      me.login;

    const userRecord = await runTransaction(async (client) => {
      let campusRowId: number | null = null;

      if (intraCampus) {
        const campusRes = await client.query<{ id: number }>(
          `INSERT INTO campuses (intra_campus_id, name, timezone, latitude, longitude, default_radius_m, default_wifi_ssid)
           VALUES (?, ?, ?, 24.4539, 54.3773, 120, ?)
           ON DUPLICATE KEY UPDATE name = VALUES(name)
           RETURNING id`,
          [
            intraCampus.id,
            intraCampus.name || '42 Campus',
            intraCampus.time_zone || 'Asia/Dubai',
            intraCampus.name?.replace(/\s+/g, '') || '42Campus',
          ]
        );
        campusRowId = campusRes.rows[0]?.id ?? null;
      } else {
        const fallbackCampus = await client.query<{ id: number }>(
          `SELECT id FROM campuses ORDER BY (intra_campus_id = 43) DESC, id ASC LIMIT 1`
        );
        campusRowId = fallbackCampus.rows[0]?.id ?? null;
      }

      await client.query(
        `INSERT INTO users (intra_id, login, email, display_name, campus_id, last_login_at)
         VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE id = id`,
        [me.id, me.login, me.email ?? null, displayName, campusRowId]
      );
      await client.query(
        `UPDATE users SET login = ?, email = ?, display_name = ?,
         campus_id = COALESCE(?, campus_id),
         last_login_at = UTC_TIMESTAMP(3) WHERE intra_id = ?`,
        [me.login, me.email ?? null, displayName, campusRowId, me.id]
      );
      const { rows: [user] } = await client.query<{ id: string; login: string; intra_id: number }>(
        'SELECT id, login, intra_id FROM users WHERE intra_id = ?', [me.id]
      );
      if (!user) throw new Error('Intra account could not be saved.');
      await ensureUserSettings(user.id, client);

      return user;
    });

    const response = NextResponse.redirect(`${origin}/`);
    await setSessionCookie(
      response,
      {
        sub: userRecord.id,
        login: userRecord.login,
        intraId: Number(userRecord.intra_id),
      }
    );

    return response;
  } catch {
    console.error('[42 Aura OAuth] Callback error:');
    return NextResponse.redirect(`${origin}/?auth_error=callback_exception`);
  }
}
