-- Run with psql -X -qAt -v ON_ERROR_STOP=1 against a read-only source or restored backup.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT jsonb_build_object(
  'version', 1,
  'campuses', COALESCE((SELECT jsonb_agg(c ORDER BY id) FROM campuses c), '[]'::jsonb),
  'users', COALESCE((SELECT jsonb_agg(to_jsonb(u) || jsonb_build_object('intra_id', intra_id::text) ORDER BY id) FROM users u), '[]'::jsonb),
  'user_settings', COALESCE((SELECT jsonb_agg(to_jsonb(s) || jsonb_build_object('sound_enabled',
    COALESCE((to_jsonb(s)->>'sound_enabled')::boolean, true)) ORDER BY user_id) FROM user_settings s), '[]'::jsonb),
  'sessions', COALESCE((SELECT jsonb_agg(s ORDER BY user_id, clock_in_at, id) FROM sessions s), '[]'::jsonb),
  'monthly_adjustments', COALESCE((SELECT jsonb_agg(a ORDER BY user_id, year_month) FROM monthly_adjustments a), '[]'::jsonb)
);
COMMIT;
