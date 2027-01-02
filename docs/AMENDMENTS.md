# Owner-directed amendments to specification v0.2 revision 3

Each amendment supersedes the cited text. Where the original specification is silent or ambiguous, the definition here is the one the code implements. The original file is kept unchanged in `swingometer_design_v0.2r3.md`.

## P1. Opinion polls replace the results display (supersedes 2.7 as a display, 2.8 and the Results screen of 8.2)

Directed by the owner on 20 December 2026. The scoring rules (2.5 to 2.7: tallies, annulment, policy, fiscal, ties, TIE label) are unchanged; what changes is how the game is *shown*.

### Polls

At the end of each round a new opinion poll appears. Poll *k* (*k* = 0 to N, with N the number of rounds) gives the provisional votes after *k* completed rounds:

    P_k(p, s) = (tally of every card of p in seat s over rounds 1..k) + (happy tally of p in s after k rounds)

This is the live score of 2.8: nothing is annulled and there is no policy or fiscal term. Poll 0 is the start of the game: every figure is 0 and every seat's label is `TIE`. A player sees polls 0 to the number of completed rounds only; the current round's moves are not polled.

When the game has finished there is one further step, **Result** (step N + 1), showing the actual final votes (2.7, with manifestos, policy and fiscal terms) and the final labels. A game still in the manifesto stage shows no Result.

### Which parties are drawn in a seat

A party has a *relation* to a seat at poll *k* if it is one of the seat's two main contenders (always), or it has held a card on its board in that seat in any round up to *k*, or it has a happy card placed in that seat in a round up to *k*. A party with no relation to a seat has no bar and no arrow there. Relation never lapses once gained.

### Status labels

The bar at the bottom shows each seat's label for the displayed step, computed by 2.7's rule from that step's votes (`TIE`, or `TILT`, `LEAN`, `LIKELY`, `SAFE` followed by the leader's code). A `TIE` label is grey, so all ten are grey at poll 0. Each label sits beneath its seat's name.

### Status label colours

A label chip takes its colour from the leader's party and fades towards the TIE grey as the seat becomes less safe: SAFE keeps 100% of the party colour, LIKELY 75%, LEAN 50%, TILT 25%; `TIE` is the plain grey. Text on a chip is black or white, whichever reads better. The grey belongs to the current theme, so in dark mode seats fade towards a dark grey. (Added 21 December 2026.)

### Votes view and Change view

Default: **Votes**. Each seat is a bar chart of its related parties' votes with the number written on each bar; negative votes hang below the zero line.

**Change** replaces each bar with a vertical line with an arrowhead (up for a gain, down for a loss) showing the change from the previous poll: Δ_k(p, s) = P_k(p, s) − P_{k−1}(p, s). Each party moves once per round (one turn), so "per turn" and "per round" are the same quantity. Happy cards are included. For poll 0 there is no change. For the Result step the arrows show the **manifesto swing**, Result − poll N, and are labelled as such.

### Lead measure (Change view)

For a seat at poll *k* ≥ 1, let A be the party with most votes and B the second (ties by turn order). The lead is d = P_k(A) − P_k(B) and its rate of change per round is r = Δ_k(A) − Δ_k(B) (the change in the lead since the previous poll between the same two parties). If r < 0, B is catching up and the number of rounds until B overtakes at the current rate is floor(d / −r) + 1; if r ≥ 0, B is falling away or level and the figure is not shown (it would be infinite). The measure is shown only where at least two parties are related to the seat, and not at poll 0 or on the Result step.

### Controls

- A top-left menu [Votes] [Change], default Votes; the choice, hidden seats and the current step persist while stepping.
- Top-left **[−1]** and top-right **[+1]** move between steps and update the label bar.
- Each seat has an eye button: it hides the seat and the remaining seats are laid out again to fill the screen, becoming larger. Hidden seats wait in a rail at the side; their eye brings them back.
- Double-clicking a seat shows that seat alone (every other seat goes to the rail).

### Implementation

`pollSeries(pack, sop)` in the engine returns every available step with votes, change, relation, label and lead measure; the website only draws it. Checks: poll *k* equals `liveScores` after *k* rounds; the last poll equals the live score of the full game; the Result step equals `results`.

## P2. Light and dark themes (new, 21 December 2026)

The whole website has a light and a dark theme. The top bar's theme button cycles **automatic** (follows the device), **light** and **dark**; the choice is remembered in the browser. The poll screen uses the matching palette and redraws when the theme changes.

## P3. Turn timer, late pickups and the poll pause (version 1.2, directed by the owner)

- Each human turn has a time limit (the host's setting). If it expires, the player **places no card**: the board is unchanged, no happy card is placed, and the turn passes. The pickup is still owed: two cards if it was the party's first turn, otherwise one.
- The owed pickup may be made late, at any time before the party's next turn. If it has not been made by then, the server picks at random. Debts still open when play ends are settled the same way before manifestos.
- After the last party of a round (GRN) has moved, a **poll pause** follows: everyone is shown the opinion poll and nobody may move. Then play returns to LAB (or goes to manifestos after the last round). A late pickup is allowed during the pause.
- Bot seats have no clock.
- Engine: `applyTimeout`, `applyLatePickup`, `autoPickCopies`; the SoP carries `pending`; records have `timeout`, `pickup` and `auto_pickup` entries. The "random" choice is derived from the game's seed and version, so a replay reproduces and checks it.

## P4. Ranked and unranked games (version 1.2, directed by the owner)

- A game is created as ranked or unranked, and cannot be changed afterwards. The kind, rounds and time per turn are shown to anyone joining, and joining a ranked game asks for confirmation.
- Ranked: **7 or 10 rounds**, and **30 s, 1, 2 or 3 minutes** a turn. The server enforces this.
- Chosen by the build so that ranked results are comparable (owner to confirm): standard scoring settings, and a fixed 30-second poll pause.
- Unranked: any number of rounds (1 to 15), scoring settings, and timers, including none.
- Not yet built: evaluation against a bot version, ratings and rankings. `games.ranked` and the record header `ranked` are stored so that finished games can be evaluated later.

## P5. Play screen and Board (version 1.2, directed by the owner)

- Pick-up area: each card shows its cost and issue scores; hovering shows its votes per round in every constituency. Two copies are drawn as a pile of two; with both taken the slot is empty. Sorting by number, cost or any issue, in either direction. The Eurozone card is shown in euros.
- Happy cards sit beside the hand, behind a divider, edged in the party's colour, and are placed like other cards. Cards can be dragged or clicked; impossible constituencies are greyed out.
- "All tables" is replaced by **Board**, before "Opinion polls": five rows by twenty columns, two per constituency. First column: the first-named party's two card spaces, the name, the second party's two. Second column: happy-card spaces top and bottom around one third-party space.
- Opinion polls: nothing is written for a seat in which nothing has happened; status chips become **lighter** (not greyer) from SAFE to TILT (100%, 72%, 48%, 26% party colour over a pale tint).

## P6. Heuristic bot (amends 9.7)
- Owner: a happy card is not committed early; placing is weighed against waiting, and both may be placed in one turn.
- Owner: a struggling bot consolidates rather than branching out. The build limits it to two to four seats (three in rounds 1 and 2).
- Builder's choice, awaiting approval: turns are scored by expected seats plus a margin term (0.3); denial weight 0.5; uncertainty figures set by hand.

## P7. Analysis score (amends 10.4)
- Owner: analysis rests on relative performance; a player who plays nothing must not score well.
- Builder's choice, awaiting approval: metric `capture-v2-provisional` = weighted (achieved - doing nothing) / (best - doing nothing), limited to 0..1. Manifesto weight 1. The judge is the heuristic bot. It replaces exp(-k x mean regret).

## P8. Party name
- Owner: "Liberal Democrats". Applied when the site loads the pack, so the pack hash is unchanged.

## P9. Owner decisions, 2 January 2027
- Ranked games are for real players only. A timed-out turn is judged as a poor move. An administrator chooses the analysis bot. P6 and P7 are approved.

## P10. Search bot (amends 9.8), builder's choices
- Rollouts use a greedy policy with 25% random turns, not B1, for speed. Four candidates, three rollouts each. As analysis bot it scores whole turns.
