import { api } from "../api";
import { h } from "../dom";
import { hashValue, loadPack, verifyRecord } from "@swingometer/engine";
import type { GameRecord } from "@swingometer/engine";
import { copyText, errText } from "../ui";
import { packFor } from "../packs";

export async function adminScreen(): Promise<HTMLElement> {
  const msg = h("p", { role: "status" });
  const say = (t: string, bad = false) => { msg.className = bad ? "err" : "ok"; msg.textContent = t; };
  const guard = (fn: () => Promise<void>) => fn().catch((e) => say(errText(e), true));

  // invites
  const count = h("input", { type: "number", value: 1, min: 1, max: 50, style: "width:5rem" }), days = h("input", { type: "number", value: 14, min: 1, max: 365, style: "width:5rem" }), note = h("input", { placeholder: "note (optional)" });
  const keys = h("div", { class: "stack" });
  const invites = h("div", { class: "card stack" }, h("h2", null, "Invite keys"), h("div", { class: "row" }, h("label", null, "How many ", count), h("label", null, "Valid for (days) ", days), note,
    h("button", { class: "primary", on: { click: () => guard(async () => { const r = await api<{ keys: string[] }>("/api/admin/invites", { count: +(count as HTMLInputElement).value, expires_days: +(days as HTMLInputElement).value, note: (note as HTMLInputElement).value }); keys.replaceChildren(h("p", { class: "muted small" }, "Shown once. Give each to one person."), ...r.keys.map((k) => h("div", { class: "row" }, h("span", { class: "mono keybox" }, k), h("button", { on: { click: () => copyText(k) } }, "Copy")))); say(`${r.keys.length} invite key(s) created.`); }) } }, "Create")), keys);

  // host policy
  const pol = h("select", null, [["admins", "Administrators only"], ["allowlist", "Administrators and approved players"], ["anyone", "Any signed-in player"]].map(([v, l]) => h("option", { value: v }, l)));
  api<{ host_policy: string }>("/api/admin/settings").then((r) => { (pol as HTMLSelectElement).value = r.host_policy; });
  const policy = h("div", { class: "card row" }, h("h2", { style: "margin:0" }, "Who may host"), pol, h("button", { on: { click: () => guard(async () => { await api("/api/admin/settings", { host_policy: (pol as HTMLSelectElement).value }); say("Host policy saved."); }) } }, "Save"));

  const judge = h("select", null, ["heuristic@1.0", "search@1.0"].map((v) => h("option", { value: v }, v))) as HTMLSelectElement;
  api<{ judge: string }>("/api/bots").then((r) => { judge.value = r.judge; }).catch(() => undefined);
  policy.append(h("h2", { style: "margin:0" }, "Analysis bot"), judge, h("button", { on: { click: () => guard(async () => { await api("/api/admin/settings", { judge_bot: judge.value }); }) } }, "Save"));

  // players
  const q = h("input", { placeholder: "search username" }), table = h("div");
  const loadPlayers = () => guard(async () => {
    const r = await api<{ players: { id: string; username: string; role: string; games_played: number; can_host: number; disabled: number; live_game: string | null }[] }>(`/api/admin/players?q=${encodeURIComponent((q as HTMLInputElement).value)}`);
    table.replaceChildren(h("table", null, h("tr", null, ["Player", "Role", "Games", "Host", "Status", "Actions"].map((t) => h("th", null, t))), r.players.map((p) => h("tr", null,
      h("td", null, p.username), h("td", null, p.role), h("td", null, p.games_played), h("td", null, p.can_host ? "yes" : ""), h("td", null, p.disabled ? "disabled" : p.live_game ? `in ${p.live_game}` : ""),
      h("td", { class: "row" },
        h("button", { on: { click: () => guard(async () => { await api(`/api/admin/players/${p.id}/role`, { role: p.role === "admin" ? "player" : "admin" }); await loadPlayers(); }) } }, p.role === "admin" ? "Demote" : "Make admin"),
        h("button", { on: { click: () => guard(async () => { await api(`/api/admin/players/${p.id}/can-host`, { can_host: !p.can_host }); await loadPlayers(); }) } }, p.can_host ? "Stop hosting" : "Allow hosting"),
        h("button", { on: { click: () => guard(async () => { const r = await api<{ code: string }>(`/api/admin/players/${p.id}/reset`, {}); say(`Reset code for ${p.username} (valid 24 hours): ${r.code}`); }) } }, "Reset code"),
        h("button", { class: "danger", on: { click: () => guard(async () => { await api(`/api/admin/players/${p.id}/disable`, { disabled: !p.disabled }); await loadPlayers(); }) } }, p.disabled ? "Enable" : "Disable"))))));
  });
  const players = h("div", { class: "card stack" }, h("h2", null, "Players"), h("div", { class: "row" }, q, h("button", { on: { click: () => void loadPlayers() } }, "Search")), table);
  void loadPlayers();

  // games
  const code = h("input", { placeholder: "game code", maxLength: 6, style: "width:8rem;text-transform:uppercase" }), gnote = h("input", { placeholder: "note (required for some approvals)", style: "min-width:18rem" });
  const info = h("div", { class: "stack" });
  const C = () => (code as HTMLInputElement).value.trim().toUpperCase();
  const games = h("div", { class: "card stack" }, h("h2", null, "Games"), h("div", { class: "row" }, code, gnote),
    h("div", { class: "row" },
      h("button", { on: { click: () => guard(async () => { await api(`/api/admin/games/${C()}/abandon`, { note: (gnote as HTMLInputElement).value }); say(`Game ${C()} abandoned.`); }) } }, "Abandon live game"),
      h("button", { on: { click: () => guard(async () => {
        const rec = await api<GameRecord>(`/api/games/${C()}/record`);
        const meta = await api<{ pack: { hash: string } }>(`/api/games/${C()}`);
        const pack = await packFor(meta.pack.hash);
        const v = verifyRecord(pack, rec);
        if (!v.ok) throw new Error(`The record does not replay: ${v.code} ${v.message}`);
        const hash = hashValue(v.value.finalSop.results);
        const flags = [rec.header.replaced ? "replaced seats" : "", rec.entries.some((e: any) => e.fallback) ? "fallback moves" : "", rec.entries.some((e: any) => e.bot && !e.runner_admin) ? "bots run by a non-administrator" : ""].filter(Boolean);
        info.replaceChildren(h("p", { class: "ok" }, `The record replays to the stored results (hash ${hash.slice(0, 20)}\u2026).`), flags.length ? h("p", { class: "notice" }, `Needs your decision: ${flags.join(", ")}. A note is required.`) : h("p", { class: "muted" }, "No exceptions found."),
          h("div", { class: "row" }, h("button", { class: "primary", on: { click: () => guard(async () => { await api(`/api/admin/games/${C()}/approve`, { results_hash: hash, note: (gnote as HTMLInputElement).value }); say(`Game ${C()} approved as official.`); }) } }, "Approve as official"), h("button", { on: { click: () => guard(async () => { await api(`/api/admin/games/${C()}/unapprove`, { note: (gnote as HTMLInputElement).value }); say(`Game ${C()} is no longer official.`); }) } }, "Withdraw approval")));
      }) } }, "Verify record\u2026")), info);
  void loadPack;
  return h("div", { class: "stack" }, h("h1", null, "Administration"), msg, invites, policy, players, games);
}
