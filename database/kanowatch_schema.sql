-- ============================================================================
-- KanoWatch — plain SQL schema dump
-- Web-Based Crime Reporting and Monitoring System with Real-Time Incident
-- Mapping for Kano Metropolitan Area.
--
-- Target: PostgreSQL 15+ (plain server install, no PostGIS required).
-- This file recreates the structure used by the application. It is generated
-- from the running database schema and is safe to run on an empty database.
--
--   createdb kanowatch
--   psql -d kanowatch -f database/kanowatch_schema.sql
--
-- The application itself runs the same schema through PGlite (embedded
-- PostgreSQL 16). Categories are inserted by the application seed
-- (server/seed.js); listed at the end for reference.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- users: citizens and administrators (role-based access control)
-- ---------------------------------------------------------------------------
CREATE TABLE users (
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

-- ---------------------------------------------------------------------------
-- categories: incident classifications; sensitive ones are aggregated only
-- ---------------------------------------------------------------------------
CREATE TABLE categories (
  category_id  SERIAL PRIMARY KEY,
  name         VARCHAR(60) NOT NULL UNIQUE,
  slug         VARCHAR(60) NOT NULL UNIQUE,
  description  VARCHAR(255),
  color        VARCHAR(9) NOT NULL DEFAULT '#64748b',
  is_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- incidents: citizen reports, moderated before publication
-- ---------------------------------------------------------------------------
CREATE TABLE incidents (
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

CREATE INDEX idx_incidents_status ON incidents (status);
CREATE INDEX idx_incidents_category ON incidents (category_id);
CREATE INDEX idx_incidents_occurred ON incidents (occurred_at DESC);
CREATE INDEX idx_incidents_created ON incidents (created_at DESC);
CREATE INDEX idx_incidents_location ON incidents (latitude, longitude);
CREATE INDEX idx_incidents_reporter ON incidents (user_id);

-- ---------------------------------------------------------------------------
-- incident_media: privately stored evidence (served only to administrators)
-- ---------------------------------------------------------------------------
CREATE TABLE incident_media (
  media_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id   UUID NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
  stored_name   VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type     VARCHAR(100) NOT NULL,
  size_bytes    INTEGER NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_media_incident ON incident_media (incident_id);

-- ---------------------------------------------------------------------------
-- status_log: immutable audit trail for every moderation decision
-- ---------------------------------------------------------------------------
CREATE TABLE status_log (
  log_id      BIGSERIAL PRIMARY KEY,
  incident_id UUID NOT NULL REFERENCES incidents(incident_id) ON DELETE CASCADE,
  changed_by  UUID REFERENCES users(user_id) ON DELETE SET NULL,
  old_status  VARCHAR(20),
  new_status  VARCHAR(20) NOT NULL,
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_status_log_incident ON status_log (incident_id, created_at);
CREATE INDEX idx_status_log_created ON status_log (created_at DESC);

-- ---------------------------------------------------------------------------
-- notifications: reporter-facing status updates
-- ---------------------------------------------------------------------------
CREATE TABLE notifications (
  notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  incident_id     UUID REFERENCES incidents(incident_id) ON DELETE CASCADE,
  message         TEXT NOT NULL,
  is_read         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_user ON notifications (user_id, created_at DESC);

COMMIT;

-- ============================================================================
-- Reference data inserted by the application seed (server/seed.js).
-- Safe to re-run: names and slugs are unique.
-- ============================================================================
INSERT INTO categories (name, slug, description, color, is_sensitive) VALUES
  ('Theft',               'theft',               'Stealing of personal property such as phones, bags or bicycles', '#f59e0b', FALSE),
  ('Burglary',            'burglary',            'Unlawful entry into a home, shop or office',                     '#f97316', FALSE),
  ('Assault',             'assault',             'Physical attack or threat of violence against a person',        '#ef4444', FALSE),
  ('Robbery',             'robbery',             'Theft using force, threat or a weapon',                          '#dc2626', FALSE),
  ('Vandalism',           'vandalism',           'Deliberate damage to public or private property',                '#a855f7', FALSE),
  ('Fraud & Cybercrime',  'fraud-cybercrime',    'Scams, online fraud and identity theft',                         '#3b82f6', FALSE),
  ('Drug Offence',        'drug-offence',        'Sale, possession or use of controlled substances',               '#8b5cf6', FALSE),
  ('Public Disturbance',  'public-disturbance',  'Noise, disorderly conduct or nuisance in public',                '#14b8a6', FALSE),
  ('Traffic Offence',     'traffic-offence',     'Dangerous driving and traffic law violations',                   '#64748b', FALSE),
  ('Sexual Offence',      'sexual-offence',      'Sexual violence or harassment (aggregate display only)',         '#ec4899', TRUE),
  ('Domestic Violence',   'domestic-violence',   'Violence or abuse within a household',                           '#f43f5e', FALSE),
  ('Suspicious Activity', 'suspicious-activity', 'Unusual behaviour or activity that may indicate crime',          '#eab308', FALSE)
ON CONFLICT (slug) DO NOTHING;
