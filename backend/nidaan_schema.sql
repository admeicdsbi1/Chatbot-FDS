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
