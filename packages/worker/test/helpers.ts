import { SELF, env } from "cloudflare:test";
import { signToken } from "../src/auth";
import { CROCKFORD, groupKey, randomChars, randomHex, sha256Hex } from "../src/util";
import type { ClientMsg, ServerMsg } from "@swingometer/engine";

export const ORIGIN = "https://jacobtherox.github.io";
let counter = 0;
export const uniq = (p = "u") => `${p}${Date.now().toString(36).slice(-4)}${(counter++).toString(36)}${randomHex(2)}`.slice(0, 20);

const randomIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
export async function api(path: string, opts: { method?: string; body?: unknown; token?: string; origin?: string | null; ip?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { "CF-Connecting-IP": opts.ip ?? randomIp(), ...(opts.headers ?? {}) };
  if (opts.origin !== null) headers.Origin = opts.origin ?? ORIGIN;
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await SELF.fetch("https://server.test" + path, { method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"), headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

export interface Account { id: string; username: string; key: string; token: string }

/** Insert a player and credentials straight into D1 (the way the bootstrap script creates the first admin). */
export async function makeAccount(role: "player" | "admin" = "player", username = uniq(role === "admin" ? "adm" : "pl")): Promise<Account> {
  const id = "p_" + randomHex(6), key = randomChars(CROCKFORD, 26), now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO players (id, username, role, created) VALUES (?, ?, ?, ?)").bind(id, username, role, now),
    env.DB.prepare("INSERT INTO credentials (player_id, kind, hash, updated) VALUES (?, 'account_key', ?, ?)").bind(id, await sha256Hex(key), now),
  ]);
  return { id, username, key: groupKey(key, 5), token: await signToken(env, id) };
}
export async function inviteKeys(admin: Account, count = 1, days = 14): Promise<string[]> {
  const r = await api("/api/admin/invites", { token: admin.token, body: { count, expires_days: days, note: "test" } });
  if (r.status !== 200) throw new Error(JSON.stringify(r.data));
  return r.data.keys;
}
export async function setPolicy(admin: Account, policy: "admins" | "allowlist" | "anyone") {
  const r = await api("/api/admin/settings", { token: admin.token, body: { host_policy: policy } });
  if (r.status !== 200) throw new Error(JSON.stringify(r.data));
}
/** Register through the real invite flow. */
export async function register(admin: Account, username = uniq("pl")): Promise<Account> {
  const [invite] = await inviteKeys(admin);
  const key = randomChars(CROCKFORD, 26);
  const r = await api("/api/register", { body: { invite, username, key } });
  if (r.status !== 200) throw new Error(JSON.stringify(r.data));
  return { id: r.data.player.id, username, key: groupKey(key, 5), token: r.data.token };
}

/** A scripted WebSocket client. */
export class Client {
  ws!: WebSocket;
  inbox: ServerMsg[] = [];
  private waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  closed = false;
  welcome?: Extract<ServerMsg, { t: "welcome" }>;
  constructor(public readonly name: string, public readonly acct: Account, public readonly code: string) {}
  async connect(): Promise<this> {
    const res = await SELF.fetch(`https://server.test/api/games/${this.code}/ws`, { headers: { Upgrade: "websocket", Origin: ORIGIN } });
    if (!res.webSocket) throw new Error(`no websocket: ${res.status} ${await res.text()}`);
    this.ws = res.webSocket;
    this.ws.accept();
    this.ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data as string) as ServerMsg;
      this.inbox.push(m);
      this.waiters = this.waiters.filter((w) => (w.pred(m) ? (w.resolve(m), false) : true));
    });
    this.ws.addEventListener("close", () => { this.closed = true; });
    this.send({ t: "hello", token: this.acct.token });
    const first = await this.next((m) => m.t === "welcome" || m.t === "error");
    if (first.t === "welcome") this.welcome = first;
    return this;
  }
  private outbox: string[] = [];
  private pumping = false;
  /** Paced like a real client: at most one message per 210 ms (the server allows 5 a second per connection). `raw` bypasses pacing. */
  send(m: ClientMsg | Record<string, unknown>, raw = false) {
    if (raw) { this.ws.send(JSON.stringify(m)); return; }
    this.outbox.push(JSON.stringify(m));
    if (!this.pumping) void this.pump();
  }
  private async pump() {
    this.pumping = true;
    while (this.outbox.length) {
      this.ws.send(this.outbox.shift()!);
      if (this.outbox.length) await new Promise((r) => setTimeout(r, 210));
      else await new Promise((r) => setTimeout(r, 210));
    }
    this.pumping = false;
  }
  /**
   * Resolves with the first message (already received or yet to come) matching `pred`. By default earlier messages are discarded with it;
   * with `drop = false` only the matched message is removed.
   */
  next<T extends ServerMsg = ServerMsg>(pred: (m: ServerMsg) => boolean, ms = 8000, drop = true): Promise<T> {
    const take = (i: number) => (drop ? this.inbox.splice(0, i + 1).slice(-1)[0] : this.inbox.splice(i, 1)[0]);
    const i = this.inbox.findIndex(pred);
    if (i >= 0) return Promise.resolve(take(i) as T);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name}: timed out waiting; inbox=${JSON.stringify(this.inbox.map((x) => x.t))}`)), ms);
      this.waiters.push({ pred, resolve: (m) => { clearTimeout(timer); const j = this.inbox.indexOf(m); if (j >= 0) take(j); resolve(m as T); } });
    });
  }
  async request(m: ClientMsg | Record<string, unknown>, ok: ServerMsg["t"][] = ["accepted", "rejected", "error"]) { this.send(m); return this.next((x) => ok.includes(x.t), 8000, false); }
  close() { try { this.ws.close(); } catch { /* closed */ } }
}
