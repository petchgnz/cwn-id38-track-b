-- ShopSnap PostgreSQL Schema & Idempotent Seed
-- Reference: ref/docs/DESIGN.md (Section 1.2 ER Diagram, Section 3 Outbox & Dispatcher, Section 4 Test Accounts)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Units (stores: U1, U2)
CREATE TABLE IF NOT EXISTS units (
    code text PRIMARY KEY,
    name text NOT NULL
);

-- 2. Users (staff1, staff2, reviewer1, admin1)
CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    role text NOT NULL CHECK (role IN ('staff', 'reviewer', 'admin')),
    unit text REFERENCES units (code),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((role = 'staff' AND unit IS NOT NULL) OR (role <> 'staff' AND unit IS NULL))
);

-- 3. Sessions
CREATE TABLE IF NOT EXISTS sessions (
    token text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Batches
CREATE TABLE IF NOT EXISTS batches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    submitted_by uuid NOT NULL REFERENCES users (id),
    unit text NOT NULL REFERENCES units (code),
    urgent boolean NOT NULL DEFAULT false,
    item_count integer NOT NULL CHECK (item_count BETWEEN 1 AND 30),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Items (Outbox)
CREATE TABLE IF NOT EXISTS items (
    id bigserial PRIMARY KEY,
    batch_id uuid NOT NULL REFERENCES batches (id) ON DELETE CASCADE,
    unit text NOT NULL REFERENCES units (code),
    urgent boolean NOT NULL DEFAULT false,
    filename text NOT NULL,
    file_path text NOT NULL,
    bytes integer NOT NULL DEFAULT 0 CHECK (bytes >= 0),
    width_px integer NOT NULL DEFAULT 0 CHECK (width_px >= 0),
    height_px integer NOT NULL DEFAULT 0 CHECK (height_px >= 0),
    short_side_px integer NOT NULL DEFAULT 0 CHECK (short_side_px >= 0),
    image_w integer GENERATED ALWAYS AS (width_px) STORED,
    image_h integer GENERATED ALWAYS AS (height_px) STORED,
    status text NOT NULL DEFAULT 'QUEUED'
        CHECK (status IN ('QUEUED', 'PROCESSING', 'OK', 'WARN', 'ALERT', 'INVALID', 'ERROR')),
    original_status text
        CHECK (original_status IS NULL OR original_status IN ('OK', 'WARN', 'ALERT', 'INVALID', 'ERROR')),
    seq integer,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
    upstream text,
    request_id text,
    raw jsonb,
    answer jsonb,
    error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    report_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Bangkok')::date),
    submit_date date GENERATED ALWAYS AS (report_date) STORED
);

-- 6. Attempts (per-call log for G5 retries)
CREATE TABLE IF NOT EXISTS attempts (
    id bigserial PRIMARY KEY,
    item_id bigint NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    attempt_no integer NOT NULL CHECK (attempt_no BETWEEN 1 AND 3),
    http_status integer NOT NULL DEFAULT 0,
    upstream text,
    request_id text,
    duration_ms integer NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
    error text,
    at timestamptz NOT NULL DEFAULT now()
);

-- 7. Overrides (reviewer status overrides, G8)
CREATE TABLE IF NOT EXISTS overrides (
    id bigserial PRIMARY KEY,
    item_id bigint NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    old_status text NOT NULL CHECK (old_status IN ('OK', 'WARN', 'ALERT', 'INVALID', 'ERROR')),
    new_status text NOT NULL CHECK (new_status IN ('OK', 'WARN', 'ALERT', 'INVALID', 'ERROR')),
    reason text NOT NULL CHECK (char_length(btrim(reason)) >= 10),
    by_user uuid NOT NULL REFERENCES users (id),
    at timestamptz NOT NULL DEFAULT now()
);

-- 8. Dispatcher State (singleton row id = 1 for G4 4:1 ratio & pause control)
CREATE TABLE IF NOT EXISTS dispatcher_state (
    id integer PRIMARY KEY CHECK (id = 1),
    paused boolean NOT NULL DEFAULT false,
    seq_counter integer NOT NULL DEFAULT 0 CHECK (seq_counter >= 0),
    urgent_streak integer NOT NULL DEFAULT 0 CHECK (urgent_streak >= 0)
);

-- 9. Upstream Stats (telemetry per upstream)
CREATE TABLE IF NOT EXISTS upstream_stats (
    upstream text PRIMARY KEY,
    count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
    last_ok boolean NOT NULL DEFAULT true,
    last_response_at timestamptz
);

-- Indexes
CREATE INDEX IF NOT EXISTS items_outbox_idx
    ON items (status, urgent, created_at, id);

CREATE INDEX IF NOT EXISTS items_queued_next_attempt_idx
    ON items (urgent, next_attempt_at, created_at, id)
    WHERE status = 'QUEUED';

CREATE INDEX IF NOT EXISTS items_pending_normal_idx
    ON items (status)
    WHERE urgent = false AND status IN ('QUEUED', 'PROCESSING');

CREATE INDEX IF NOT EXISTS items_unit_report_date_idx
    ON items (unit, report_date);

CREATE INDEX IF NOT EXISTS items_batch_id_idx
    ON items (batch_id);

CREATE INDEX IF NOT EXISTS sessions_expires_at_idx
    ON sessions (expires_at);

CREATE INDEX IF NOT EXISTS attempts_item_id_idx
    ON attempts (item_id, attempt_no);

CREATE INDEX IF NOT EXISTS overrides_item_id_idx
    ON overrides (item_id, at DESC);

-- Idempotent Seed: Units
INSERT INTO units (code, name) VALUES
    ('U1', 'ร้านค้า A'),
    ('U2', 'ร้านค้า B')
ON CONFLICT (code) DO NOTHING;

-- Idempotent Seed: Test Accounts (password = 'Hw-test-pass', bcrypt via pgcrypto)
INSERT INTO users (username, password_hash, role, unit) VALUES
    ('staff1',    crypt('Hw-test-pass', gen_salt('bf', 10)), 'staff',    'U1'),
    ('staff2',    crypt('Hw-test-pass', gen_salt('bf', 10)), 'staff',    'U2'),
    ('reviewer1', crypt('Hw-test-pass', gen_salt('bf', 10)), 'reviewer', NULL),
    ('admin1',    crypt('Hw-test-pass', gen_salt('bf', 10)), 'admin',    NULL)
ON CONFLICT (username) DO NOTHING;

-- Idempotent Seed: Dispatcher singleton row
INSERT INTO dispatcher_state (id, paused, seq_counter, urgent_streak)
VALUES (1, false, 0, 0)
ON CONFLICT (id) DO NOTHING;
