CREATE TABLE IF NOT EXISTS campuses (
  id INT AUTO_INCREMENT PRIMARY KEY,
  intra_campus_id INT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Dubai',
  latitude DOUBLE NOT NULL,
  longitude DOUBLE NOT NULL,
  default_radius_m INT NOT NULL DEFAULT 120,
  default_wifi_ssid TEXT NOT NULL DEFAULT '42AbuDhabi'
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY DEFAULT (UUID()),
  intra_id BIGINT NOT NULL UNIQUE,
  login VARCHAR(191) NOT NULL COLLATE utf8mb4_bin UNIQUE,
  email TEXT,
  display_name TEXT,
  avatar_url TEXT,
  campus_id INT,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  last_login_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS user_settings (
  user_id CHAR(36) PRIMARY KEY,
  monthly_target_hours DECIMAL(6,2) NOT NULL DEFAULT 100.00,
  safe_buffer_hours DECIMAL(6,2) NOT NULL DEFAULT 102.00,
  use_safe_buffer BOOLEAN NOT NULL DEFAULT TRUE,
  pacing_mode VARCHAR(20) NOT NULL DEFAULT 'weekdays_only' CHECK (pacing_mode IN ('weekdays_only', 'all_days')),
  custom_wifi_ssid TEXT,
  custom_radius_m INT,
  webhook_token CHAR(36) NOT NULL UNIQUE,
  sound_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS sessions (
  id CHAR(36) PRIMARY KEY DEFAULT (UUID()),
  user_id CHAR(36) NOT NULL,
  clock_in_at DATETIME(3) NOT NULL,
  clock_out_at DATETIME(3),
  status VARCHAR(12) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_break', 'completed')),
  trigger_in TEXT NOT NULL DEFAULT 'manual',
  trigger_out TEXT,
  is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  note TEXT,
  open_user_id VARCHAR(36) GENERATED ALWAYS AS (CASE WHEN clock_out_at IS NULL THEN RTRIM(user_id) END) PERSISTENT,
  CONSTRAINT sessions_valid_range CHECK (clock_out_at IS NULL OR clock_out_at > clock_in_at),
  UNIQUE KEY sessions_single_active_idx (open_user_id),
  KEY idx_sessions_user_range (user_id, clock_in_at, clock_out_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE IF NOT EXISTS monthly_adjustments (
  id CHAR(36) PRIMARY KEY DEFAULT (UUID()),
  user_id CHAR(36) NOT NULL,
  month_key CHAR(7) NOT NULL CHECK (month_key REGEXP '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  delta_seconds INT NOT NULL DEFAULT 0,
  official_reported_seconds INT NOT NULL DEFAULT 0,
  note TEXT,
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  UNIQUE KEY idx_monthly_adjustments_user_month (user_id, month_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT INTO campuses (intra_campus_id, name, timezone, latitude, longitude)
VALUES (43, '42 Abu Dhabi', 'Asia/Dubai', 24.4539, 54.3773)
ON DUPLICATE KEY UPDATE intra_campus_id = VALUES(intra_campus_id);
