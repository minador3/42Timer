import { NextResponse } from 'next/server';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { query } from '@/lib/db/queries';
import type { PacingMode, UserSettings } from '@/types';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      monthly_target_hours?: number;
      safe_buffer_hours?: number;
      use_safe_buffer?: boolean;
      pacing_mode?: PacingMode;
      custom_wifi_ssid?: string | null;
      custom_radius_m?: number | null;
      sound_enabled?: boolean;
      regenerate_webhook_token?: boolean;
    };

    const updates: string[] = [];
    const values: unknown[] = [auth.sub];
    let idx = 2;

    if (typeof body.monthly_target_hours === 'number') {
      if (body.monthly_target_hours < 1 || body.monthly_target_hours > 744) {
        return NextResponse.json(
          { error: 'monthly_target_hours must be between 1 and 744.' },
          { status: 400 }
        );
      }
      updates.push(`monthly_target_hours = $${idx++}`);
      values.push(Number(body.monthly_target_hours.toFixed(2)));
    }

    if (typeof body.safe_buffer_hours === 'number') {
      if (body.safe_buffer_hours < 1 || body.safe_buffer_hours > 744) {
        return NextResponse.json(
          { error: 'safe_buffer_hours must be between 1 and 744.' },
          { status: 400 }
        );
      }
      updates.push(`safe_buffer_hours = $${idx++}`);
      values.push(Number(body.safe_buffer_hours.toFixed(2)));
    }

    if (typeof body.use_safe_buffer === 'boolean') {
      updates.push(`use_safe_buffer = $${idx++}`);
      values.push(body.use_safe_buffer);
    }

    if (body.pacing_mode !== undefined) {
      if (!['weekdays_only', 'all_days'].includes(body.pacing_mode)) {
        return NextResponse.json(
          { error: 'Invalid pacing_mode.' },
          { status: 400 }
        );
      }
      updates.push(`pacing_mode = $${idx++}`);
      values.push(body.pacing_mode);
    }

    if (body.custom_wifi_ssid !== undefined) {
      const cleaned =
        typeof body.custom_wifi_ssid === 'string'
          ? body.custom_wifi_ssid.trim() || null
          : null;
      updates.push(`custom_wifi_ssid = $${idx++}`);
      values.push(cleaned);
    }

    if (body.custom_radius_m !== undefined) {
      if (body.custom_radius_m === null) {
        updates.push(`custom_radius_m = NULL`);
      } else {
        const radius = Math.round(Number(body.custom_radius_m));
        if (Number.isNaN(radius) || radius < 20 || radius > 2000) {
          return NextResponse.json(
            { error: 'custom_radius_m must be between 20 and 2000 meters.' },
            { status: 400 }
          );
        }
        updates.push(`custom_radius_m = $${idx++}`);
        values.push(radius);
      }
    }

    if (typeof body.sound_enabled === 'boolean') {
      updates.push(`sound_enabled = $${idx++}`);
      values.push(body.sound_enabled);
    }

    if (body.regenerate_webhook_token === true) {
      updates.push(`webhook_token = gen_random_uuid()`);
    }

    if (updates.length === 0) {
      return NextResponse.json({ error: 'No valid settings supplied.' }, { status: 400 });
    }

    await query(
      `INSERT INTO user_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
      [auth.sub]
    );

    const res = await query<UserSettings>(
      `UPDATE user_settings
       SET ${updates.join(', ')}
       WHERE user_id = $1
       RETURNING user_id, monthly_target_hours, safe_buffer_hours, use_safe_buffer,
                 pacing_mode, custom_wifi_ssid, custom_radius_m, webhook_token, sound_enabled`,
      values
    );

    const s = res.rows[0];
    return NextResponse.json({
      settings: {
        ...s,
        monthly_target_hours: Number(s.monthly_target_hours),
        safe_buffer_hours: Number(s.safe_buffer_hours),
      },
    });
  } catch (error) {
    console.error('[42 Aura Settings] PATCH failed:', error);
    return NextResponse.json(
      { error: 'Failed to update settings.' },
      { status: 500 }
    );
  }
}
