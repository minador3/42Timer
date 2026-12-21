export type PacingMode = 'weekdays_only' | 'all_days';

export type SessionStatus = 'active' | 'on_break' | 'completed';

export type CurrentCampusState = 'off_campus' | 'clocked_in' | 'on_break';

export type TriggerType =
  | 'manual'
  | 'geofence'
  | 'wifi_shortcut'
  | 'mac_agent'
  | 'break'
  | 'system';

export interface Campus {
  id: number;
  intra_campus_id: number;
  name: string;
  timezone: string;
  latitude: number;
  longitude: number;
  default_radius_m: number;
  default_wifi_ssid: string;
}

export interface User {
  id: string;
  intra_id: number;
  login: string;
  email: string | null;
  display_name: string | null;
  avatar_url: string | null;
  campus_id: number | null;
  created_at: string;
  last_login_at: string;
}

export interface UserSettings {
  user_id: string;
  monthly_target_hours: number;
  safe_buffer_hours: number;
  use_safe_buffer: boolean;
  pacing_mode: PacingMode;
  custom_wifi_ssid: string | null;
  custom_radius_m: number | null;
  webhook_token: string;
  sound_enabled: boolean;
}

export interface SessionRow {
  id: string;
  user_id: string;
  clock_in_at: string;
  clock_out_at: string | null;
  status: SessionStatus;
  trigger_in: string;
  trigger_out: string | null;
  is_edited: boolean;
  note: string | null;
}

export interface SlicedInterval {
  session_id: string;
  date: string; // YYYY-MM-DD in campus timezone
  slice_start: string;
  slice_end: string;
  duration_seconds: number;
  original_start: string;
  original_end: string | null;
  is_active: boolean;
  status: SessionStatus;
  trigger_in: string;
  trigger_out: string | null;
  is_edited: boolean;
  note: string | null;
}

export interface DaySummary {
  date: string; // YYYY-MM-DD
  total_seconds: number;
  has_overnight_stay: boolean;
  intervals: SlicedInterval[];
}

export interface MonthlyAdjustment {
  id: string;
  user_id: string;
  year_month: string;
  delta_seconds: number;
  official_reported_seconds: number;
  note: string | null;
}

export interface DashboardData {
  user: User;
  campus: Campus;
  settings: UserSettings;
  month: string; // YYYY-MM
  currentState: CurrentCampusState;
  activeSession: SessionRow | null;
  breakSession: SessionRow | null;
  lastCompletedSession: SessionRow | null;
  trackedSeconds: number;
  deltaSeconds: number;
  effectiveTotalSeconds: number;
  adjustment: MonthlyAdjustment | null;
  days: Record<string, DaySummary>;
  todayDate: string; // YYYY-MM-DD
  todaySeconds: number;
  serverNow: string;
}
