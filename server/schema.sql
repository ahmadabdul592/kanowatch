-- KanoWatch schema (PostgreSQL 15+ compatible).
-- Latitude/longitude are stored as plain numeric columns so the system also runs
-- on an embedded PostgreSQL build without PostGIS; the spatial index is replaced
-- by a composite B-tree index plus haversine SQL for radius queries. Adding
-- PostGIS later only requires a geography(Point, 4326) column and a GiST index.

CREATE TABLE IF NOT EXISTS users (
  user_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name     VARCHAR(100) NOT NULL,
  email         VARCHAR(150) NOT NULL UNIQUE,
  phone         VARCHAR(20),
  password_hash VARCHAR(255) NOT NULL,
  role          VARCHAR(20) NOT NULL DEFAULT 'citizen'
                CHECK (role IN ('citizen', 'admin')),
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS categories (
  category_id  SERIAL PRIMARY KEY,
  name         VARCHAR(60) NOT NULL UNIQUE,
  slug         VARCHAR(60) NOT NULL UNIQUE,
  description  VARCHAR(255),
  color        VARCHAR(9) NOT NULL DEFAULT '#64748b',
  is_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS incidents (
  incident_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID REFERENCES users(user_id) ON DELETE SET NULL,
  category_id      INTEGER NOT NULL REFERENCES categories(category_id),
  verified_by      UUID REFERENCES users(user_id) ON DELETE SET NULL,
  tracking_code    VARCHAR(12) NOT NULL UNIQUE,
  title            VARCHAR(120) NOT NULL,
  description      TEXT NOT NULL,
  latitude         DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude        DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  occurred_at      TIMESTAMPTZ NOT NULL,
  status           VARCHAR(20) NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'verified', 'rejected', 'investigating', 'resolved')),
  is_anonymous     BOOLEAN NOT NULL DEFAULT FALSE,
  rejection_reason TEXT,
  verified_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents (status);
CREATE INDEX IF NOT EXISTS idx_incidents_category ON incidents (category_id);
CREATE INDEX IF NOT EXISTS idx_incidents_occurred ON incidents (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_created ON incidents (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_location ON incidents (latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_incidents_reporter ON incidents (user_id);

CREATE TABLE IF NOT EXISTS incident_media (
  media_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id   UUID NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
  stored_name   VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type     VARCHAR(100) NOT NULL,
  size_bytes    INTEGER NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_media_incident ON incident_media (incident_id);

CREATE TABLE IF NOT EXISTS status_log (
  log_id      BIGSERIAL PRIMARY KEY,
  incident_id UUID NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
  changed_by  UUID REFERENCES users(user_id) ON DELETE SET NULL,
  old_status  VARCHAR(20),
  new_status  VARCHAR(20) NOT NULL,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_status_log_incident ON status_log (incident_id, created_at);
CREATE INDEX IF NOT EXISTS idx_status_log_created ON status_log (created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  incident_id     UUID REFERENCES incidents(incident_id) ON DELETE CASCADE,
  message         TEXT NOT NULL,
  is_read         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, created_at DESC);
