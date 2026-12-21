-- Nidaan case store (Cloudflare D1 database "nidaan").
-- Apply: npx wrangler d1 execute nidaan --remote --file backend/nidaan_schema.sql
-- One row per uploaded version; re-uploading a case_id adds a row, never overwrites.
-- The case readers see is the highest published version of each id.
CREATE TABLE IF NOT EXISTS cases (
  id           TEXT    NOT NULL,                 -- case_id, e.g. VB-CASE-2026-001
  version      INTEGER NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  json         TEXT    NOT NULL,
  created_by   TEXT    NOT NULL,
  published_at TEXT,
  chunks       TEXT,                             -- published only: chat passages + vectors (case_index.py)
  PRIMARY KEY (id, version)
);
-- Added 2026-12-17 to an existing database with:
--   npx wrangler d1 execute nidaan --remote --command "ALTER TABLE cases ADD COLUMN chunks TEXT"

-- Site review (review.py, added 2026-12-21): the admin's answers to "where is this on the train?" for the
-- placements the data is unsure of, and the photos/videos taken for them (R2 key review/<item with : as />/<name>).
-- review.py also creates these on first use, so no separate apply step is needed.
CREATE TABLE IF NOT EXISTS review (
  item       TEXT PRIMARY KEY,                   -- e.g. ddu:parking-brake-stuck:8 (frontend lib/nidaan/review.ts)
  answer     TEXT NOT NULL,                      -- JSON: coaches, place, plate, note, correct
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS review_media (
  item       TEXT NOT NULL,
  name       TEXT NOT NULL,                      -- <kind>-<client id>.<ext>; the client id makes a retried upload a no-op
  kind       TEXT NOT NULL CHECK (kind IN ('wide', 'close', 'video')),
  type       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  added_at   TEXT NOT NULL,
  PRIMARY KEY (item, name)
);
