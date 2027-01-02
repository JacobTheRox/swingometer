# Changelog

## 1.4.0-dev (2 January 2027): M8 in progress
- `search@1.0` bot (spec 9.8), `npm run arena`, migration `0005`.
- Admin setting for the analysis bot; ranked games refuse bot seats; timed-out turns are judged.
- Per-decision table, other players' score graphs, cached bot files.

## 1.3.0 (1 January 2027): M6 and first part of M7
- Heuristic bot, Web Worker runner, hash-checked loading of packaged bots, bot registry, Workshop (`npm run workshop`).
- Analysis on the home screen, admin publishing, score graph, `npm run analyse`.
- Database migration `0004_seed_heuristic.sql`. Details of each change are listed below.

## 1.2.0 (December 2026)

- **Turn timer** with forfeited placement, late and random pickups, and an opinion-poll pause between rounds (AMENDMENTS P3).
- **Ranked and unranked games**: ranked limited to 7 or 10 rounds and 30 s, 1, 2 or 3 minutes a turn, enforced by the server (P4). No rating system yet.
- **New play screen**: richer pick-up cards with hover details and sorting, piles of two, happy cards in the hand, drag and drop, greyed-out constituencies, swingometer dial timer.
- **Board** page replaces "All tables"; opinion-poll text and chip-colour fixes; new visual design (P5).
- Database migration `0003_ranked_and_timers.sql`.

## 1.1.2 (23 December 2026)

- **Empty local database:** a server started against a database with no tables answered "Something went wrong". It now answers `DATABASE_NOT_READY` with the fix. `npm run worker:dev` applies the local migrations before starting (so a new or changed local database is never empty), and `npm run admin:bootstrap -- name --apply local|remote` creates the administrator in the right database itself and fails safely if the tables are missing. `npm run worker:db:check` lists the local tables.
- Reproduced on the real local server: no migrations (the error you saw), then a changed `database_id` (a fresh empty database), then the fixes.
- 37 server tests.

## 1.1.1 (22 December 2026): installation fixes

- **Windows on ARM:** Cloudflare's local runtime (`workerd`) has no build for it, so `npm ci` stopped with `Unsupported platform: win32 arm64`, leaving a damaged `node_modules`. `setup.md` now checks the platform first (section 0.1), explains recovery (0.2) and offers three routes: x64 Node, WSL2, or deploying the server from GitHub (new workflow `deploy-worker.yml`, section 3B).
- `npm run test:main`, `test:worker` and `typecheck:main` for platforms without the runtime; `npm ci --ignore-scripts` is documented for them.
- `e2e` and `backup` take `--user`, `--key` and `--base` options, so they work in `cmd.exe`, PowerShell and bash alike; `npm run backup` added.
- Package contents: the 1.1.0 zip wrongly included `packages/worker/backups/` (output of a throwaway local test database) and a test-cache folder; both removed and excluded.

## 1.1.0 (21 December 2026): milestone M4, the server and the website

- **Server** (`packages/worker`): accounts with invite keys and account keys, sessions, rate limits, host policy, administrator routes with an audit log; the `GameRoom` Durable Object (lobby, seats, bots and runner, turn and manifesto handling with idempotence and secrecy, fallback moves, replacement, sealing to D1, expiry); the `RateLimiter` Durable Object; D1 migrations 0001 and 0002 (schema and the two built-in bots).
- **Website** (`packages/web`): sign-in and registration, home, lobby, play screen with turn editor, manifesto screen, all-tables view, administration screen, results; light, dark and automatic themes; in-browser bot runner.
- **Opinion polls** (`docs/AMENDMENTS.md`, P1): `pollSeries` in the engine; the poll screen with Votes and Change views, [−1] and [+1], eye buttons, double-click isolate, hidden-seat rail, status bar whose chips fade to grey as seats become less safe.
- Engine: `minimalTurn` and `fallbackManifesto` moved from the bots package; `loadPack` can skip re-validation; record headers may carry `replaced`; shared protocol types.
- Verification: 122 tests (engine, bots, simulator, website) and 36 server tests in the local Workers runtime; end-to-end script against `wrangler dev` (five humans; one human with four bots) passes; backup script.
- `setup.md`: step-by-step guide for milestone M5.

## 1.0.2 (20 December 2026)

- Importer reads a main contender's letter in a third-party cell as the cell's other third party when unambiguous (owner-confirmed spreadsheet export quirk, `9D/14L` means `9D/14D`); each reading is reported as information, and `repair: false` restores the literal reading.
- Oracle: 41 of 50 figures with the repair, 49 of 50 with the sheet's fiscal row; the last cell is an unrecorded happy card (owner). Neither fiscal table changes any seat winner in the supplied game.
- Open: fiscal scores of three seats (GAP_REPORT O4).
- 81 automated tests.

## 1.0.1 (20 December 2026): spreadsheet oracle and legacy importer

- Owner decisions recorded: empty manifesto when no balanced set exists (G6), `TIE` label (G2) and synchronous hashing (A1) are confirmed; every party must pick up every turn (ends with rounds + 1 cards).
- Legacy importer for spreadsheet state strings (`parseLegacyRound`, `importLegacyGame`), clerical-error checks (`auditLegacyGame`) and the `npm run legacy` comparison command, including an implied-FRS diagnosis.
- Oracle test on a supplied 10-round game: 39 of 50 figures as exported, 49 of 50 with the two corrections identified (GAP_REPORT section 5).
- 78 automated tests.

## 1.0.0 (19 December 2026): foundation release (M0 to M3)

- Scenario pack `uk2024` v1 compiled from CSV with validation and content hash; `pack.json` gains `weight_total` and `happy_per_party` (A2).
- Rules engine: rules R1 to R9 and M1 to M3, scoring, results, live and projected scores, swappable rules module `fptp-seats-1`.
- Canonical JSON, synchronous SHA-256 (A1), SoP hashing, game records, `verifyRecord`.
- Bots `random@1.0` and `greedy@1.0`; simulator with JSON Lines records and summaries; replay tool; benchmark.
- 67 automated tests, including the full golden table and worked examples G1 to G3.
- Specification gaps resolved as recorded in `GAP_REPORT.md` (G1 to G12).

## Unreleased: start of M6 and M7
- `heuristic@1.0` bot (spec 9.7), selectable in the lobby; migration `0004`.
- Departures from 9.7: a turn is scored by expected seats plus a small margin term (weight 0.3), not the linear `worth(c)`; each happy card is placed only when doing so is worth more than holding it for a later round (one-round look-ahead, hand-set uncertainty).
- Provisional judge and `npm run analyse` (spec 10.2), using the heuristic's own model; not calibrated and not for official ratings.
- Bot moves and analysis run in a Web Worker. Home screen: local analysis, admin publishing and a LOESS score graph. Score calibrated (provisionally) on 5 random-bot games.
- Fix: a card swapped off the board returns to the hand at once. "Liberal Democrats" shown as the party name.
- Analysis metric `capture-v2-provisional`: share of the available improvement achieved. Heuristic bot now concentrates on two to four seats.
