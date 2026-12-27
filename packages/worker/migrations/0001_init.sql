-- Swingometer D1 schema version 1 (specification appendix C; games.official_candidate added for the routing and approval rules).
CREATE TABLE players (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role          TEXT NOT NULL DEFAULT 'player',
  disabled      INTEGER NOT NULL DEFAULT 0,
  can_host      INTEGER NOT NULL DEFAULT 0,
  created       INTEGER NOT NULL,
  games_played  INTEGER NOT NULL DEFAULT 0,
  official_games INTEGER NOT NULL DEFAULT 0,
  firsts        INTEGER NOT NULL DEFAULT 0,
  seats_won_total INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE credentials (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  kind      TEXT NOT NULL,
  hash      TEXT NOT NULL,
  params    TEXT,
  updated   INTEGER NOT NULL
);

CREATE TABLE invites (
  id         TEXT PRIMARY KEY,
  created_by TEXT NOT NULL,
  created    INTEGER NOT NULL,
  expires    INTEGER NOT NULL,
  used_by    TEXT,
  used_at    INTEGER,
  note       TEXT
);

CREATE TABLE reset_codes (
  id         TEXT PRIMARY KEY,
  player_id  TEXT NOT NULL,
  created    INTEGER NOT NULL,
  expires    INTEGER NOT NULL,
  used_at    INTEGER
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO settings (key, value) VALUES ('host_policy', 'admins');

CREATE TABLE active_membership (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  game_code TEXT NOT NULL,
  since     INTEGER NOT NULL
);

CREATE TABLE games (
  code          TEXT PRIMARY KEY,
  host          TEXT NOT NULL,
  status        TEXT NOT NULL,
  pack_id       TEXT NOT NULL,
  pack_hash     TEXT NOT NULL,
  params        TEXT NOT NULL,
  created       INTEGER NOT NULL,
  finished      INTEGER,
  official      INTEGER NOT NULL DEFAULT 0,
  approved_by   TEXT,
  approved_at   INTEGER,
  results_hash  TEXT,
  summary       TEXT,
  record        TEXT,
  official_candidate INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX games_host_status ON games(host, status);

CREATE TABLE participation (
  player_id TEXT NOT NULL,
  game_code TEXT NOT NULL,
  party     TEXT NOT NULL,
  finished  INTEGER NOT NULL,
  seats_won INTEGER NOT NULL,
  place     INTEGER NOT NULL,
  PRIMARY KEY (player_id, game_code)
);
CREATE INDEX participation_player ON participation(player_id, finished DESC);

CREATE TABLE analysis (
  game_code TEXT NOT NULL,
  bot       TEXT NOT NULL,
  metric    TEXT NOT NULL,
  official  INTEGER NOT NULL DEFAULT 0,
  created   INTEGER NOT NULL,
  data      TEXT NOT NULL,
  PRIMARY KEY (game_code, bot, metric, official)
);

CREATE TABLE scores (
  player_id TEXT NOT NULL,
  game_code TEXT NOT NULL,
  bot       TEXT NOT NULL,
  metric    TEXT NOT NULL,
  party     TEXT NOT NULL,
  score     REAL NOT NULL,
  finished  INTEGER NOT NULL,
  PRIMARY KEY (player_id, game_code, bot, metric)
);
CREATE INDEX scores_player_bot ON scores(player_id, bot, finished);

CREATE TABLE bots (
  id          TEXT NOT NULL,
  version     TEXT NOT NULL,
  kind        TEXT NOT NULL,
  entry       TEXT NOT NULL,
  sha256      TEXT NOT NULL,
  weights     TEXT,
  pack_hash   TEXT,
  rules       TEXT,
  feature_version INTEGER,
  status      TEXT NOT NULL,
  created     INTEGER NOT NULL,
  notes       TEXT,
  PRIMARY KEY (id, version)
);

CREATE TABLE audit_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ts      INTEGER NOT NULL,
  actor   TEXT NOT NULL,
  action  TEXT NOT NULL,
  target  TEXT,
  details TEXT
);
