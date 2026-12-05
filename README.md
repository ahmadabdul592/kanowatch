# KanoWatch

A web-based crime reporting and monitoring system with real-time incident mapping for the Kano
Metropolitan Area. KanoWatch implements the system designed in Chapters One to Three of the project
document: citizens submit geo-referenced reports with optional evidence, administrators verify and
monitor incidents, and verified incidents appear on a live public map without a page reload.

## Features

| ID | Requirement | Where it lives |
| --- | --- | --- |
| FR1 | Registration, login, role-based access | `server/routes/auth.js`, `server/middleware/auth.js` |
| FR2 | Report category, title, description, time | `client/src/pages/Report.jsx`, `POST /api/incidents` |
| FR3 | Device geolocation or map pin | `client/src/components/LocationPicker.jsx` |
| FR4 | Optional photo/video evidence with limits | `server/middleware/upload.js` |
| FR5 | Anonymous reporting without identity | `is_anonymous` handling in reports |
| FR6 | Unique tracking code and public tracking | `server/utils/tracking.js`, `/track` |
| FR7 | Pending state + realtime admin alert | `incident:new` Socket.IO event |
| FR8 | Verify/reject with recorded reason | `PATCH /api/admin/incidents/:id/status` |
| FR9 | Investigating/resolved status updates | status transition table in `server/routes/admin.js` |
| FR10 | Live map without page reload | Socket.IO + Leaflet (`MapView.jsx`) |
| FR11 | Filters by category, status, date | public map feed parameters |
| FR12 | Reporter notifications | `notifications` table + user socket room |
| FR13 | Summary statistics and hot spots | `GET /api/admin/stats` |
| FR14 | Audit log, user and category management | `status_log`, `/admin/users` |

Non-functional requirements are addressed through parameterised SQL, bcrypt password hashing,
Helmet security headers, rate limiting and login lockout, upload type/size allow-lists, role checks on
every administrative endpoint, responsive layouts, and realtime events delivered in under two seconds.

## Architecture

Three tiers, matching the design document:

```
Browser (React + Leaflet + Socket.IO client)
        │  REST (JSON, JWT)          │  WebSocket
        ▼                            ▼
Express application tier ── Socket.IO gateway
        │
        ▼
PostgreSQL data tier (PGlite embedded build) + private evidence file store
```

Basemap tiles are OpenStreetMap data served by `tile.openstreetmap.de` (the main
`tile.openstreetmap.org` host blocks requests from shared hosting and preview domains). Set
`VITE_TILE_URL` at build time to use a different OpenStreetMap-compatible tile server.

The backend is split into authentication, incidents, moderation, notifications and public modules, each
with its own router and tests. The public map uses coordinates rounded to three decimal places (~100 m)
and excludes sensitive categories; exact coordinates, descriptions, reporter details and evidence are
available only to authenticated administrators.

### Database

The schema is PostgreSQL (`server/schema.sql`): `users`, `categories`, `incidents`, `incident_media`,
`status_log` and `notifications`, in third normal form with foreign keys, checks and indexes.

This repository runs the **real PostgreSQL engine** through `@electric-sql/pglite`, an embedded
WASM build of PostgreSQL 16 that stores data in `data/pglite`. This keeps the same SQL and schema as a
server-backed deployment without requiring a database service on the evaluation machine.

A portable, plain SQL dump of the schema is included at
[`database/kanowatch_schema.sql`](database/kanowatch_schema.sql). It recreates every table,
constraint, index and the reference categories on a stock PostgreSQL 15+ server:

```bash
createdb kanowatch
psql -d kanowatch -f database/kanowatch_schema.sql
```

Because PGlite does not bundle PostGIS, the `geom` geography column is replaced by indexed
`latitude`/`longitude` columns plus a haversine SQL query (`GET /api/incidents/nearby`). To move to a
full PostgreSQL + PostGIS server, point a `pg`-based data layer at the same schema and add:

```sql
ALTER TABLE incidents ADD COLUMN geom GEOGRAPHY(Point, 4326);
UPDATE incidents SET geom = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography;
CREATE INDEX idx_incidents_geom ON incidents USING GIST (geom);
```

## Data model

The database is normalised to third normal form. Six tables describe people, report
classifications, reports, evidence, moderation history and notifications:

```
users ──1:N──► incidents ◄──N:1── categories
  │               │  │
  │               │  └──1:N──► incident_media
  │               ├──1:N──► status_log
  │               └──1:N──► notifications
  └──1:N──► status_log (changed_by)   └──1:N──► notifications (recipient)
```

### `users`

Account records for citizens and security personnel.

| Column | Type | Notes |
| --- | --- | --- |
| `user_id` | UUID | Primary key, `gen_random_uuid()` |
| `full_name` | VARCHAR(100) | Required |
| `email` | VARCHAR(150) | Required, unique, used as the login identifier |
| `phone` | VARCHAR(20) | Optional contact number |
| `password_hash` | VARCHAR(255) | bcrypt hash, never returned by the API |
| `role` | VARCHAR(20) | `citizen` or `admin` (CHECK), drives RBAC |
| `is_active` | BOOLEAN | Deactivated accounts cannot authenticate |
| `created_at` | TIMESTAMPTZ | Defaults to `now()` |

### `categories`

Lookup table for incident types, editable by administrators.

| Column | Type | Notes |
| --- | --- | --- |
| `category_id` | SERIAL | Primary key |
| `name`, `slug` | VARCHAR(60) | Both unique; the slug is the filter value in the API |
| `description` | VARCHAR(255) | Shown in the report form |
| `color` | VARCHAR(9) | Hex colour used by map markers and charts |
| `is_sensitive` | BOOLEAN | Suppresses individual incidents on the public map; aggregate only |
| `is_active` | BOOLEAN | Hidden categories cannot be selected for new reports |
| `created_at` | TIMESTAMPTZ | Defaults to `now()` |

### `incidents`

The central report record. A report is created as `pending` and only becomes publicly visible
after an administrator verifies it.

| Column | Type | Notes |
| --- | --- | --- |
| `incident_id` | UUID | Primary key |
| `user_id` | UUID | FK → `users`, `ON DELETE SET NULL`; `NULL` for anonymous reports |
| `category_id` | INTEGER | FK → `categories`, required |
| `verified_by` | UUID | FK → `users`, the officer who verified the report |
| `tracking_code` | VARCHAR(12) | Unique public reference, format `KN` + 8 alphanumerics |
| `title` | VARCHAR(120) | Short summary shown on the map and in notifications |
| `description` | TEXT | Full account text; never exposed by the public API, only to administrators |
| `latitude`, `longitude` | DOUBLE PRECISION | CHECK ranges −90..90 and −180..180 |
| `occurred_at` | TIMESTAMPTZ | When the incident happened (reporter supplied) |
| `status` | VARCHAR(20) | CHECK in `pending`, `verified`, `rejected`, `investigating`, `resolved` |
| `is_anonymous` | BOOLEAN | Records the reporter's choice independently of `user_id` |
| `rejection_reason` | TEXT | Required by the API when rejecting |
| `verified_at` | TIMESTAMPTZ | Set on verification |
| `created_at`, `updated_at` | TIMESTAMPTZ | Submission time and last status change |

Indexes support the access paths used by the app: `status` and `category_id` for the moderation
queue and public filters, `occurred_at DESC` and `created_at DESC` for chronological feeds,
`(latitude, longitude)` for map bounding and haversine radius queries, and `user_id` for
"my reports".

### `incident_media`

Evidence attached to a report. Files live outside the web root; this table stores only metadata.

| Column | Type | Notes |
| --- | --- | --- |
| `media_id` | UUID | Primary key |
| `incident_id` | UUID | FK → `incidents`, `ON DELETE CASCADE` |
| `stored_name` | VARCHAR(255) | Randomised filename on disk |
| `original_name` | VARCHAR(255) | Name shown to administrators |
| `mime_type` | VARCHAR(100) | Validated against the upload allow-list |
| `size_bytes` | INTEGER | Enforced by the 5 MB image / 20 MB video limits |
| `created_at` | TIMESTAMPTZ | Upload time |

### `status_log`

The append-only audit trail. Every submission and moderation decision inserts a row, giving the
tracking page and the administrator detail view a complete history.

| Column | Type | Notes |
| --- | --- | --- |
| `log_id` | BIGSERIAL | Primary key, chronological |
| `incident_id` | UUID | FK → `incidents`, `ON DELETE CASCADE` |
| `changed_by` | UUID | FK → `users`; `NULL` for the system/reporter submission entry |
| `old_status`, `new_status` | VARCHAR(20) | Transition that was applied |
| `note` | TEXT | Officer note or rejection reason |
| `created_at` | TIMESTAMPTZ | When the transition happened |

Indexes on `(incident_id, created_at)` and `created_at DESC` serve the per-report timeline and the
dashboard activity feed.

### `notifications`

Per-user messages generated when a report's status changes.

| Column | Type | Notes |
| --- | --- | --- |
| `notification_id` | UUID | Primary key |
| `user_id` | UUID | FK → `users`, `ON DELETE CASCADE`, the recipient |
| `incident_id` | UUID | FK → `incidents`, `ON DELETE CASCADE` |
| `message` | TEXT | Human-readable update, includes the tracking code |
| `is_read` | BOOLEAN | Drives the unread count in the header |
| `created_at` | TIMESTAMPTZ | Defaults to `now()` |

The `(user_id, created_at DESC)` index serves the notification list and unread count.

### Referential and privacy rules

- Anonymous reports keep `user_id = NULL`, so no account is linked to the incident; the
  `is_anonymous` flag preserves the reporter's intent if the schema is later extended.
- Deleting an account keeps its incidents (`ON DELETE SET NULL`) so public safety data is not lost,
  while evidence, history and notifications cascade with their incident.
- The public API never selects `description`, reporter details or media. It rounds coordinates to
  three decimal places (~100 m) and omits incidents in `is_sensitive` categories.
- Status changes are validated against the lifecycle in both the API and the schema CHECK, so an
  invalid state cannot be stored even if a client bypasses the UI.

## Getting started

Requirements: Node.js 20 or newer.

```bash
npm install
cp .env.example .env       # change JWT_SECRET before deploying
npm run build              # build the React client
npm start                  # serve app + API on http://localhost:3000
```

For development with hot reload:

```bash
npm run dev                # API on :4000, Vite on :5173
```

The database schema is created automatically and seeded with 34 synthetic Kano incidents on first
start. To seed manually: `npm run seed`.

### Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Administrator | `admin@kanowatch.ng` | `Admin@1234` |
| Security officer | `officer@kanowatch.ng` | `Officer@1234` |
| Citizen | `citizen@kanowatch.ng` | `Citizen@1234` |

The sign-in page includes one-click demo account fill. Seeded reports are synthetic; no real crime
or victim data are included.

## API

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /api/auth/register` | Public | Register a citizen account |
| `POST /api/auth/login` | Public | Authenticate and receive a JWT |
| `GET /api/auth/me` | Authenticated | Current user and unread notification count |
| `POST /api/incidents` | Public / citizen | Submit a report (multipart, optional evidence) |
| `GET /api/incidents` | Public | Published incidents with generalised coordinates; filters `category`, `status`, `from`, `to` |
| `GET /api/incidents/nearby` | Public | Published incidents within a radius (`lat`, `lng`, `radius`) |
| `GET /api/incidents/track/:code` | Public | Status and audit history for a tracking code |
| `GET /api/incidents/mine` | Authenticated | Reports submitted while signed in |
| `GET /api/categories` | Public | Active categories |
| `GET /api/stats` | Public | Aggregate public statistics |
| `GET /api/notifications` | Authenticated | Reporter notifications |
| `PATCH /api/notifications/:id/read` | Authenticated | Mark one notification read |
| `POST /api/notifications/read-all` | Authenticated | Mark all notifications read |
| `GET /api/admin/incidents` | Administrator | Moderation queue with status counts |
| `GET /api/admin/incidents/:id` | Administrator | Full incident: exact location, reporter, evidence, history |
| `PATCH /api/admin/incidents/:id/status` | Administrator | Verify, reject, investigate or resolve |
| `GET /api/admin/stats` | Administrator | Counts, 14-day trend, areas, hourly distribution, hot spots |
| `GET /api/admin/activity` | Administrator | Recent status-change audit log |
| `GET /api/admin/users` | Administrator | List accounts |
| `PATCH /api/admin/users/:id` | Administrator | Change role or deactivate |
| `GET /api/admin/categories` | Administrator | All categories with incident counts |
| `POST /api/admin/categories` | Administrator | Add a category |
| `PATCH /api/admin/categories/:id` | Administrator | Rename, recolour, hide or mark sensitive |
| `GET /api/admin/media/:mediaId` | Administrator | Stream a private evidence file |

Realtime events: `incident:new` (administrators), `incident:verified` and `incident:updated` (public
map and administrators), `notification` (reporter room), `stats:changed` (administrators).

## Status lifecycle

```
pending ──► verified ──► investigating ──► resolved
   └─────► rejected
```

Only verified, investigating and resolved incidents are published. Transitions are validated on the
server, every change writes a `status_log` row with the acting officer, and invalid transitions return
`409 Conflict`.

## Security controls

- JWT authentication with role claims and active-account checks on every protected request.
- bcrypt password hashes; password strength rules; login rate limiting plus a five-attempt lockout.
- Parameterised SQL for all queries; Zod validation and markup stripping on all input.
- Upload allow-list (JPEG, PNG, WebP, GIF, MP4, WebM, MOV), 5 MB images / 20 MB videos, randomised
  filenames stored outside the web root and served only through an authenticated route.
- Helmet security headers with a Content-Security-Policy; HSTS in production.
- Role checks on all `/api/admin` routes; self-demotion and self-deactivation blocked.
- Public coordinate generalisation and sensitive-category suppression.

## Testing

The smoke suite exercises registration, login, role enforcement, validation, anonymous submission,
tracking, verification, rejection, audit logging, evidence access control, statistics and realtime
delivery against a disposable database:

```bash
rm -rf data/smoke
PGLITE_DIR=./data/smoke PORT=4100 node server/index.js > smoke-server.log 2>&1 &
node scripts/smoke.js http://127.0.0.1:4100
kill %1
rm -rf data/smoke smoke-server.log
```

## Project layout

```
server/
  index.js            Express app, security middleware, SPA serving
  db.js, schema.sql   Embedded PostgreSQL connection and schema
  seed.js             Synthetic Kano incident data and demo accounts
  realtime.js         Socket.IO gateway and event helpers
  routes/             auth, incidents, admin, notifications, public
  middleware/         JWT/RBAC and evidence uploads
database/
  kanowatch_schema.sql  Plain SQL dump for a standard PostgreSQL server
client/src/
  pages/              Home, Report, Track, Login, Register, MyReports, AdminDashboard, AdminUsers
  components/         Leaflet map, location picker, charts, badges, private media
  lib/                API client, auth context, socket, formatting
uploads/              Private evidence files (git-ignored)
data/                 Embedded database files (git-ignored)
```

## Scope

This is an academic prototype for the Kano Metropolitan pilot. It uses synthetic data, does not
integrate with any security agency's records, does not dispatch emergency responders, and does not
perform crime prediction. For emergencies, call 112.
