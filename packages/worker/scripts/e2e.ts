import { randomBytes } from "node:crypto";
import WebSocket from "ws";
import { createBot, greedyTurn, mulberry32, randomTurn } from "@swingometer/bots";
import { loadPack, hashValue, verifyRecord } from "@swingometer/engine";
import type { ClientMsg, GameRecord, Party, ServerMsg, Sop } from "@swingometer/engine";
import { readFileSync } from "node:fs";

// End-to-end check of the local stack (spec item 14 and check V2): real HTTP and WebSocket traffic to `wrangler dev`.
//   npm run e2e -- --user name --key XXXXX-XXXXX-...        (or set ADMIN_USER and ADMIN_KEY; --base and --origin are optional)
const flag = (n: string): string | undefined => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const BASE = flag("base") ?? process.env.BASE ?? "http://127.0.0.1:8787";
const ORIGIN = flag("origin") ?? process.env.ORIGIN ?? "https://jacobtherox.github.io";
const pack = loadPack(JSON.parse(readFileSync(new URL("../../../packs/uk2024/pack.bundle.json", import.meta.url), "utf8")));
const CROCK = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const newKey = () => Array.from(randomBytes(26), (b) => CROCK[b & 31]).join("");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}`); if (!ok) fails++; };

async function api(path: string, body?: unknown, token?: string) {
  const res = await fetch(BASE + path, { method: body === undefined ? "GET" : "POST", headers: { Origin: ORIGIN, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, data: (await res.json().catch(() => null)) as any };
}

class Client {
  ws!: WebSocket; inbox: ServerMsg[] = []; private waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  private last = 0;
  constructor(public name: string, public token: string, public code: string) {}
  connect() {
    return new Promise<this>((resolve, reject) => {
      this.ws = new WebSocket(`${BASE.replace("http", "ws")}/api/games/${this.code}/ws`, { headers: { Origin: ORIGIN } });
      this.ws.on("message", (d) => { const m = JSON.parse(String(d)) as ServerMsg; this.inbox.push(m); this.waiters = this.waiters.filter((w) => (w.pred(m) ? (w.resolve(m), false) : true)); });
      this.ws.on("error", reject);
      this.ws.on("open", async () => { this.send({ t: "hello", token: this.token }); await this.next((m) => m.t === "welcome" || m.t === "error"); resolve(this); });
    });
  }
  async send(m: ClientMsg | Record<string, unknown>) { const wait = this.last + 220 - Date.now(); if (wait > 0) await sleep(wait); this.last = Date.now(); this.ws.send(JSON.stringify(m)); }
  next<T extends ServerMsg = ServerMsg>(pred: (m: ServerMsg) => boolean, ms = 15000, drop = true): Promise<T> {
    const take = (i: number) => (drop ? this.inbox.splice(0, i + 1).slice(-1)[0] : this.inbox.splice(i, 1)[0]);
    const i = this.inbox.findIndex(pred);
    if (i >= 0) return Promise.resolve(take(i) as T);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name}: timeout; inbox ${this.inbox.map((x) => x.t)}`)), ms);
      this.waiters.push({ pred, resolve: (m) => { clearTimeout(timer); const j = this.inbox.indexOf(m); if (j >= 0) take(j); resolve(m as T); } });
    });
  }
  async request(m: ClientMsg | Record<string, unknown>) { await this.send(m); return this.next((x) => x.t === "accepted" || x.t === "rejected" || x.t === "error", 15000, false); }
  close() { this.ws.close(); }
}

async function main() {
  const login = await api("/api/login", { username: flag("user") ?? process.env.ADMIN_USER, key: flag("key") ?? process.env.ADMIN_KEY });
  if (login.status !== 200) throw new Error(`admin login failed: ${JSON.stringify(login.data)}`);
  const admin = login.data.token as string;
  check(true, "administrator signs in");

  const keys = (await api("/api/admin/invites", { count: 8 }, admin)).data.keys as string[];
  const players: { token: string; id: string; username: string }[] = [];
  for (let i = 0; i < 6; i++) {
    const username = `e2e${Date.now().toString(36).slice(-5)}${i}`;
    const r = await api("/api/register", { invite: keys[i], username, key: newKey() });
    if (r.status !== 200) throw new Error(`register: ${JSON.stringify(r.data)}`);
    players.push({ token: r.data.token, id: r.data.player.id, username });
  }
  check((await api("/api/register", { invite: keys[0], username: "reuse1", key: newKey() })).status === 403, "an invite key works once");

  for (const scenario of ["five humans", "one human and four bots (runner)"] as const) {
    console.log(`\n--- ${scenario} ---`);
    const bots = scenario !== "five humans";
    const create = await api("/api/games", { params: { rounds: 3 }, timer: { move_seconds: 0, poll_seconds: 0 } }, admin);
    const code = create.data.code as string;
    check(create.status === 200 && /^[A-Z0-9]{6}$/.test(code), `game ${code} created`);
    const hostMe = (await api("/api/me", undefined, admin)).data;
    const host = await new Client("host", admin, code).connect();
    const observer = await new Client("observer", players[5].token, code).connect();
    const humans: Partial<Record<Party, Client>> = {};
    await host.send({ t: "claim_seat", party: "LAB" });
    await host.next((m) => m.t === "lobby" && m.lobby.seats.LAB !== null);
    humans.LAB = host;
    const others: Party[] = ["CON", "LIB", "REF", "GRN"];
    for (const [i, q] of others.entries()) {
      if (bots) { await host.send({ t: "set_seat", party: q, kind: "bot", bot: i % 2 ? "greedy" : "random", version: "1.0" }); await host.next((m) => m.t === "lobby" && m.lobby.seats[q]?.kind === "bot"); }
      else { const c = await new Client(q, players[i].token, code).connect(); await c.send({ t: "claim_seat", party: q }); await c.next((m) => m.t === "lobby" && m.lobby.seats[q] !== null); humans[q] = c; }
    }
    await host.send({ t: "start" });
    let sop = (await observer.next<Extract<ServerMsg, { t: "sop" }>>((m) => m.t === "sop" && m.sop.version === 0)).sop;
    const rng = mulberry32(11);
    const seatBot = (q: Party) => (bots ? (others.indexOf(q) % 2 ? "greedy" : "random") : null);
    while (sop.status === "campaign") {
      const party = pack.partyAtTurn(sop.next![1]);
      const base = { game: code, base: sop.hash, pos: sop.next, party };
      let r: ServerMsg;
      if (humans[party]) r = await humans[party]!.request({ t: "submit_turn", ...base, ...randomTurn(pack, sop, party, rng) });
      else {
        await host.next((m) => m.t === "bot_turn" && m.party === party && m.version_number === sop.version);
        const body = seatBot(party) === "greedy" ? greedyTurn(pack, sop, party) : randomTurn(pack, sop, party, rng);
        r = await host.request({ t: "submit_turn", ...base, as: party, ...body });
      }
      if (r.t !== "accepted") throw new Error(`turn rejected: ${JSON.stringify(r)}`);
      sop = (await observer.next<Extract<ServerMsg, { t: "sop" }>>((m) => m.t === "sop" && m.sop.version >= sop.version + 1)).sop;
    }
    const mstage = sop;
    for (const party of pack.partyCodes) {
      const sub = { t: "submit_manifesto", game: code, base: mstage.hash, party };
      if (humans[party]) {
        const cards = await createBot("greedy", "1.0").chooseManifesto({ pack, sop: mstage, party, seed: 1, budget: {} });
        const r = await humans[party]!.request({ ...sub, cards });
        if (r.t !== "accepted") throw new Error(`manifesto rejected ${JSON.stringify(r)}`);
      } else {
        await host.next((m) => m.t === "bot_turn" && m.stage === "manifesto" && m.party === party);
        const cards = await createBot(seatBot(party)!, "1.0").chooseManifesto({ pack, sop: mstage, party, seed: 1, budget: {} });
        const r = await host.request({ ...sub, as: party, cards });
        if (r.t !== "accepted") throw new Error(`bot manifesto rejected ${JSON.stringify(r)}`);
      }
    }
    const fin = (await observer.next<Extract<ServerMsg, { t: "finished" }>>((m) => m.t === "finished")).sop;
    check(fin.status === "finished" && fin.version === 3 * 5 + 1, "the game finished at the expected version");
    const seen: string[] = [];
    for (const c of [...Object.values(humans), observer] as Client[]) { const f = c === observer ? fin : (await c.next<Extract<ServerMsg, { t: "finished" }>>((m) => m.t === "finished")).sop; seen.push(f.hash); }
    check(new Set(seen).size === 1 && seen[0] === fin.hash, `all ${seen.length} clients agree on the final SoP hash`);
    const rec = await api(`/api/games/${code}/record`, undefined, admin);
    const v = verifyRecord(pack, rec.data as GameRecord);
    check(rec.status === 200 && v.ok && v.value.finalSop.hash === fin.hash, "the sealed record replays to the same final hash");
    const game = await api(`/api/games/${code}`, undefined, admin);
    check(game.data.status === "finished" && game.data.seats?.winners !== undefined && hashValue(fin.results) !== "", "the game summary is available");
    const me = (await api("/api/me", undefined, admin)).data;
    check(me.live_game === null && me.stats.games_played > hostMe.stats.games_played, "membership cleared and statistics updated");
    for (const c of [...Object.values(humans), observer] as Client[]) c.close();
  }
  console.log(fails ? `\n${fails} check(s) FAILED` : "\nAll end-to-end checks passed.");
  process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
