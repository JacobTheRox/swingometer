import { budgetOf, cardNo, copiesIn, describeGame, heldCardNos, liveScores, pollSeries, validateManifesto } from "@swingometer/engine";
import type { CopyId, Party } from "@swingometer/engine";
import { cardFace, hideInfo, miniCard, sortCards, withInfo } from "../cards";
import type { SortKey } from "../cards";
import { h } from "../dom";
import { draggable, dropZone } from "../logic/dnd";
import { TurnDraft } from "../logic/turnEditor";
import { labelColour, LIGHT, textOn } from "../polls/screen";
import { partyPill, signed } from "../ui";
import { boardView } from "./board";
import type { GameController } from "./gameController";
import { timerDial } from "./timer";

const TAB_NAMES = { play: "Play", board: "Board", polls: "Opinion polls" } as const;

export function playView(c: GameController): HTMLElement {
  hideInfo();
  const sop = c.sop!, pack = c.pack, me = c.myParty, ui = c.ui;
  const turnParty = sop.status === "campaign" && sop.next ? pack.partyAtTurn(sop.next[1]) : null;
  const seated = !!me && c.lobby!.seats[me]?.kind === "human";
  const paused = c.clock?.phase === "poll";
  const mine = seated && turnParty === me && !paused;
  const partyName = (q: Party) => pack.parties.find((p) => p.code === q)!.name;

  const title = paused ? "Study the poll" : sop.status !== "campaign" ? "Manifestos" : mine ? "Your turn" : `${partyName(turnParty!)} to move`;
  const sub = sop.status === "campaign" ? `Round ${sop.next![0]} of ${sop.params.rounds} \u00b7 turn ${sop.next![1]} of 5` : "Choose what you stand for";
  const colour = turnParty && !paused ? pack.parties.find((p) => p.code === turnParty)!.colour : undefined;
  const bar = h("div", { class: `hud${mine ? " mine" : ""}`, style: colour ? `--turn:${colour}` : "" },
    timerDial(c),
    h("div", { class: "hud-turn" }, h("div", { class: "hud-title" }, title), h("div", { class: "hud-sub" }, sub)),
    h("div", { class: "hud-you" }, me ? h("span", null, "You are ", partyPill(pack, me)) : h("span", { class: "muted" }, "Watching"),
      h("span", { class: `badge${c.lobby!.ranked ? " ranked" : ""}`, title: describeGame(c.lobby!.ranked, sop.params.rounds, c.lobby!.timer) }, c.lobby!.ranked ? "Ranked" : "Unranked"),
      c.isRunner ? h("span", { class: "notice small" }, "You are running the bots: keep this tab open") : null,
      c.hasBots && !c.lobby!.runner && me ? h("button", { on: { click: () => c.act({ t: "runner_claim" }) } }, "Run the bots") : null,
      c.conn !== "open" ? h("span", { class: "err" }, c.conn === "reconnecting" ? "Reconnecting\u2026" : "Disconnected") : null),
    h("div", { class: "tabs hud-tabs", role: "tablist" }, (["play", "board", "polls"] as const).map((t) => h("button", { class: ui.tab === t ? "on" : "", role: "tab", "aria-selected": String(ui.tab === t), on: { click: () => { ui.tab = t; ui.tabBeforePoll = null; c.changed(); } } }, TAB_NAMES[t]))),
    c.isHost ? h("button", { class: "link danger", on: { click: () => { if (confirm("Abandon this game for everyone?")) c.act({ t: "abandon" }); } } }, "Abandon") : null);

  let body: HTMLElement;
  if (ui.tab === "board") body = boardView(c);
  else if (sop.status === "manifesto") body = manifestoView(c);
  else if (seated) body = turnView(c, mine);
  else body = h("div", { class: "card muted" }, "You are watching. Use \u201cBoard\u201d or \u201cOpinion polls\u201d to follow the game.");
  const note = c.notice ? h("div", { class: "notice", style: "margin:.6rem 1rem" }, c.notice) : null;
  return h("div", { class: "game" }, bar, note, h("main", { class: "wide" }, body));
}

// ---- a turn --------------------------------------------------------------------------------------------------------

function turnView(c: GameController, mine: boolean): HTMLElement {
  const sop = c.sop!, pack = c.pack, me = c.myParty!, ui = c.ui;
  // keep what was planned while waiting; start afresh once one's own turn has been taken
  if (!ui.draft || ui.draft.party !== me) { ui.draft = new TurnDraft(pack, sop, me); ui.draftVersion = sop.version; }
  else if (ui.draftVersion !== sop.version) {
    const wasMine = !!ui.draft.sop.next && pack.partyAtTurn(ui.draft.sop.next[1]) === me;
    const stillMine = !!sop.next && pack.partyAtTurn(sop.next[1]) === me;
    ui.draft = wasMine && !stillMine ? new TurnDraft(pack, sop, me) : ui.draft.rebase(sop);
    ui.draftVersion = sop.version; ui.swapSeat = null;
  }
  const d = ui.draft;
  const owed = sop.pending?.[me] ?? 0;
  if (!owed) ui.late = [];
  const myColour = pack.parties.find((p) => p.code === me)!.colour;
  const isHappy = (id: string | null) => !!id && pack.happyById.has(id);
  const fail = (e: { message: string } | null) => { ui.error = e?.message ?? ""; if (!e) { ui.selected = null; ui.swapSeat = null; } c.changed(); };
  const select = (id: string) => { ui.selected = ui.selected === id ? null : id; ui.swapSeat = null; ui.error = ""; c.changed(); };
  const fits = (id: string, seat: number) => (isHappy(id) ? d.canPlaceHappy(id, seat) : d.canPlace(id, seat));
  const putOn = (id: string, seat: number, swapOut?: CopyId) => fail(isHappy(id) ? d.placeHappy(id, seat) : d.drop(id, seat, swapOut));
  const grip = <T extends HTMLElement>(el: T, kind: "card" | "happy", id: string, from: "pile" | "hand" | "seat") => draggable(el, { kind, id, from }, c, (s) => fits(id, s));

  const labels = pollSeries(pack, sop).at(-1)!.seats.map((s) => s.label);
  const seatTile = (s: number) => {
    const seat = pack.seats[s];
    const cards = d.board[s] ?? [];
    const happyHere = pack.happyOf[me].filter((id) => (sop.happy[id]?.[0] ?? d.happy[id]) === s);
    const no = !!ui.selected && !fits(ui.selected, s);
    const label = labels[s];
    const chip = labelColour(label, (q) => pack.parties.find((p) => p.code === q)?.colour, LIGHT.tint, LIGHT.grey);
    const colourOf = (q: Party) => pack.parties.find((p) => p.code === q)!.colour;
    const slot = (i: number) => {
      const cp = cards[i];
      if (!cp) return h("div", { class: "slot" });
      const el = withInfo(miniCard(pack, cardNo(cp), me), pack, cardNo(cp), me);
      if (ui.selected === cp) el.classList.add("sel");
      el.tabIndex = 0;
      el.addEventListener("click", (e) => { e.stopPropagation(); if (ui.selected && ui.selected !== cp && !isHappy(ui.selected) && cards.length >= 2) putOn(ui.selected, s, cp); else select(cp); });
      grip(el, "card", cp, "seat");
      dropZone(el, c, (p) => p.kind === "card" && p.id !== cp && d.clone().drop(p.id, s, cp) === null, (p) => putOn(p.id, s, cp));
      return el;
    };
    const tile = h("div", { class: `seat2${pack.targets[me].includes(s) ? " target" : ""}${no ? " no" : ""}${ui.selected && !no ? " yes" : ""}`, "data-seat": s, style: `--l:${colourOf(seat.left)};--r:${colourOf(seat.right)}`, on: { click: () => {
      if (!ui.selected) return;
      if (no) return;
      if (!isHappy(ui.selected) && cards.length >= 2 && !cards.includes(ui.selected)) { ui.swapSeat = s; c.changed(); return; }
      putOn(ui.selected, s);
    } } },
      h("div", { class: "seat-head" }, h("b", null, seat.name), h("span", { class: "status", style: `background:${chip};color:${label === "TIE" ? LIGHT.greyText : textOn(chip)}` }, label)),
      h("div", { class: "seat-sub" }, `${seat.left} v ${seat.right} \u00b7 fiscal ${seat.frs}`),
      h("div", { class: "slots" }, slot(0), slot(1)),
      ui.swapSeat === s ? h("div", { class: "swap-hint" }, "Full: click the card to swap out") : null,
      happyHere.map((id) => {
        const placed = !!sop.happy[id];
        const el = h("button", { class: `happy-token${placed ? "" : " draft"}`, style: `--edge-colour:${myColour}`, title: placed ? `${pack.happyById.get(id)!.name} (round ${sop.happy[id]![1]})` : "Click to take back", on: { click: (e) => { e.stopPropagation(); if (!placed) { d.unplaceHappy(id); c.changed(); } } } }, "\u263a happy");
        if (!placed) grip(el, "happy", id, "seat");
        return el;
      }));
    dropZone(tile, c, (p) => fits(p.id, s), (p) => {
      if (p.kind === "card" && (d.board[s]?.length ?? 0) >= 2 && d.seatOf(p.id) !== s) { ui.selected = p.id; ui.swapSeat = s; c.changed(); return; }
      putOn(p.id, s);
    });
    return tile;
  };

  // ---- hand and happy cards
  const hand = d.hand;
  const unplaced = pack.happyOf[me].filter((id) => !sop.happy[id] && d.happy[id] === undefined);
  const handCard = (cp: CopyId) => {
    const el = withInfo(cardFace(pack, cardNo(cp), { party: me, selected: ui.selected === cp, ribbon: d.pickup.includes(cp) ? "new" : undefined }), pack, cardNo(cp), me);
    el.tabIndex = 0;
    el.addEventListener("click", () => select(cp));
    return grip(el, "card", cp, "hand");
  };
  const happyCard = (id: string) => {
    const el = h("div", { class: `pc happy-card${ui.selected === id ? " sel" : ""}`, style: `--edge-colour:${myColour}`, tabIndex: 0, "data-happy": id, on: { click: () => select(id) } },
      h("div", { class: "happy-face" }, "\u263a"), h("div", { class: "pc-name" }, pack.happyById.get(id)!.name), h("div", { class: "happy-note" }, `+${sop.params.happy_value} votes every round`));
    return grip(el, "happy", id, "hand");
  };
  const handPanel = h("section", { class: "panel hand-panel" },
    h("header", null, h("h3", null, "Your hand"), h("span", { class: "muted small" }, "Drag a card, or click it and then a constituency")),
    h("div", { class: "hand-row" },
      h("div", { class: "hand-cards" }, hand.length ? hand.map(handCard) : h("p", { class: "muted" }, "No cards yet.")),
      h("div", { class: "vbar", "aria-hidden": "true" }),
      h("div", { class: "hand-happy" }, unplaced.length ? unplaced.map(happyCard) : h("p", { class: "muted small" }, "Both happy cards are on the board."))),
    ui.selected && d.seatOf(ui.selected) !== null ? h("button", { on: { click: () => { d.unplace(ui.selected!); ui.selected = null; c.changed(); } } }, "Return the selected card to your hand") : null);
  dropZone(handPanel, c,
    (p) => (p.kind === "card" && (p.from === "seat" || (p.from === "pile" && !owed))) || (p.kind === "happy" && p.from === "seat"),
    (p) => { if (p.kind === "happy") { d.unplaceHappy(p.id); c.changed(); } else if (p.from === "seat") { d.unplace(p.id); ui.selected = null; c.changed(); } else fail(d.togglePickup(p.id)); });

  const pile = pilePanel(c, d, mine, owed);

  // ---- ending the turn
  const check = d.validate();
  const planned = d.pickup.length > 0 || d.entering.length > 0 || Object.keys(d.happy).length > 0;
  const end = h("button", { class: "primary end-turn", disabled: !mine || ui.busy || !check.ok, on: { click: () => { ui.busy = true; ui.error = ""; c.act({ t: "submit_turn", game: sop.game, base: sop.hash, pos: sop.next!, party: me, ...d.body() }); c.changed(); } } }, ui.busy ? "Sending\u2026" : "End turn");
  const hint = ui.error || (mine && planned && !check.ok ? check.message : "");

  return h("div", { class: "turn" },
    owed ? h("div", { class: "owed" }, h("b", null, `You owe ${owed === 2 ? "two pickups" : "a pickup"}. `), "Your time ran out, so no card was placed. Choose from the pile and press the button before your next turn, or one will be picked at random.") : null,
    h("div", { class: "seats" }, Array.from({ length: pack.seatCount }, (_, s) => seatTile(s))),
    h("div", { class: "dock" }, pile, handPanel),
    h("div", { class: "actions" }, end, h("button", { disabled: !planned && !ui.selected, on: { click: () => { d.reset(); ui.selected = null; ui.error = ""; ui.swapSeat = null; c.changed(); } } }, "Start again"),
      h("span", { class: hint ? "err" : "muted", role: "status" }, hint || (mine ? "" : "Plan ahead if you like; nothing is sent until your turn."))));
}

/** Every card as a pile of up to two; an empty slot once both copies have been taken. */
function pilePanel(c: GameController, d: TurnDraft, mine: boolean, owed: number): HTMLElement {
  const sop = c.sop!, pack = c.pack, me = c.myParty!, ui = c.ui;
  const inPile = new Map<number, CopyId[]>();
  for (const cp of copiesIn(sop, "P")) (inPile.get(cardNo(cp)) ?? inPile.set(cardNo(cp), []).get(cardNo(cp))!).push(cp);
  const chosen: CopyId[] = owed ? ui.late : d.pickup;
  const need = owed || d.need;

  const toggle = (cp: CopyId) => {
    if (owed) {
      if (ui.late.includes(cp)) ui.late = ui.late.filter((x) => x !== cp);
      else {
        const next = [...ui.late.filter((x) => !(owed === 2 && cardNo(x) === cardNo(cp))), cp];
        ui.late = next.slice(-owed);
      }
      ui.error = ""; c.changed(); return;
    }
    const e = d.togglePickup(cp);
    ui.error = e?.message ?? ""; ui.selected = null; c.changed();
  };

  const slot = (n: number) => {
    const all = inPile.get(n) ?? [];
    const picked = all.find((cp) => chosen.includes(cp));
    const left = all.filter((cp) => cp !== picked);
    const el = h("div", { class: `pile-slot${picked ? " picked" : ""}`, "data-n": n, "data-left": left.length });
    if (!all.length) { el.append(h("div", { class: "empty-slot", title: `Card ${n}: both copies are taken` }, `#${n}`)); return el; }
    const top = left[0] ?? picked!;
    if (left.length >= 2) el.append(h("div", { class: "pc pile-under", "aria-hidden": "true" }));
    const face = withInfo(cardFace(pack, n, { class: left.length ? "" : "ghost", ribbon: picked ? "picked" : undefined }), pack, n, me);
    face.tabIndex = 0;
    face.setAttribute("role", "button");
    face.addEventListener("click", () => toggle(picked ?? top));
    face.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(picked ?? top); } });
    if (left.length) draggable(face, { kind: "card", id: left[0], from: "pile" }, c, (s) => !owed && d.canPlace(left[0], s));
    el.append(face);
    return el;
  };

  const sortSelect = h("select", { "aria-label": "Sort the cards by", on: { change: (e) => { ui.sortKey = (e.target as HTMLSelectElement).value as SortKey; c.changed(); } } },
    [["number", "Card number"], ["cost", "Cost"], ...pack.issues.map((i) => [i.code, i.name])].map(([v, l]) => h("option", { value: v, selected: ui.sortKey === v }, l)));
  const direction = h("button", { title: "Reverse the order", on: { click: () => { ui.sortDir = ui.sortDir === 1 ? -1 : 1; c.changed(); } } }, ui.sortDir === 1 ? "Low \u2192 high" : "High \u2192 low");

  const order = sortCards(pack, pack.cards.map((x) => x.id), ui.sortKey, ui.sortDir);
  const lateButton = owed ? h("button", { class: "primary", disabled: ui.late.length !== owed || ui.busy, on: { click: () => { ui.busy = true; c.act({ t: "submit_pickup", game: sop.game, party: me, pickup: ui.late }); c.changed(); } } }, `Pick up now (${ui.late.length}/${owed})`) : null;
  const panel = h("section", { class: "panel pile-panel" },
    h("header", null, h("h3", null, "Pick up"), h("span", { class: "count" }, owed ? `owed: ${ui.late.length}/${owed}` : `${chosen.length}/${need} chosen`),
      h("span", { class: "spacer" }), h("label", { class: "small" }, "Sort ", sortSelect), direction, lateButton),
    h("div", { class: "pile", "data-pile": "" }, order.map(slot)),
    h("div", { class: "muted small" }, mine || owed ? `${copiesIn(sop, "P").length} cards left in the pile. Hover a card to see what it does in each constituency.` : "Hover a card to see what it does in each constituency."));
  dropZone(panel, c, (p) => p.kind === "card" && d.pickup.includes(p.id), (p) => { const e = d.togglePickup(p.id); ui.error = e?.message ?? ""; c.changed(); });
  return panel;
}

// ---- manifestos -------------------------------------------------------------------------------------------------------

function manifestoView(c: GameController): HTMLElement {
  const sop = c.sop!, pack = c.pack, me = c.myParty, ui = c.ui;
  if (!me || c.lobby!.seats[me]?.kind !== "human") return h("div", { class: "card" }, h("h2", null, "Manifestos"), h("p", null, `Waiting for manifestos: ${c.submitted.length} of ${pack.partyCodes.length} in. They are revealed together.`));
  if (c.submitted.includes(me)) return h("div", { class: "card" }, h("h2", null, "Manifesto submitted"), h("p", null, `Waiting for the others: ${c.submitted.length} of ${pack.partyCodes.length} in. All five are revealed together.`));
  const held = heldCardNos(sop, me);
  const chosen = [...ui.manifesto].filter((n) => held.includes(n));
  const budget = budgetOf(pack, chosen);
  const check = validateManifesto(pack, sop, me, chosen);
  const proj = chosen.length || !sop.params.frs_enabled ? liveScores(pack, sop, { [me]: chosen }) : null;
  const toggle = (n: number) => { ui.manifesto.has(n) ? ui.manifesto.delete(n) : ui.manifesto.add(n); c.changed(); };
  return h("div", { class: "manifesto" },
    h("section", { class: "panel" }, h("header", null, h("h3", null, "Choose your manifesto"), h("span", { class: "muted small" }, "Click the cards that go in")),
      h("p", { class: "muted small" }, "Only the cards you choose count: the tallies of cards you leave out are lost, and the chosen cards add policy votes. The budget total affects every seat by its fiscal score. Your happy cards always count."),
      h("div", { class: "hand-cards" }, held.map((n) => {
        const el = withInfo(cardFace(pack, n, { party: me, selected: ui.manifesto.has(n), ribbon: ui.manifesto.has(n) ? "in" : undefined }), pack, n, me);
        el.tabIndex = 0; el.setAttribute("role", "checkbox"); el.setAttribute("aria-checked", String(ui.manifesto.has(n)));
        el.addEventListener("click", () => toggle(n));
        el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(n); } });
        return el;
      }))),
    h("section", { class: "panel side" },
      h("p", { class: "budget" }, "Budget ", signed(budget), h("span", { class: "muted small" }, sop.params.frs_enabled ? ` (${budget >= 0 ? "surplus" : "deficit"}: multiplied by each seat's fiscal score)` : " (must be exactly zero)")),
      proj ? h("table", null, h("tr", null, h("th", null, "Your seats"), h("th", null, "Votes")), pack.targets[me].map((s) => h("tr", null, h("td", null, pack.seats[s].name), h("td", null, signed(proj.votes[me][s]))))) : h("p", { class: "muted" }, "Choose cards to see your votes."),
      h("button", { class: "primary end-turn", disabled: !check.ok || ui.busy, on: { click: () => { ui.busy = true; c.act({ t: "submit_manifesto", game: sop.game, base: sop.hash, party: me, cards: chosen }); c.changed(); } } }, ui.busy ? "Sending\u2026" : "Submit manifesto"),
      h("p", { class: check.ok ? "muted small" : "err small" }, check.ok ? (chosen.length ? "" : "Empty manifestos are allowed only when no balanced set exists.") : check.message)));
}
