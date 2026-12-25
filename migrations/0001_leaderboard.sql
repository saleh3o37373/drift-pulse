-- Drift Pulse 3D — Global Leaderboard Schema (Cloudflare D1)

CREATE TABLE IF NOT EXISTS scores (
  id TEXT PRIMARY KEY,
  player_name TEXT NOT NULL CHECK (length(player_name) >= 2 AND length(player_name) <= 20),
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 2000000),
  wave INTEGER NOT NULL CHECK (wave >= 1 AND wave <= 200),
  knockouts INTEGER NOT NULL DEFAULT 0 CHECK (knockouts >= 0 AND knockouts <= 5000),
  max_combo INTEGER NOT NULL DEFAULT 1 CHECK (max_combo >= 1 AND max_combo <= 500),
  car_finish TEXT NOT NULL DEFAULT 'solar' CHECK (car_finish IN ('solar', 'mint', 'cobalt', 'gold')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_scores_rank ON scores(score DESC, created_at ASC);
