import { DurableObject } from "cloudflare:workers";
import {
  DEFAULT_RANKED_TIMER, DEFAULT_TIMER, ENGINE_VERSION, applyLatePickup, applyManifesto, applyTimeout, applyTurn, autoPickCopies, fallbackManifesto, hashValue,
  manifestoEntry, minimalTurn, newGame, partiesOwing, resolveParams, revealAndFinish, turnEntry, validateManifesto, validateSettings, verifyRecord,
} from "@swingometer/engine";
import type {
  CardNo, ClientMsg, CopyId, GameRecord, LobbyView, ManifestoEntry, Params, Party, PickupEntry, RecordEntry, RecordHeader, SeatSlot, ServerMsg, Sop,
  TimeoutEntry, TimerSettings, TimerView, TurnBody, TurnEntry, WelcomeView,
} from "@swingometer/engine";
import { playerFromToken } from "./auth";
import type { Env } from "./env";
import { PACKS } from "./packs";
import { abandonStatements, claimMembership, releaseMembership } from "./store";

const HOUR = 3600_000;
const IDLE_LOBBY = 24 * HOUR, IDLE_PLAY = 7 * 24 * HOUR, CLEAR_AFTER = 7 * 24 * HOUR;
const MAX_MESSAGE = 16 * 1024, MAX_CONNECTIONS = 10, MAX_SPECTATORS = 5, RUNNER_GRACE_MS = 30_000, FALLBACK_AFTER = 5;
const PER_SECOND = 5, PER_MINUTE = 200;
const LOG = (v: number) => `log:${String(v).padStart(4, "0")}`;

interface Meta {
  code: string;
  host: { id: string; username: string };
  status: LobbyView["status"];
  pack: { id: string; hash: string };
  params: Params;
  officialCandidate: boolean;
  seats: Record<Party, SeatSlot>;
  runner: { id: string; username: string; admin: boolean } | null;
  runnerLostAt: number | null;
  lastRunnerId: string | null;
  replaced: { party: Party; at_version: number }[];
  rejections: Record<Party, number>;
  names: Record<string, string>;
  created: number;
  startedAt: number | null;
  /** Ranked games have fixed rules and will later be evaluated (docs/AMENDMENTS.md, P4). */
  ranked: boolean;
  timer: TimerSettings;
  /** What the clock is counting now: a mover's time or the opinion-poll pause. Not part of the SoP: the outcome is recorded as entries. */
  clock: { phase: "move" | "poll"; party: Party | null; deadline: number; seconds: number } | null;
  /** When an idle game is abandoned, and when a finished game's room storage is cleared. */
  idleAt: number;
  clearAt: number | null;
}
interface Attach { code: string; authed: boolean; pid?: string; username?: string; admin?: boolean }
interface Last { subHash: string; version: number; hash: string }

export class GameRoom extends DurableObject<Env> {
  private meta: Meta | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private rate = new WeakMap<WebSocket, { sec: number[]; min: number[] }>();

  // ---- entry points --------------------------------------------------------------------------------------------

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket upgrade", { status: 426 });
    const code = new URL(request.url).pathname.split("/")[3] ?? "";
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ code, authed: false } satisfies Attach);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    return this.enqueue(async () => {
      try { await this.onMessage(ws, message); }
      catch (e) { this.send(ws, { t: "error", code: "INTERNAL", message: e instanceof Error ? e.message : "Internal error" }); }
    });
  }
  override webSocketClose(ws: WebSocket): Promise<void> {
    return this.enqueue(async () => {
      try { ws.close(); } catch { /* already closed */ }
      await this.onDisconnect(ws);
    });
  }
  override webSocketError(ws: WebSocket): Promise<void> { return this.webSocketClose(ws); }

  /** One alarm serves three clocks (a mover's time, the poll pause, idle expiry); each is checked against the time. */
  override alarm(): Promise<void> {
    return this.enqueue(async () => {
      const meta = await this.load();
      if (!meta) return;
      const now = Date.now();
      if (meta.status === "finished" || meta.status === "abandoned") {
        if (meta.clearAt !== null && now >= meta.clearAt) { await this.ctx.storage.deleteAll(); this.meta = null; } else await this.rearm();
        return;
      }
      if (meta.clock && now >= meta.clock.deadline) await this.clockExpired();
      if (this.meta && now >= this.meta.idleAt) { await this.abandon("idle"); return; }
      if (this.meta) await this.rearm();
    });
  }

  /** RPC: seat summary for `GET /api/games/{code}`. */
  summary(code: string): Promise<unknown> {
    return this.enqueue(async () => {
      const meta = await this.load(code);
      if (!meta) return null;
      const sop = await this.ctx.storage.get<Sop>("sop");
      const seats = Object.fromEntries(Object.entries(meta.seats).map(([p, s]) => [p, s && (s.kind === "human" ? { kind: "human", username: s.username } : s)]));
      return { seats, position: sop?.next ?? null, runner: meta.runner?.username ?? null, ranked: meta.ranked, timer: meta.timer };
    });
  }
  /** RPC: the Worker has already marked the game abandoned in D1 (admin action); tell the room. */
  closeAbandoned(): Promise<void> {
    return this.enqueue(async () => { await this.finishAbandon(); });
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(fn, fn);
    this.queue = p.catch(() => undefined);
    return p;
  }

  // ---- storage helpers -----------------------------------------------------------------------------------------

  private get pack() { return PACKS[this.meta!.pack.id]; }

  private async load(code?: string): Promise<Meta | null> {
    if (this.meta) return this.meta;
    const stored = await this.ctx.storage.get<Meta>("meta");
    if (stored) return (this.meta = stored);
    if (!code) return null;
    const g = await this.env.DB.prepare("SELECT g.*, p.username AS host_name FROM games g JOIN players p ON p.id = g.host WHERE g.code = ?").bind(code).first<Record<string, unknown>>();
    if (!g || g.status !== "lobby") return null;
    this.meta = {
      code, host: { id: String(g.host), username: String(g.host_name) }, status: "lobby", pack: { id: String(g.pack_id), hash: String(g.pack_hash) },
      params: JSON.parse(String(g.params)), officialCandidate: !!g.official_candidate,
      seats: Object.fromEntries(PACKS[String(g.pack_id)].partyCodes.map((q) => [q, null])), runner: null, runnerLostAt: null, lastRunnerId: null,
      replaced: [], rejections: {}, names: { [String(g.host)]: String(g.host_name) }, created: Number(g.created), startedAt: null,
      ranked: !!g.ranked, timer: g.timer ? JSON.parse(String(g.timer)) : g.ranked ? DEFAULT_RANKED_TIMER : DEFAULT_TIMER, clock: null, idleAt: Date.now() + IDLE_LOBBY, clearAt: null,
    };
    await this.ctx.storage.put("meta", this.meta);
    await this.resetIdle();
    return this.meta;
  }
  private async save(extra: Record<string, unknown> = {}): Promise<void> { await this.ctx.storage.put({ meta: this.meta, ...extra }); }
  private async resetIdle(): Promise<void> {
    const m = this.meta!;
    if (m.status === "finished" || m.status === "abandoned") return;
    m.idleAt = Date.now() + (m.status === "lobby" ? IDLE_LOBBY : IDLE_PLAY);
    await this.ctx.storage.put("meta", m); // the deadline must survive the room being evicted from memory
    await this.rearm();
  }
  /** Set the single alarm to the earliest thing waiting. */
  private async rearm(): Promise<void> {
    const m = this.meta!;
    const due = m.status === "finished" || m.status === "abandoned" ? [m.clearAt] : [m.clock?.deadline, m.idleAt];
    const t = Math.min(...due.filter((x): x is number => typeof x === "number" && x > 0));
    if (Number.isFinite(t)) await this.ctx.storage.setAlarm(Math.max(t, Date.now() + 1));
  }

  // ---- sockets ---------------------------------------------------------------------------------------------------

  private send(ws: WebSocket, msg: ServerMsg): void { try { ws.send(JSON.stringify(msg)); } catch { /* closed */ } }
  private authed(): { ws: WebSocket; att: Attach }[] {
    return this.ctx.getWebSockets().map((ws) => ({ ws, att: ws.deserializeAttachment() as Attach | null })).filter((x): x is { ws: WebSocket; att: Attach } => !!x.att?.authed);
  }
  /** Serialise once, send to everyone (the SoP push is 5 to 8 KB and goes to up to ten connections). */
  private broadcast(msg: ServerMsg, only?: (a: Attach) => boolean): void {
    const text = JSON.stringify(msg);
    for (const { ws, att } of this.authed()) if (!only || only(att)) { try { ws.send(text); } catch { /* closed */ } }
  }
  private partyOf(pid: string | undefined): Party | null {
    if (!pid) return null;
    for (const [q, s] of Object.entries(this.meta!.seats)) if (s?.kind === "human" && s.id === pid) return q;
    return null;
  }
  private allow(ws: WebSocket): boolean {
    const now = Date.now();
    const r = this.rate.get(ws) ?? { sec: [], min: [] };
    r.sec = r.sec.filter((t) => t > now - 1000); r.min = r.min.filter((t) => t > now - 60_000);
    if (r.sec.length >= PER_SECOND || r.min.length >= PER_MINUTE) { this.rate.set(ws, r); return false; }
    r.sec.push(now); r.min.push(now); this.rate.set(ws, r);
    return true;
  }

  private lobbyView(): LobbyView {
    const m = this.meta!;
    const socks = this.authed();
    const connected = new Set(socks.map((s) => s.att.pid));
    const seated = new Set(Object.values(m.seats).filter((s): s is Extract<SeatSlot, { kind: "human" }> => s?.kind === "human").map((s) => s.id));
    const members: LobbyView["members"] = [];
    for (const [q, s] of Object.entries(m.seats)) if (s?.kind === "human") members.push({ id: s.id, username: s.username, party: q, connected: connected.has(s.id) });
    const watchers = new Map<string, string>();
    for (const { att } of socks) if (att.pid && !seated.has(att.pid)) watchers.set(att.pid, att.username ?? "?");
    for (const [id, username] of watchers) members.push({ id, username, party: null, connected: true });
    return {
      code: m.code, status: m.status, host: m.host, pack: m.pack, params: m.params, officialCandidate: m.officialCandidate, ranked: m.ranked, timer: m.timer, seats: m.seats,
      runner: m.runner ? { id: m.runner.id, username: m.runner.username } : null, members, spectators: watchers.size, replaced: m.replaced,
    };
  }
  private broadcastLobby(): void { this.broadcast({ t: "lobby", lobby: this.lobbyView() }); }

  // ---- messages --------------------------------------------------------------------------------------------------

  private async onMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const att = ws.deserializeAttachment() as Attach | null;
    if (!att) return;
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE) { this.send(ws, { t: "error", code: "MESSAGE_TOO_LARGE", message: "Messages are limited to 16 KB." }); return; }
    let msg: ClientMsg;
    try { msg = JSON.parse(raw); if (!msg || typeof msg.t !== "string") throw 0; } catch { this.send(ws, { t: "error", code: "BAD_JSON", message: "Malformed message." }); return; }
    if (!this.allow(ws)) { this.send(ws, { t: "error", code: "RATE_LIMITED", message: "Too many messages." }); return; }
    if (msg.t === "ping") { this.send(ws, { t: "pong" }); return; }
    const meta = await this.load(att.code);
    if (!meta) { this.send(ws, { t: "error", code: "NO_SUCH_GAME", message: "This game is no longer available." }); ws.close(4004, "gone"); return; }
    if (msg.t === "hello") { await this.hello(ws, att, msg.token); return; }
    if (!att.authed) { this.send(ws, { t: "error", code: "UNAUTHENTICATED", message: "Send hello first." }); return; }
    const pid = att.pid!;
    switch (msg.t) {
      case "claim_seat": return this.claimSeat(ws, pid, msg.party);
      case "release_seat": return this.releaseSeat(ws, pid, msg.party);
      case "leave": return this.releaseSeat(ws, pid, this.partyOf(pid) ?? "");
      case "set_seat": return this.setSeat(ws, pid, msg);
      case "set_params": return this.setParams(ws, pid, msg.params);
      case "set_timer": return this.setTimer(ws, pid, msg);
      case "submit_pickup": return this.submitPickup(ws, att, msg);
      case "start": return this.start(ws, pid);
      case "submit_turn": return this.submitTurn(ws, att, msg);
      case "submit_manifesto": return this.submitManifesto(ws, att, msg);
      case "runner_claim": return this.runnerClaim(ws, att);
      case "runner_release": return this.runnerRelease(ws, pid);
      case "replace_with_bot": return this.replaceWithBot(ws, pid, msg);
      case "abandon": if (pid !== meta.host.id) return this.fail(ws, "NOT_HOST", "Only the host may abandon the game."); return this.abandon("host");
      case "sync": return this.sync(ws);
      default: this.send(ws, { t: "error", code: "UNKNOWN_MESSAGE", message: `Unknown message type ${(msg as { t: string }).t}.` });
    }
  }
  private fail(ws: WebSocket, code: string, message: string): void { this.send(ws, { t: "error", code, message }); }

  private async hello(ws: WebSocket, att: Attach, token: string): Promise<void> {
    const player = await playerFromToken(this.env, token);
    if (!player) { this.send(ws, { t: "error", code: "UNAUTHENTICATED", message: "Sign in again." }); ws.close(4001, "unauthenticated"); return; }
    const m = this.meta!;
    const others = this.authed();
    const seated = !!this.partyOf(player.id);
    const watchers = new Set(others.filter((x) => !this.partyOf(x.att.pid)).map((x) => x.att.pid));
    if (others.length >= MAX_CONNECTIONS || (!seated && m.status !== "lobby" && !watchers.has(player.id) && watchers.size >= MAX_SPECTATORS)) {
      this.send(ws, { t: "error", code: "ROOM_FULL", message: "This game cannot take more connections." }); ws.close(4003, "full"); return;
    }
    const next: Attach = { code: att.code, authed: true, pid: player.id, username: player.username, admin: player.role === "admin" };
    ws.serializeAttachment(next);
    m.names[player.id] = player.username;
    if (m.runner?.id === player.id) { m.runnerLostAt = null; }
    await this.save();
    const party = this.partyOf(player.id);
    const you: WelcomeView = { id: player.id, username: player.username, admin: next.admin!, role: party ? "player" : "spectator", party };
    this.send(ws, { t: "welcome", you, lobby: this.lobbyView(), sop: await this.ctx.storage.get<Sop>("sop") ?? null, manifesto_submitted: (await this.ctx.storage.get<Sop>("sop"))?.manifesto_submitted ?? [], timer: this.timerView() });
    this.broadcastLobby();
    await this.notifyRunner();
  }

  private async onDisconnect(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as Attach | null;
    const m = this.meta ?? (att ? await this.load() : null);
    if (!m || !att?.authed) return;
    const stillHere = this.authed().some((x) => x.ws !== ws && x.att.pid === att.pid);
    if (!stillHere && m.runner?.id === att.pid) {
      m.lastRunnerId = att.pid!; m.runner = null; m.runnerLostAt = Date.now();
      await this.save();
      this.broadcast({ t: "runner", runner: null });
    }
    this.broadcastLobby();
  }

  // ---- lobby -----------------------------------------------------------------------------------------------------

  private async claimSeat(ws: WebSocket, pid: string, party: Party): Promise<void> {
    const m = this.meta!;
    if (m.status !== "lobby") return this.fail(ws, "NOT_IN_LOBBY", "Seats can only be claimed in the lobby.");
    if (!this.pack.partyIndex.hasOwnProperty(party)) return this.fail(ws, "BAD_PARTY", "Unknown party.");
    if (this.partyOf(pid)) return this.fail(ws, "ALREADY_SEATED", "You already hold a seat; release it first.");
    if (m.seats[party]) return this.fail(ws, "SEAT_TAKEN", "That seat is taken.");
    const claim = await claimMembership(this.env.DB, pid, m.code);
    if (!claim.ok) { this.send(ws, { t: "error", code: "ALREADY_IN_GAME", message: `You are already in game ${claim.other}.` }); return; }
    m.seats[party] = { kind: "human", id: pid, username: m.names[pid] ?? "?" };
    await this.save(); await this.resetIdle();
    this.broadcastLobby();
  }
  private async releaseSeat(ws: WebSocket, pid: string, party: Party): Promise<void> {
    const m = this.meta!;
    if (m.status !== "lobby") return this.fail(ws, "NOT_IN_LOBBY", "Seats can only be released in the lobby.");
    const s = m.seats[party];
    if (!s || s.kind !== "human" || s.id !== pid) return this.fail(ws, "NOT_YOUR_SEAT", "That is not your seat.");
    m.seats[party] = null;
    if (pid !== m.host.id) await releaseMembership(this.env.DB, pid, m.code); // the host stays in the game they created
    await this.save(); await this.resetIdle();
    this.broadcastLobby();
  }
  private async setSeat(ws: WebSocket, pid: string, msg: Extract<ClientMsg, { t: "set_seat" }>): Promise<void> {
    const m = this.meta!;
    if (pid !== m.host.id) return this.fail(ws, "NOT_HOST", "Only the host may do that.");
    if (m.status !== "lobby") return this.fail(ws, "NOT_IN_LOBBY", "Seats can only be changed in the lobby.");
    if (!this.pack.partyIndex.hasOwnProperty(msg.party)) return this.fail(ws, "BAD_PARTY", "Unknown party.");
    if (m.seats[msg.party]?.kind === "human") return this.fail(ws, "SEAT_HAS_PLAYER", "A player holds that seat; they must release it.");
    if (msg.kind === "open") m.seats[msg.party] = null;
    else {
      const ok = await this.env.DB.prepare("SELECT 1 AS x FROM bots WHERE id = ? AND version = ? AND status = 'released'").bind(msg.bot, msg.version).first();
      if (!ok) return this.fail(ws, "UNKNOWN_BOT", "That bot is not in the registry.");
      if (m.ranked) return this.fail(ws, "E_RANKED", "Ranked games are for real players only.");
      m.seats[msg.party] = { kind: "bot", bot: msg.bot, version: msg.version };
    }
    await this.save(); await this.resetIdle();
    this.broadcastLobby();
  }
  private async setParams(ws: WebSocket, pid: string, params: Partial<Params>): Promise<void> {
    const m = this.meta!;
    if (pid !== m.host.id) return this.fail(ws, "NOT_HOST", "Only the host may do that.");
    if (m.status !== "lobby") return this.fail(ws, "NOT_IN_LOBBY", "Parameters can only be changed in the lobby.");
    const r = resolveParams(this.pack, { ...m.params, ...(params ?? {}) });
    if (!r.ok) return this.fail(ws, r.code, r.message);
    const bad = validateSettings(this.pack, r.value, m.timer, m.ranked);
    if (bad) return this.fail(ws, "E_SETTINGS", bad);
    m.params = r.value;
    await this.env.DB.prepare("UPDATE games SET params = ? WHERE code = ?").bind(JSON.stringify(m.params), m.code).run();
    await this.save(); await this.resetIdle();
    this.broadcastLobby();
  }

  private async setTimer(ws: WebSocket, pid: string, msg: Extract<ClientMsg, { t: "set_timer" }>): Promise<void> {
    const m = this.meta!;
    if (pid !== m.host.id) return this.fail(ws, "NOT_HOST", "Only the host may do that.");
    if (m.status !== "lobby") return this.fail(ws, "NOT_IN_LOBBY", "The timer can only be changed in the lobby.");
    const timer = { move_seconds: msg.move_seconds, poll_seconds: msg.poll_seconds };
    const bad = validateSettings(this.pack, m.params, timer, m.ranked);
    if (bad) return this.fail(ws, "E_SETTINGS", bad);
    m.timer = timer;
    await this.env.DB.prepare("UPDATE games SET timer = ? WHERE code = ?").bind(JSON.stringify(timer), m.code).run();
    await this.save(); await this.resetIdle();
    this.broadcastLobby();
  }

  private async start(ws: WebSocket, pid: string): Promise<void> {
    const m = this.meta!;
    if (pid !== m.host.id) return this.fail(ws, "NOT_HOST", "Only the host may start the game.");
    if (m.status !== "lobby") return this.fail(ws, "NOT_IN_LOBBY", "The game has already started.");
    const pack = this.pack;
    if (!pack.partyCodes.every((q) => m.seats[q])) return this.fail(ws, "SEATS_NOT_FILLED", "All five seats must be filled.");
    if (!pack.partyCodes.some((q) => m.seats[q]?.kind === "human")) return this.fail(ws, "NO_HUMAN", "At least one seat must be held by a person.");
    const bad = validateSettings(pack, m.params, m.timer, m.ranked);
    if (bad) return this.fail(ws, "E_SETTINGS", bad);
    const seed = new DataView(crypto.getRandomValues(new Uint8Array(4)).buffer).getUint32(0) & 0x7fffffff;
    const seats = Object.fromEntries(pack.partyCodes.map((q) => { const s = m.seats[q]!; return [q, s.kind === "human" ? { kind: "human" as const, id: s.id } : { kind: "bot" as const, bot: s.bot, version: s.version }]; }));
    const sop = newGame(pack, m.params, seats, seed, m.code);
    m.status = "campaign"; m.startedAt = Date.now();
    const hostAdmin = this.authed().some((x) => x.att.pid === m.host.id && x.att.admin);
    if (this.authed().some((x) => x.att.pid === m.host.id) && (!m.officialCandidate || hostAdmin)) m.runner = { id: m.host.id, username: m.host.username, admin: hostAdmin };
    await this.env.DB.prepare("UPDATE games SET status = 'campaign' WHERE code = ?").bind(m.code).run();
    await this.save({ sop }); await this.resetIdle();
    this.broadcastLobby();
    this.broadcast({ t: "sop", sop });
    this.broadcast({ t: "runner", runner: m.runner ? { id: m.runner.id, username: m.runner.username } : null });
    await this.beginTurn();
  }

  // ---- play ------------------------------------------------------------------------------------------------------

  /** Who may submit for `party`: its human, or the runner when the seat is a bot. */
  private controller(att: Attach, party: Party, as: Party | undefined): { ok: true; viaRunner: boolean } | { ok: false; code: string; message: string } {
    const m = this.meta!;
    const seat = m.seats[party];
    if (!seat) return { ok: false, code: "NOT_YOUR_SEAT", message: "That seat is empty." };
    if (seat.kind === "human") {
      if (as) return { ok: false, code: "NOT_A_BOT_SEAT", message: "That seat is held by a person." };
      return seat.id === att.pid ? { ok: true, viaRunner: false } : { ok: false, code: "NOT_YOUR_SEAT", message: "That is not your seat." };
    }
    if (!as || as !== party) return { ok: false, code: "NOT_YOUR_SEAT", message: "That seat is a bot's; it must be played by the bot runner." };
    if (m.runner?.id !== att.pid) return { ok: false, code: "NOT_RUNNER", message: "Only the bot runner may play bot seats." };
    return { ok: true, viaRunner: true };
  }

  private async submitTurn(ws: WebSocket, att: Attach, msg: Extract<ClientMsg, { t: "submit_turn" }>): Promise<void> {
    const m = this.meta!;
    const sop = await this.ctx.storage.get<Sop>("sop");
    if (m.status !== "campaign" || !sop) return void this.reject(ws, "E_STATUS", "The game is not in the campaign stage.");
    if (this.inPollWindow()) return void this.reject(ws, "E_POLL_WINDOW", "Wait for the opinion poll to finish before moving.");
    if (typeof msg.party !== "string" || !this.pack.partyIndex.hasOwnProperty(msg.party)) return void this.reject(ws, "E_UNKNOWN_FORMAT", "Unknown party.");
    const who = this.controller(att, msg.party, msg.as);
    if (!who.ok) return void this.reject(ws, who.code, who.message);
    const body: TurnBody = { pickup: msg.pickup, board: msg.board, happy: msg.happy };
    const subHash = hashValue({ base: msg.base, pos: msg.pos, party: msg.party, pickup: msg.pickup ?? null, board: msg.board ?? null, happy: msg.happy ?? null });
    const last = await this.ctx.storage.get<Last>(`last:${msg.party}`);
    if (last && last.subHash === subHash) return void this.send(ws, { t: "accepted", version: last.version, hash: last.hash }); // idempotence (spec 7.4)
    const res = applyTurn(this.pack, sop, { game: m.code, base: msg.base, pos: msg.pos, party: msg.party, pickup: msg.pickup, board: msg.board, happy: msg.happy });
    if (!res.ok) {
      this.reject(ws, res.code, res.message);
      if (who.viaRunner) await this.countRejection(msg.party);
      return;
    }
    const seat = m.seats[msg.party]!;
    const info: Partial<TurnEntry> = { ts: Date.now() };
    if (seat.kind === "bot") { info.bot = `${seat.bot}@${seat.version}`; info.runner = att.pid; info.runner_admin = m.runner?.admin ?? false; }
    await this.commitTurn(sop, res.value, msg.party, body, info, { subHash });
    this.send(ws, { t: "accepted", version: res.value.version, hash: res.value.hash });
  }

  private reject(ws: WebSocket, code: string, message: string): void { this.send(ws, { t: "rejected", code, message }); }

  private async countRejection(party: Party): Promise<void> {
    const m = this.meta!;
    m.rejections[party] = (m.rejections[party] ?? 0) + 1;
    if (m.rejections[party] >= FALLBACK_AFTER) { m.rejections[party] = 0; await this.playFallback(party); } else await this.save();
  }

  /** Persist an accepted turn, push it, and prompt the runner (spec 7.4, step 4). */
  private async commitTurn(before: Sop, after: Sop, party: Party, body: TurnBody, info: Partial<TurnEntry>, last?: { subHash: string }): Promise<void> {
    const m = this.meta!;
    const entry = turnEntry(party, body, before, after, info);
    m.rejections[party] = 0;
    if (after.status === "manifesto") m.status = "manifesto";
    const extra: Record<string, unknown> = { sop: after, [LOG(after.version)]: entry };
    if (last) extra[`last:${party}`] = { subHash: last.subHash, version: after.version, hash: after.hash } satisfies Last;
    await this.save(extra);
    await this.resetIdle();
    this.broadcast({ t: "sop", sop: after });
    if (after.status === "manifesto") this.broadcast({ t: "manifesto_status", submitted: [] });
    await this.afterAdvance(before, after);
  }

  private async playFallback(party: Party): Promise<void> {
    const m = this.meta!;
    const sop = (await this.ctx.storage.get<Sop>("sop"))!;
    const seat = m.seats[party];
    const botId = seat?.kind === "bot" ? `${seat.bot}@${seat.version}` : undefined;
    if (m.status === "campaign" && sop.next && this.pack.partyAtTurn(sop.next[1]) === party) {
      const body = minimalTurn(this.pack, sop, party);
      const res = applyTurn(this.pack, sop, { game: m.code, base: sop.hash, pos: sop.next, party, ...body });
      if (res.ok) await this.commitTurn(sop, res.value, party, body, { ts: Date.now(), bot: botId, fallback: true, runner: m.runner?.id, runner_admin: m.runner?.admin ?? false });
    } else if (m.status === "manifesto" && !sop.manifesto_submitted.includes(party)) {
      await this.storeManifesto(sop, party, fallbackManifesto(this.pack, sop, party), true);
    }
  }

  private async submitManifesto(ws: WebSocket, att: Attach, msg: Extract<ClientMsg, { t: "submit_manifesto" }>): Promise<void> {
    const m = this.meta!;
    const sop = await this.ctx.storage.get<Sop>("sop");
    if (m.status !== "manifesto" || !sop) return void this.reject(ws, "E_STATUS", "The game is not in the manifesto stage.");
    if (this.inPollWindow()) return void this.reject(ws, "E_POLL_WINDOW", "Wait for the opinion poll to finish before choosing manifestos.");
    if (typeof msg.party !== "string" || !this.pack.partyIndex.hasOwnProperty(msg.party)) return void this.reject(ws, "E_UNKNOWN_FORMAT", "Unknown party.");
    const who = this.controller(att, msg.party, msg.as);
    if (!who.ok) return void this.reject(ws, who.code, who.message);
    const res = applyManifesto(this.pack, sop, { game: m.code, base: msg.base, party: msg.party, cards: msg.cards });
    if (!res.ok) { this.reject(ws, res.code, res.message); if (who.viaRunner) await this.countRejection(msg.party); return; }
    const set = (validateManifesto(this.pack, sop, msg.party, msg.cards) as { ok: true; value: CardNo[] }).value;
    await this.storeManifesto(res.value, msg.party, set, false);
    this.send(ws, { t: "accepted", version: sop.version, hash: sop.hash });
  }

  /** Keep the manifesto secret until the fifth arrives, then reveal, score and seal (spec 7.4, steps 5 and 6). */
  private async storeManifesto(sop: Sop, party: Party, cards: CardNo[], fallback: boolean): Promise<void> {
    const m = this.meta!;
    const man = (await this.ctx.storage.get<Record<Party, CardNo[]>>("man")) ?? {};
    man[party] = cards;
    const submitted = this.pack.partyCodes.filter((q) => man[q]);
    const updated: Sop = { ...sop, manifesto_submitted: submitted };
    m.rejections[party] = 0;
    await this.save({ man, sop: updated });
    await this.resetIdle();
    this.broadcast({ t: "manifesto_status", submitted });
    if (fallback) await this.ctx.storage.put(`fallback:${party}`, true);
    if (submitted.length < this.pack.partyCodes.length) { await this.notifyRunner(); return; }
    const fin = revealAndFinish(this.pack, updated, man);
    if (!fin.ok) { this.broadcast({ t: "error", code: fin.code, message: fin.message }); return; }
    await this.seal(fin.value, man);
  }

  private async seal(final: Sop, manifestos: Record<Party, CardNo[]>): Promise<void> {
    const m = this.meta!;
    const fallbacks = await this.ctx.storage.list<boolean>({ prefix: "fallback:" });
    const mEntry: ManifestoEntry = manifestoEntry(manifestos, final, { ts: Date.now() });
    if (fallbacks.size) (mEntry as ManifestoEntry & { fallback?: Party[] }).fallback = [...fallbacks.keys()].map((k) => k.slice(9));
    await this.ctx.storage.put(LOG(final.version), mEntry);
    const entries = [...(await this.ctx.storage.list<RecordEntry>({ prefix: "log:" })).values()];
    const finished = Date.now();
    const header = {
      format: 1, game: m.code, pack: final.pack, rules: final.rules, engine: ENGINE_VERSION, params: final.params, rng_seed: final.rng_seed, seats: final.seats,
      source: "live", official: false, official_candidate: m.officialCandidate, complete: true, created: m.startedAt ?? m.created, finished,
      ranked: m.ranked, timer: m.timer, ...(m.replaced.length ? { replaced: m.replaced } : {}),
    } as RecordHeader;
    const record: GameRecord = { header, entries };
    if (this.env.VERIFY_ON_SEAL === "true") {
      const v = verifyRecord(this.pack, record);
      if (!v.ok) { this.broadcast({ t: "error", code: "SELF_CHECK_FAILED", message: v.message }); }
    }
    const results = final.results!;
    const lineup = Object.fromEntries(this.pack.partyCodes.map((q) => { const s = m.seats[q]!; return [q, s.kind === "human" ? { kind: "human", username: s.username } : s]; }));
    const summary = { seats_won: results.seats_won, winners: results.winners, ranks: results.ranks, lineup };
    const db = this.env.DB;
    const stmts: D1PreparedStatement[] = [
      db.prepare("UPDATE games SET status = 'finished', record = ?, summary = ?, results_hash = ?, finished = ? WHERE code = ?").bind(JSON.stringify(record), JSON.stringify(summary), hashValue(results), finished, m.code),
    ];
    for (const q of this.pack.partyCodes) {
      const s = m.seats[q]!;
      if (s.kind !== "human") continue;
      const first = results.winners.includes(q) ? 1 : 0;
      stmts.push(
        db.prepare("INSERT INTO participation (player_id, game_code, party, finished, seats_won, place) VALUES (?, ?, ?, ?, ?, ?)").bind(s.id, m.code, q, finished, results.seats_won[q], results.ranks[q]),
        db.prepare("UPDATE players SET games_played = games_played + 1, firsts = firsts + ?, seats_won_total = seats_won_total + ? WHERE id = ?").bind(first, results.seats_won[q], s.id),
      );
    }
    stmts.push(db.prepare("DELETE FROM active_membership WHERE game_code = ?").bind(m.code));
    await db.batch(stmts);
    m.status = "finished"; m.clock = null; m.clearAt = Date.now() + CLEAR_AFTER;
    await this.save({ sop: final });
    await this.rearm();
    this.broadcast({ t: "timer", timer: null });
    this.broadcast({ t: "finished", sop: final, record: true });
    this.broadcastLobby();
  }

  // ---- runner, replacement, abandonment --------------------------------------------------------------------------

  private async runnerClaim(ws: WebSocket, att: Attach): Promise<void> {
    const m = this.meta!;
    const pid = att.pid!;
    if (m.status !== "campaign" && m.status !== "manifesto" && m.status !== "lobby") return this.fail(ws, "NOT_ACTIVE", "The game is over.");
    if (this.runnerConnected()) return this.fail(ws, "RUNNER_EXISTS", "There is already a bot runner.");
    const now = Date.now();
    const grace = m.runnerLostAt === null || now - m.runnerLostAt >= RUNNER_GRACE_MS || m.lastRunnerId === pid;
    if (!grace) return this.fail(ws, "RUNNER_GRACE", "Wait 30 seconds after the runner disconnects before claiming.");
    if (!this.partyOf(pid) && pid !== m.host.id) return this.fail(ws, "NOT_A_PLAYER", "Only players may run bots.");
    const row = await this.env.DB.prepare("SELECT role, disabled FROM players WHERE id = ?").bind(pid).first<{ role: string; disabled: number }>();
    if (!row || row.disabled) return this.fail(ws, "FORBIDDEN", "Not allowed.");
    const admin = row.role === "admin";
    if (m.officialCandidate && !admin) return this.fail(ws, "ADMIN_RUNNER_ONLY", "In an official-candidate game only an administrator may run the bots.");
    m.runner = { id: pid, username: m.names[pid] ?? att.username ?? "?", admin }; m.runnerLostAt = null;
    await this.save();
    this.broadcast({ t: "runner", runner: { id: pid, username: m.runner.username } });
    this.broadcastLobby();
    await this.notifyRunner();
  }
  private async runnerRelease(ws: WebSocket, pid: string): Promise<void> {
    const m = this.meta!;
    if (m.runner?.id !== pid) return this.fail(ws, "NOT_RUNNER", "You are not the runner.");
    m.lastRunnerId = pid; m.runner = null; m.runnerLostAt = Date.now() - RUNNER_GRACE_MS; // voluntary release: no waiting period
    await this.save();
    this.broadcast({ t: "runner", runner: null });
    this.broadcastLobby();
  }
  private runnerConnected(): boolean { const r = this.meta!.runner; return !!r && this.authed().some((x) => x.att.pid === r.id); }

  /** Tell the runner which bot seats are waiting (spec 7.4, step 4). */
  private async notifyRunner(): Promise<void> {
    const m = this.meta!;
    if (!m.runner || (m.status !== "campaign" && m.status !== "manifesto") || this.inPollWindow()) return;
    const sop = await this.ctx.storage.get<Sop>("sop");
    if (!sop) return;
    const targets = this.authed().filter((x) => x.att.pid === m.runner!.id);
    if (!targets.length) return;
    const waiting: { party: Party; stage: "turn" | "manifesto" }[] = [];
    if (m.status === "campaign" && sop.next) waiting.push({ party: this.pack.partyAtTurn(sop.next[1]), stage: "turn" });
    else if (m.status === "manifesto") for (const q of this.pack.partyCodes) if (!sop.manifesto_submitted.includes(q)) waiting.push({ party: q, stage: "manifesto" });
    for (const w of waiting) {
      const s = m.seats[w.party];
      if (s?.kind === "bot") for (const t of targets) this.send(t.ws, { t: "bot_turn", stage: w.stage, party: w.party, bot: s.bot, version: s.version, version_number: sop.version });
    }
  }

  private async replaceWithBot(ws: WebSocket, pid: string, msg: Extract<ClientMsg, { t: "replace_with_bot" }>): Promise<void> {
    const m = this.meta!;
    if (pid !== m.host.id) return this.fail(ws, "NOT_HOST", "Only the host may do that.");
    if (m.status !== "campaign" && m.status !== "manifesto") return this.fail(ws, "NOT_IN_PLAY", "Only a game in play can have a player replaced.");
    const seat = m.seats[msg.party];
    if (!seat || seat.kind !== "human") return this.fail(ws, "NOT_HUMAN", "That seat is not held by a person.");
    const ok = await this.env.DB.prepare("SELECT 1 AS x FROM bots WHERE id = ? AND version = ? AND status = 'released'").bind(msg.bot, msg.version).first();
    if (!ok) return this.fail(ws, "UNKNOWN_BOT", "That bot is not in the registry.");
    const sop = (await this.ctx.storage.get<Sop>("sop"))!;
    if (m.ranked) return this.fail(ws, "E_RANKED", "Ranked games are for real players only.");
    m.seats[msg.party] = { kind: "bot", bot: msg.bot, version: msg.version };
    m.replaced.push({ party: msg.party, at_version: sop.version });
    await this.env.DB.prepare("DELETE FROM active_membership WHERE player_id = ? AND game_code = ?").bind(seat.id, m.code).run();
    await this.save();
    this.broadcastLobby();
    if (m.clock?.phase === "move" && m.clock.party === msg.party) await this.beginTurn();
    else await this.notifyRunner();
  }

  private async abandon(_reason: "host" | "idle"): Promise<void> {
    const m = this.meta!;
    if (m.status === "finished" || m.status === "abandoned") return;
    await this.env.DB.batch(abandonStatements(this.env.DB, m.code));
    await this.finishAbandon();
  }
  private async finishAbandon(): Promise<void> {
    this.broadcast({ t: "abandoned" });
    for (const ws of this.ctx.getWebSockets()) { try { ws.close(4000, "abandoned"); } catch { /* closed */ } }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.meta = null;
  }

  // ---- clocks, timeouts and pickups (docs/AMENDMENTS.md, P3) -----------------------------------------------------

  private timerView(): TimerView | null {
    const c = this.meta?.clock;
    return c ? { phase: c.phase, party: c.party, deadline: c.deadline, now: Date.now(), seconds: c.seconds } : null;
  }
  private broadcastClock(): void { this.broadcast({ t: "timer", timer: this.timerView() }); }
  private inPollWindow(): boolean { const c = this.meta?.clock; return !!c && c.phase === "poll" && Date.now() < c.deadline; }
  private partyName(q: Party): string { return this.pack.parties.find((p) => p.code === q)?.name ?? q; }

  /** A turn has just been accepted or timed out: if a round ended, pause for the poll; otherwise the next mover begins. */
  private async afterAdvance(before: Sop, after: Sop): Promise<void> {
    const m = this.meta!;
    const roundEnded = after.status === "manifesto" || (!!before.next && !!after.next && after.next[0] !== before.next[0]);
    if (roundEnded && m.timer.poll_seconds > 0) {
      const secs = m.timer.poll_seconds;
      m.clock = { phase: "poll", party: null, deadline: Date.now() + secs * 1000, seconds: secs };
      await this.save(); await this.rearm();
      this.broadcastClock();
      return;
    }
    await this.beginTurn();
  }

  /** Settle debts for the party about to move (or everyone, once play is over), then start its clock and prompt the runner. */
  private async beginTurn(): Promise<void> {
    const m = this.meta!;
    let sop = (await this.ctx.storage.get<Sop>("sop"))!;
    const owing = m.status === "campaign" && sop.next ? partiesOwing(sop).filter((q) => q === this.pack.partyAtTurn(sop.next![1])) : m.status === "manifesto" ? partiesOwing(sop) : [];
    for (const q of owing) { await this.payAutomatically(q); sop = (await this.ctx.storage.get<Sop>("sop"))!; }
    m.clock = null;
    if (m.status === "campaign" && sop.next && m.timer.move_seconds > 0) {
      const party = this.pack.partyAtTurn(sop.next[1]);
      if (m.seats[party]?.kind === "human") m.clock = { phase: "move", party, deadline: Date.now() + m.timer.move_seconds * 1000, seconds: m.timer.move_seconds };
    }
    await this.save(); await this.rearm();
    this.broadcastClock();
    await this.notifyRunner();
  }

  private async clockExpired(): Promise<void> {
    const m = this.meta!;
    const c = m.clock!;
    if (c.phase === "poll") { m.clock = null; await this.beginTurn(); return; }
    const sop = await this.ctx.storage.get<Sop>("sop");
    if (m.status !== "campaign" || !sop?.next || this.pack.partyAtTurn(sop.next[1]) !== c.party) { await this.beginTurn(); return; }
    const res = applyTimeout(this.pack, sop);
    if (!res.ok) { m.clock = null; await this.save(); this.broadcast({ t: "error", code: res.code, message: res.message }); return; }
    const entry: TimeoutEntry = { type: "timeout", v: res.value.version, pos: sop.next, party: c.party!, hash: res.value.hash, ts: Date.now() };
    const after = res.value;
    if (after.status === "manifesto") m.status = "manifesto";
    m.clock = null;
    await this.save({ sop: after, [LOG(after.version)]: entry });
    await this.resetIdle();
    this.broadcast({ t: "sop", sop: after });
    this.broadcast({ t: "event", kind: "timeout", party: c.party!, text: `${this.partyName(c.party!)} ran out of time: no card was placed. The pickup is still owed.` });
    if (after.status === "manifesto") this.broadcast({ t: "manifesto_status", submitted: [] });
    await this.afterAdvance(sop, after);
  }

  /** The server picks for a party that never paid its debt (deterministic, so replays agree). */
  private async payAutomatically(party: Party): Promise<void> {
    const sop = (await this.ctx.storage.get<Sop>("sop"))!;
    const pickup = autoPickCopies(sop, party);
    const res = applyLatePickup(this.pack, sop, party, pickup);
    if (!res.ok) return;
    const entry: PickupEntry = { type: "auto_pickup", v: res.value.version, party, pickup, hash: res.value.hash, ts: Date.now() };
    await this.save({ sop: res.value, [LOG(res.value.version)]: entry });
    this.broadcast({ t: "sop", sop: res.value });
    this.broadcast({ t: "event", kind: "auto_pickup", party, text: `${pickup.length === 1 ? "A card was" : "Cards were"} picked up at random for ${this.partyName(party)}.` });
  }

  private async submitPickup(ws: WebSocket, att: Attach, msg: Extract<ClientMsg, { t: "submit_pickup" }>): Promise<void> {
    const m = this.meta!;
    const sop = await this.ctx.storage.get<Sop>("sop");
    if ((m.status !== "campaign" && m.status !== "manifesto") || !sop) return void this.reject(ws, "E_STATUS", "The game is not in play.");
    if (typeof msg.party !== "string" || !this.pack.partyIndex.hasOwnProperty(msg.party)) return void this.reject(ws, "E_UNKNOWN_FORMAT", "Unknown party.");
    const seat = m.seats[msg.party];
    if (seat?.kind !== "human" || seat.id !== att.pid) return void this.reject(ws, "NOT_YOUR_SEAT", "That is not your seat.");
    const subHash = hashValue({ pickup: msg.pickup ?? null, party: msg.party, kind: "late" });
    const last = await this.ctx.storage.get<Last>(`last:pickup:${msg.party}`);
    if (last && last.subHash === subHash && (sop.pending?.[msg.party] ?? 0) === 0) return void this.send(ws, { t: "accepted", version: last.version, hash: last.hash });
    const res = applyLatePickup(this.pack, sop, msg.party, msg.pickup);
    if (!res.ok) return void this.reject(ws, res.code, res.message);
    const entry: PickupEntry = { type: "pickup", v: res.value.version, party: msg.party, pickup: msg.pickup, hash: res.value.hash, ts: Date.now() };
    await this.save({ sop: res.value, [LOG(res.value.version)]: entry, [`last:pickup:${msg.party}`]: { subHash, version: res.value.version, hash: res.value.hash } satisfies Last });
    await this.resetIdle();
    this.broadcast({ t: "sop", sop: res.value });
    this.broadcast({ t: "event", kind: "late_pickup", party: msg.party, text: `${this.partyName(msg.party)} picked up late.` });
    this.send(ws, { t: "accepted", version: res.value.version, hash: res.value.hash });
  }

  private async sync(ws: WebSocket): Promise<void> {
    const sop = await this.ctx.storage.get<Sop>("sop");
    this.send(ws, { t: "lobby", lobby: this.lobbyView() });
    this.send(ws, { t: "timer", timer: this.timerView() });
    if (sop) {
      this.send(ws, { t: "sop", sop });
      if (sop.status === "manifesto") this.send(ws, { t: "manifesto_status", submitted: sop.manifesto_submitted });
    }
    await this.notifyRunner();
  }
}
