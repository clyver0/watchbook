-- Add optional per-item pinned watch date (YYYY-MM-DD)
ALTER TABLE watch_items ADD COLUMN scheduled_date TEXT;
