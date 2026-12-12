import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  getAppOrigin,
  OAUTH_STATE_COOKIE_NAME,
  setSessionCookie,
} from '@/lib/auth/session';
import { runTransaction } from '@/lib/db/queries';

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
  image?: {
    link?: string;
    versions?: {
      medium?: string;
      small?: string;
    };
  };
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
    return NextResponse.redirect(`${origin}/?auth_error=${encodeURIComponent(oauthError)}`);
  }

  const storedState = cookies().get(OAUTH_STATE_COOKIE_NAME)?.value;
  if (!code || !state || !storedState || state !== storedState) {
    return NextResponse.redirect(`${origin}/?auth_error=invalid_oauth_state`);
  }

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
    });

    if (!tokenRes.ok) {
      const text = await tokenRes.text();
      console.error('[42 Aura OAuth] Token exchange failed:', tokenRes.status, text);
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
    });

    if (!meRes.ok) {
      console.error('[42 Aura OAuth] /v2/me failed:', meRes.status);
      return NextResponse.redirect(`${origin}/?auth_error=profile_fetch_failed`);
    }

    const me = (await meRes.json()) as IntraMeResponse;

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

    const avatarUrl =
      me.image?.versions?.medium ||
      me.image?.versions?.small ||
      me.image?.link ||
      null;

    const userRecord = await runTransaction(async (client) => {
      let campusRowId: number | null = null;

      if (intraCampus) {
        const campusRes = await client.query<{ id: number }>(
          `INSERT INTO campuses (intra_campus_id, name, timezone, latitude, longitude, default_radius_m, default_wifi_ssid)
           VALUES ($1, $2, $3, 24.4539, 54.3773, 120, $4)
           ON CONFLICT (intra_campus_id) DO UPDATE
             SET name = EXCLUDED.name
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

      const userUpsert = await client.query<{ id: string; login: string; intra_id: number }>(
        `INSERT INTO users (intra_id, login, email, display_name, avatar_url, campus_id, last_login_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (intra_id) DO UPDATE
           SET login = EXCLUDED.login,
               email = EXCLUDED.email,
               display_name = EXCLUDED.display_name,
               avatar_url = COALESCE(EXCLUDED.avatar_url, users.avatar_url),
               campus_id = COALESCE(EXCLUDED.campus_id, users.campus_id),
               last_login_at = NOW()
         RETURNING id, login, intra_id`,
        [me.id, me.login, me.email ?? null, displayName, avatarUrl, campusRowId]
      );

      const user = userUpsert.rows[0];
      await client.query(
        `INSERT INTO user_settings (user_id)
         VALUES ($1)
         ON CONFLICT (user_id) DO NOTHING`,
        [user.id]
      );

      return user;
    });

    const response = NextResponse.redirect(`${origin}/`);
    response.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    await setSessionCookie(
      response,
      {
        sub: userRecord.id,
        login: userRecord.login,
        intraId: Number(userRecord.intra_id),
      },
      request
    );

    return response;
  } catch (error) {
    console.error('[42 Aura OAuth] Callback error:', error);
    return NextResponse.redirect(`${origin}/?auth_error=callback_exception`);
  }
}
