import { NextResponse } from 'next/server';
import { readJsonObject } from '@/lib/http/jsonBody';
import { getAuthenticatedSession } from '@/lib/auth/session';
import { randomUUID } from 'node:crypto';
import { ensureUserSettings, runUserTransaction } from '@/lib/db/queries';
import type { UserSettings } from '@/types';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request) {
  const auth = await getAuthenticatedSession();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await readJsonObject(request);
    if (body instanceof Response) return body;

    const updates: string[] = [];
    const values: unknown[] = [];

    if (typeof body.monthly_target_hours === 'number') {
      if (body.monthly_target_hours < 1 || body.monthly_target_hours > 744) {
        return NextResponse.json(
          { error: 'monthly_target_hours must be between 1 and 744.' },
          { status: 400 }
        );
      }
      updates.push(`monthly_target_hours = ?`);
      values.push(Number(body.monthly_target_hours.toFixed(2)));
    }

    if (typeof body.safe_buffer_hours === 'number') {
      if (body.safe_buffer_hours < 1 || body.safe_buffer_hours > 744) {
        return NextResponse.json(
          { error: 'safe_buffer_hours must be between 1 and 744.' },
          { status: 400 }
        );
      }
      updates.push(`safe_buffer_hours = ?`);
      values.push(Number(body.safe_buffer_hours.toFixed(2)));
    }

    if (typeof body.use_safe_buffer === 'boolean') {
      updates.push(`use_safe_buffer = ?`);
      values.push(body.use_safe_buffer);
    }

    if (body.pacing_mode !== undefined) {
      if (body.pacing_mode !== 'weekdays_only' && body.pacing_mode !== 'all_days') {
        return NextResponse.json(
          { error: 'Invalid pacing_mode.' },
          { status: 400 }
        );
      }
      updates.push(`pacing_mode = ?`);
      values.push(body.pacing_mode);
    }

    if (body.custom_wifi_ssid !== undefined) {
      if (body.custom_wifi_ssid !== null && (typeof body.custom_wifi_ssid !== 'string' || body.custom_wifi_ssid.length > 255)) {
        return NextResponse.json({ error: 'Wi-Fi SSID must be a string of at most 255 characters or null.' }, { status: 400 });
      }
      const cleaned = body.custom_wifi_ssid?.trim() || null;
      updates.push(`custom_wifi_ssid = ?`);
      values.push(cleaned);
    }

    if (body.custom_radius_m !== undefined) {
      if (body.custom_radius_m === null) {
        updates.push(`custom_radius_m = NULL`);
      } else {
        const radius = typeof body.custom_radius_m === 'number' ? Math.round(body.custom_radius_m) : NaN;
        if (Number.isNaN(radius) || radius < 20 || radius > 2000) {
          return NextResponse.json(
            { error: 'custom_radius_m must be between 20 and 2000 meters.' },
            { status: 400 }
          );
        }
        updates.push(`custom_radius_m = ?`);
        values.push(radius);
      }
    }

    if (typeof body.sound_enabled === 'boolean') {
      updates.push(`sound_enabled = ?`);
      values.push(body.sound_enabled);
    }

    if (body.regenerate_webhook_token === true) {
      updates.push(`webhook_token = ?`);
      values.push(randomUUID());
    }

    if (updates.length === 0) {
      return NextResponse.json({ error: 'No valid settings supplied.' }, { status: 400 });
    }

    const s = await runUserTransaction(auth.sub, async (client) => {
      await ensureUserSettings(auth.sub, client);
      await client.query(`UPDATE user_settings SET ${updates.join(', ')} WHERE user_id = ?`, [...values, auth.sub]);
      const result = await client.query<UserSettings>(
        `SELECT user_id, monthly_target_hours, safe_buffer_hours, use_safe_buffer,
                pacing_mode, custom_wifi_ssid, custom_radius_m, webhook_token, sound_enabled
         FROM user_settings WHERE user_id = ?`, [auth.sub]
      );
      return result.rows[0];
    });
    return NextResponse.json({
      settings: {
        ...s,
        use_safe_buffer: Boolean(s.use_safe_buffer),
        sound_enabled: Boolean(s.sound_enabled),
        monthly_target_hours: Number(s.monthly_target_hours),
        safe_buffer_hours: Number(s.safe_buffer_hours),
      },
    });
  } catch {
    console.error('[42 Aura Settings] PATCH failed:');
    return NextResponse.json(
      { error: 'Failed to update settings.' },
      { status: 500 }
    );
  }
}
