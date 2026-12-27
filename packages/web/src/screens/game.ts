import { h } from "../dom";
import { errText, partyPill } from "../ui";
import { download } from "../ui";
import { GameController } from "./gameController";
import { lobbyView } from "./lobby";
import { playView } from "./play";
import { pollsPanel } from "./pollsPanel";
import { boardView } from "./board";
import { paintDial } from "./timer";
import { hideInfo } from "../cards";
import { api } from "../api";

/** The page for one game: lobby, play, or results, following the room's messages. */
export function gameScreen(code: string): { el: HTMLElement; dispose(): void } {
  const el = h("div", null, h("main", null, h("p", { class: "muted" }, "Opening the game\u2026")));
  const c = new GameController(code);
  let panel: ReturnType<typeof pollsPanel> | null = null;
  let panelFor = "";
  const disposePanel = () => { panel?.dispose(); panel = null; panelFor = ""; };

  const toasts = h("div", { class: "toasts", "aria-live": "polite" });
  const root = h("div", null);
  const render = () => {
    toasts.replaceChildren(...c.toasts.map((t) => h("div", { class: `toast ${t.kind}` }, t.text)));
    if (c.dragging) { c.renderPending = true; return; }
    if (c.ended) { disposePanel(); el.replaceChildren(h("main", null, h("div", { class: "card" }, h("h2", null, c.ended === "abandoned" ? "This game was abandoned" : "This game is unavailable"), h("a", { class: "btn", href: "#/" }, "Home")))); return; }
    if (!c.sop && !c.lobby) { el.replaceChildren(h("main", null, h("p", { class: "muted" }, c.conn === "open" ? "Waiting for the game\u2026" : "Connecting\u2026"))); return; }
    const sop = c.sop;
    if (sop?.status === "finished") { el.replaceChildren(resultsView(c, () => { if (!panel || panelFor !== sop.hash) { disposePanel(); panel = pollsPanel(c.pack, sop); panelFor = sop.hash; } return panel.el; })); return; }
    if (!sop || c.lobby!.status === "lobby") { disposePanel(); el.replaceChildren(h("main", null, lobbyView(c))); return; }
    // in play: the poll panel is kept alive across re-renders so its stepping, hidden seats and mode are not lost
    if (c.ui.tab === "polls") {
      if (!panel || panelFor !== "live") { disposePanel(); panel = pollsPanel(c.pack, sop); panelFor = "live"; } else panel.update(sop);
      const view = playView(c);
      const main = view.querySelector("main")!; main.className = "full"; main.replaceChildren(panel.el);
      el.replaceChildren(view);
      return;
    }
    disposePanel();
    el.replaceChildren(playView(c));
  };
  c.subscribe(render);
  const tick = setInterval(() => { for (const d of el.querySelectorAll(".dial")) paintDial(d, c); }, 250);
  c.start().then(render, (e) => { el.replaceChildren(h("main", null, h("div", { class: "card" }, h("h2", null, "Cannot open this game"), h("p", { class: "err" }, errText(e)), h("a", { class: "btn", href: "#/" }, "Home")))); });
  root.append(el, toasts);
  return { el: root, dispose() { clearInterval(tick); hideInfo(); disposePanel(); c.dispose(); } };
}

function resultsView(c: GameController, panelEl: () => HTMLElement): HTMLElement {
  const sop = c.sop!, r = sop.results!, pack = c.pack;
  const order = [...pack.partyCodes].sort((a, b) => r.ranks[a] - r.ranks[b]);
  const tab = c.ui.tab === "board" ? "board" : "polls";
  const summary = h("div", { class: "results" },
    h("div", { class: "results-title" }, h("h2", null, r.winners.length === 1 ? `${pack.parties.find((p) => p.code === r.winners[0])!.name} win` : "A shared victory"), h("span", { class: "muted" }, "Game ", h("span", { class: "mono" }, c.code))),
    h("div", { class: "scoreboard" }, order.map((q) => h("div", { class: `score${r.winners.includes(q) ? " first" : ""}`, style: `--edge-colour:${pack.parties.find((p) => p.code === q)!.colour}` }, partyPill(pack, q), h("b", null, r.seats_won[q]), h("span", { class: "muted small" }, r.seats_won[q] === 1 ? "seat" : "seats")))),
    h("div", { class: "row" },
      c.verified === true ? h("span", { class: "ok small" }, "\u2713 Record replayed and verified") : c.verified === false ? h("span", { class: "err" }, "Record does not verify") : null,
      h("div", { class: "tabs" }, (["polls", "board"] as const).map((t) => h("button", { class: tab === t ? "on" : "", on: { click: () => { c.ui.tab = t; c.changed(); } } }, t === "polls" ? "Opinion polls" : "Board"))),
      h("button", { on: { click: async () => { try { download(`swingometer-${c.code}.json`, JSON.stringify(await api(`/api/games/${c.code}/record`), null, 1), "application/json"); } catch (e) { c.notice = errText(e); c.changed(); } } } }, "Download record"), h("a", { class: "btn", href: "#/" }, "Home")));
  const main = h("main", { class: tab === "board" ? "wide" : "full" }, tab === "board" ? boardView(c) : panelEl());
  return h("div", { class: "game" }, summary, c.notice ? h("div", { class: "notice", style: "margin:.6rem 1rem" }, c.notice) : null, main);
}
