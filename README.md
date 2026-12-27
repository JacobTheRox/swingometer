# Swingometer v1.2 (milestones M0 to M4)

A faithful, testable digital version of the Swingometer political-science board game: scenario pack, rules engine and scorer, game records with replay, baseline bots, simulator, **the server** (Cloudflare Worker, one Durable Object per game, D1) and **the website** with opinion polls. Putting it online is milestone M5: see **`setup.md`**.

## Quick start

```
npm ci
npm run typecheck
npm test                       # 148 tests, then 49 server tests inside Cloudflare's local runtime
npm run pack                   # compile packs/uk2024 -> pack.bundle.json
npm run worker:dev             # creates the local tables, then runs the server on http://127.0.0.1:8787 (see setup.md section 2)
npm run admin:bootstrap -- yourname --apply local     # creates your administrator in the local database
npm run web:dev                # the website on http://localhost:5173
npm run e2e                    # five scripted clients play full games through the running local server
npm run sim -- --games 1000 --seed 1 --lineups lineups/mixed.json --out data/sim/run-0001
npm run legacy -- game.csv     # score a spreadsheet export and list rule problems
npm run preview:polls          # render the poll screen to /tmp/polls/*.png
```

Requires Node 22 (tested on 22 only). Cloudflare's local runtime does not exist for Windows on ARM: see `setup.md` section 0.1 before installing there.

## Layout

| Path | Contents |
|------|----------|
| `packs/uk2024/` | CSV sources, `pack.json`, compiled `pack.bundle.json` (hash `sha256:a8019e4a…`) |
| `packages/engine` | Pure TypeScript: types, canonical JSON, SHA-256, pack validation, `newGame`, `applyTurn`, `applyManifesto`, `revealAndFinish`, scoring, `liveScores`, records, `verifyRecord` |
| `packages/pack` | CSV to bundle compiler and CLI |
| `packages/bots` | Bot interface, mulberry32, exact arrangement solver, `random@1.0` and `greedy@1.0` |
| `packages/sim` | Simulator, summaries, replay tool, benchmark, spreadsheet-export checker |
| `packages/worker` | The server: routes, `GameRoom` and `RateLimiter` Durable Objects, D1 migrations, bootstrap, end-to-end and backup scripts |
| `packages/web` | The website: screens, opinion-poll screen, turn editor, bot runner, themes |
| `docs/` | The specification (v0.2 r3), `AMENDMENTS.md` (owner-directed changes, including the opinion polls), `GAP_REPORT.md`, `CHANGELOG.md` |
| `lineups/` | Example lineup files for the simulator |

## Engine in brief

```ts
const pack = loadPack(bundleJson);
let sop = newGame(pack, params, seats, rngSeed, "K7Q2XM");
const r = applyTurn(pack, sop, { game, base: sop.hash, pos: sop.next, party, pickup, board, happy });
if (r.ok) sop = r.value; else console.log(r.code, r.message);
// after the last round: applyManifesto for each party, then revealAndFinish(pack, sop, manifestos)
const check = verifyRecord(pack, record);   // replays every entry and checks every hash
```

All rule arithmetic is integer arithmetic; the engine has no I/O, clock or global state.

## Status against the milestones

| Milestone | State |
|-----------|-------|
| M0 Pack | Done |
| M1 Engine and scorer | Done; oracle covers one supplied game (41/50 as exported, 49/50 with the sheet's fiscal row) |
| M2 Records and replay | Done, including the legacy importer |
| M3 Baseline bots and simulator | Done |
| M4 Backend and client skeleton | Done: accounts, invites, lobby, five-client game, sealing and records, the website, opinion polls, light and dark themes. Local stack verified (V2); per-move CPU is measured in Node and must be confirmed on Cloudflare (V1) |
| M5 Live site | Yours: follow `setup.md` |
| M6 onwards | Not started |

Version 1.2 adds the turn timer, ranked games and the redesigned play screen and Board (`docs/AMENDMENTS.md`, P3 to P5).

See `docs/GAP_REPORT.md` for the audit, the owner decisions and (section 6) the conventions chosen in M4.
