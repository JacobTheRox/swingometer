# Swingometer: design specification

Version 0.2, revision 3 (draft), 19 December 2026. Supersedes version 0.1 (27 October 2026). Revision 3 records the owner's confirmation of every remaining default (login by account key, Durable Objects with WebSockets, static bot delivery packaged by the Workshop, bots in official games at admin discretion). Revision 2 incorporated the owner's answers on card 14, happy cards, the judging objective, hosting permission and live-game limits, deployment addresses, and device support and visual design.
Status: planning only; nothing has been built.

This document is intended to be sufficient to build the game: the rules, the data, the file and message formats, the server, the client, the bots, the analysis and rating system, the simulator, the tests and the order of work. Items still to be verified during the build are listed in section 16. Code is pseudocode (TypeScript- or Python-flavoured) and shows intent, not final syntax.

Conventions: "must" means required for correctness or security; "should" means strongly recommended; "may" means optional. Display tables use `·` for zero and `−` (a true minus sign) for negative numbers; all data files use plain ASCII integers.

## Change log: v0.1 to v0.2

- Architecture replaced: a static website plus a free-tier Cloudflare backend (Worker, one Durable Object per game, D1 database). No host-owned server and no downloadable host application during play.
- Engine and bots are written in TypeScript and run in browsers, in the Cloudflare Durable Object and under Node. Python is used only for training.
- Bots run in a player's browser (by default the game creator's), never on the free-tier server.
- The state-of-play (SoP) file and the turn submission are now fully specified; a game record is the verified chain of turns.
- Accounts are invite-only with one-time keys.
- Rules, data and spreadsheet questions from v0.1 section 17 are resolved (section 0).
- Full card, seat and happy-card data, a golden value table and worked scoring examples are included.

Revision 2 changes: card 14 renamed; both happy cards may be placed in one turn; the judging objective is expected seats won; one live game per account; admin-controlled hosting permission and an expanded admin area; deployment addresses fixed; desktop-only with a new modern visual design brief.

---

## 0. Decisions log

| # | Decision |
|---|----------|
| D1 | One rules engine, written in TypeScript, is the single source of rules for the website, the Durable Object, bots, the Node simulator and the admin tools. |
| D2 | The model is data-driven: any card set, seat set, party set and issue set can be loaded as a scenario pack. First-past-the-post per seat is a swappable rules module, not hard-coded. |
| D3 | Exactly five parties per game, one identity per party. Online, nobody holds more than one party; empty seats are filled by bots. |
| D4 | The number of rounds is chosen when the game is created and is fixed thereafter. No early ending (it would distort analysis and tactics). Typical games use 7 to 10 rounds. |
| D5 | Architecture: static website (GitHub Pages) plus Cloudflare Worker, one Durable Object per live game, and a D1 database. Nothing is installed or hosted by players. |
| D6 | An account with hosting permission (admins only for now, see D22) may create ("host") a game. The creator joins exactly like any other player. |
| D7 | Every submitted turn is validated by the game's Durable Object using the shared engine. Clients are never trusted for state. |
| D8 | Bots run in browsers. By default the creator's browser is the bot runner. The server validates bot moves like human ones. |
| D9 | Simulation runs locally under Node, calling the engine in-process (no server). Python trains networks from simulator datasets and exports weights. |
| D10 | Accounts are invite-only. An admin generates a one-time invite key; redeeming it creates exactly one account. Account creation, and therefore joining any game, is impossible without one. |
| D11 | A game record is the ordered chain of accepted turn submissions plus a header. Any SoP can be rebuilt by replay. A finished game is sealed and immutable. |
| D12 | Any account with hosting permission may host and store games, which are unofficial by default and subject to quotas. Official games (counted for rankings) are verified by replay and approved by an admin account. |
| D13 | Analysis (move judging) is a pure function of the game record, the bot version and the settings. It is stored beside the game, never inside it. Anyone with a bot may run it locally; only an admin account may publish official results. |
| D14 | Scores are decimals between 0 and 1, relative to a named bot version. Graphs use LOESS smoothing over the stored points, with the raw points shown. |
| D15 | Released bots are immutable and versioned. Code and weights are static files in the repository, packaged by the Workshop's package menu and committed to GitHub manually; the version is then registered in D1 by an admin call from the Workshop. A weights-only upload route is a possible later addition (section 9.10). |
| D16 | A local copy of the server environment is used for local play and end-to-end tests. |
| D17 | Rules (confirmed): a swap counts as the turn's one hand-to-board move; both copies' campaign votes survive if the card is kept; happy cards score from the round placed; third-party placements follow the same two-card cap; a seat tie is a coin flip; a tie on total seats is a shared first place; negative votes count and are floored at zero only when computing vote shares and majorities. |
| D18 | Data (confirmed): the spreadsheet and the tkinter app are correct for cards 4 and 14 (the PDF is wrong on both), and card 14 is now named "Scrap the third runway at Heathrow"; seats have numeric ids 0 to 9 in the order Hen, She, Bar, Bri, God, Sur, Her, Tor, Bat, Wav; the preferred name is "Herefordshire North". |
| D19 | Before manifestos exist, live scores count all campaign points (nothing is annulled) and the policy and fiscal terms are zero. |
| D20 | Judging objective (confirmed): the best move is the one that leads the player to do best, meaning to win the most seats, considering all factors. It is measured as the expected number of seats won by the player at the end of the game, with the probability of finishing first as the tiebreaker. |
| D21 | A party may place one or both of its happy cards in a single turn (in different seats, both within its target seats). |
| D22 | An account may be in only one live game at a time, as host or as a seated player. Hosting is controlled by an admin setting (`host_policy`), currently admins only. Pass-the-parcel (asynchronous, multi-day) games are a later feature. |
| D23 | Deployment addresses: website `https://jacobtherox.github.io/swingometer/`; Worker and API `https://swingometer-server.jacobtherox.workers.dev`. |
| D24 | Desktop browsers only for now (no phone layouts). The interface has a new modern, stylish look; the old grey-and-green tkinter look is not used. |
| D25 | Login credential (confirmed): a random account key generated in the browser, stored server-side only as a fast hash. Passwords are not planned. |
| D26 | Real-time transport (confirmed): one Durable Object per game with WebSockets; the server pushes each new SoP. |
| D27 | Bot delivery (confirmed): static files. The Workshop (the owner's local menu application) has a Package menu that builds the release folder and registry entry; the owner uploads it to GitHub manually. |
| D28 | Bots in official games (confirmed): allowed at the admin's discretion. Games are created as official candidates by default; in those the bot-runner role may be held only by admin accounts, the runner is recorded in the game record, and approval requires an admin runner throughout. |
| D29 | All other defaults in section 16 are confirmed: status label `TIE` when no party has positive votes, rounds 1 to 15, PDF card names authoritative apart from card 14, spectators with the game code, abandoned games not kept, expiry 24 hours in the lobby and 7 days in play, starting metric constants, wordmark-only branding, British English. |

---

## 1. Goals and non-goals

Goals:

1. A faithful digital version of the board game that replaces the spreadsheet and the tkinter scorekeeping app.
2. Online multiplayer for five parties (humans and bots), with no software for players to install and no machine of theirs acting as a server.
3. Bots that can play, and a judge that scores how good each human decision was.
4. Ratings and history per player, relative to a bot version.
5. A model general enough to carry other card sets now and other elections later.
6. A training pipeline that produces new bot versions from locally simulated games.

Non-goals for now: multi-seat online play, bot personalities and difficulty levels, other electoral systems, phone layouts and native mobile apps, matchmaking, party allocation rules (players claim seats first-come for now), turn timers, hosting by non-admin accounts (a setting allows it later), and pass-the-parcel (asynchronous, multi-day) games, which will need the one-live-game limit and the idle expiry revisited.

---

## 2. The game, precisely

This section is the rules as the engine implements them.

### 2.1 Identifiers and notation

| Thing | Identifier | Example |
|-------|-----------|---------|
| Party | Code, fixed order of play | `LAB`, `CON`, `LIB`, `REF`, `GRN` (turn order 1 to 5) |
| Seat (constituency) | Integer 0 to 9 (strings as JSON keys) | `0` = Hendon |
| Issue | Three-letter code | `ENV`, `ECO`, `LAI`, `HEA`, `WEL`, `IMM`, `CIV`, `CRI`, `DEF` |
| Policy card | Number 1 to 43 ("card") | `14` |
| Policy card copy | Card number plus `a` or `b` (copies are distinct objects) | `14a`, `14b` |
| Happy card | `<PARTY>-H1`, `<PARTY>-H2` | `LAB-H2` |
| Position | `[round, turn]`, round from 1, turn 1 to 5 | `[1,1]` is Labour's first move; `[10,5]` is Green's last move in a 10-round game |
| Game code | 6 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` | `K7Q2XM` |

Issues in canonical order: Environment (ENV), Economy (ECO), Laissez-faire (LAI), Healthcare (HEA), Welfare (WEL), Immigration (IMM), Civil liberties (CIV), Crime (CRI), Defence (DEF).

### 2.2 Entities and counts (UK 2024 pack)

- 5 parties; 10 seats; 9 issues.
- 43 policy cards with two copies each: 86 copies. A card has an integer money value (positive raises money, negative costs it) and one to three non-zero issue scores.
- 10 happy cards, two per party. Their names are cosmetic; they have no other attributes.
- Each seat has two main contenders (left and right party). Each party is a main contender in exactly four seats (its target seats).
- Each seat has a weight for each issue (two issues at 3, two at 2, two at 1, three at 0; total always 12) and a fiscal responsibility score (FRS) from 0 to 5.
- Any party may place cards in, and win, any seat. "Main contender" only decides which seats a party's happy cards may target (and the UI layout).

Value of a card in a seat (an integer; precomputed once per pack as the matrix `V[card][seat]`):

```
V[card][seat] = sum over issues i of  score[card][i] * weight[seat][i]
```

### 2.3 Setup

1. The creator chooses the pack, the number of rounds N (default 8) and the options (section 2.12), then shares the game code.
2. Five seats are filled: each by a human (who claims it) or a bot (chosen by the creator, run by the bot runner).
3. Initial state: all 86 copies are in the pile; every hand and board is empty; all ten happy cards are unplaced; position `[1,1]`; status `campaign`.

### 2.4 The turn

Parties move in the fixed order LAB, CON, LIB, REF, GRN; five turns make a round. On its turn a party submits **one declarative turn** that states:

- `pickup`: the copies it takes from the pile;
- `board`: its complete board after the turn (for each seat, the copies it wants there);
- `happy`: any happy cards it places this turn, with their seats.

The engine derives what moved from the difference between the current state and the submission, and checks the rules below. Order within a turn does not matter, and there are no partial turns.

**Legality rules** (every rule is enforced by the engine on the server; the client uses the same functions for hints):

| # | Rule |
|---|------|
| R1 | Only the party whose turn it is may submit, and the submission's position must equal the current position. Status must be `campaign`. |
| R2 | Pickups: exactly 1 copy per turn, except exactly 2 on a party's first turn (round 1), when the two must be of different card numbers (never both copies of one card). Every copy picked up must currently be in the pile. Picking up is compulsory. Picking up a card the party never intends to place or keep (to deny it to others) is legal. |
| R3 | After the turn, the party's board may contain only copies that are in its hand, among its pickups, or already on its board. No copy appears twice. |
| R4 | At most 2 copies per seat on a party's board, and the two must have different card numbers (never `14a` and `14b` in the same seat for the same party). |
| R5 | At most one copy may move from hand to board in a turn (copies that were not on the party's board before and are on it after). A swap of a hand copy for a board copy counts as that one move. Moving a copy between seats, or removing it from the board, does not count. |
| R6 | Copies that were on the party's board and are not in the new board return to its hand automatically. Hands are public and unlimited. |
| R7 | Happy cards: each placed card must be unplaced and belong to the party; its seat must be one of the party's four target seats; a party's two happy cards may not share a seat; a placement is permanent. Happy cards sit outside the two-card limit. A party may place one or both of its happy cards in the same turn (in different seats). |
| R8 | The submission may not change anything else: other parties' cards, the pile (apart from pickups), or earlier happy placements. |
| R9 | The submission must name the hash of the SoP it was based on (`base`); a mismatch is rejected as stale. A re-sent identical submission that was already accepted returns the earlier acceptance and changes nothing. |

Not placing a card is always allowed; a party may place nothing, move nothing and still pick up.

### 2.5 End of round

After the fifth turn of a round, the board is scored as a snapshot:

- every policy copy on a board adds `V[card][seat]` to its owner's campaign tally for that **card number** in that seat;
- every placed happy card adds `happy_value` (default 5) to its owner's happy tally in that seat, starting with the round in which it was placed.

A card left in place for n rounds therefore scores n times. If a party has both copies of a card on the board in different seats, each scores in its own seat. The snapshot is stored (section 6) so scoring can be recomputed. After round N the status becomes `manifesto`.

### 2.6 The debate (manifesto stage)

After the last round, every copy a party holds (hand and board) is available to it; copies in the pile are not. Each party submits a manifesto:

| # | Rule |
|---|------|
| M1 | A manifesto is a non-empty set of card numbers (not copies); each card number must have at least one copy in the party's hand or on its board. If the party holds both copies, the card counts once. |
| M2 | If the fiscal responsibility option is off, the sum of the money values of the manifesto cards must equal 0. |
| M3 | A manifesto is final once submitted. Manifestos are held back until all five parties have submitted, then revealed together. Bots submit through the bot runner. |

Budget = sum of the money values of the manifesto cards (positive is a surplus, negative a deficit).

### 2.7 Results

For party p and seat s, all integers:

```
campaign(p,s) = sum over card numbers c in manifesto(p) of tally[p][s][c]     # tallies of cards left out are annulled
              + happy_tally[p][s]                                               # happy cards cannot be discarded
policy(p,s)   = policy_mult * sum over c in manifesto(p) of V[c][s]
fiscal(p,s)   = budget(p) * FRS[s] * (frs_mult_surplus if budget >= 0 else frs_mult_deficit)    # 0 if the option is off
votes(p,s)    = campaign + policy + fiscal                                       # may be negative
```

- **Seat winner**: the party with the highest `votes(p,s)` (raw, so negative totals count; if every total is negative the least negative wins). A tie for first is settled by a coin flip among the tied parties (section 6.6), recorded in the game record.
- **Game result**: the party with most seats wins. If several parties tie on seats they share first place (they "draw for first").
- **Floored votes** `fv(p,s) = max(votes(p,s), 0)`; seat total `T(s) = sum over p of fv(p,s)`.
- **Vote share** `share(p,s) = fv(p,s) / T(s)`, or 0 if `T(s) = 0`.
- **Majority** `maj(s) = fv_top − fv_second` over the floored votes, or `fv_top` if only one is positive; **majority fraction** `maj(s) / T(s)`.
- **Seat status label**: `TIE` if the fraction is 0, else `TILT` below 5%, `LEAN` below 10%, `LIKELY` below 20%, `SAFE` otherwise, followed by the winner's code (for example `LEAN LAB`). To avoid floating point, compare with integers: below 5% means `20*maj < T`, below 10% means `10*maj < T`, below 20% means `5*maj < T`. When `T(s) = 0` the label is `TIE`, as in the spreadsheet.
- **National figures**: for each party, TPVC (total positive votes cast) is the sum of `fv(p,s)` over seats, and the national share is TPVC divided by the sum over parties. Seats won are counted per party, with a separate count of tied seats before flips if wanted.

All rule arithmetic is integer arithmetic. Fractions and shares are for display only.

### 2.8 Live (provisional) scores

During the campaign, and while manifestos are not yet submitted, the live score of party p in seat s is `tally` summed over every card (nothing annulled) plus `happy_tally`; the policy and fiscal terms are zero. This mirrors the spreadsheet's "manifesto revealed?" switch. While choosing a manifesto, the client shows the full formula for the selected set, with a running budget.

### 2.9 Parameters and defaults

| Parameter | Default | Notes |
|-----------|---------|-------|
| `rounds` | 8 | Integer 1 to 15 (the pile cannot run out: at most 5 × (15 + 1) = 80 pickups against 86 copies). UI offers 7 to 10 prominently. |
| `policy_mult` | 3 | |
| `happy_value` | 5 | Per round, from the round of placement. |
| `frs_enabled` | true | If false, manifesto budgets must be exactly 0. |
| `frs_mult_surplus` | 1 | Applies when budget is 0 or positive. |
| `frs_mult_deficit` | 3 | Applies when budget is negative. |

Parameters are fixed at game creation and recorded in the game header.

### 2.10 Worked examples (golden tests)

Scenario G1: N = 8, one party (LAB). Card copy `5a` is on LAB's board in seat 0 (Hendon) at the end of rounds 1 to 8 (8 snapshots); `1a` is there at the end of rounds 3 to 8 (6 snapshots); `14a` is held in hand and never placed. `LAB-H1` is placed in seat 0 in round 2 (scores rounds 2 to 8, so 7 times). Values: `V[1][0] = 4`, `V[5][0] = 10`, `V[14][0] = −2`; money: card 1 is −4, card 5 is −2, card 14 is +1; FRS of seat 0 is 5. Tallies: card 5 gives 80, card 1 gives 24, card 14 gives 0; happy tally 35.

| Manifesto | Budget | Campaign | Policy | Fiscal | Votes in seat 0 |
|-----------|-------:|---------:|-------:|-------:|----------------:|
| {1, 5, 14} | −5 | 104 + 35 = 139 | 3 × (4 + 10 − 2) = 36 | −5 × 5 × 3 = −75 | 100 |
| {5} | −2 | 80 + 35 = 115 (card 1's 24 annulled) | 3 × 10 = 30 | −2 × 5 × 3 = −30 | 115 |
| {14} | +1 | 0 + 35 = 35 | 3 × (−2) = −6 | 1 × 5 × 1 = +5 | 34 |

Scenario G2 (status labels): floored votes in a seat `LAB 100, CON 96, others 0` give `T = 196`, `maj = 4`, `20 × 4 = 80 < 196`, so the label is `TILT LAB`. Votes `LAB 100, CON 60` give `T = 160`, `maj = 40`, `5 × 40 = 200 ≥ 160`, so `SAFE LAB`.

Scenario G3 (negative votes): raw votes `LAB −10, CON −30, others −50` give the seat to LAB (least negative); floored values are all 0, so `T = 0`, and the label is `TIE`.

The full card-by-seat table `V` is in appendix A and must be reproduced exactly by the engine.

### 2.11 Edge cases the engine must handle

- A seat where nobody placed a card is decided by manifesto fit alone (policy and fiscal terms), so manifesto choices matter there.
- A party may hold, but never place or keep, cards (denial). Holding both copies is legal after the first turn.
- A party holding both copies may place them in different seats (not the same seat); each scores in its own seat; in the manifesto they count once.
- Votes and budgets may be negative; budgets are integers.
- The status after the last manifesto is submitted is `finished`; no further actions are accepted.
- Ties on seat winners use the coin flip described in section 6.6; ties on total seats are shared first place, and ratings treat them as a shared rank.

---

## 3. Architecture

### 3.1 Overview

```
 GitHub Pages (static files)                 Cloudflare (free tier to start)
+-----------------------------+   HTTPS    +----------------------------------------+
| Website (TypeScript)        | ---------> | Worker: API, auth, routing, admin      |
|  - UI                       |            |    |                                   |
|  - shared engine            | <== WSS ==>|    +--> Durable Object, one per game:  |
|  - bot runner (Web Worker)  |            |    |      live SoP, validation, push    |
+-----------------------------+            |    +--> D1: accounts, games,            |
        ^                                  |           participation, analysis, bots |
        | same engine package              +----------------------------------------+
+-------+---------------+                               ^
| Node simulator        |                               | admin API (role checked)
| local, no server      |                       +-------+----------------+
+-----------------------+                       | Workshop (Node menus)  |
        |  datasets                             | import, verify, analyse|
        v                                       | upload bots, invites   |
+-----------------------+                       +------------------------+
| Python trainer (local)|  exports weights --> static files / upload route
+-----------------------+
```

### 3.2 Responsibilities

| Part | Does | Never does |
|------|------|-----------|
| Website (browser) | Draws the SoP; calculates scores for display and what-if; builds and submits one turn at a time; runs bots when it is the bot runner; runs local analysis; local single-player games | Hold authority over state; trust its own state over the server's |
| Worker | Issues codes; authenticates; checks quotas and roles; routes WebSockets to the right Durable Object; serves read-only profile and game data; admin routes | Run bots or analysis; hold game state |
| Durable Object (per game) | Owns the live SoP durably; validates every turn and manifesto with the engine; pushes updates; collects manifestos and reveals them together; seals the game | Run bots; trust client-supplied state |
| D1 | Accounts, invites, games index and sealed records, participation, analysis, scores, bot registry | Hold live game state |
| Workshop (Node menu application on the owner's machine; contains the admin tools) | Menu-driven: generate invite keys; import games; verify by replay; run official analysis; package and register bots; approve official games; run the simulator, arena and trainer | |
| Simulator (Node, local) | Plays many bot games calling the engine directly; writes game records and datasets | Use any server |
| Trainer (Python, local) | Trains evaluators from datasets; exports weight files; launched from the Workshop | Recompute features (features are computed once, in TypeScript) |

In this document "admin tools" means the admin menus of the Workshop.

### 3.3 Trust model

- The Durable Object is the authority for live games. A submitted turn changes state only if the engine accepts it against the server's own state. The `base` hash prevents stale or duplicated submissions.
- Bot moves are proposals from a client (the bot runner). The server checks legality, not who or what chose the move.
- The site's code, bot code, weights and card data are public. Nothing secret lives on the static site.
- Official status is a separate, admin-granted property, never implied by a game being stored.

### 3.4 Technology

| Area | Choice |
|------|--------|
| Language | TypeScript (strict mode) for engine, bots, worker, website, simulator and admin tools |
| Training | Python (NumPy, plus a deep learning library if and when needed) |
| Website | Static HTML/CSS/TypeScript, built with a bundler (Vite or esbuild); no server-side rendering; hosted on GitHub Pages at `https://jacobtherox.github.io/swingometer/` (the site lives under the path `/swingometer/`, so the build sets that base path and all asset URLs respect it) |
| Backend | Cloudflare Workers, Durable Objects (SQLite-backed storage) and D1, deployed with Cloudflare's Wrangler tool |
| Tests | A TypeScript unit-test runner (Vitest or similar), plus property-based tests; Python tests only for the trainer |
| Hashing and randomness | Web Crypto (SHA-256, random bytes), available in browsers, Workers and Node |

### 3.5 Free-tier limits relied on (read from Cloudflare's documentation on 18 December 2026; terms can change, so re-check before relying)

| Resource | Free plan | Paid (Workers Paid) |
|----------|-----------|---------------------|
| Worker requests | 100,000 per day | 10 million per month included, then per-million pricing |
| CPU per invocation | 10 ms | 30 s default, configurable up to 5 minutes |
| Memory per isolate | 128 MB | 128 MB |
| Bundle size (compressed) | 3 MB | 10 MB |
| D1 rows read | 5 million per day | usage based |
| D1 rows written | 100,000 per day; each indexed column written adds a further row written | usage based |
| When a D1 limit is hit | Queries fail until 00:00 UTC | |
| Durable Objects | SQLite-backed only on free; 100,000 requests per day; incoming WebSocket messages count 20 to 1; outgoing messages free | usage based |
| Minimum paid charge | n/a | $5 per month; 30 million CPU milliseconds included, then $0.02 per extra million |

### 3.6 Capacity arithmetic (estimates; measure in milestone M4)

- With WebSockets, a game costs about 10 billable Durable Object requests (five connections plus roughly 70 incoming messages at 20 to 1). Outgoing pushes are free.
- If polling were used instead (5 clients, one request every 3 seconds, a 2-hour game), a game would cost about 12,000 requests, about eight games a day against 100,000. Polling is therefore a fallback only.
- D1 writes per finished game are about 25 to 35 rows including index entries (games row created, updated at start and at seal; five participation rows; five player-stat updates), so well over 3,000 games a day would fit. Rows read are dominated by single-row primary-key lookups.
- The scarce resource is Worker and Durable Object requests, which a stranger could burn: see section 12.

### 3.7 Portability

Storage access is wrapped in a thin module so the backend can be moved (to a paid plan, another host or local SQLite) without touching rules or UI. Regular exports of all D1 tables are part of operations (section 13).

---

## 4. Scenario pack

A pack is a folder of plain files that compile to one validated JSON bundle with a content hash. Everything that affects scoring lives in the pack, so any game can be replayed years later. The engine never contains card, seat, party or issue data.

### 4.1 Source files (authoring format: CSV)

```
packs/uk2024/
  pack.json          id, name, version, locale, rules module id, default parameters
  issues.csv         code,name
  parties.csv        code,name,turn_order,colour
  seats.csv          id,code,name,left_party,right_party,frs
  seat_weights.csv   seat,issue,weight                (omitted rows are weight 0)
  cards.csv          id,name,money,copies
  card_scores.csv    card,issue,score                  (omitted rows are score 0)
  happy_cards.csv    id,party,name
```

`pack.json` for this pack:

```json
{"id":"uk2024","name":"UK general election 2024","version":1,"locale":"en-GB","rules":"fptp-seats-1",
 "defaults":{"rounds":8,"policy_mult":3,"happy_value":5,"frs_enabled":true,"frs_mult_surplus":1,"frs_mult_deficit":3}}
```

### 4.2 Compiled bundle and hash

`tools/pack-compile` validates the CSVs and writes `pack.bundle.json`:

```
{ "id","name","version","locale","rules","defaults",
  "issues":[{code,name}], "parties":[{code,name,turn_order,colour}],
  "seats":[{id,code,name,left,right,frs,weights:{ISSUE:int}}],
  "cards":[{id,name,money,copies,scores:{ISSUE:int}}],
  "happy":[{id,party,name}],
  "V":[[int]]   // V[card index][seat index], derived, for checking
  "hash":"sha256:..." }
```

The hash is SHA-256 of the canonical JSON (section 6.1) of the bundle without its `hash` field. A game header records the pack id and hash; any change to a pack makes a new hash, and old games remain valid against the old bundle (bundles are kept as static files named by hash).

### 4.3 Validation (run at compile time and at load time)

- Identifiers unique and file-safe; all references (parties, issues, seats, cards) resolve.
- Exactly five parties with distinct turn orders 1 to 5 in this pack (the engine reads the count from the pack; the rules module declares which counts it supports).
- Every seat has two distinct main contenders; each party is a main contender in the same number of seats (4 here), which defines its target seats.
- Every seat's weights sum to the pack's declared total (12 here) and use only known issues.
- Every card has `copies >= 1` and integer scores and money; at least one non-zero score.
- Happy cards: two per party in this pack.
- `V` recomputed from scores and weights and compared with any stored matrix.

### 4.4 Parties

| Code | Name | Turn order | Colour (cosmetic, approximate) |
|------|------|-----------:|--------------------------------|
| LAB | Labour | 1 | `#ff3131` |
| CON | Conservative | 2 | `#0047ab` |
| LIB | Liberal Democrat | 3 | `#ff751f` |
| REF | Reform UK | 4 | `#5ce1e6` |
| GRN | Green | 5 | `#00bf63` |

### 4.5 Seats

`left` is the party whose cards are drawn above the seat in the layout; `right` below. Weights are `0` where shown as `·`.

| Seat | Code | Name | Left | Right | FRS | ENV | ECO | LAI | HEA | WEL | IMM | CIV | CRI | DEF |
|-----:|------|------|------|-------|----:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | Hen | Hendon | LAB | CON | 5 | · | 2 | 3 | 1 | · | 2 | · | 3 | 1 |
| 1 | She | Sheffield Hallam | LAB | LIB | 3 | 2 | 3 | 2 | 3 | 1 | · | 1 | · | · |
| 2 | Bar | Barnsley South | LAB | REF | 2 | · | 1 | 1 | 2 | 3 | 3 | · | 2 | · |
| 3 | Bri | Bristol Central | LAB | GRN | 2 | 3 | 1 | · | 2 | 2 | · | 3 | 1 | · |
| 4 | God | Godalming and Ash | CON | LIB | 4 | 3 | 3 | · | 2 | · | 1 | · | 2 | 1 |
| 5 | Sur | East Surrey | CON | REF | 3 | · | 2 | 2 | 1 | · | 3 | · | 1 | 3 |
| 6 | Her | Herefordshire North | CON | GRN | 3 | 3 | 2 | 1 | · | · | 3 | 1 | · | 2 |
| 7 | Tor | Torbay | LIB | REF | 1 | 1 | · | · | 2 | 3 | 3 | · | 1 | 2 |
| 8 | Bat | Bath | LIB | GRN | 1 | 3 | 2 | 1 | 3 | 1 | · | 2 | · | · |
| 9 | Wav | Waveney Valley | REF | GRN | 0 | 2 | · | · | 2 | 3 | 3 | 1 | 1 | · |

Target seats per party (derived): LAB 0, 1, 2, 3; CON 0, 4, 5, 6; LIB 1, 4, 7, 8; REF 2, 5, 7, 9; GRN 3, 6, 8, 9.

### 4.6 Policy cards

Money: positive raises money. Card 18 (the euro sign on the physical card) is a joke and scores like pounds; card 22 shows "=" and is 0. Values for cards 4 and 14 follow the spreadsheet and the tkinter app, which the owner has confirmed are correct (the PDF is wrong on both). Every card has two copies, `<n>a` and `<n>b`.

Card 14 is named "Scrap the third runway at Heathrow" (the PDF still says "Permit…" and is wrong on both the name and the values).

| Card | Name | Money | ENV | ECO | LAI | HEA | WEL | IMM | CIV | CRI | DEF |
|-----:|------|------:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | Nationalise water companies | −4 | +4 | +2 | · | · | · | · | · | · | · |
| 2 | Tax the banks | +2 | · | −1 | −1 | · | · | · | · | · | · |
| 3 | Ban doctors from striking | +2 | · | +1 | · | −2 | · | · | · | · | · |
| 4 | Raise the minimum wage | +1 | · | −1 | · | · | +2 | · | · | · | · |
| 5 | Increase the personal allowance | −2 | · | +2 | +2 | · | · | · | · | · | · |
| 6 | Issue fines for missed GP appointments | +2 | · | · | · | −1 | −2 | · | · | · | · |
| 7 | Rejoin the EU | −1 | · | +5 | · | · | · | −4 | · | · | · |
| 8 | Increase income tax by one penny | +3 | · | −2 | −1 | · | · | · | · | · | · |
| 9 | Decriminalise drugs | +2 | · | · | · | −2 | · | · | +4 | · | · |
| 10 | Homes under the hammer | −2 | −1 | +2 | · | · | +3 | · | · | · | · |
| 11 | Scrap the two-child benefit cap | −3 | · | · | · | +1 | +3 | · | · | · | · |
| 12 | Cut universal credit | +3 | · | · | · | · | · | · | −2 | +3 | · |
| 13 | Allow asylum seekers to work | +2 | · | +1 | · | · | · | −3 | · | · | · |
| 14 | Scrap the third runway at Heathrow | +1 | +3 | −1 | · | · | · | · | · | · | · |
| 15 | Reinstate British shipbuilding | −3 | · | +2 | · | · | · | · | · | · | +3 |
| 16 | Smash the gangs | −3 | · | · | · | · | · | +4 | · | +2 | · |
| 17 | Bobbies on the beat | −2 | · | · | · | · | · | · | −1 | +3 | · |
| 18 | Join the Eurozone | −2 | · | +4 | · | · | · | −2 | · | · | · |
| 19 | Issue fewer prison sentences | +2 | · | · | · | · | · | · | · | −2 | · |
| 20 | Add a 60p rate of income tax | +4 | · | −3 | −2 | · | · | · | · | · | · |
| 21 | Scrap the 45p rate of income tax | −3 | · | +2 | +3 | · | · | · | · | · | · |
| 22 | Ban Channel 4 | 0 | · | · | · | · | · | · | −1 | +1 | · |
| 23 | Make the unemployed work in the military | +2 | · | · | · | · | +2 | · | −3 | · | +2 |
| 24 | Raise defence spending to 5% of GDP | −4 | · | +3 | · | · | · | · | · | · | +4 |
| 25 | Scrap the Trident program | +3 | · | · | · | · | · | · | · | · | −4 |
| 26 | Renew the Trident program | −3 | · | · | · | · | · | · | · | · | +4 |
| 27 | Build new regional hospitals | −3 | · | +2 | · | +4 | · | · | · | · | · |
| 28 | Award pay restoration to resident doctors | −2 | · | · | · | +2 | · | · | · | · | · |
| 29 | Privatise the NHS | +5 | · | · | · | −3 | −5 | · | · | · | · |
| 30 | Allow the police to use live facial recognition | −1 | · | · | · | · | · | · | −2 | +2 | · |
| 31 | Abolish LTNs and 20mph speed limits | +1 | −2 | · | +4 | −1 | · | · | · | · | · |
| 32 | Introduce universal basic income | −5 | · | +4 | · | · | +5 | · | · | · | · |
| 33 | End green subsidies | +2 | −2 | · | +1 | · | · | · | · | · | · |
| 34 | Just tax the rich already | +3 | · | · | −3 | · | · | · | · | · | · |
| 35 | Increase the Job Seekers' Allowance | −2 | · | · | · | · | +2 | · | · | · | · |
| 36 | Introduce national congestion charges | +3 | +3 | · | −3 | +2 | · | · | · | · | · |
| 37 | Crack down on illegal working | −2 | · | · | · | · | · | +1 | · | +2 | · |
| 38 | Set a hard cap on annual migration | −1 | · | −1 | · | · | · | +4 | · | · | · |
| 39 | Raise inheritance tax by 10% | +2 | · | +1 | −3 | · | · | · | · | · | · |
| 40 | Scrap inheritance tax | −2 | · | −1 | +3 | · | · | · | · | · | · |
| 41 | Enhance nuclear energy | −2 | +3 | +1 | · | · | · | · | · | · | · |
| 42 | Drill, baby, drill! | +3 | −5 | +3 | · | · | · | · | · | · | · |
| 43 | Reduce stamp duty by 1% | −1 | · | −1 | +1 | · | · | · | · | · | · |

### 4.7 Happy cards

Names are cosmetic. A party's two happy cards are `<PARTY>-H1` and `<PARTY>-H2`.

| Id | Party | Name |
|----|-------|------|
| LAB-H1 | LAB | Abolish hereditary peers in the House of Lords |
| LAB-H2 | LAB | Nationalise the railway system |
| CON-H1 | CON | Reintroduce national service for young adults |
| CON-H2 | CON | Crack down on anti-social behaviour |
| LIB-H1 | LIB | Negotiate a youth mobility scheme with the EU |
| LIB-H2 | LIB | Force water companies to stop polluting rivers |
| REF-H1 | REF | Ban LGBTQ-related education in schools |
| REF-H2 | REF | Introduce a nationalist flag policy for public buildings |
| GRN-H1 | GRN | Impose a rent cap for private leaseholders |
| GRN-H2 | GRN | Stop arms companies from selling to Israel |

---

## 5. Engine

The engine is one TypeScript package (`engine`) with no I/O, no network, no clock and no global state. It is imported by the website, the Durable Object, the bots, the simulator and the admin tools. Given the same pack, SoP and submission it always returns the same result.

### 5.1 Types

```ts
type Party   = string;               // "LAB" ... from the pack
type SeatId  = number;               // 0..9
type CardNo  = number;               // 1..43
type CopyId  = string;               // "14a" | "14b"
type HappyId = string;               // "LAB-H1"

// Locations are encoded as compact strings inside the SoP (section 6.2)
//   "P"            in the pile
//   "H:LAB"        in LAB's hand
//   "B:LAB:3"      on LAB's board in seat 3

interface Sop { /* section 6.2 */ }

interface TurnSubmission {            // section 6.3
  game: string; base: string; pos: [number, number]; party: Party;
  pickup: CopyId[];
  board: { [seat: string]: CopyId[] };       // the party's complete board after the turn (seats with no cards may be omitted)
  happy: { [happyId: string]: SeatId };      // happy cards placed this turn (empty object if none)
}

interface ManifestoSubmission { game: string; base: string; party: Party; cards: CardNo[] }

type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; message: string };
```

### 5.2 Public API

```ts
newGame(pack, params, seats, rngSeed, gameCode): Sop             // the initial campaign SoP: everything in the pile, position [1,1]
applyTurn(pack, sop, sub): Result<Sop>                            // validates and applies one turn
applyManifesto(pack, sop, sub): Result<Sop>                       // records a submission; reveals and finishes when all five are in
results(pack, sop): Results                                       // only when status is "finished"
liveScores(pack, sop, hypothetical?): LiveScores                  // section 2.8; optional what-if manifestos
legalPickups(pack, sop, party): CopyId[]                          // helper for UI and bots
boardCapacity(pack, sop, party): ...                              // helper: what the party may still do this turn
verifyRecord(pack, record): Result<{ finalSop: Sop }>             // replays a game record and checks every hash
hashSop(sop): string                                              // canonical JSON + SHA-256 (async in browsers)
canonicalJson(value): string
```

The status `lobby` exists only in the Durable Object and the Worker (the engine's `newGame` is called when the game starts); a SoP in the lobby stage carries seats and parameters but no card positions.

### 5.3 applyTurn

```ts
function applyTurn(pack, sop, sub): Result<Sop> {
  if (sop.status !== "campaign")                           return err("E_STATUS");
  const [r, t] = sop.next;
  const party  = pack.partyAtTurn(t);                      // 1..5 -> code
  if (sub.party !== party || !eqPos(sub.pos, sop.next))    return err("E_NOT_YOUR_TURN");
  if (sub.base !== sop.hash)                               return err("E_STALE");

  const loc = decodeCards(sop.cards);                      // Map<CopyId, Loc>
  const hand = copiesWhere(loc, c => c.k === "H" && c.p === party);
  const oldBoard = copiesWhere(loc, c => c.k === "B" && c.p === party);

  // R2 pickups
  const need = (r === 1) ? 2 : 1;
  if (sub.pickup.length !== need || hasDuplicates(sub.pickup))      return err("E_PICKUP_COUNT");
  for (const c of sub.pickup) if (!isKnownCopy(pack, c) || loc.get(c).k !== "P") return err("E_PICKUP_NOT_IN_PILE");
  if (r === 1 && cardNo(sub.pickup[0]) === cardNo(sub.pickup[1]))   return err("E_FIRST_TURN_PAIR");

  // R3, R4 board
  const available = new Set([...hand, ...sub.pickup, ...oldBoard]);
  const newBoard = new Map<CopyId, SeatId>();
  const perSeat  = new Map<SeatId, CopyId[]>();
  for (const [seatKey, copies] of Object.entries(sub.board)) {
    const s = Number(seatKey);
    if (!pack.hasSeat(s))                                   return err("E_SEAT_UNKNOWN");
    if (copies.length > 2)                                  return err("E_SEAT_CAP");
    if (hasDuplicateCardNos(copies))                        return err("E_SAME_CARD_IN_SEAT");
    for (const c of copies) {
      if (!available.has(c))                                return err("E_BOARD_UNKNOWN_COPY");
      if (newBoard.has(c))                                  return err("E_BOARD_DUPLICATE");
      newBoard.set(c, s);
    }
  }
  // R5 at most one copy from hand to board
  const entering = [...newBoard.keys()].filter(c => !oldBoard.has(c));
  if (entering.length > 1)                                  return err("E_TOO_MANY_HAND_TO_BOARD");

  // R7 happy cards
  const targets = pack.targetSeats(party);
  const placedNow = Object.entries(sub.happy);
  for (const [h, seat] of placedNow) {
    if (!pack.isHappyOf(h, party) || sop.happy[h] !== null) return err("E_HAPPY_NOT_AVAILABLE");
    if (!targets.has(seat))                                 return err("E_HAPPY_SEAT_NOT_TARGET");
  }
  const seatsUsed = [...ownHappySeats(sop, party), ...placedNow.map(([, s]) => s)];
  if (hasDuplicates(seatsUsed))                             return err("E_HAPPY_SAME_SEAT");

  // build the new SoP
  const next = clone(sop);
  for (const c of sub.pickup) set(next.cards, c, `H:${party}`);
  for (const c of available)   set(next.cards, c, `H:${party}`);                 // everything available goes to hand first
  for (const [c, s] of newBoard) set(next.cards, c, `B:${party}:${s}`);           // then the new board is applied
  for (const [h, seat] of placedNow) next.happy[h] = [seat, r];

  advance(next, pack);        // below
  return ok(finalise(next, sop));   // sets version+1, prev = sop.hash, hash
}

function advance(next, pack) {
  const [r, t] = next.next;
  if (t < 5) { next.next = [r, t + 1]; return; }
  next.rounds_done.push(snapshotBoards(next));            // end-of-round snapshot, section 2.5
  if (r === next.params.rounds) { next.status = "manifesto"; next.next = null; next.manifesto_submitted = []; }
  else next.next = [r + 1, 1];
}
```

Error codes: `E_STATUS`, `E_NOT_YOUR_TURN`, `E_STALE`, `E_PICKUP_COUNT`, `E_PICKUP_NOT_IN_PILE`, `E_FIRST_TURN_PAIR`, `E_SEAT_UNKNOWN`, `E_SEAT_CAP`, `E_SAME_CARD_IN_SEAT`, `E_BOARD_UNKNOWN_COPY`, `E_BOARD_DUPLICATE`, `E_TOO_MANY_HAND_TO_BOARD`, `E_HAPPY_NOT_AVAILABLE`, `E_HAPPY_SEAT_NOT_TARGET`, `E_HAPPY_SAME_SEAT`, `E_MANIFESTO_EMPTY`, `E_MANIFESTO_UNHELD`, `E_MANIFESTO_BUDGET`, `E_ALREADY_SUBMITTED`, `E_UNKNOWN_FORMAT`.

Idempotence (R9) is handled by the caller (the Durable Object): it keeps the last accepted submission hash per party and returns the earlier acceptance when an identical submission arrives again.

### 5.4 applyManifesto

```ts
function applyManifesto(pack, sop, sub): Result<Sop> {
  if (sop.status !== "manifesto")                         return err("E_STATUS");
  if (sub.base !== sop.hash)                              return err("E_STALE");
  if (sop.manifesto_submitted.includes(sub.party))        return err("E_ALREADY_SUBMITTED");
  const set = new Set(sub.cards);
  if (set.size === 0)                                     return err("E_MANIFESTO_EMPTY");
  if (![...set].every(c => holds(sop, sub.party, c)))     return err("E_MANIFESTO_UNHELD");     // a copy in hand or on board
  if (!sop.params.frs_enabled && budget(pack, set) !== 0) return err("E_MANIFESTO_BUDGET");
  // the secret manifestos are kept outside the SoP by the Durable Object until all five are in
  next.manifesto_submitted.push(sub.party);  (version+1; prev; hash)
  // when the fifth arrives the caller reveals: sop.manifestos = {...}; sop.status = "finished"; sop.results = results(...)
}
```

Because manifestos are secret until the reveal, the SoP hash during the manifesto stage covers only who has submitted. The Durable Object stores the submissions privately and passes all five to `revealAndFinish(pack, sop, manifestos)`, which sets `manifestos`, `status = "finished"`, `results`, increments the version and hashes.

### 5.5 Scoring functions

```ts
function tallies(pack, sop): Map<key(p,s,c), int> {
  for (const snap of sop.rounds_done)
    for (const [p, seats] of Object.entries(snap))
      for (const [s, copies] of Object.entries(seats))
        for (const copy of copies) tally[p,s,cardNo(copy)] += pack.V[cardNo(copy)][s];
}
function happyTally(pack, sop): Map<key(p,s), int> {
  const done = sop.rounds_done.length;
  for (const [h, placed] of Object.entries(sop.happy)) if (placed) {
    const [seat, round] = placed;
    const rounds = Math.max(0, done - round + 1);            // placed in round `round`: scores from that round's snapshot
    happy[party(h), seat] += pack.params.happy_value * rounds;
  }
}
function results(pack, sop): Results {
  for (s of seats) for (p of parties) {
    const m = sop.manifestos[p];                              // array of card numbers
    const budget = sum(m.map(c => pack.cards[c].money));
    campaign = sum(m.map(c => tally[p,s,c])) + happy[p,s];
    policy   = pack.params.policy_mult * sum(m.map(c => pack.V[c][s]));
    fiscal   = pack.params.frs_enabled
                 ? budget * pack.seats[s].frs * (budget >= 0 ? pack.params.frs_mult_surplus : pack.params.frs_mult_deficit) : 0;
    votes[p][s] = campaign + policy + fiscal;
  }
  winner[s] = topWithCoinFlip(votes[.][s], seed, s);            // section 6.6
  ... floored values, totals, labels, TPVC, seats won, game winners (section 2.7)
}
function liveScores(pack, sop, hypothetical?): per party and seat {
  campaignAllCards[p][s] = sum over c of tally[p,s,c] + happy[p,s];
  if (hypothetical?.[p]) add policy and fiscal for that card set (same formulas as results);
}
```

### 5.6 Rules module (swappable)

```ts
interface RulesModule {
  id: string;                                                       // "fptp-seats-1"
  seatWinner(votes: Record<Party, int>, flip: (tied: Party[]) => Party): Party;
  gameResult(seatsWon: Record<Party, int>): { winners: Party[]; ranks: Record<Party, int> };
  seatLabel(votes: Record<Party, int>): string;                     // "LEAN LAB"
}
```

Everything outside this interface (turns, cards, tallies, manifestos) is shared by any module. Other electoral systems are future work.

### 5.7 Determinism and performance

- All rule values are integers (safe in JavaScript numbers); no floating point in anything hashed or compared for correctness.
- No dependence on object key order: canonical JSON is used wherever a hash is taken.
- Hashing uses Web Crypto and is asynchronous; engine functions that hash are `async`.
- The engine must run one `applyTurn` comfortably inside the free-tier CPU limit (10 ms per invocation); this is measured in milestone M4. If it does not fit, move the game to a paid plan or reduce work per turn (cache decoded state).
- Pure functions on plain data allow cheap copying for bot search.

---

## 6. State-of-play, submissions and game records

### 6.1 Canonical JSON and hashing

All hashes are `sha256:` followed by 64 lower-case hex digits over the UTF-8 bytes of canonical JSON:

- object keys sorted by UTF-16 code unit order; no insignificant whitespace;
- integers only (no floats, no exponents, no `-0`); strings escaped minimally (`"`, `\`, and control characters as `\u00xx` lower-case);
- arrays keep their order, and the engine puts every set-like array in a defined order: copies in a seat sorted by card number then letter; card numbers in manifestos ascending; party lists in turn order.

### 6.2 The SoP

One JSON document describes everything needed to continue, score and verify the game from that point.

| Field | Type | Meaning |
|-------|------|---------|
| `sop` | int | Format version, currently 1 |
| `game` | string | Game code |
| `pack` | `{id, hash}` | The scenario pack bundle |
| `rules` | string | Rules module id |
| `params` | object | `rounds, policy_mult, happy_value, frs_enabled, frs_mult_surplus, frs_mult_deficit` |
| `rng_seed` | int | Seeds coin flips (set at game start) |
| `status` | string | `lobby`, `campaign`, `manifesto`, `finished` (or `abandoned` in the Durable Object only) |
| `next` | `[round, turn]` or null | The move about to be made; null outside the campaign |
| `seats` | object | Party to `{"kind":"human","id":"p_…"}` or `{"kind":"bot","bot":"heuristic","version":"1.0"}` |
| `cards` | object | All 86 copies: `"1a":"H:LAB"`, `"1b":"P"`, `"2a":"B:CON:3"` |
| `happy` | object | Each of the 10 happy cards: `null` or `[seat, round placed]` |
| `rounds_done` | array | One entry per completed round: party to seat to sorted copies on the board at the end of that round |
| `manifesto_submitted` | array | Parties that have submitted (manifesto stage) |
| `manifestos` | object or null | Card numbers per party; present only from the reveal |
| `results` | object or null | Present only when finished (derived; included so any edit is detected) |
| `version` | int | Number of accepted submissions so far |
| `prev` | string or null | Hash of the previous SoP |
| `hash` | string | Hash of this SoP without the `hash` field |

Example (abbreviated; the real `cards` object lists all 86 copies):

```json
{"sop":1,"game":"K7Q2XM","pack":{"id":"uk2024","hash":"sha256:…"},"rules":"fptp-seats-1",
 "params":{"rounds":8,"policy_mult":3,"happy_value":5,"frs_enabled":true,"frs_mult_surplus":1,"frs_mult_deficit":3},
 "rng_seed":482113,"status":"campaign","next":[3,2],
 "seats":{"LAB":{"kind":"human","id":"p_21c4"},"CON":{"kind":"human","id":"p_77d0"},"LIB":{"kind":"bot","bot":"heuristic","version":"1.0"},
          "REF":{"kind":"human","id":"p_0be9"},"GRN":{"kind":"bot","bot":"heuristic","version":"1.0"}},
 "cards":{"1a":"B:LAB:0","1b":"P","2a":"B:CON:3","2b":"H:LIB","…":"…"},
 "happy":{"LAB-H1":[0,2],"LAB-H2":null,"CON-H1":null,"…":null},
 "rounds_done":[{"LAB":{"0":["5a"]},"CON":{"3":["2a"]}},{"LAB":{"0":["5a"]},"CON":{"3":["2a"]}}],
 "manifesto_submitted":[],"manifestos":null,"results":null,"version":11,"prev":"sha256:…","hash":"sha256:…"}
```

### 6.3 Submissions and responses

Turn submission (sent over the WebSocket; the player is identified by the connection, never by the body):

```json
{"t":"submit_turn","game":"K7Q2XM","base":"sha256:…","pos":[3,2],"party":"CON",
 "pickup":["9a"],"board":{"3":["2a","9a"],"5":["14b"]},"happy":{"CON-H1":0}}
```

Manifesto submission:

```json
{"t":"submit_manifesto","game":"K7Q2XM","base":"sha256:…","party":"LAB","cards":[1,5,14]}
```

Responses: `{"t":"accepted","version":12,"hash":"sha256:…"}` to the sender, and the new SoP pushed to everyone; or `{"t":"rejected","code":"E_SEAT_CAP","message":"…"}` to the sender only. A bot move uses the same message with an extra field `"as":"LIB"` and is accepted only from the current bot runner for that seat.

### 6.4 Game record

A finished game is stored as one record: a header and the ordered accepted submissions. The SoP at any point is rebuilt by replay.

```
header:  { "format":1, "game":"K7Q2XM", "pack":{id,hash}, "rules":"fptp-seats-1", "engine":"0.1.0",
           "params":{…}, "rng_seed":482113, "seats":{…}, "source":"live|sim|imported",
           "official":false, "official_candidate":true, "complete":true, "created":<unix ms>, "finished":<unix ms> }
entries: [ {"v":1,"pos":[1,1],"party":"LAB","pickup":["1a","2b"],"board":{"0":["1a"]},"happy":{},"hash":"sha256:…","ts":…}, …
           {"v":41,"manifesto":{"LAB":[1,5,14],"CON":[…],…},"hash":"sha256:…"} ]
```

`hash` is the resulting SoP hash after the entry. `ts` and bot identity per entry (`"bot":"heuristic@1.0"`) are informational and excluded from scoring. Entries submitted for a bot seat also carry `"runner":"p_…"` and `"runner_admin":true|false` (whether the runner held the admin role when it claimed the runner role, read from D1 by the Durable Object); these do not affect scoring but are used by official approval (section 7.7). Verification (`verifyRecord`): start from `newGame(header…)`, apply each entry through the engine, and require each resulting hash and the final results to match. Stored size is a few kilobytes per game.

### 6.5 Records for analysis

Because the record contains each turn's declared pickup, board and happy placements, and every earlier SoP can be rebuilt, the analysis tool can recover every decision (pickup choice, arrangement, happy placement, manifesto) and the position in which it was made.

### 6.6 Coin flips

For a seat where several parties tie for the highest raw votes, order the tied parties by turn order, compute `h = sha256(rng_seed + ":" + seat)`, and pick index `(first four bytes of h as an unsigned integer) mod (number tied)`. The outcome is stored in `results.flips` and shown to players. Seeds are generated by the Durable Object (secure random) at game start and stored in the header.

### 6.7 Importing legacy spreadsheet strings

The old state-of-play string has seven fields per seat, joined with `-` and a trailing `-`, ten seats in order 0 to 9, with `⚜` for an empty field: left party card 1, left party card 2, right party card 1, right party card 2, left happy marker, third-party text, right happy marker. Third-party text lists card numbers each followed by a party letter (`L`, `C`, `D` for Liberal Democrat, `R`, `G`), separated by `/` or nothing. One string exists per round.

The importer turns each string into one `rounds_done` snapshot. Copies are assigned `a` to the first party seen holding a card number and `b` to the second. Pickups, hand contents and order of play are unknown, so imported games are marked `complete:false` and `source:"imported"`; they can test the scorer but cannot be judged for pickup decisions. The manifesto string is a `/`-separated list of card numbers per party.

---

## 7. Server (Cloudflare Worker, Durable Object, D1)

### 7.1 Deployment units and configuration

| Binding or setting | Purpose |
|--------------------|---------|
| `DB` (D1) | The database (section 7.6) |
| `GAME_ROOM` (Durable Object namespace) | One object per live game, addressed by game code |
| `RATE` (Durable Object namespace) | Small rate-limit counters keyed by hashed IP or username |
| Secret `SESSION_SECRET` | Key for signing session tokens |
| Variable `ALLOWED_ORIGIN` | `https://jacobtherox.github.io` (an origin has no path); used for CORS and checked against the `Origin` header on every WebSocket upgrade; no other origin is accepted |
| Pack bundles | Compiled pack bundles are imported into the Worker bundle at build time (a pack is tens of kilobytes), so the game room never fetches data; the website loads the identical bundle as a static file and the hash in each game header proves they match |

The Worker is named `swingometer-server` and is served at `https://swingometer-server.jacobtherox.workers.dev` (WebSocket endpoint `wss://swingometer-server.jacobtherox.workers.dev/api/games/{code}/ws`). The website reads this address from `config.json` so it can be changed without a rebuild. The Worker serves JSON only. All responses carry the CORS headers for `ALLOWED_ORIGIN`. Request bodies are limited to 64 KB, WebSocket messages to 16 KB.

### 7.2 Accounts, invites and sessions

**Invite keys.** An admin tool calls `POST /api/admin/invites`. The Worker generates random keys (100 bits, 20 Crockford base32 characters grouped as `XXXXX-XXXXX-XXXXX-XXXXX`), stores only the SHA-256 of each, returns the plain keys once, and records creator, creation time, expiry (default 14 days) and note. The admin sends the key to the person.

**Registration** (`POST /api/register`, body: invite key, username, account key):

1. The browser generates the account key (130 bits of randomness, 26 base32 characters, grouped for readability) and shows it with a copy button, a download button and a required "I have saved it" confirmation.
2. The Worker hashes the invite key and redeems it atomically: `UPDATE invites SET used_by=?, used_at=? WHERE id=? AND used_at IS NULL AND expires>?`; registration continues only if exactly one row changed (so two simultaneous attempts cannot both succeed).
3. It creates the player (`p_` plus 12 random hex digits) and stores the SHA-256 of the account key in `credentials` (a fast hash is acceptable because the key is high-entropy and not guessable).
4. Usernames: 3 to 20 characters from letters, digits, underscore and hyphen; unique case-insensitively; reserved: `admin`, `system`, `bot`, anything starting `bot:`.

**Login** (`POST /api/login`, body: username, account key): hashes the key, compares in constant time, and returns a session token. Failures are rate-limited per username and per hashed IP (default: 10 failures per 15 minutes, then a 15-minute lock), counted by the `RATE` object. Responses for unknown usernames and wrong keys are identical.

**Credential kinds.** `credentials.kind` is `account_key` now. A password kind (slow salted hash, subject to a test against the 10 ms free CPU limit) can be added later without changing the rest. Decision (confirmed): account keys; passwords are not planned.

**Reset and recovery.** An admin calls `POST /api/admin/players/{id}/reset`, which creates a one-time reset code; the player redeems it with `POST /api/reset` and chooses a new account key. There is no email.

**Session tokens.** `base64url(payload) + "." + base64url(HMAC-SHA256(SESSION_SECRET, payload))` where payload is `{"pid":"p_…","iat":…,"exp":…,"v":1}`; lifetime 30 days. The token is sent as `Authorization: Bearer …` on HTTP requests and in the first `hello` message on WebSockets (never in the URL). Tokens are stateless; to log everyone out, rotate `SESSION_SECRET`. Roles are not stored in the token: admin routes read the player's role from D1 on each call, so demotion takes effect immediately. Disabled players are rejected by routes that read D1 and by the Durable Object at connection time.

### 7.3 HTTP API

All bodies are JSON. "Auth" is `player` (any valid session) or `admin` (session plus role `admin` read from D1).

| Method and path | Auth | Request | Response |
|-----------------|------|---------|----------|
| `POST /api/register` | none (invite key) | `{invite, username, key}` | `{token, player}` |
| `POST /api/login` | none | `{username, key}` | `{token, player}` |
| `POST /api/reset` | none (reset code) | `{code, username, key}` | `{token, player}` |
| `GET /api/me` | player | | `{id, username, role, can_host, may_host, live_game, stats}` (`may_host` applies the current host policy) |
| `POST /api/games` | player with hosting permission | `{pack, params?, official_candidate?}` (omitted parameters take the pack defaults; `rounds` is one of the params; `official_candidate` defaults to true) | `{code}`; `403 NOT_ALLOWED_TO_HOST` if the host policy forbids it; `409 ALREADY_IN_GAME` (with the live game's code) if the account is already in a live game |
| `GET /api/games/{code}` | player | | `{code, status, host, pack, params, seats summary, official}` |
| `GET /api/games/{code}/ws` | player (via `hello`) | WebSocket upgrade | section 7.4 |
| `GET /api/games/{code}/record` | player | | the sealed record (only when finished) |
| `GET /api/players/{id}` | player | | public profile: `{id, username, created, stats}` |
| `GET /api/players/by-name/{username}` | player | | same |
| `GET /api/players/{id}/games?cursor=&limit=` | player | | participation page: `[{code, party, finished, official, seats_won, place}]` |
| `GET /api/players/{id}/scores?bot=heuristic@1.0&official=1` | player | | points for graphs: `[{game, finished, party, score}]` |
| `GET /api/analysis/{code}?bot=heuristic@1.0` | player | | the analysis file (official first, then any stored unofficial) |
| `GET /api/bots` | player | | the bot registry (also available as a static file) |
| `POST /api/admin/invites` | admin | `{count, expires_days, note}` | `{keys:[…]}` shown once |
| `POST /api/admin/players/{id}/reset` | admin | | `{code}` shown once |
| `GET /api/admin/players?cursor=&q=` | admin | | accounts for review: id, username, role, created, games played, `can_host`, disabled, live game |
| `POST /api/admin/players/{id}/role` | admin | `{role}` | ok |
| `POST /api/admin/players/{id}/can-host` | admin | `{can_host}` | ok |
| `GET /api/admin/settings` | admin | | `{host_policy}` |
| `POST /api/admin/settings` | admin | `{host_policy}` (`admins`, `allowlist` or `anyone`) | ok |
| `POST /api/admin/games/{code}/abandon` | admin | `{note}` | ok; frees every member of that game |
| `POST /api/admin/players/{id}/disable` | admin | `{disabled}` | ok |
| `POST /api/admin/games/{code}/approve` | admin | `{results_hash, note}` | ok; sets `official=1` if the hash matches the stored results hash |
| `POST /api/admin/games/{code}/unapprove` | admin | `{note}` | ok |
| `POST /api/admin/analysis` | admin | an analysis file (section 10.5) | ok; updates `analysis` and `scores` |
| `POST /api/admin/bots` | admin | registry entry plus weights (optional route) | ok |
| `GET /api/admin/export?table=&cursor=` | admin | | JSON rows for backup |

Every admin call writes a row to `audit_log` (actor, time, action, target, details).

### 7.4 The game room (Durable Object)

One object per game, addressed by game code. The Worker routes a WebSocket only if D1 knows the code and its status is not finished, and only for a valid session (this prevents objects being created for invented codes). Message handling is serialised: each incoming message is processed to completion (storage write included) before the next, using the platform's concurrency control, so two simultaneous submissions cannot both be accepted.

**Storage** (inside the object): the current SoP; the append-only log of accepted entries (`log:<version>`); the secret manifestos during the manifesto stage; the member list (player id, username, seat, connected); the last accepted submission hash per party (for idempotence); the host id; the bot runner id; counters for rejections.

**Statuses**: `lobby` then `campaign` then `manifesto` then `finished`; `abandoned` after expiry.

**Client to server messages** (all JSON with a `t` field):

| `t` | Sender | Meaning |
|-----|--------|---------|
| `hello` | any | `{token}`; server replies `welcome` |
| `claim_seat` / `release_seat` | player, lobby | `{party}` |
| `set_seat` | host, lobby | `{party, kind:"bot", bot, version}` (the bot must exist in the registry with status `released`) or `{party, kind:"open"}` |
| `set_params` | host, lobby | `{rounds, policy_mult, …}` within allowed ranges |
| `start` | host, lobby | all five seats must be filled; creates the initial SoP, sets `rng_seed` |
| `submit_turn` | player or runner | section 6.3 (`as` for a bot seat) |
| `submit_manifesto` | player or runner | section 6.3 |
| `runner_claim` / `runner_release` | any human member | become or stop being the bot runner |
| `replace_with_bot` | host, campaign | `{party, bot, version}`; marks the game unofficial; the replaced player's `active_membership` row is deleted |
| `abandon` | host, any stage | ends the game as `abandoned` and frees everyone |
| `leave` | player, lobby | releases the seat |
| `sync` | any | `{version}`; server replies with the full SoP |
| `ping` | any | |

**Server to client messages**:

| `t` | Recipients | Meaning |
|-----|------------|---------|
| `welcome` | the connecting client | identity, role (player, spectator), seat, current SoP or lobby |
| `lobby` | all | seats, params, host, runner, members |
| `sop` | all | the full new SoP after every accepted entry (about 5 to 8 KB; outgoing messages are free) |
| `accepted` / `rejected` | the sender | section 6.3 |
| `manifesto_status` | all | who has submitted, never the contents |
| `bot_turn` | the runner | `{party, bot, version, version_number}`: it is that bot seat's turn |
| `runner` | all | the current runner id or null |
| `finished` | all | final SoP including results, and that the record is available |
| `error` | the sender | malformed message, forbidden action |

**Lifecycle**:

1. *Creation.* `POST /api/games` (Worker): check hosting permission (section 7.9) and that the account is not already in a live game; generate a code with secure random bytes; insert the `games` row (`status="lobby"`) and the creator's `active_membership` row in one batch; retry on a code collision. The creator then opens the WebSocket and becomes host.
2. *Lobby.* Members join, claim seats (first come), the host assigns bots and parameters. Up to 5 players and 5 spectators connect. Seat claims are exclusive, and a claim also inserts the player's `active_membership` row (refused with `ALREADY_IN_GAME` if they are in another live game; spectators are not counted). Releasing a seat in the lobby deletes the row. The host sees who is where and starts when all five seats are filled.
3. *Start.* The object builds the header (pack hash, params, `rng_seed` from secure random, seats), calls `newGame`, stores the SoP at version 0, and updates the `games` row to `campaign`.
4. *Campaign.* Each `submit_turn` is checked: the sender must be the human holding that seat, or the runner for a bot seat; then `applyTurn`; then persist, append to the log, broadcast `sop`, reply `accepted`. After each accepted entry, if the next seat is a bot, send `bot_turn` to the runner.
5. *Manifesto.* Submissions are validated and stored privately; `manifesto_status` is broadcast; when the fifth arrives the object reveals, computes results and finishes.
6. *Sealing.* Build the record; optionally run `verifyRecord` as a self-check when CPU allows (otherwise rely on live validation); then one D1 batch: update the `games` row (status `finished`, record, result summary, `results_hash`, finished time), insert the human players' `participation` rows, and increment their counters (`UPDATE players SET games_played = games_played + 1 …`, no reads needed); delete the game's `active_membership` rows (freeing every player); broadcast `finished`; set an alarm to delete the object's storage after 7 days.
7. *Expiry and abandonment.* Every accepted entry resets an idle alarm: 24 hours in the lobby, 7 days during play (defaults). If it fires before the game finishes, or if the host sends `abandon`, or an admin abandons the game, the status becomes `abandoned`, a `games` update records that, the `active_membership` rows are deleted so nobody stays locked in, and storage is cleared.

**Bot runner.** The runner is a human member's connection. It defaults to the host. If it disconnects, the object broadcasts `runner: null`; after 30 seconds any connected human may `runner_claim`, except that in a game created with `official_candidate` true only admin accounts may claim the role (the object reads the claimant's role from D1 at claim time); if no admin runner is connected, bot seats simply wait. If it is a bot seat's turn and there is a runner, the object sends `bot_turn`; the runner computes and submits. If a bot seat's submission is rejected five times in a row, the object plays a minimal legal fallback turn (take the lowest-numbered pile copy, leave the board as it is, place nothing; for a manifesto, all held cards if that satisfies the budget rule, else the best balanced subset found by a simple search) so the game can never hang, and records `"fallback":true` on that entry.

**Absent humans.** Games wait for them (there are no timers). The host may `replace_with_bot`, which flags the game unofficial in its header (`replaced:[{party, at_version}]`).

**Idempotence and staleness.** A `submit_turn` whose `base` is not the current hash is rejected `E_STALE` unless it is byte-identical to the last accepted submission for that party, in which case the earlier `accepted` is returned.

**Request accounting** (free tier): one Worker request to create a game, one per WebSocket connection, one D1 lookup per connection, and incoming messages at 20 to 1. The `sop` push to five clients costs nothing extra.

### 7.5 Quotas and abuse limits (defaults, all configurable)

| Limit | Default |
|-------|---------|
| Live games per account (hosting or seated; spectating is not counted) | 1 |
| Connections per game | 5 players plus 5 spectators |
| Submissions per connection | 5 per second, 200 per minute |
| WebSocket message size | 16 KB |
| Failed logins | 10 per 15 minutes per username and per hashed IP |
| Invite keys per admin call | 50 |
| Idle expiry | 24 hours in the lobby, 7 days during play |
| Record size accepted | the object itself builds it; clients never upload records |

### 7.6 Database (D1)

Full DDL is in appendix C. Tables: `players`, `credentials`, `invites`, `reset_codes`, `settings`, `active_membership`, `games`, `participation`, `analysis`, `scores`, `bots`, `ratings` (later), `audit_log`.

Notes:

- `credentials` is separate so profile queries never touch hashes.
- `games.record` holds the sealed record as JSON text (a few kilobytes). Live games are not stored in D1.
- Every index adds rows written on each insert; indexes are limited to those queries need: unique `players.username`, `participation(player_id, finished)`, `scores(player_id, bot, finished)`, `games(host, status)` for the quota check.
- Per-player counters (`games_played`, `official_games`, `firsts`, `seats_won_total`) are incremented in SQL without reading first.
- `active_membership` has the player id as primary key, so a second insert for the same player fails atomically; this enforces the one-live-game rule.

### 7.7 Official games

1. A game finishes and is sealed (unofficial).
2. An admin tool downloads the record and runs `verifyRecord` locally (the heavy check runs on the owner's machine, not in the Worker), inspects the lineup, and optionally runs official analysis. Bots are allowed in official games at the admin's discretion. A game is eligible only if it was created as an official candidate, every bot-seat entry has `runner_admin` true, and it contains no replaced seats; a game with fallback entries or replaced seats needs an explicit admin decision recorded in the audit log.
3. The admin calls `approve` with the `results_hash` it computed; the Worker compares it with the stored hash and sets `official=1`, `approved_by`, `approved_at`.
4. Rankings and the leaderboards read only official rows. `unapprove` reverses it, with an audit entry.

Unofficial games and unofficial analysis remain viewable by their participants.

### 7.8 Local development

- The Worker, Durable Object and D1 are run locally with Cloudflare's local development tooling, which, as far as I know, emulates all three on one machine with a local SQLite file for persistence. **Verify this in milestone M4** before relying on it.
- The website runs from the bundler's dev server and reads `config.json` for the API base URL (local or live).
- A seed script creates a local admin, invite keys and sample games.
- Mass simulation never touches this stack (section 11).


### 7.9 Hosting permission, the one-live-game rule and admin settings

**Hosting permission.** The `settings` table holds `host_policy`, editable by admins:

| Value | Who may create a game |
|-------|-----------------------|
| `admins` (default for now) | Accounts with role `admin` |
| `allowlist` | Admins plus players whose `can_host` flag is set |
| `anyone` | Every account |

```ts
canHost(player, policy) = policy === "anyone" || player.role === "admin" || (policy === "allowlist" && player.can_host)
```

Players who may not host can still join games others host. Changing the policy does not affect games already running; every change is written to `audit_log`.

**One live game per account.** An account may be in at most one live game at a time, as the host or in a seat. The `active_membership` row is inserted when a game is created or a seat is claimed, and deleted when the seat is released, the player is replaced by a bot, or the game is sealed or abandoned. A refused attempt returns `ALREADY_IN_GAME` with the code so the interface can offer "Return to your game". Spectators do not count. This is also what keeps request use low on the free tier.

**Escape hatches** (so nobody is locked into a stuck game): the host may abandon at any stage; admins may abandon any game; lobbies expire after 24 hours of inactivity and games in play after 7 days; a player may leave a seat in the lobby; in play the host may replace an absent human with a bot.

**Admin area** (visible only to admins, enforced by the server): review and search accounts (username, role, created, games played, can-host flag, disabled flag, current live game); change role, `can_host` and disabled status; generate invite keys with a note and expiry; generate reset codes; view and change the host policy; approve or unapprove official games; abandon games; read the audit log.

**Later: pass-the-parcel games.** Asynchronous multi-day games will need longer idle limits and a different membership rule; this section is the place to revisit.

---

## 8. Website (browser client)

### 8.1 Principles

- The site is static files; it holds no secrets and no authority. It renders the SoP the server sends and submits one turn at a time.
- It imports the shared `engine` package and uses it for display, what-if scoring and validation hints. The server's answer is final.
- It reconnects automatically (exponential backoff from 1 second to 30 seconds), sends `sync` on reconnection and replaces local state with the server's SoP.
- It never stores the account key except in the browser's local storage when the user chooses "stay signed in" (the session token is stored instead by default). Storage calls are wrapped in try/catch because storage can be unavailable.

### 8.2 Screens

| Screen | Contents and behaviour |
|--------|------------------------|
| Sign in / register | Sign in with username and account key. Register with an invite key and username; the account key is generated in the browser, shown with copy and download, and registration completes only after "I have saved it" is ticked. |
| Home | Create game (shown only if the current host policy allows this account), join by code, "Return to your game" when the account is already in a live game (joining and creating are then disabled with an explanation), list of my games (from participation), links to profile and analysis. Admins see an Admin entry. |
| Lobby | Game code (copyable link), five seats with claim buttons, bot selection per seat (host), parameter form (host: rounds, options), members and spectators, runner indicator, Start (host, when all seats filled). |
| Board | Ten seat tiles in two rows of five (seats 0 to 4, then 5 to 9, matching the physical table). Each tile shows the seat name, its two contenders, FRS, issue weights, and the cards of every party (the left party's above, the right party's below, third parties to the side). Panels: my hand, the pile (filter by name, sort and colour by `V` in chosen seats), my happy cards (target seats only), a turn editor, the live score table, the move log, the position banner ("Round 3 of 8, CON to move"). |
| Turn editor | Pick up the required card(s) from the pile; arrange cards by drag and drop or click; engine messages appear immediately (for example "Seat already holds two cards"); a what-if table shows how live scores would change; "Submit turn" asks for confirmation; there is no undo after submission. |
| Manifesto | A grid of the card numbers the party holds (as the tkinter selector but only held cards), selected cards highlighted, a running budget, projected votes per seat and, where relevant, a warning that the budget must be zero. Submit once. Others' submission status is shown. |
| Results | Seat map with winners and status labels, vote breakdown per seat (campaign, policy, fiscal), seats won per party, national shares, shared first place if tied, coin flips shown, link to analysis and to the replay. |
| Replay | Slider over versions; each step rebuilds the SoP from the record with the engine. Works for any finished game. |
| Analysis | Per-decision regret list, best alternative for each decision, the 0 to 1 score per seat for a chosen bot version, an official or unofficial badge, and a "run on this device" button (section 10). |
| Profile | Username, games played, official games, firsts, game history (paged), score graph per bot version with LOESS and raw points. |
| Admin | Account review (search, role, can-host, disabled, games played, current game); invite key and reset code generation; the host policy setting; approve or unapprove games; abandon games; audit log. Visible only to the admin role (the server enforces it). |
| Local game | Single-player or all-bot game played entirely in the browser with the same engine; saved in local storage; never counted for rankings. |

### 8.3 Look and feel

The interface must look modern and stylish. The old tkinter grey-and-green palette is not carried over. This is a design brief; exact values are starting points for the implementer to refine.

- **Concept.** The physical cards are high-contrast black and white with heavy sans-serif headings and a single bold accent per party. The interface keeps that confident, editorial feel: strong contrast, large type, generous space, and party colours as the only saturated colours. The swingometer dial is a recurring motif (seat margin indicators, the results screen, the wordmark `SWING–O–METER` set in a heavy weight as on the card backs).
- **Themes.** A polished dark theme and a polished light theme built from the same design tokens; the default follows the system setting and the user can switch. Starting tokens: dark background `#0b0c0f`, surface `#14161b`, raised surface `#1c1f26`, border `#2a2e38`, text `#f4f5f7`, muted text `#9aa1af`; light background `#f6f6f4`, surface `#ffffff`, border `#e2e2de`, text `#101114`, muted text `#5d6270`.
- **Party colours.** From section 4.4, with lighter variants in the dark theme where needed to reach contrast. Each party also has a short text code, so colour is never the only signal.
- **Value colouring.** Card values and margins use a colour-blind-safe diverging scale (for example blue for positive, orange for negative) and always show the sign and number as text.
- **Typography.** A modern grotesque or geometric sans in an open licence (for example Inter), self-hosted as a variable font, with `system-ui` as the fallback; tabular figures for every number; a modular scale from a 16 px base.
- **Shape and depth.** Rounded corners (8 to 12 px), thin 1 px borders, soft shadows in the light theme and subtle elevation in the dark theme. Cards on screen echo the physical ones: a title bar, two issue panels with weights, and a money strip with pound symbols. Seat tiles echo the constituency cards: party-colour header strips, weight pips for the x3, x2 and x1 issues, and a status label (`LEAN LAB`) from the results rules.
- **Motion.** Short transitions (150 to 250 ms): a card moving between hand and board, scores counting up, a highlight when a seat's leader changes. Everything respects the reduced-motion preference.
- **Accessibility.** Contrast at WCAG AA at least; visible focus rings; full keyboard operation of the turn editor; labelled controls; screen-reader text for scores and statuses.
- **Implementation.** Plain CSS with custom properties for the tokens and a small component layer in TypeScript; no third-party scripts; fonts self-hosted.

### 8.4 Supported devices

Desktop browsers (current Chrome, Edge, Firefox and Safari) at a viewport width of at least 1024 px. Narrower screens, including phones, show a notice that a larger screen is needed for now. Phone layouts are a later milestone.

### 8.5 Client-side use of the engine

```ts
const sop = latestSopFromServer;
const live = liveScores(pack, sop);                              // table of party x seat
const check = applyTurn(pack, sop, draftSubmission);             // returns ok or an error code, used for messages and what-if
const whatIf = check.ok ? liveScoresAfter(pack, check.value) : null;
```

`liveScoresAfter` scores the draft as if the current round ended with it on the board, so the player sees the immediate effect of arrangement.

---

## 9. Bots

### 9.1 Purpose

Bots fill empty seats, provide single-player games and games with fewer than five humans, generate simulated games for training, and act as the judge for move analysis. Bots never run on the free-tier server.

### 9.2 Interface

```ts
interface Budget { evals?: number; sims?: number; maxMs?: number }   // counts, not time, are what make results reproducible

interface Bot {
  id: string;                  // "heuristic"
  version: string;             // "1.0"
  init(pack: Pack, weights?: ArrayBuffer): Promise<void>;
  planTurn(ctx: { pack: Pack; sop: Sop; party: Party; seed: number; budget: Budget }): Promise<TurnBody>;
  chooseManifesto(ctx: { pack: Pack; sop: Sop; party: Party; seed: number; budget: Budget }): Promise<CardNo[]>;
}
type TurnBody = { pickup: CopyId[]; board: Record<string, CopyId[]>; happy: Record<string, SeatId> };
```

- Bots receive the same SoP and pack humans see (all information is public).
- A bot is deterministic given `(sop, party, seed, budget)`. Randomness uses a specified small PRNG (mulberry32) seeded from `seed`; the runner derives `seed` from the game's `rng_seed` and the SoP version so analysis can reproduce a bot's choice.
- `maxMs` is a safety limit only; when it fires, the bot returns its best result so far and sets a flag in the entry. Analysis budgets use `evals` and `sims` counts so a different device gives the same answer.

### 9.3 Runner (in the browser)

- A dedicated Web Worker hosts the bot so the interface stays responsive.
- On `bot_turn`, the page posts `{pack, sop, party, seed, budget}` to the worker and submits the returned body as `submit_turn` with `as`.
- Bundles are loaded lazily from static files, their SHA-256 checked against the registry before use, and cached in the browser's cache storage.
- Memory is limited to what the browser allows; weights are small by design.

### 9.4 Packaging and registry

```
bots/
  registry.json
  heuristic@1.0/   bot.js  meta.json  weights.bin (optional)
  evaluator@1.0/   bot.js  meta.json  weights.bin
```

`registry.json` entries:

```json
{"id":"heuristic","version":"1.0","kind":"heuristic","entry":"heuristic@1.0/bot.js","sha256":"…","weights":null,
 "pack_hash":"sha256:…","rules":"fptp-seats-1","feature_version":null,"created":"2026-12-18","notes":"first heuristic bot","status":"released"}
```

Released bundles are immutable: any change, including a new weights file, is a new version. The registry is also recorded in D1 (`bots`) by an admin call, so the game room can check that a chosen bot version exists and is released. A bot version is the pair (code, weights).

### 9.5 Candidate generation (shared by all bots and by the judge)

The full turn space is far too large to enumerate (roughly hundreds of thousands of first moves), so a turn is decomposed and pruned:

1. **Pickup options.** Candidate copies from the pile: the best few by a quick score (relevance-weighted value, section 9.6) plus the best few by denial value (high value to a rival who needs it), de-duplicated; always including both copies of a card if the party already holds one. Default breadth: 8 (judge: 20).
2. **Placement options.** For each held card (including the new pickup), each seat where it could legally go; pruned to the top few by relevance-weighted value; plus "place nothing".
3. **Arrangement.** Given the cards to be on the board, the best arrangement is a small assignment problem (cards to seat slots with capacity 2, distinct card numbers per seat) solved exactly with a Hungarian or min-cost-flow routine. Rearrangement is free, so this is recomputed every turn, subject to the one-hand-to-board rule.
4. **Happy options.** Each unplaced happy card in each target seat not already holding one, plus "none".
5. **Manifesto.** Solved exactly by enumerating subsets of held card numbers (at most a few thousand; if more than 18 card numbers are held, use branch-and-bound or a greedy start with local search).

A candidate turn is a combination of one pickup option, one placement choice, the exact arrangement and one happy option; every combination is passed through `applyTurn` so only legal turns are ever submitted. Typical candidate counts are in the low hundreds.

### 9.6 Stage B0: random and greedy baselines

- `random`: picks uniformly among candidates produced by the candidate generator with generous breadth; manifesto chosen uniformly among budget-legal subsets.
- `greedy`: picks the pickup and arrangement maximising the sum of `V` over the party's four target seats, ignoring rivals and money; manifesto is the budget-legal subset maximising the same sum.

Both are used as test fodder, simulation opponents, and calibration points for the judging metric.

### 9.7 Stage B1: the heuristic bot

> **Amended:** see AMENDMENTS P6, which takes precedence over this section.

The main difficulty is deciding which three or four seats to pursue; choosing the best card once seats are decided is easy. The bot therefore builds a belief about the race in every seat and weights seats by how much a vote there matters.

```ts
function planTurn(ctx) {
  const belief   = beliefs(ctx);                         // rivals' likely targets, from their placements
  const F        = forecast(ctx, belief);                // forecast final votes per party and seat
  const r        = relevance(ctx, F);                    // r[s] >= 0, sums to 1
  const cands    = generateCandidates(ctx, r, belief);   // section 9.5
  return argmax(cands, c => turnWorth(ctx, c, r, belief));
}
```

**Rival beliefs.** For each rival q, `w_q[s]` is the sum of `max(V,0)` over q's cards on the board in s plus `happy_value × rounds_left` for each of q's placed happy cards in s; the rival's relevance estimate is `r_q = normalise(w_q + ε)` with ε small (default 0.05 of the mean). This is the inverse of the relevance calculation applied to what the rival has done.

**Forecast.** For every party q and seat s, the predicted final votes are

```
F[q][s] = kept_tally[q][s]                              # tallies of cards the party is predicted to keep (held cards with positive r_q-weighted worth)
        + rounds_left * board_value_now[q][s]            # status quo on the board
        + happy_future[q][s]                             # remaining happy rounds, if placed
        + policy_pred[q][s] + fiscal_pred[q][s]          # from the predicted manifesto (greedy, budget-aware)
```

with an uncertainty `σ[s] = σ0 + σ1 × (rounds_left / N)` (defaults `σ0 = 6`, `σ1 = 30`, tunable).

**Win probability and relevance.** For party p and seat s, `margin = F[p][s] − max over q≠p of F[q][s]` and `P_win(s) = Φ(margin / σ[s])` (Φ the standard normal CDF). Relevance is the gain in win chance per unit of effort:

```
r_raw[s] = φ(margin / σ[s]) / σ[s]  *  headroom[s]       # density at a tie (marginal seats matter), times how much value p can still add
headroom[s] = best additional per-round value p can still place in s from cards held or available in the pile, in votes per round
r = normalise(r_raw)
```

Seats nobody contests have forecasts driven by manifesto fit alone, so margins there are meaningful and relevance can be non-zero; hopeless and already safe seats have density near zero.

**Worth of a turn** (sum of the parts below, for a candidate c):

```
worth(c) = sum over seats s of r[s] * ( policy_mult * V_kept_gain(c, s)           # cards kept in the manifesto affect every seat
                                       + rounds_left * V_board(c, s) )            # cards on the board earn per round
         + price_of_money * money(c)                                              # FRS cost or benefit, below
         + denial_worth(c)                                                        # value of cards taken from rivals
         + happy_worth(c)                                                         # irreversible, valued by remaining rounds
price_of_money = sum over s of r[s] * FRS[s] * k(projected_budget)               # k = frs_mult_deficit if the projected budget is negative else frs_mult_surplus
denial_worth(c) = sum over rivals q of threat[q] * (what q loses if p holds the last free copy), threat[q] = sum over seats s of r[s] * P_win_q(s)   # how much q competes with p for the seats p cares about
```

**Happy cards.** Place the first happy card by round 2 and the second by round 3 (parameters) in the target seats with the highest `r[s] × happy_value × rounds_left`, never in the same seat, and only where `P_win(s)` is neither below 0.1 nor above 0.95.

**Manifesto.** Exact enumeration of subsets of held card numbers (budget-legal if the option is off), maximising `sum over s of r[s] × votes_projected(subset, s)`, with `r` recomputed from the final board and the rivals' announced-nothing beliefs (all rivals assumed to keep their best subsets).

**Parameters.** All constants (`σ0`, `σ1`, ε, breadth, happy rounds and thresholds, denial weight) live in the bot's `meta.json` and are fixed per version.

### 9.8 Stage B2: search

Flat Monte Carlo over the candidate set, upgraded later to tree search:

```
for each candidate c of the party (top K by B1 worth):
    for k in 1..sims_per_candidate:
        state = applyTurn(sop, c)
        play the game to the end with rollout policy B1 (breadth reduced) for all five parties using seeded randomness
        record the outcome of the party (finished first fraction, seats won)
choose the candidate with the best mean objective (section 10.3: expected seats won), ties by the probability of finishing first
```

Budget is expressed as total `sims`. There is no alpha-beta pruning (the game has five players and is not zero-sum); the tree version (UCT) uses the same rollout policy and candidate generator.

### 9.9 Stage B3: learned evaluator

A small network estimates, for every party p and seat s in a position, the probability that p wins s at the end; summing a party's seat probabilities gives its expected seats, the judging objective. It replaces hand-built forecasts and rollouts, and is plugged into B1 (as the forecast) or B2 (as the leaf value).

**Features, version 1** (all numbers scaled as shown; computed in TypeScript only, by `features.ts`, and never recomputed elsewhere). For party p and seat s at a position with `d` completed rounds and `N` rounds:

| # | Feature |
|---|---------|
| 1 | `tally_all[p][s] / 100` (all-card campaign tally plus happy tally, nothing annulled) |
| 2 | `happy_tally[p][s] / 50` |
| 3 | `board_value_now[p][s] / 20` (sum of `V` of p's cards on the board in s) |
| 4 | `(N − d) / N` |
| 5 | `d / N` |
| 6 | 1 if p is the left contender in s, else 0 |
| 7 | 1 if p is the right contender in s, else 0 |
| 8 | `FRS[s] / 5` |
| 9 | `policy_mult × sum of positive V[c][s] over card numbers p holds / 100` |
| 10 | `policy_mult × sum of negative V[c][s] over card numbers p holds / 100` |
| 11 | `sum of money over card numbers p holds / 10` |
| 12 | rank of `tally_all[p][s]` among the five parties in s, `(0..4) / 4` |
| 13 | `(tally_all[p][s] − best rival's tally_all[·][s]) / 100` |
| 14 | pile potential: `sum of the three largest positive V[c][s] among card numbers with a copy in the pile / 30` |
| 15 | cards on p's board in s, divided by 2 |
| 16 | card numbers p holds, divided by 20 |
| 17 | number of unplaced happy cards of p, if s is a target seat of p, else 0 (divided by 2) |

**Network.** A shared multilayer perceptron `17 → 32 → 16 → 1` with ReLU in the hidden layers, applied to every (p, s) pair to give a logit `z(p,s)`; for each seat `P(p wins s) = softmax over parties of z(·, s)`. Because the weights are shared across seats and parties, the same file works for any number of seats and parties in a pack (though a new pack needs its own training).

**Labels and loss.** For every decision position in a simulated game and every seat, the label is the party that won the seat at the end of that game; the loss is cross-entropy over parties per seat, averaged. Report log-loss and calibration (reliability by decile of predicted probability) on a held-out set of games.

**Weights file (`weights.bin`)**: magic `SWNN` (4 bytes), little-endian `uint32` header length, UTF-8 JSON header, padding to a multiple of 4 bytes, then little-endian `float32` data: for each layer, the weight matrix (`out × in`, row-major) followed by the bias vector.

```json
{"format":1,"layers":[{"in":17,"out":32,"act":"relu"},{"in":32,"out":16,"act":"relu"},{"in":16,"out":1,"act":"linear"}],
 "feature_version":1,"pack_hash":"sha256:…","rules":"fptp-seats-1","trained_on":{"games":200000,"commit":"…"},"created":"2026-12-30"}
```

**Forward pass** (hand-written, no runtime library): for each layer, `y[o] = act(b[o] + sum_i W[o][i] × x[i])` over `Float32Array`s. If a larger network is needed later, a standard in-browser inference runtime can replace this at the cost of download size.

**Compatibility.** The loader compares `feature_version`, `pack_hash` and `rules` with the running game and refuses to use the model on a mismatch. Float32 arithmetic can differ in the last digits across devices; any comparison between candidates breaks ties deterministically (lowest candidate index), and stored analysis scores are the reference.


### 9.10 Bot workshop and release packaging

> **Built so far (1.3.0):** Package, Verify and Register, as `npm run workshop`. Version 1.0 is reserved for built-in bots. Other menus are later milestones.

The Workshop is the owner's local menu application (a command-line menu first; a local web interface may follow). It brings the simulator, the arena, the trainer, packaging, registration and the admin tools together. Its menus:

| Menu | What it does |
|------|--------------|
| Simulate | Runs the simulator with a chosen lineup file and seed (section 11.1) |
| Build dataset | Writes the training shards and manifest (section 11.2) |
| Train | Launches the Python trainer on a dataset and exports `weights.bin` (section 11.3) |
| Arena | Plays a candidate against previous releases and baselines (section 11.4) |
| **Package for release** | Builds the release folder for a bot version (below) |
| Verify release | Checks that a packaged folder, the repository registry and the live site agree |
| Register in D1 | Records the released version in the `bots` table with an admin call |
| Import games | Downloads sealed games, or imports legacy strings |
| Verify and approve games | Replays records with the engine; approves official games |
| Official analysis | Runs deep judging and publishes results |
| Invites and accounts | Generates invite keys and reset codes; account review |
| Export | Backs up the database |

**Package for release** (the step that prepares everything for upload):

1. Choose the bot code bundle (for example `evaluator`) and, if it uses weights, the `weights.bin` to ship.
2. Check the weights header against the code's expected `feature_version`, `pack_hash` and `rules`; refuse on any mismatch.
3. Choose the version string; refuse if that version already exists in the repository registry (released bundles are immutable).
4. Compute SHA-256 hashes of `bot.js` and `weights.bin`.
5. Write `bots/<id>@<version>/` with `bot.js`, `weights.bin` and `meta.json` (training run id, git commit, dataset manifest, arena results, parameters).
6. Add the entry to `bots/registry.json`.
7. Print a checklist: the files that changed, the git commands to stage them, a suggested commit message, and the reminder to deploy.

The owner then commits and pushes the folder and registry change to the GitHub repository by hand; GitHub Pages publishes it. Afterwards the owner runs **Verify release** (downloads the live registry and files, checks every hash) and **Register in D1** (an admin call that records the version metadata, without uploading any file). A bot cannot be chosen for a seat until both are done.

Rollback: set the version's `status` to `retired` in the registry and in D1; existing games and analyses remain valid because files are immutable.

A later option is a weights-only upload route (data, never code) for frequent releases; executable bot code always comes from repository commits, because it runs in every player's browser.

---

## 10. Analysis, judging and ratings

### 10.1 What is judged

Analysis is a pure function of: the game record, the judging bot version (code and weights), the search settings (`evals`, `sims`, `seed`) and the metric version. It judges human seats' decisions and, for context, scores bot seats too.

Decision kinds and where each appears in the record:

| Kind | Decision |
|------|----------|
| `pickup` | The copies taken from the pile, including pure denial pickups |
| `arrange` | The board after the turn (placement and rearrangement, including which card entered from hand) |
| `happy` | A happy card placement (seat and timing) |
| `manifesto` | The set of cards kept |

### 10.2 Procedure

```ts
function judgeGame(pack, record, judge: Bot, settings): Analysis {
  let sop = initial(record);
  for (const entry of record.entries) {
    if (isTurn(entry) && isJudgedSeat(entry.party)) {
      for (const kind of ["pickup","arrange","happy"]) {
        const options = judgeCandidates(pack, sop, entry.party, kind, settings.breadth);   // includes the move actually played
        const values  = options.map(o => judge.value(pack, applyOption(sop, o), entry.party, settings));
        regret[kind] = max(values) - valueOfPlayed;
      }
    }
    if (isManifesto(entry)) regret.manifesto = bestManifestoValue - valueOfPlayed;         // exact subset search
    sop = apply(entry);                                                                    // replay with the engine
  }
  return summarise(regrets, metric);
}
```

Judging a decision holds the other parts of the turn as played (for example the pickup is judged given the arrangement the player went on to choose, and then the arrangement given the pickup). The options always include the move actually played. All randomness is seeded from `settings.seed` and the entry version.

### 10.3 Objective and value

`judge.value(state, party)` is the judge's estimate of the objective for `party` after the option is applied. The owner's definition is that the best move is the one that leads the player to do best, meaning to win the most seats, considering all factors. The objective is therefore the **expected number of seats won** by `party` at the end of the game (the sum over seats of the probability of winning the seat). Ties are broken by the probability of finishing first, with a shared first place counting as `1 / (number sharing)`. The estimate comes from the bot's own evaluation (B3 evaluator, or B2 rollouts), always with fixed seeds and count-based budgets. Regret is measured in seats (0 to 10), so before the metric is applied it is divided by the number of seats in the pack, keeping the unit in 0 to 1.

### 10.4 Metric `regret-v1`

> **Amended:** see AMENDMENTS P7, which takes precedence over this section.

- Each decision has `regret ρ ≥ 0` in objective units: seats, divided by the number of seats in the pack so the value lies between 0 and 1.
- The seat's mean regret is the weighted mean `Σ w_kind × ρ / Σ w_kind` over its decisions. Initial weights: `pickup` 1, `arrange` 1, `happy` 2, `manifesto` 3 (to be tuned).
- The reported score is `score = exp(−k × mean_regret)`, a decimal in (0, 1]; 1 is the judge's best play. The constant `k` is calibrated so that the random bot's typical mean regret scores about 0.1, i.e. `k = ln(10) / ρ_random`, with `ρ_random` measured over a fixed seeded run of random-bot games and stored in `metrics/regret-v1.json` together with the run's id. Changing `k`, the weights or the formula is a new metric version.

### 10.5 Analysis file

Stored in D1 (and downloadable as JSON), keyed by game, bot version and metric:

```json
{"game":"K7Q2XM","bot":"evaluator@1.0","metric":"regret-v1","engine":"0.1.0","pack_hash":"sha256:…",
 "settings":{"breadth":20,"sims":2000,"evals":50000,"seed":7},"official":false,"created":"…",
 "seats":{
   "LAB":{"player":"p_21c4","score":0.83,"mean_regret":0.019,
          "decisions":[{"v":3,"kind":"pickup","regret":0.00},{"v":3,"kind":"arrange","regret":0.04}]},
   "CON":{"player":"bot:heuristic@1.0","score":0.91,"mean_regret":0.009,"decisions":[]}}}
```

Per-decision values are stored so scores can be re-summarised, or split by kind, without re-running any search.

### 10.6 Who runs analysis, and what counts

- Any player's browser may run analysis for any finished game it can download, for any bot version it can load. The result stays on that device (optionally cached locally) and is unofficial.
- Official analysis is run by an admin tool (the owner's machine, with deep settings) and published with `POST /api/admin/analysis`; only that populates the `scores` table used for graphs and rankings.
- Scores from different bot versions are not comparable; every graph and statistic is per bot version.
- Settings are recorded so any analysis can be reproduced; a re-run with the same settings must give the same scores on any device (apart from last-digit floating-point effects, which must not change the ranking of candidates because ties are broken deterministically).

### 10.7 Graphs

The per-player graph for a bot version plots each official game's score against its finish date with raw points always visible, and a LOESS curve (local linear regression, tricube weights, span `max(0.75, 5 / n)`, shown only with at least 5 points) plus an approximate pointwise band of ±1.96 standard errors estimated from the local residuals. A smoothed curve is a trend, not a rating, and the interface says so.

### 10.8 Ratings (later)

A multiplayer rating model (a Bayesian rank model with party and seat-order covariates) can be fitted from the stored per-game data, separately from the process scores. Show an uncertainty alongside every number; with a small friend group, ratings converge slowly. Fixed seat order gives Labour the first pick each round; covariates account for that. Ties for first are shared ranks.

---

## 11. Simulator and training

### 11.1 Simulator (Node, local, no server)

```
sim run --pack uk2024 --rounds 8 --lineups lineups.json --games 100000 --seed 1 --out data/sim/run-0001 --workers 8
```

- `lineups.json` lists bot versions and the probability of each appearing in each seat, so the population is mixed (diversity matters; a single style teaches the network one style).
- Games are played by calling the engine and bot functions directly, in worker threads, with seeds recorded in each header. Records are written as JSON Lines (optionally gzip) with `source:"sim"`.
- The run also writes training datasets (section 11.2) and a summary: seat win rates by party, game lengths, seats distribution, wall-clock and games per second.
- The local server stack (section 7.8) is not used for simulation; it is too slow and unnecessary.

### 11.2 Datasets

For every decision position in every simulated game, for every (party, seat) pair, the simulator writes the feature vector (section 9.9, version 1) and the final winner of that seat as a label. Sharded binary files (`float32` features, `uint8` labels) plus a JSON manifest (feature version, pack hash, game count, commit). Features are computed once, by TypeScript.

### 11.3 Training (Python, local)

- Reads shards, splits games (not positions) into train, validation and test sets.
- Trains the network in section 9.9 with cross-entropy; reports log-loss and calibration.
- Exports `weights.bin` with the stamped header.
- The trainer never recomputes features; the file `feature_version` guards against drift.

### 11.4 Arena and release

1. Play the candidate against the previous release and the baselines over many seeded games with randomised seat order (the same seeds for both).
2. Promote only if it beats the previous release by a margin set in advance (default: higher mean finishing rank over at least 5,000 games with a confidence interval excluding zero) and is not worse on calibration.
3. Record: bot version, weights hash, training run, git commit, dataset manifest, arena results.
4. Package with the Workshop's Package menu (section 9.10), commit and push the resulting folder and registry change to GitHub by hand, then run Verify release and Register in D1. A weights-only upload route is a possible later addition.

### 11.5 Analysis calibration

Whenever the judging bot changes, rerun the calibration of `ρ_random` and record it; official analysis for the old bot version remains valid under its own version.

---

## 12. Security and abuse protection

Proportionate for a private group, but the backend is a public URL on a free tier, so the main risks are exhausting the daily request allowance and polluting the database.

| Threat | Protection |
|--------|-----------|
| Strangers creating accounts or games | Registration needs a one-time invite key (hash stored, atomic single use, expiry). Creating or joining a game needs a valid session; creating also needs hosting permission (admins only for now). No public sign-up. |
| Fake or altered game state | The Durable Object validates every submission against its own state; clients cannot upload records; only the object seals games; sealed games are immutable; hash chains make edits detectable. |
| Claiming games you did not play | Participation rows are written by the server from the roster it observed (authenticated joins), never from client claims. |
| Guessing game codes | 6-character codes from a 32-symbol alphabet (about a billion); routing only for codes present in D1; connections need a session; per-IP and per-account rate limits. |
| Credential guessing | 130-bit account keys; login rate limits and lockouts; identical responses for unknown users and wrong keys; constant-time comparison. |
| Burning the free request allowance | Per-account quotas (one live game, message-size and rate limits); the `RATE` object; check what abuse protection Cloudflare's free plan offers and enable it; accept that a determined stranger flooding the URL can cause an outage on a free tier, and keep the URL unpublicised. Rejected requests still count as requests. |
| Cross-origin abuse | CORS allows only `ALLOWED_ORIGIN`; tokens are sent in headers or in the WebSocket `hello`, never in URLs. |
| Script injection | The site loads no third-party scripts; user-supplied text (usernames only) is always escaped; a strict content security policy where the host allows it. |
| Admin misuse | Role read from D1 per call; every admin action audited; invite and reset codes shown once; admin sessions can be revoked by demoting the role. |
| Data loss | Regular exports (section 13.4); the sealed records and accounts are the only irreplaceable data. |
| Cheating in official games | Official status requires admin approval after replay verification; bot lineups are inspected; bot moves are validated for legality only, so the rankings rely on that approval. |
| Privacy | The only personal data is a username and the games played. No email, no analytics by default. Profiles are visible to other signed-in players. |

---

## 13. Repository, build, deployment and operations

### 13.1 Repository layout

```
swingometer/
  packs/uk2024/                CSV sources and pack.json
  packages/
    engine/                    rules, scoring, hashing, record verification (pure TypeScript)
    pack/                      pack compiler and validator
    bots/                      bot interface, candidate generation, B0, B1, B2, B3 runtime, feature extraction
    worker/                    Cloudflare Worker, GameRoom and RateLimiter Durable Objects, D1 migrations
    web/                       the website (UI, runner worker, client scoring)
    sim/                       Node simulator, dataset writer, arena
    workshop/                  Node menu application: simulator and arena launchers, trainer launcher, bot packaging and registration, admin tools (invites, import, verify, analyse, approve, export)
  train/                       Python trainer and exporter
  docs/                        this specification, rules text, changelog
  .github/workflows/           build and deploy
```

### 13.2 Build and deploy

- `pack-compile` produces the bundle and its hash; bundles are copied into the static site under `/packs/<hash>.json`.
- The website is built to static files with base path `/swingometer/` and published to GitHub Pages from the repository `swingometer` under the account `jacobtherox`; a `config.json` holds the API base URL (`https://swingometer-server.jacobtherox.workers.dev` in production).
- The Worker, Durable Objects and D1 migrations are deployed with Wrangler; D1 schema changes are numbered migrations, applied in order.
- Secrets (`SESSION_SECRET`) are set with the platform's secret store, never committed.
- Versions: the engine, the SoP format, the record format, the pack, the metric and each bot carry version strings; any change that alters meaning increments one and is logged in a changelog.

### 13.3 Environments

| Environment | Purpose |
|-------------|---------|
| Local | Worker, Durable Objects and D1 emulated locally; website on the bundler's dev server; simulator separate |
| Production | Cloudflare free tier plus GitHub Pages |

A separate staging deployment is optional.

### 13.4 Operations

- **Backups:** `GET /api/admin/export` (or the platform's database export) on a schedule (weekly, and before any migration) stored on the owner's computer.
- **Monitoring:** watch daily request and row counts in the Cloudflare dashboard; alert by hand if either exceeds 50 per cent of the free allowance on any day.
- **Limits reached:** if the daily allowance runs out, play pauses until 00:00 UTC; the answer is to move to the paid plan ($5 a month minimum), not to change the design.
- **Retention:** live game storage is cleared 7 days after finishing or abandonment; sealed records are kept indefinitely.

---

## 14. Testing

1. **Spreadsheet oracle.** Extract known inputs and outputs from the spreadsheet (games 1 and 2 have board data but incomplete pickups) and require the scorer to reproduce them exactly. Known spreadsheet inconsistencies (the `L59` cell and the `D37` denominator) are resolved in the engine as specified in section 2.7, so tests assert the corrected behaviour and document where it differs.
2. **Golden values.** The `V` matrix (appendix A) and the worked examples G1 to G3 (section 2.10) are fixed tests.
3. **Pack tests.** Validation rules (section 4.3) with deliberately broken packs; the compiled hash is stable.
4. **Rule tests, one per rule R1 to R9 and M1 to M3,** each with an accepting and a rejecting case; every error code is reachable.
5. **Property tests.** For random legal play over many seeds: at most two cards per party per seat and distinct card numbers; each of the 86 copies is in exactly one place; one pickup per turn (two on the first); at most one hand-to-board move; happy cards only in target seats and never two in one seat; round and turn counters advance correctly; the game always reaches `finished`.
6. **Determinism and replay.** Same inputs give the same SoP hashes; `verifyRecord` reproduces every hash and the results; canonical JSON is stable under key reordering.
7. **Legality agreement.** Every candidate turn produced by the candidate generator is accepted by `applyTurn`; sampled illegal turns are rejected with the right code.
8. **Durable Object tests** (local stack): concurrent submissions (exactly one wins), stale and duplicate submissions, reconnect and `sync`, manifesto secrecy until the fifth submission, runner failover, bot fallback, sealing writes the right D1 rows, expiry alarm.
9. **Account tests:** one-time invite redemption under concurrency, expiry, rate limits, role changes taking effect immediately.
10. **Bot tests:** bots never return illegal turns; budgets are respected; the same seed and budget give the same choice; weights loader rejects mismatched feature version, pack hash or rules.
11. **Analysis tests:** the played move is always among the options; zero regret for the judge's own choice; stored scores reproduce on re-run; the metric calibration file is consistent.
12. **Performance checks:** one `applyTurn` inside the free CPU limit; analysis time for a standard game at the standard budget on a low-end laptop and a desktop; simulator throughput.
13. **Importer tests:** the legacy string importer on games 1 and 2.
14. **End-to-end:** five scripted clients (humans and a bot runner) play a full game through the local stack and agree on the final SoP hash.

---

## 15. Milestones

| # | Milestone | Done when |
|---|-----------|-----------|
| M0 | Pack | Pack compiled from the spreadsheet data with the owner's confirmed corrections (including card 14's new name); validation passes; hash fixed |
| M1 | Engine and scorer | All rule, golden and property tests pass; reproduces the spreadsheet on games 1 and 2 |
| M2 | Records and replay | `verifyRecord` works; legacy importer works; command-line replay of any record |
| M3 | Baseline bots and simulator | B0 bots complete thousands of seeded games in Node with no errors; run summaries produced; throughput measured |
| M4 | Backend and client skeleton | Local stack: accounts and invites, lobby, a five-client game, sealing and records; CPU per turn measured; local-stack assumption verified |
| M5 | Live site | Deployed to GitHub Pages and Cloudflare; friends play a full game online; backups and monitoring in place |
| M6 | Heuristic bot | B1 plays sensibly, runs in the browser runner; registry and static bot loading work; the Workshop's package, verify and register menus work |
| M7 | Analysis | Judge, per-decision regret, analysis files, local and official analysis, calibration of `regret-v1`, per-player graphs |
| M8 | Search bot | B2 beats B1 in seeded arena matches |
| M9 | Learned evaluator | Dataset, training, SWNN export and loading; B3 beats B2; promotion process exercised |
| M10 | Ratings and extras | Rating model; leaderboards; replay polish; optional upload route; party allocation; difficulty levels; pass-the-parcel (asynchronous) games; phone layouts; paid-plan move if needed |

Each milestone leaves a working system. M0 to M3 need no network and no machine learning and form the foundation.

---

## 16. Decisions confirmed and items to verify

All previously open questions are now decided (the owner confirmed every default on 19 December 2026).

### 16.1 Confirmed decisions

- Card 14 is "Scrap the third runway at Heathrow"; both happy cards may be placed in one turn; the judging objective is expected seats won (D18, D20, D21).
- One live game per account; hosting permission by admin setting (admins only for now); pass-the-parcel games later (D22, section 7.9).
- Addresses and devices: `https://jacobtherox.github.io/swingometer/` and `https://swingometer-server.jacobtherox.workers.dev`; desktop only; modern design (D23, D24).
- Login by account key; Durable Objects with WebSockets; bots as static files packaged by the Workshop; bots in official games at the admin's discretion with an admin runner (D25 to D28).
- Defaults confirmed (D29): status label `TIE` when no party has positive votes; rounds 1 to 15 with 7 to 10 offered prominently; PDF card names authoritative apart from card 14 (including the euro sign shown as the pound symbol on card 18); spectators read-only, up to five, with the game code; abandoned games not kept; lobby expiry 24 hours and in-play expiry 7 days; decision weights (1, 1, 2, 3) and the random-bot calibration target of about 0.1 as starting values; wordmark-only branding; British English and UK date format.

### 16.2 To verify during the build

These are assumptions about the platform or measurements that cannot be settled on paper. Each has a milestone.

| # | Item | Milestone |
|---|------|-----------|
| V1 | One `applyTurn` (including hashing) fits inside the free plan's 10 ms CPU limit in the Durable Object; if not, move to the paid plan or reduce work per turn | M4 |
| V2 | Cloudflare's local development tooling emulates the Worker, Durable Objects and D1 well enough for the local stack and tests | M4 |
| V3 | Real request, row and duration usage per game on the free tier matches the estimates in section 3.6 | M5 |
| V4 | What abuse protection the free plan offers for the public Worker URL, and enabling it | M5 |
| V5 | GitHub Pages limits (size, bandwidth) are comfortable for the site, packs, bots and weights | M5 |
| V6 | Browser analysis time for a standard game at the standard budget on a low-end laptop | M7 |
| V7 | Calibration of `regret-v1` (`ρ_random`) and the decision weights | M7 |
| V8 | Simulator throughput and the arena sample size needed for promotion decisions | M3, M8 |
| V9 | Feature version 1 and the network size are adequate (calibration and log-loss on held-out games) | M9 |
| V10 | Free-tier terms remain as in section 3.5 (re-check before launch and periodically) | M5 onwards |

---

## Appendix A: golden table `V[card][seat]`

Computed from the pack data in sections 4.5 and 4.6 (card scores times seat weights). The engine must reproduce every value exactly. Seats are numbered 0 to 9 across the top.

| Card | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|-----:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 4 | 14 | 2 | 14 | 18 | 4 | 16 | 4 | 16 | 8 |
| 2 | -5 | -5 | -2 | -1 | -3 | -4 | -3 | 0 | -3 | 0 |
| 3 | 0 | -3 | -3 | -3 | -1 | 0 | 2 | -4 | -4 | -4 |
| 4 | -2 | -1 | 5 | 3 | -3 | -2 | -2 | 6 | 0 | 6 |
| 5 | 10 | 10 | 4 | 2 | 6 | 8 | 6 | 0 | 6 | 0 |
| 6 | -1 | -5 | -8 | -6 | -2 | -1 | 0 | -8 | -5 | -8 |
| 7 | 2 | 15 | -7 | 5 | 11 | -2 | -2 | -12 | 10 | -12 |
| 8 | -7 | -8 | -3 | -2 | -6 | -6 | -5 | 0 | -5 | 0 |
| 9 | -2 | -2 | -4 | 8 | -4 | -2 | 4 | -4 | 2 | 0 |
| 10 | 4 | 7 | 11 | 5 | 3 | 4 | 1 | 8 | 4 | 7 |
| 11 | 1 | 6 | 11 | 8 | 2 | 1 | 0 | 11 | 6 | 11 |
| 12 | 9 | -2 | 6 | -3 | 6 | 3 | -2 | 3 | -4 | 1 |
| 13 | -4 | 3 | -8 | 1 | 0 | -7 | -7 | -9 | 2 | -9 |
| 14 | -2 | 3 | -1 | 8 | 6 | -2 | 7 | 3 | 7 | 6 |
| 15 | 7 | 6 | 2 | 2 | 9 | 13 | 10 | 6 | 4 | 0 |
| 16 | 14 | 0 | 16 | 2 | 8 | 14 | 12 | 14 | 0 | 14 |
| 17 | 9 | -1 | 6 | 0 | 6 | 3 | -1 | 3 | -2 | 2 |
| 18 | 4 | 12 | -2 | 4 | 10 | 2 | 2 | -6 | 8 | -6 |
| 19 | -6 | 0 | -4 | -2 | -4 | -2 | 0 | -2 | 0 | -2 |
| 20 | -12 | -13 | -5 | -3 | -9 | -10 | -8 | 0 | -8 | 0 |
| 21 | 13 | 12 | 5 | 2 | 6 | 10 | 7 | 0 | 7 | 0 |
| 22 | 3 | -1 | 2 | -2 | 2 | 1 | -1 | 1 | -2 | 0 |
| 23 | 2 | -1 | 6 | -5 | 2 | 6 | 1 | 10 | -4 | 3 |
| 24 | 10 | 9 | 3 | 3 | 13 | 18 | 14 | 8 | 6 | 0 |
| 25 | -4 | 0 | 0 | 0 | -4 | -12 | -8 | -8 | 0 | 0 |
| 26 | 4 | 0 | 0 | 0 | 4 | 12 | 8 | 8 | 0 | 0 |
| 27 | 8 | 18 | 10 | 10 | 14 | 8 | 4 | 8 | 16 | 8 |
| 28 | 2 | 6 | 4 | 4 | 4 | 2 | 0 | 4 | 6 | 4 |
| 29 | -3 | -14 | -21 | -16 | -6 | -3 | 0 | -21 | -14 | -21 |
| 30 | 6 | -2 | 4 | -4 | 4 | 2 | -2 | 2 | -4 | 0 |
| 31 | 11 | 1 | 2 | -8 | -8 | 7 | -2 | -4 | -5 | -6 |
| 32 | 8 | 17 | 19 | 14 | 12 | 8 | 8 | 15 | 13 | 15 |
| 33 | 3 | -2 | 1 | -6 | -6 | 2 | -5 | -2 | -5 | -4 |
| 34 | -9 | -6 | -3 | 0 | 0 | -6 | -3 | 0 | -3 | 0 |
| 35 | 0 | 2 | 6 | 4 | 0 | 0 | 0 | 6 | 2 | 6 |
| 36 | -7 | 6 | 1 | 13 | 13 | -4 | 6 | 7 | 12 | 10 |
| 37 | 8 | 0 | 7 | 2 | 5 | 5 | 3 | 5 | 0 | 5 |
| 38 | 6 | -3 | 11 | -1 | 1 | 10 | 10 | 12 | -2 | 12 |
| 39 | -7 | -3 | -2 | 1 | 3 | -4 | -1 | 0 | -1 | 0 |
| 40 | 7 | 3 | 2 | -1 | -3 | 4 | 1 | 0 | 1 | 0 |
| 41 | 2 | 9 | 1 | 10 | 12 | 2 | 11 | 3 | 11 | 6 |
| 42 | 6 | -1 | 3 | -12 | -6 | 6 | -9 | -5 | -9 | -10 |
| 43 | 1 | -1 | 0 | -1 | -3 | 0 | -1 | 0 | -1 | 0 |

---

## Appendix B: example submissions and responses

Turn (a bot seat, submitted by the runner):

```json
{"t":"submit_turn","game":"K7Q2XM","base":"sha256:9f2c…","pos":[3,3],"party":"LIB","as":"LIB",
 "pickup":["22a"],"board":{"1":["7b","9a"],"7":["16a"]},"happy":{}}
```

Accepted:

```json
{"t":"accepted","version":13,"hash":"sha256:41ab…"}
```

Rejected (the second copy of card 7 in the same seat, rule R4):

```json
{"t":"rejected","code":"E_SAME_CARD_IN_SEAT","message":"A party may not hold both copies of one card in the same seat."}
```

Manifesto:

```json
{"t":"submit_manifesto","game":"K7Q2XM","base":"sha256:77de…","party":"GRN","cards":[4,11,27,32]}
```

Status broadcast while waiting:

```json
{"t":"manifesto_status","submitted":["LAB","GRN"]}
```

---

## Appendix C: D1 schema (version 1)

```sql
CREATE TABLE players (
  id            TEXT PRIMARY KEY,                       -- 'p_' + 12 hex
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role          TEXT NOT NULL DEFAULT 'player',         -- 'player' | 'admin'
  disabled      INTEGER NOT NULL DEFAULT 0,
  can_host      INTEGER NOT NULL DEFAULT 0,             -- used when host_policy = 'allowlist'
  created       INTEGER NOT NULL,                       -- unix ms
  games_played  INTEGER NOT NULL DEFAULT 0,
  official_games INTEGER NOT NULL DEFAULT 0,
  firsts        INTEGER NOT NULL DEFAULT 0,             -- games finished in (shared) first place
  seats_won_total INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE credentials (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  kind      TEXT NOT NULL,                              -- 'account_key' now; 'password' later
  hash      TEXT NOT NULL,                              -- hex SHA-256 of the key (account_key)
  params    TEXT,                                       -- JSON for slow hashes later
  updated   INTEGER NOT NULL
);

CREATE TABLE invites (
  id         TEXT PRIMARY KEY,                          -- hex SHA-256 of the invite key
  created_by TEXT NOT NULL,
  created    INTEGER NOT NULL,
  expires    INTEGER NOT NULL,
  used_by    TEXT,
  used_at    INTEGER,
  note       TEXT
);

CREATE TABLE reset_codes (
  id         TEXT PRIMARY KEY,                          -- hex SHA-256 of the code
  player_id  TEXT NOT NULL,
  created    INTEGER NOT NULL,
  expires    INTEGER NOT NULL,
  used_at    INTEGER
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,                               -- 'host_policy'
  value TEXT NOT NULL
);
INSERT INTO settings (key, value) VALUES ('host_policy', 'admins');   -- admins | allowlist | anyone

CREATE TABLE active_membership (
  player_id TEXT PRIMARY KEY REFERENCES players(id),    -- one live game per account
  game_code TEXT NOT NULL,
  since     INTEGER NOT NULL
);

CREATE TABLE games (
  code          TEXT PRIMARY KEY,
  host          TEXT NOT NULL,
  status        TEXT NOT NULL,                          -- lobby | campaign | manifesto | finished | abandoned
  pack_id       TEXT NOT NULL,
  pack_hash     TEXT NOT NULL,
  params        TEXT NOT NULL,                          -- JSON
  created       INTEGER NOT NULL,
  finished      INTEGER,
  official      INTEGER NOT NULL DEFAULT 0,
  approved_by   TEXT,
  approved_at   INTEGER,
  results_hash  TEXT,
  summary       TEXT,                                   -- JSON: seats won per party, winners, lineup
  record        TEXT                                    -- JSON sealed record (finished games only)
);
CREATE INDEX games_host_status ON games(host, status);

CREATE TABLE participation (
  player_id TEXT NOT NULL,
  game_code TEXT NOT NULL,
  party     TEXT NOT NULL,
  finished  INTEGER NOT NULL,
  seats_won INTEGER NOT NULL,
  place     INTEGER NOT NULL,                           -- 1 = first; ties share a place
  PRIMARY KEY (player_id, game_code)
);
CREATE INDEX participation_player ON participation(player_id, finished DESC);

CREATE TABLE analysis (
  game_code TEXT NOT NULL,
  bot       TEXT NOT NULL,                              -- 'evaluator@1.0'
  metric    TEXT NOT NULL,                              -- 'regret-v1'
  official  INTEGER NOT NULL DEFAULT 0,
  created   INTEGER NOT NULL,
  data      TEXT NOT NULL,                              -- JSON analysis file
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
  status      TEXT NOT NULL,                            -- released | retired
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
```

(A `ratings` table is added with the rating model in milestone M10.)

---

## Appendix D: glossary

| Term | Meaning |
|------|---------|
| SoP | State of play: the JSON document describing every card's position, the position in the game, and everything needed to score and verify it |
| Copy | One of the two physical copies of a policy card (`14a`, `14b`) |
| Seat | A constituency, numbered 0 to 9 |
| Tally | Campaign votes accumulated by a party for a card in a seat |
| Manifesto | The set of card numbers a party keeps at the debate |
| FRS | Fiscal responsibility score of a seat (0 to 5); also the add-on that rewards or penalises the manifesto budget |
| Runner | The connected browser that computes the bot seats' turns |
| Official game | A sealed game verified and approved by an admin account; only these feed rankings |
| Regret | The shortfall in the judge's estimated objective between the best option and the option played |
| Pack | The scenario data: issues, parties, seats, cards and parameters |
