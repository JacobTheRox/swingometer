import { api } from "../api";
import { describeGame, describeSeconds, RANKED_MOVE_SECONDS, RANKED_ROUNDS } from "@swingometer/engine";
import { h } from "../dom";
import { copyText, partyPill } from "../ui";
import type { GameController } from "./gameController";

const BOTS = [["random", "1.0", "Random"], ["greedy", "1.0", "Greedy"], ["heuristic", "1.0", "Heuristic"]];
let listed = false;
/** Adds the registered releases; they appear the next time the lobby redraws. */
function listBots() {
  if (listed) return;
  listed = true;
  void api<{ bots: { id: string; version: string }[] }>("/api/bots").then((r) => {
    for (const b of r.bots) if (!BOTS.some(([i, v]) => i === b.id && v === b.version)) BOTS.push([b.id, b.version, `${b.id} ${b.version}`]);
  }).catch(() => { listed = false; });
}

export function lobbyView(c: GameController): HTMLElement {
  listBots();
  const lobby = c.lobby!, you = c.you!, pack = c.pack;
  const me = c.myParty;
  const seatRows = pack.partyCodes.map((q) => {
    const s = lobby.seats[q];
    const who = !s ? h("span", { class: "muted" }, "open") : s.kind === "human" ? h("span", null, s.username, s.id === lobby.host.id ? h("span", { class: "muted small" }, " (host)") : "") : h("span", null, `Bot: ${s.bot} ${s.version}`);
    const actions: HTMLElement[] = [];
    if (!s && !me) actions.push(h("button", { class: "primary", on: { click: () => { if (!lobby.ranked || confirm(`This is a ranked game: ${lobby.params.rounds} rounds, ${describeSeconds(lobby.timer.move_seconds)} a turn. Your result will count towards your ranking once ranking is switched on. Join?`)) c.act({ t: "claim_seat", party: q }); } } }, lobby.ranked ? "Take this seat (ranked)" : "Take this seat"));
    if (s?.kind === "human" && s.id === you.id) actions.push(h("button", { on: { click: () => c.act({ t: "release_seat", party: q }) } }, "Leave seat"));
    if (c.isHost && (!s || s.kind === "bot")) {
      const sel = h("select", { "aria-label": `Seat for ${q}`, on: { change: (e) => { const v = (e.target as HTMLSelectElement).value; if (v === "open") c.act({ t: "set_seat", party: q, kind: "open" }); else { const [bot, version] = v.split("@"); c.act({ t: "set_seat", party: q, kind: "bot", bot, version }); } } } },
        h("option", { value: "open" }, "Open"), BOTS.map(([id, v, l]) => h("option", { value: `${id}@${v}`, selected: s?.kind === "bot" && s.bot === id && (s as any).version === v }, `Bot: ${l}`)));
      actions.push(sel);
    }
    return h("div", { class: "seatrow" }, partyPill(pack, q), who, h("div", { class: "row" }, actions));
  });

  const p = lobby.params, t = lobby.timer;
  const host = c.isHost;
  const param = (label: string, key: "policy_mult" | "happy_value", min: number, max: number) => h("label", { class: "field" }, h("span", null, label), h("input", { type: "number", min, max, value: p[key], disabled: !host, style: "width:6rem", on: { change: (e) => c.act({ t: "set_params", params: { [key]: Number((e.target as HTMLInputElement).value) } }) } }));
  const pick = (label: string, value: number, options: [number, string][], onPick: (n: number) => void) => h("label", { class: "field" }, h("span", null, label),
    h("select", { disabled: !host, "aria-label": label, on: { change: (e) => onPick(Number((e.target as HTMLSelectElement).value)) } }, options.map(([v, l]) => h("option", { value: v, selected: v === value }, l))));
  const setTimer = (move: number, poll: number) => c.act({ t: "set_timer", move_seconds: move, poll_seconds: poll });
  const roundOptions: [number, string][] = (lobby.ranked ? [...RANKED_ROUNDS] : Array.from({ length: 15 }, (_, i) => i + 1)).map((n) => [n, `${n}`]);
  const unrankedMoves = [0, 15, 30, 45, 60, 90, 120, 180, 300, 600];
  const moveOptions: [number, string][] = (lobby.ranked ? [...RANKED_MOVE_SECONDS] : [...new Set([...unrankedMoves, t.move_seconds])].sort((x, y) => x - y)).map((n) => [n, describeSeconds(n)]);
  const pollOptions: [number, string][] = [...new Set([0, 10, 20, 30, 45, 60, 90, t.poll_seconds])].sort((x, y) => x - y).map((n) => [n, n ? describeSeconds(n) : "no pause"]);
  const params = h("div", { class: "card stack" }, h("h2", null, "Settings"),
    h("div", { class: "row" },
      pick("Rounds", p.rounds, roundOptions, (n) => c.act({ t: "set_params", params: { rounds: n } })),
      pick("Time per turn", t.move_seconds, moveOptions, (n) => setTimer(n, t.poll_seconds)),
      lobby.ranked ? null : pick("Pause to study each poll", t.poll_seconds, pollOptions, (n) => setTimer(t.move_seconds, n))),
    lobby.ranked ? h("p", { class: "muted small" }, `Standard scoring, with ${describeSeconds(t.poll_seconds)} to study each opinion poll.`) : h("div", { class: "row" },
      param("Policy multiplier", "policy_mult", 0, 10), param("Happy card value", "happy_value", 0, 20),
      h("label", { class: "row" }, h("input", { type: "checkbox", checked: p.frs_enabled, disabled: !host, on: { change: (e) => c.act({ t: "set_params", params: { frs_enabled: (e.target as HTMLInputElement).checked } }) } }), "Fiscal responsibility")),
    h("div", { class: "muted small" }, lobby.officialCandidate ? "Official candidate: only an administrator may run the bots." : "Any player may run the bots."));
  const banner = h("div", { class: `gamekind${lobby.ranked ? " ranked" : ""}` },
    h("div", { class: "gamekind-title" }, describeGame(lobby.ranked, p.rounds, t)),
    h("p", null, lobby.ranked
      ? "Ranked games are 7 or 10 rounds, with 30 seconds, 1, 2 or 3 minutes a turn and standard scoring. Results will count towards players' rankings once ranking is switched on."
      : "Unranked: the settings are whatever the host chooses, and the result does not count towards any ranking."),
    t.move_seconds ? h("p", { class: "small" }, "If your time runs out you place no card that turn. You still pick up: late, before your next turn, or one is picked at random for you.") : null);

  const full = pack.partyCodes.every((q) => lobby.seats[q]);
  const anyHuman = pack.partyCodes.some((q) => lobby.seats[q]?.kind === "human");
  const runnerNote = c.hasBots ? h("p", { class: "muted small" }, lobby.runner ? `Bots will be run by ${lobby.runner.username}.` : "The bots will be run by the host once the game starts (an administrator, for an official candidate).") : null;
  const start = c.isHost ? h("div", { class: "card row" }, h("button", { class: "primary", disabled: !full || !anyHuman, on: { click: () => c.act({ t: "start" }) } }, "Start the game"), !full ? h("span", { class: "muted" }, "Fill all five seats first.") : !anyHuman ? h("span", { class: "muted" }, "At least one seat needs a person.") : null, h("button", { class: "danger link", on: { click: () => { if (confirm("Abandon this game for everyone?")) c.act({ t: "abandon" }); } } }, "Abandon")) : h("div", { class: "card muted" }, "Waiting for the host to start the game\u2026");

  return h("div", { class: "stack" },
    banner,
    h("div", { class: "card row" }, h("div", null, h("div", { class: "muted small" }, "Game code"), h("div", { class: "code mono" }, lobby.code)),
      h("button", { on: { click: async (e) => { (e.target as HTMLElement).textContent = (await copyText(lobby.code)) ? "Copied" : "Copy failed"; } } }, "Copy code"),
      h("button", { on: { click: async (e) => { (e.target as HTMLElement).textContent = (await copyText(`${location.origin}${location.pathname}#/g/${lobby.code}`)) ? "Link copied" : "Copy failed"; } } }, "Copy link")),
    h("div", { class: "card" }, h("h2", null, "Seats"), seatRows, runnerNote),
    params, start,
    h("p", { class: "muted small" }, `In the room: ${lobby.members.map((m) => `${m.username}${m.connected ? "" : " (away)"}`).join(", ") || "nobody yet"}`));
}
