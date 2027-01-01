import { DEFAULT_RANKED_TIMER, DEFAULT_TIMER, describeSeconds, RANKED_MOVE_SECONDS, RANKED_ROUNDS } from "@swingometer/engine";
import { api } from "../api";
import { h } from "../dom";
import { errText } from "../ui";
import type { Me } from "../app";
import { analysisPanel } from "./analysis";

export async function homeScreen(me: Me, go: (hash: string) => void): Promise<HTMLElement> {
  const err = h("p", { class: "err", role: "alert" });
  const codeIn = h("input", { placeholder: "ABC123", maxLength: 6, style: "text-transform:uppercase;width:8rem", autocomplete: "off" });
  const join = () => { const c = codeIn.value.trim().toUpperCase(); if (/^[A-Z0-9]{6}$/.test(c)) go(`#/g/${c}`); else err.textContent = "A game code has six letters or digits."; };
  const live = me.live_game ? h("div", { class: "card notice row" }, `You are in game ${me.live_game}.`, h("button", { class: "primary", on: { click: () => go(`#/g/${me.live_game}`) } }, "Return to it")) : null;

  const create = me.may_host ? createGameCard(me, go, err) : h("div", { class: "card muted" }, "Hosting is limited to administrators at present. Ask for a game code to join one.");

  const joinCard = h("div", { class: "card stack" }, h("h2", null, "Join a game"), h("div", { class: "row" }, codeIn, h("button", { class: "primary", on: { click: join } }, "Join or watch")));
  const s = me.stats;
  const stats = h("div", { class: "card" }, h("h2", null, "Your record"), h("div", { class: "row" }, ...[["Games", s.games_played], ["Official", s.official_games], ["First places", s.firsts], ["Seats won", s.seats_won_total]].map(([l, v]) => h("div", null, h("div", { class: "muted small" }, l), h("div", { style: "font-size:1.5rem;font-weight:800" }, v)))));

  const hist = h("div", { class: "card" }, h("h2", null, "Recent games"), h("p", { class: "muted" }, "Loading\u2026"));
  api<{ games: { code: string; party: string; finished: number; official: number; ranked: number; seats_won: number; place: number }[] }>(`/api/players/${me.id}/games?limit=10`).then((r) => {
    hist.replaceChildren(h("h2", null, "Recent games"), r.games.length ? h("table", null, h("tr", null, ["Game", "Played", "Kind", "Party", "Seats", "Place", ""].map((t) => h("th", null, t))), r.games.map((g) => h("tr", null, h("td", null, h("a", { href: `#/g/${g.code}`, class: "mono" }, g.code)), h("td", null, new Date(g.finished).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })), h("td", null, g.ranked ? "Ranked" : "Unranked"), h("td", null, g.party), h("td", null, g.seats_won), h("td", null, g.place), h("td", { class: "muted" }, g.official ? "official" : "")))) : h("p", { class: "muted" }, "No finished games yet."));
  }, (e) => hist.replaceChildren(h("p", { class: "err" }, errText(e))));
  return h("div", { class: "stack" }, h("h1", null, `Welcome, ${me.username}`), live, h("div", { class: "grid2" }, create, joinCard), stats, hist, analysisPanel(me), err);
}

/** The host chooses ranked (fixed rules) or unranked (flexible) before the game exists; it cannot be changed afterwards. */
function createGameCard(me: Me, go: (hash: string) => void, err: HTMLElement): HTMLElement {
  let ranked = false;
  const card = h("div", { class: "card stack" });
  const render = () => {
    const rounds = h("select", { "aria-label": "Rounds" }, (ranked ? [...RANKED_ROUNDS].reverse() : [8, 5, 6, 7, 9, 10, 4, 3, 2, 1, 11, 12, 13, 14, 15]).map((n) => h("option", { value: n }, `${n} rounds`)));
    const moves = ranked ? [...RANKED_MOVE_SECONDS] : [DEFAULT_TIMER.move_seconds, 0, 30, 60, 120, 180, 300];
    const turn = h("select", { "aria-label": "Time per turn" }, moves.map((n) => h("option", { value: n, selected: n === (ranked ? DEFAULT_RANKED_TIMER.move_seconds : DEFAULT_TIMER.move_seconds) }, n ? `${describeSeconds(n)} a turn` : "No turn timer")));
    const candidate = h("input", { type: "checkbox", checked: true });
    const mode = h("div", { class: "segmented", role: "radiogroup", "aria-label": "Kind of game" }, [[false, "Unranked"], [true, "Ranked"]].map(([v, l]) => h("button", { class: ranked === v ? "on" : "", role: "radio", "aria-checked": String(ranked === v), on: { click: () => { ranked = v as boolean; render(); } } }, l as string)));
    const create = async () => {
      try {
        const body = { ranked, params: { rounds: Number((rounds as HTMLSelectElement).value) }, timer: { move_seconds: Number((turn as HTMLSelectElement).value), poll_seconds: DEFAULT_TIMER.poll_seconds }, official_candidate: (candidate as HTMLInputElement).checked };
        const r = await api<{ code: string }>("/api/games", body);
        go(`#/g/${r.code}`);
      } catch (e) { err.textContent = errText(e); }
    };
    card.replaceChildren(h("h2", null, "Host a game"), mode,
      h("p", { class: "muted small" }, ranked ? "Ranked: 7 or 10 rounds, 30 seconds to 3 minutes a turn, standard scoring. Everyone who joins is told." : "Unranked: any length and timer you like. It does not count towards rankings."),
      h("div", { class: "row" }, rounds, turn),
      h("label", { class: "row small" }, candidate, "Official candidate (only an administrator can run the bots)"),
      h("button", { class: "primary", disabled: !!me.live_game, on: { click: () => void create() } }, "Create game"));
  };
  render();
  return card;
}
