import type { Client } from '@libsql/client';

const SCHEMA_STATEMENTS = [
  `PRAGMA foreign_keys = ON;`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    last_active_team_id TEXT,
    created_at TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'custom',
    icon_url TEXT,
    preferred_country TEXT NOT NULL DEFAULT 'BR',
    queue_version INTEGER NOT NULL DEFAULT 1,
    schedule_prefs_json TEXT,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS team_members (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    joined_at TEXT NOT NULL,
    PRIMARY KEY (team_id, user_id)
  );`,
  `CREATE TABLE IF NOT EXISTS team_invites (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    code TEXT NOT NULL UNIQUE,
    created_by TEXT NOT NULL REFERENCES users(id),
    expires_at TEXT NOT NULL,
    accepted_by TEXT REFERENCES users(id),
    accepted_at TEXT,
    revoked_at TEXT,
    created_at TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS watch_items (
    id TEXT PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    media_type TEXT NOT NULL,
    title TEXT NOT NULL,
    year INTEGER,
    poster_url TEXT,
    overview TEXT,
    external_ids_json TEXT NOT NULL DEFAULT '{}',
    position INTEGER NULL,
    status TEXT NOT NULL,
    progress_json TEXT,
    notes TEXT,
    rating REAL,
    scheduled_date TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    added_by TEXT NOT NULL REFERENCES users(id),
    updated_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT
  );`,
  `CREATE INDEX IF NOT EXISTS idx_watch_items_team_position ON watch_items (team_id, position);`,
  `CREATE TABLE IF NOT EXISTS media_cache (
    cache_key TEXT PRIMARY KEY,
    media_type TEXT NOT NULL,
    primary_id TEXT NOT NULL,
    country TEXT NOT NULL,
    tvmaze_id INTEGER NULL,
    next_episode_json TEXT,
    watch_providers_json TEXT NOT NULL DEFAULT '[]',
    fallback_search_url TEXT,
    episode_source TEXT,
    provider_source TEXT NOT NULL DEFAULT 'none',
    last_checked_date TEXT NOT NULL,
    last_checked_at TEXT NOT NULL,
    providers_fetched_at TEXT,
    stale INTEGER NOT NULL DEFAULT 0
  );`,
];

export async function initSchema(db: Client): Promise<void> {
  try {
    await db.execute('PRAGMA busy_timeout = 5000;');
  } catch {
    // Ignore if unsupported on remote libsql://
  }
  try {
    await db.execute('PRAGMA journal_mode = WAL;');
  } catch {
    // Ignore if unsupported on remote libsql:// or :memory:
  }
  for (const sql of SCHEMA_STATEMENTS) {
    await db.execute(sql);
  }
  // Safe idempotent migration in case an existing DB was created without `stale` column
  try {
    await db.execute(
      `ALTER TABLE media_cache ADD COLUMN stale INTEGER NOT NULL DEFAULT 0;`,
    );
  } catch {
    // Column already exists
  }
  try {
    await db.execute(
      `ALTER TABLE teams ADD COLUMN schedule_prefs_json TEXT;`,
    );
  } catch {
    // Column already exists
  }
  try {
    await db.execute(
      `ALTER TABLE watch_items ADD COLUMN scheduled_date TEXT;`,
    );
  } catch {
    // Column already exists
  }
  try {
    await db.execute(
      `ALTER TABLE users ADD COLUMN last_active_team_id TEXT;`,
    );
  } catch {
    // Column already exists
  }
  try {
    await db.execute(
      `ALTER TABLE teams ADD COLUMN kind TEXT NOT NULL DEFAULT 'custom';`,
    );
  } catch {
    // Column already exists
  }
  try {
    await db.execute(`ALTER TABLE teams ADD COLUMN icon_url TEXT;`);
  } catch {
    // Column already exists
  }
}
