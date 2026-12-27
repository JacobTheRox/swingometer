-- Ranked games and per-game timer settings (docs/AMENDMENTS.md, P3 and P4).
ALTER TABLE games ADD COLUMN ranked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE games ADD COLUMN timer TEXT;
CREATE INDEX games_ranked_finished ON games(ranked, finished);
