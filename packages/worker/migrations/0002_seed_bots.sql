-- The two built-in baseline bots (stage B0) run inside the website's bot runner; entry "builtin:<id>" means no file is loaded.
INSERT INTO bots (id, version, kind, entry, sha256, status, created, notes) VALUES
  ('random', '1.0', 'builtin', 'builtin:random', 'builtin', 'released', 0, 'Baseline: random legal turns'),
  ('greedy', '1.0', 'builtin', 'builtin:greedy', 'builtin', 'released', 0, 'Baseline: greedy over own target seats');
