# Swingometer: gap report on specification v0.2 revision 3

Date: 19 December 2026. Scope: every section of `swingometer_design.md` (1,719 lines) was read, and its data and worked examples were checked by computation before any code was written.

## 1. What was checked and passed

| Check | Result |
|-------|--------|
| All 430 values of the golden table `V[card][seat]` (appendix A) recomputed from the card scores (4.6) and seat weights (4.5) | No mismatches |
| Every seat's weights sum to 12 and follow the profile two 3s, two 2s, two 1s, three 0s | Passes for all 10 seats |
| Each party is a main contender in exactly four seats; target seats match the stated list | Passes |
| Card counts: 43 cards, 86 copies, one to three non-zero issue scores per card | Passes |
| Worked example G1 (all three manifestos: 100, 115 and 34 votes), G2 and G3 | Reproduced exactly, now fixed tests |
| Pile capacity: at most 5 × (15 + 1) = 80 pickups against 86 copies | Passes |
| Capacity arithmetic in 3.6 (about 8 polling games a day; about 10 billable requests per WebSocket game) | Consistent |
| Confirmed corrections (D18): cards 4 and 14, card 14's name, seat 6's name, seat ids | Applied and tested |

## 2. Gaps and contradictions found, and how v1.0 resolves them

"Amendment" means the build departs from the text of the specification; "gap" means the text was silent or ambiguous. Each item is marked in the code with its identifier.

| ID | Section | Finding | Resolution in v1.0 |
|----|---------|---------|--------------------|
| A1 | 3.4, 5.7 | Hashing is specified as asynchronous Web Crypto, which would make every engine function, every bot rollout and every legality check asynchronous. | The engine contains a small synchronous SHA-256, tested against `node:crypto` (including padding boundaries). The output is identical. Median `applyTurn`, including hashing, is 0.08 ms. **Confirmed by the owner, 20 December 2026.** |
| A2 | 4.1, 4.3 | Validation requires weights to sum to "the pack's declared total", but `pack.json` declares none. | `pack.json` now carries `weight_total` (12) and `happy_per_party` (2). This changes the pack hash, which is acceptable because no pack hash existed before M0. |
| G1 | 2.9, 7.4 | Only `rounds` has a stated range; `set_params` says "within allowed ranges" for the others. Seed range for `rng_seed` is unstated. | `policy_mult` 0 to 10, `happy_value` 0 to 20, both FRS multipliers 0 to 10; `rng_seed` is an integer from 0 to 2³¹ − 1.| Closed: heuristic 1.1 and Workshop work |
| G2 | 2.7 | The label for a dead heat between positive totals (for example LAB 50, CON 50) is unspecified; the text says `TIE` when the fraction is 0, but the label otherwise ends with a winner's code. | `TIE` alone. The coin-flip winner is shown separately in `results.flips`. **Confirmed by the owner, 20 December 2026.**| With M9 (weights) |
| G3 | 6.6 | "First four bytes as an unsigned integer" does not give a byte order. | Big-endian.| Cache storage done; time budget open |
| G4 | 2.11, 10.8 | "Shared rank" is not defined (competition or dense ranking). | Standard competition ranking (1, 1, 3, 4, 5).| Agreed: new behaviour is a new version from now |
| G5 | 7.4 | The game room's fallback turn says "take the lowest-numbered pile copy", but a first turn needs two different cards. | On round 1, the two lowest copies of different card numbers.| Open: use npm run arena |
| G6 | 2.6 (M1, M2) | **Deadlock.** With the fiscal option off, a manifesto must be non-empty and sum to exactly zero. A party may hold no such set (for example only cards worth −4 and +2), so the game could never finish. The bot fallback in 7.4 has the same hole. | When the fiscal option is off and the party holds no non-empty balanced set, the empty manifesto is accepted. Default games (fiscal option on) are unaffected. **Confirmed by the owner, 20 December 2026**: the party must still pick up every turn, so it ends with rounds + 1 cards; if none of them has a non-empty zero-sum combination it submits the empty manifesto. Note that the happy tally still counts under 2.7, so "0 points" means nothing from cards, not nothing at all (see section 5).| Done: admin chooses the analysis bot |
| G7 | 6.1 | Canonical JSON forbids `-0`, but a negative budget times an FRS of 0 (Waveney Valley) produces `-0` in JavaScript arithmetic. | Normalised to 0 in the fiscal term.| No further work on heuristic judging |
| G8 | 5.5, 8.2 | `liveScores` with a hypothetical manifesto "adds policy and fiscal" (5.5) but the manifesto screen shows "the full formula for the selected set" (8.2), under which tallies of omitted cards are annulled. | Hypothetical figures use the full results formula.| Approved (do with M8) |
| G9 | 5.4, 6.4 | **Contradiction.** 5.4 gives each manifesto submission a new version and hash, but all five parties submit at once against one `base` (a changing hash would make four of five stale), and the record example in 6.4 has a single manifesto entry (v41 after 40 turns). | Submissions do not move the version or hash; `manifesto_submitted` is excluded from the hash. The reveal is one entry (v41).| Done |
| G10 | 9.2 | "The runner derives `seed` from the game's `rng_seed` and the SoP version" gives no formula. | First four bytes (big-endian) of SHA-256 of `bot:{rng_seed}:{version}:{party}`.| Done |
| G11 | 5.2, 8.5 | `liveScoresAfter` is used by the client but is not in the engine API. | Provided as `projectRoundEnd(pack, sop)`, which adds one snapshot of the current boards.| Judge and engine recorded; full field check open |
| G12 | 5.3 | `E_UNKNOWN_FORMAT` is listed but never raised; reveal and record verification have no codes. | `E_UNKNOWN_FORMAT` is now raised for malformed input; added `E_MANIFESTO_MISSING`, `E_RECORD_HASH`, `E_RECORD_FORMAT` and `E_PARAMS`.| Accepted |

## 3. Open items

| ID | Item | State |
|----|------|-------|
| O1 | Spreadsheet oracle and legacy importer | **Partly resolved (20 December 2026).** One recent 10-round game was supplied. The string format is now confirmed (7 fields per seat; `⚜` is empty; `Y` is a happy marker; third-party letters L, C, D, R, G are Labour, Conservative, Liberal Democrat, Reform, Green) and the importer, scorer comparison and rule checks are built and tested against it. The spec's games 1 and 2 are still not supplied, so the oracle covers one game. See section 5. |
| O2 | Empty manifesto when no balanced set exists (G6) | Resolved: confirmed. |
| O3 | `TIE` label (G2) and synchronous hashing (A1) | Resolved: both confirmed. |
| O4 | Fiscal scores (FRS) of Barnsley South, Herefordshire North and Bath | **Open, needs the owner (a contradiction between two of the owner's own sources).** The owner's formula (CON 3, LAB 2, LIB 1, REF and GRN 0, summed over a seat's two contenders) gives 2, 3 and 1, which is what the specification and pack have; the spreadsheet's FRS row (supplied 20 December 2026) has 1, 2 and 2 in those seats. See section 5. |

## 4. Heads-up for later milestones (not blocking v1.0)

- **M6 (heuristic bot).** Section 9.7 leaves several terms sketched rather than defined: `kept_tally` (which held cards the party is predicted to keep), `headroom`, and the loss term in `denial_worth`. They are implementable, but they will need decisions during M6.
- **M4 (backend).** V1 (CPU per turn) should be re-measured inside the Workers runtime; the figure above is from Node.
- **M5.** The free-tier limits in 3.5 are dated 18 December 2026 and should be re-checked at launch (V10).

## 5. Findings from the supplied game (10 rounds, export of 20 December 2026)

Method: the ten round strings were imported, scored with the five manifestos using the engine, and compared with the sheet's own RAW VOTES (50 figures). Read literally, 39 of 50 match; with the string correction in finding 1, which the importer now applies automatically, 41 match; with the sheet's fiscal row as well (finding 2), 49 match, and the last cell is finding 4.

| # | Finding | State |
|---|---------|-------|
| 1 | **Bristol Central, rounds 5 to 10: the string says `9D/14L`.** LAB is a main contender there, so a Labour entry cannot belong in the third-party cell. | **Resolved by the owner:** it means `9D/14D`, because LIB and LAB were both playing card 14 in the seat at the same time (the sheet appears to print the first holder's letter). That also explains LAB's apparent two new cards in round 5: LIB added 14 and LAB added 36. The importer now reads a main contender's letter in a third-party cell as the cell's other third party when that is unambiguous, and lists each such reading as information. |
| 2 | **Fiscal scores.** The sheet's FRS row (Hendon 5, Sheffield 3, Barnsley 1, Bristol 2, Godalming 4, Surrey 3, Herefordshire 2, Torbay 1, Bath 2, Waveney 0) differs from the owner's formula, and from the specification and pack, in three seats. The game was scored with the sheet's row: the differences for CON, REF and GRN (the parties with a non-zero budget) in exactly those seats are explained by it. | **Open (O4).** The specification table agrees with the formula in all ten seats, so the specification is not the odd one out; three sheet cells are. Neither table changes any seat winner or the final order in this game (LAB 4, CON 3, GRN 2, REF 1, LIB 0 under both), so this is about which is canonical, not about this result. If the formula is intended, the three sheet cells need correcting; if the sheet row is intended, three values in `seats.csv` change and the formula no longer holds. Either way I suggest recording the rule in `pack.json` so it can be validated. |
| 3 | **REF, round 9: two new cards on the board in one turn.** | **Closed by the owner:** an accidental rule breach, to be ignored. The tool still prints it as a warning, as it should for any game. |
| 4 | **CON in Herefordshire North: engine 20 votes above the sheet.** | **Closed by the owner:** CON's happy card there was simply not recorded in the sheet. The sheet's figure is four rounds short, which is what an unrecorded placement round gives (4 × 5 = 20). No engine change. |

Also checked and consistent: no card is held by more than two parties, GRN keeps all 11 cards, no happy marker disappears and every one is in a target seat.

The scorer is now reproduced on 49 of 50 figures with the two explained differences. That is one game, so it supports the scoring formulas, the happy and manifesto arithmetic and the fiscal term; the supplied games 1 and 2 would add independent cover.

Reproduce with `npm run legacy -- packages/sim/test/fixtures/game1.csv` (add `--frs 2=1,6=2,8=2` to apply the sheet's fiscal row).

## 6. Conventions chosen while building M4 (the specification was silent or ambiguous)

Written 21 December 2026. None changes a rule of the game; each is a server or interface behaviour. Please read them before the first official game; any can be changed.

| # | Topic | What the build does |
|---|-------|---------------------|
| C1 | Who is "in" a game | The host keeps their live-game membership while hosting, even after leaving their seat. A player who leaves a seat in the lobby, or is replaced by a bot, is released at once. |
| C2 | Changing seats | The host may open or change a *bot* seat; a person's seat can only be released by that person. |
| C3 | Replacing a person with a bot (7.4) | The SoP's `seats` field is part of the hash chain and is never edited; the room records who actually controls each seat and writes `replaced: [{party, at_version}]` into the record header. A replaced person gets no participation row and no `games_played` credit. |
| C4 | The bot runner | Defaults to the host if the host is connected and the game is not an official candidate, or the host is an administrator. A player who was the runner may take the role back at once; anyone else waits 30 seconds after the runner disconnects; releasing the role voluntarily has no wait. The runner may be any seated player or the host. |
| C5 | Runner pacing | The server allows 5 messages a second per connection, so a runner playing several bot seats in a row must send at most one message every 0.22 s. The website's socket does this. Any future runner (milestone M6) must too. |
| C6 | Results hash | `results_hash` is the SHA-256 of the canonical JSON of the final `results` object. The administrator's verification screen recomputes it from the replayed record. |
| C7 | Official approval | Needs: finished, created as an official candidate, matching results hash. A written note is required when the record has replaced seats, fallback moves, or bot moves not run by an administrator. Approving adds one to each participant's `official_games`; withdrawing subtracts one. |
| C8 | D1 status | `games.status` changes at start, finish and abandonment only; the manifesto stage appears as `campaign` there (the room knows better). |
| C9 | Limits | A room takes 10 connections, of which at most 5 are spectators once play starts. One account may have several tabs open. Login: 10 failures in 15 minutes locks a username, and separately an address, for 15 minutes. Joining by a wrong game code: 30 in 15 minutes per address. |
| C10 | Expiry | A room with no activity is abandoned after 24 hours in the lobby or 7 days in play, freeing its players. Working storage of a finished game is cleared after 7 days. |
| C11 | Identity of the runner in records | Every bot move in a record carries the bot id and version, the runner's player id, and whether the runner was an administrator when the role was taken. |
| C12 | Opinion polls | Defined in `docs/AMENDMENTS.md`, P1: the relation rule for drawing a party, the overtake count, and the Result step. "Per turn" is read as "per round" (each party moves once per round). |

Findings from the build that matter later:

- **Local CPU measurement is impossible.** Cloudflare's local runtime freezes its clock while code runs, so per-request CPU (check V1) cannot be measured in tests. The same code, run in Node (the same JavaScript engine), takes a median 0.08 ms per move and 0.4 ms for the heaviest request. The real figure must be read on the deployed Worker (`setup.md`, section 6).
- **Test isolation.** Cloudflare's test runner starts separate runtimes for separate test files, which shared one database and raced each other (and it reloads Durable Objects between files). The server suites therefore all run in one runtime, imported from `test/all.test.ts`; four repeated runs in two copies of the project were identical (36 of 36, about a minute).
- **Not built in M4:** `POST /api/admin/analysis` (answers 501), the move-by-move replay screen, drag and drop, the bot registry upload tools, and any visual testing in a real browser.

## 7. Installation findings (22 December 2026, from the first real install)

- **Windows on ARM cannot run Cloudflare's tools.** Wrangler loads the `workerd` runtime when it starts, and that package has no Windows-on-ARM build, so `wrangler` (every command except `--version`), the local server and the server tests all fail there; the rest of the project (main tests, type checks, website build, simulator, administrator bootstrap and backup scripts) works without it, which was confirmed by installing without install scripts and removing the runtime. My first `setup.md` assumed a supported platform and did not say so; it now does (section 0.1) and gives three routes. Routes A (x64 Node under emulation) and B (WSL2) are standard but untested by me; route C deploys through GitHub and is also untested against real accounts.
- **Packaging slip.** The 1.1.0 zip contained `packages/worker/backups/` (backup-script output from a throwaway local database, no real data) and a test-cache directory, because the exclusion patterns matched only top-level folders. Fixed in 1.1.1.
- **Shell syntax.** The first guide gave environment-variable commands in bash and PowerShell forms only; the scripts now also take `--user`, `--key` and `--base` options.
- **Empty local database (23 December 2026).** Wrangler names the local database file after `database_id`, so editing that id in `wrangler.toml` (setup step 3.2) silently starts a fresh, empty local database; a skipped or failed migration gives the same symptom. Fixed in 1.1.2 as described in the changelog.

## 8. Open questions from version 1.2

| # | Question | What the build does meanwhile |
|---|----------|------------------------------|
| Q1 | May a ranked game have bot seats, or a player replaced by a bot? Play against bots would be hard to compare. | Both are allowed. Replacements are recorded in the header. |
| Q2 | How should a timed-out turn count when moves are compared with a bot's best move? | Recorded as a `timeout` entry; nothing is evaluated yet. |
| Q3 | Should ranked games also fix the scoring settings and the poll pause? | Yes: standard scoring and 30 seconds. |

Not checked: the new layout has not been reviewed by eye. It was driven through a full round in headless Chromium without script errors, but how it looks and fits on screen needs your judgement.

## 9. Audit before M8 (1 January 2027): please fill in the last column

| ID | Gap | Suggestion | Your decision |
|----|-----|------------|---------------|
| G1 | Loading a packaged bot has not been tried in a real browser or on the live site | Package heuristic 1.1 and play one game | Closed: heuristic 1.1 and Workshop work |
| G2 | Workshop does not check a weights header and records no arena results | Do with M8, when a weights format exists | With M9 (weights) |
| G3 | Bot files are not kept in the browser's cache storage (9.3); no evaluation or time budget | Defer to M8 | Cache storage done; time budget open |
| G4 | heuristic 1.0 has changed behaviour since release, against the immutability rule | Accept before M8, then release changes as new versions | Agreed: new behaviour is a new version from now |
| G5 | Bot strength is untested in heuristic-only games; consolidation showed no gain against greedy (2.4 against 2.8 seats, 15 games) | Run a longer arena | Open: use npm run arena |
| G6 | Judge is the heuristic itself, not an independent evaluator (10.2) | Treat as provisional until M8 | Done: admin chooses the analysis bot |
| G7 | New score has no calibration (V7); greedy scored about 0.83 | Calibrate on more games, including your own | No further work on heuristic judging |
| G8 | Approve P6 and P7 builder's choices | Approve provisionally | Approved (do with M8) |
| G9 | Per-decision regret is recorded but not shown | Finish before M8 | Done |
| G10 | Graphs show only your own scores; older metrics are not filtered out | Finish before M8 | Done |
| G11 | Analysis file not checked field by field against 10.5 (no engine version) | Finish before M8 | Judge and engine recorded; full field check open |
| G12 | Publishing trusts the administrator's browser; local analyses are not saved | Accept for a private game | Accepted |
| G13 | Browser analysis time on a low-end laptop (V6) not measured | Time one 10-round game: ______ | Closed: speed good (before search bot) |
| G14 | M5 checks V1, V3, V5, V10: no results recorded | Record them: ______ | Awaiting readings |
| G15 | Card swap and analysis screens not reviewed by eye | Try both | Closed: works |

Still open from earlier sections: O1 (second spreadsheet game), O4 (three fiscal scores), Q1 to Q3.

M7 is **not complete** while G7, G9, G10, G11 and G13 are open.

Owner, later: O1 and O4 ignored. Q1: ranked games are real players only. Q2: a timed-out turn counts as a bad move. Q3: yes.
Note: M8 in the specification is the search bot; the learned evaluator and weights are M9. M8 is not complete until search beats heuristic in a seeded arena.
Arena, 2 January 2027: search 2.02 against heuristic 1.99 seats over 40 games. A deeper setting (6 candidates, 10 rollouts) showed no clear gain in 11 games.
