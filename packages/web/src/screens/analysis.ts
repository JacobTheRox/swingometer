import type { GameRecord } from "@swingometer/engine";
import { api } from "../api";
import { h } from "../dom";
import { compute } from "../logic/compute";
import { packFor } from "../packs";
import { errText } from "../ui";
import type { Me } from "../app";

/** Local LOESS: tricube-weighted straight line at each point (span 0.75). */
export function loess(y: number[], span = 0.75): number[] {
  const k = Math.max(3, Math.ceil(span * y.length));
  return y.map((_, x0) => {
    const d = y.map((_, x) => Math.abs(x - x0));
    const max = [...d].sort((a, b) => a - b)[Math.min(k, y.length) - 1] + 1;
    let w = 0, x = 0, v = 0, xx = 0, xv = 0;
    d.forEach((dist, i) => {
      if (dist >= max) return;
      const t = (1 - (dist / max) ** 3) ** 3, u = i - x0;
      w += t; x += t * u; v += t * y[i]; xx += t * u * u; xv += t * u * y[i];
    });
    const det = w * xx - x * x;
    return det > 1e-9 ? (xx * v - x * xv) / det : v / w;
  });
}

function graph(y: number[]) {
  const box = h("div");
  if (!y.length) { box.textContent = "No official scores yet."; return box; }
  const px = (i: number) => 10 + (i * 380) / Math.max(1, y.length - 1), py = (v: number) => 110 - Math.min(1, Math.max(0, v)) * 100;
  box.innerHTML = `<svg viewBox="0 0 400 120" width="100%" role="img" aria-label="Score by game, with LOESS trend" fill="currentColor" stroke="currentColor">`
    + `<text x="0" y="10" font-size="9" stroke="none">1</text><text x="0" y="119" font-size="9" stroke="none">0</text>`
    + y.map((v, i) => `<circle cx="${px(i)}" cy="${py(v)}" r="3"/>`).join("")
    + `<polyline fill="none" stroke-width="2" points="${loess(y).map((v, i) => `${px(i)},${py(v)}`).join(" ")}"/></svg>`;
  return box;
}

export function analysisPanel(me: Me) {
  const code = h("input", { placeholder: "game code", maxLength: 6, style: "width:8rem;text-transform:uppercase" });
  const out = h("div", { class: "stack" }), trend = h("div");
  const run = async () => {
    out.replaceChildren(h("p", { class: "muted" }, "Analysing\u2026"));
    try {
      const c = (code as HTMLInputElement).value.trim().toUpperCase();
      const record = await api<GameRecord>(`/api/games/${c}/record`);
      const meta = await api<{ pack: { hash: string } }>(`/api/games/${c}`);
      const a = await compute(await packFor(meta.pack.hash), { job: "judge", record, judge: (await api<{ judge?: string }>("/api/bots")).judge });
      const rows = Object.entries<any>(a.seats).map(([q, s]) => h("tr", null, h("td", null, q), h("td", null, s.score.toFixed(2)), h("td", null, s.mean_regret.toFixed(3))));
      out.replaceChildren(h("table", null, h("tr", null, h("th", null, "Party"), h("th", null, "Score"), h("th", null, "Mean regret")), ...rows),
        h("details", null, h("summary", null, "Every decision"), h("table", null, ...Object.entries<any>(a.seats).flatMap(([q, s]) => s.decisions.map((d: any) =>
          h("tr", null, h("td", null, q), h("td", null, `update ${d.v}`), h("td", null, d.kind), h("td", null, `${d.gain.toFixed(2)} of ${d.possible.toFixed(2)}`)))))),
        h("p", { class: "muted small" }, "Score: share of the available improvement achieved (0 = doing nothing, 1 = the judge\u2019s choice). Provisional."),
        ...((me as any).role === "admin" ? [h("button", { on: { click: async () => {
          try { await api("/api/admin/analysis", { analysis: a }); out.append(h("p", { class: "ok" }, "Published.")); }
          catch (e) { out.append(h("p", { class: "notice" }, errText(e))); }
        } } }, "Publish as official")] : []));
    } catch (e) { out.replaceChildren(h("p", { class: "notice" }, errText(e))); }
  };
  const who = h("input", { placeholder: "username (blank: you)" });
  const draw = async () => {
    try {
      const name = (who as HTMLInputElement).value.trim();
      const found: any = name ? await api(`/api/players/by-name/${encodeURIComponent(name)}`) : me;
      const judge = (await api<{ judge?: string }>("/api/bots")).judge ?? "heuristic@1.0";
      const r = await api<{ scores: { score: number }[] }>(`/api/players/${found.id ?? found.player?.id}/scores?bot=${judge}&official=1`);
      trend.replaceChildren(graph(r.scores.map((s) => s.score)));
    } catch (e) { trend.replaceChildren(h("p", { class: "notice" }, errText(e))); }
  };
  void draw();
  return h("div", { class: "card stack" }, h("h2", null, "Analysis"), h("div", { class: "row" }, code, h("button", { on: { click: () => void run() } }, "Analyse")), out, h("h3", null, "Scores"), h("div", { class: "row" }, who, h("button", { on: { click: () => void draw() } }, "Show")), trend);
}
