-- Support multiple typed lists (personal/couple/friends/custom) and user's last active list
ALTER TABLE users ADD COLUMN last_active_team_id TEXT;
ALTER TABLE teams ADD COLUMN kind TEXT NOT NULL DEFAULT 'custom';
