import type { ClientMsg, ServerMsg } from "@swingometer/engine";
import { wsBase } from "./api";

export type SocketStatus = "connecting" | "open" | "reconnecting" | "closed";
export interface SocketHandlers { onMessage(m: ServerMsg): void; onStatus(s: SocketStatus): void }
type WSCtor = new (url: string) => WebSocket;

/** Close codes after which reconnecting is pointless: abandoned, unauthenticated, room full, game gone. */
const FINAL = new Set([4000, 4001, 4003, 4004]);
export const PACE_MS = 220; // the server allows 5 messages a second per connection; stay just under

/** A game-room connection that says hello on every (re)connect, paces what it sends, and reconnects with backoff. */
export class GameSocket {
  status: SocketStatus = "connecting";
  private ws: WebSocket | null = null;
  private outbox: string[] = [];
  private lastSent = 0;
  private pumpTimer: ReturnType<typeof setTimeout> | null = null;
  private retry = 0;
  private stopped = false;
  constructor(private code: string, private token: string, private h: SocketHandlers, private WS: WSCtor = WebSocket as unknown as WSCtor, private now: () => number = Date.now) {}

  connect(): void {
    this.stopped = false;
    this.set(this.retry ? "reconnecting" : "connecting");
    const ws = new this.WS(`${wsBase()}/api/games/${this.code}/ws`);
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; this.set("open"); ws.send(JSON.stringify({ t: "hello", token: this.token } satisfies ClientMsg)); this.pump(); };
    ws.onmessage = (e) => { try { this.h.onMessage(JSON.parse(String(e.data)) as ServerMsg); } catch { /* ignore malformed frames */ } };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.stopped || FINAL.has(e.code)) { this.set("closed"); return; }
      this.set("reconnecting");
      const wait = Math.min(10_000, 1000 * 2 ** Math.min(this.retry++, 4));
      setTimeout(() => { if (!this.stopped) this.connect(); }, wait);
    };
  }
  /** Queue a message; messages leave at most one per PACE_MS. */
  send(m: ClientMsg): void { this.outbox.push(JSON.stringify(m)); this.pump(); }
  private pump(): void {
    if (this.pumpTimer || !this.ws || this.ws.readyState !== 1 || !this.outbox.length) return;
    const wait = Math.max(0, this.lastSent + PACE_MS - this.now());
    this.pumpTimer = setTimeout(() => {
      this.pumpTimer = null;
      if (this.ws && this.ws.readyState === 1 && this.outbox.length) { this.ws.send(this.outbox.shift()!); this.lastSent = this.now(); }
      this.pump();
    }, wait);
  }
  close(): void { this.stopped = true; this.outbox = []; if (this.pumpTimer) clearTimeout(this.pumpTimer); this.ws?.close(); this.set("closed"); }
  private set(s: SocketStatus): void { if (s !== this.status) { this.status = s; this.h.onStatus(s); } }
}
