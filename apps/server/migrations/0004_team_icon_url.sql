-- Allow custom uploaded image icons on lists/teams
ALTER TABLE teams ADD COLUMN icon_url TEXT;
