import { verifyRecord } from "@swingometer/engine";
import type { ClientMsg, GameRecord, LobbyView, Pack, Party, ServerMsg, Sop, TimerView, WelcomeView } from "@swingometer/engine";
import type { SortDir, SortKey } from "../cards";
import type { DragHost, Payload } from "../logic/dnd";
import { api, session } from "../api";
import { BotRunner } from "../logic/runner";
import { TurnDraft } from "../logic/turnEditor";
import { packFor } from "../packs";
import { GameSocket } from "../socket";
import type { SocketStatus } from "../socket";

export interface GameUi {
  tab: "play" | "board" | "polls";
  /** The tab to go back to when the poll pause ends (null once the viewer chooses a tab themselves). */
  tabBeforePoll: "play" | "board" | null;
  sortKey: SortKey;
  sortDir: SortDir;
  /** Cards chosen to pay an owed pickup. */
  late: string[];
  draft: TurnDraft | null;
  draftVersion: number;
  selected: string | null;
  swapSeat: number | null;
  manifesto: Set<number>;
  busy: boolean;
  error: string;
}

/** Everything the game page knows, fed by the room's messages. */
export class GameController implements DragHost {
  clock: TimerView | null = null;
  /** Server time minus this computer's time, so countdowns are right even if the clocks differ. */
  clockOffset = 0;
  toasts: { id: number; text: string; kind: string }[] = [];
  dragging: Payload | null = null;
  renderPending = false;
  private toastSeq = 0;
  pack!: Pack;
  conn: SocketStatus = "connecting";
  you: WelcomeView | null = null;
  lobby: LobbyView | null = null;
  sop: Sop | null = null;
  submitted: Party[] = [];
  notice = "";
  ended: "abandoned" | "unavailable" | null = null;
  verified: boolean | null = null; // finished games opened later are replayed from their record
  ui: GameUi = { tab: "play", tabBeforePoll: null, sortKey: "number", sortDir: 1, late: [], draft: null, draftVersion: -1, selected: null, swapSeat: null, manifesto: new Set(), busy: false, error: "" };
  private socket: GameSocket | null = null;
  private runner: BotRunner | null = null;
  private listeners: (() => void)[] = [];
  constructor(public code: string) {}

  subscribe(fn: () => void): void { this.listeners.push(fn); }
  changed(): void { for (const fn of this.listeners) fn(); }

  async start(): Promise<void> {
    const info = await api<{ status: string; pack: { hash: string } }>(`/api/games/${this.code}`);
    this.pack = await packFor(info.pack.hash);
    this.runner = new BotRunner(this.pack, (m) => this.act(m), (t) => { this.notice = t; this.changed(); });
    if (info.status === "finished") { await this.loadFinished(); return; }
    if (info.status === "abandoned") { this.ended = "abandoned"; return; }
    this.socket = new GameSocket(this.code, session.token ?? "", { onMessage: (m) => this.onMessage(m), onStatus: (s) => { this.conn = s; this.changed(); } });
    this.socket.connect();
  }
  private async loadFinished(): Promise<void> {
    const rec = await api<GameRecord>(`/api/games/${this.code}/record`);
    const v = verifyRecord(this.pack, rec);
    this.verified = v.ok;
    if (v.ok) this.sop = v.value.finalSop; else this.notice = `The stored record does not replay: ${v.code} ${v.message}`;
  }
  dispose(): void { this.socket?.close(); this.listeners = []; }
  dragEnded(): void { if (this.renderPending) { this.renderPending = false; this.changed(); } }
  private setClock(t: TimerView | null): void {
    const was = this.clock?.phase;
    this.clock = t;
    if (t) this.clockOffset = t.now - Date.now();
    // during the pause everyone is shown the opinion poll, then taken back to where they were
    if (t?.phase === "poll" && was !== "poll" && this.ui.tab !== "polls") { this.ui.tabBeforePoll = this.ui.tab; this.ui.tab = "polls"; }
    if (was === "poll" && t?.phase !== "poll" && this.ui.tabBeforePoll) { this.ui.tab = this.ui.tabBeforePoll; this.ui.tabBeforePoll = null; }
  }
  private toast(text: string, kind: string): void {
    const id = ++this.toastSeq;
    this.toasts = [...this.toasts.slice(-3), { id, text, kind }];
    setTimeout(() => { this.toasts = this.toasts.filter((t) => t.id !== id); this.changed(); }, 7000);
  }
  act(m: ClientMsg): void { this.socket?.send(m); }

  get isHost(): boolean { return !!this.lobby && this.lobby.host.id === this.you?.id; }
  get myParty(): Party | null { return this.you?.party ?? null; }
  get isRunner(): boolean { return !!this.lobby?.runner && this.lobby.runner.id === this.you?.id; }
  get hasBots(): boolean { return !!this.lobby && Object.values(this.lobby.seats).some((s) => s?.kind === "bot"); }

  private onMessage(m: ServerMsg): void {
    switch (m.t) {
      case "welcome": this.you = m.you; this.lobby = m.lobby; this.sop = m.sop; this.submitted = m.manifesto_submitted; this.runner?.forget(); this.setClock(m.timer); break;
      case "timer": this.setClock(m.timer); break;
      case "event": this.toast(m.text, m.kind); break;
      case "lobby":
        this.lobby = m.lobby;
        if (this.you) { const p = Object.entries(m.lobby.seats).find(([, s]) => s?.kind === "human" && s.id === this.you!.id)?.[0] ?? null; this.you = { ...this.you, party: p, role: p ? "player" : "spectator" }; }
        break;
      case "sop": this.sop = m.sop; this.submitted = m.sop.manifesto_submitted; this.ui.busy = false; this.ui.error = ""; break;
      case "manifesto_status": this.submitted = m.submitted; this.ui.busy = false; break;
      case "finished": this.sop = m.sop; this.ui.busy = false; this.ui.tab = "polls"; this.clock = null; break;
      case "accepted": this.ui.busy = false; this.ui.error = ""; break;
      case "rejected": this.ui.busy = false; this.ui.error = m.message; break;
      case "error": this.ui.busy = false; this.ui.error = m.message; this.notice = m.message; break;
      case "abandoned": this.ended = "abandoned"; break;
      case "runner": if (this.lobby) this.lobby = { ...this.lobby, runner: m.runner ? { id: m.runner.id, username: m.runner.username } : null }; break;
      case "bot_turn": if (this.isRunner) void this.runner?.handle(m, this.sop); break;
      case "pong": break;
    }
    this.changed();
  }
}
