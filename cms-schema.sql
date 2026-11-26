CREATE TABLE IF NOT EXISTS site_drafts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_id VARCHAR(100) NOT NULL,
  content_key VARCHAR(150) NOT NULL,
  content_type ENUM('text','image','json') NOT NULL DEFAULT 'text',
  content_value JSON NOT NULL,
  updated_by INT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY unique_draft_content (site_id, content_key),
  INDEX idx_drafts_site_id (site_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_published (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  site_id VARCHAR(100) NOT NULL,
  content_key VARCHAR(150) NOT NULL,
  content_type ENUM('text','image','json') NOT NULL DEFAULT 'text',
  content_value JSON NOT NULL,
  published_by INT UNSIGNED NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  published_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY unique_published_content (site_id, content_key),
  INDEX idx_published_site_id (site_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NULL,
  action VARCHAR(50) NOT NULL,
  site_id VARCHAR(100) NOT NULL,
  description TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_audit_site_id (site_id),
  INDEX idx_audit_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
