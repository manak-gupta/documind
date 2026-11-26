-- 005: keep a copy of each uploaded PDF in the database.
-- Hosts with an ephemeral disk (e.g. Render's free tier) wipe UPLOAD_DIR on every restart.
-- The disk stays the fast path; when a file is missing there it is restored from this column.
-- Never selected by the document list queries (DOC_COLUMNS), so listing stays cheap.
ALTER TABLE documents ADD COLUMN file_bytes bytea;
