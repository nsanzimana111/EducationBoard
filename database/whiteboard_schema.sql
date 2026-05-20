CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  role ENUM('admin','teacher','student') NOT NULL DEFAULT 'student',
  color VARCHAR(32) NOT NULL DEFAULT '#0f766e',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_role (role)
);

CREATE TABLE IF NOT EXISTS whiteboards (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL UNIQUE,
  classroom_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(255) NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  status ENUM('active','archived','locked') NOT NULL DEFAULT 'active',
  settings JSON NULL,
  current_snapshot JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_whiteboards_classroom (classroom_id),
  INDEX idx_whiteboards_creator (created_by)
);

CREATE TABLE IF NOT EXISTS whiteboard_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_id CHAR(36) NOT NULL UNIQUE,
  whiteboard_uuid CHAR(36) NOT NULL,
  classroom_id BIGINT UNSIGNED NOT NULL,
  started_by BIGINT UNSIGNED NOT NULL,
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ended_at TIMESTAMP NULL,
  realtime_data JSON NULL,
  INDEX idx_sessions_board (whiteboard_uuid),
  INDEX idx_sessions_classroom (classroom_id),
  CONSTRAINT fk_sessions_whiteboard
    FOREIGN KEY (whiteboard_uuid) REFERENCES whiteboards(uuid)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS whiteboard_elements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  element_id CHAR(36) NOT NULL UNIQUE,
  whiteboard_uuid CHAR(36) NOT NULL,
  session_id CHAR(36) NULL,
  page_id CHAR(36) NOT NULL,
  layer_id CHAR(36) NOT NULL,
  element_type VARCHAR(64) NOT NULL,
  element_data JSON NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  INDEX idx_elements_board_page (whiteboard_uuid, page_id),
  INDEX idx_elements_layer (layer_id),
  CONSTRAINT fk_elements_whiteboard
    FOREIGN KEY (whiteboard_uuid) REFERENCES whiteboards(uuid)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS whiteboard_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  history_id CHAR(36) NOT NULL UNIQUE,
  whiteboard_uuid CHAR(36) NOT NULL,
  session_id CHAR(36) NULL,
  actor_id BIGINT UNSIGNED NULL,
  action_type VARCHAR(80) NOT NULL,
  before_state JSON NULL,
  after_state JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_history_board (whiteboard_uuid),
  INDEX idx_history_session (session_id),
  CONSTRAINT fk_history_whiteboard
    FOREIGN KEY (whiteboard_uuid) REFERENCES whiteboards(uuid)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS whiteboard_permissions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  whiteboard_uuid CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  role ENUM('teacher','student') NOT NULL DEFAULT 'student',
  can_view BOOLEAN NOT NULL DEFAULT TRUE,
  can_draw BOOLEAN NOT NULL DEFAULT TRUE,
  can_upload BOOLEAN NOT NULL DEFAULT FALSE,
  can_export BOOLEAN NOT NULL DEFAULT FALSE,
  can_control BOOLEAN NOT NULL DEFAULT FALSE,
  is_muted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_permission_user (whiteboard_uuid, user_id),
  CONSTRAINT fk_permissions_whiteboard
    FOREIGN KEY (whiteboard_uuid) REFERENCES whiteboards(uuid)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS whiteboard_recordings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  recording_id CHAR(36) NOT NULL UNIQUE,
  whiteboard_uuid CHAR(36) NOT NULL,
  session_id CHAR(36) NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  event_stream JSON NULL,
  file_url VARCHAR(1024) NULL,
  duration_seconds INT UNSIGNED NULL,
  status ENUM('recording','processing','ready','failed') NOT NULL DEFAULT 'recording',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_recordings_board (whiteboard_uuid),
  INDEX idx_recordings_session (session_id),
  CONSTRAINT fk_recordings_whiteboard
    FOREIGN KEY (whiteboard_uuid) REFERENCES whiteboards(uuid)
    ON DELETE CASCADE
);
