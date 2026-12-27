import type { CardNo, CopyId, Params, Party, SeatAssignment, Sop } from "./types";

/** Messages between the website (or a bot runner) and the game room (spec 6.3 and 7.4). Types only; shared by worker and web. */
export type SeatSlot = { kind: "human"; id: string; username: string } | { kind: "bot"; bot: string; version: string } | null;

export type ClientMsg =
  | { t: "hello"; token: string }
  | { t: "claim_seat"; party: Party }
  | { t: "release_seat"; party: Party }
  | { t: "leave" }
  | { t: "set_seat"; party: Party; kind: "bot"; bot: string; version: string }
  | { t: "set_seat"; party: Party; kind: "open" }
  | { t: "set_params"; params: Partial<Params> }
  | { t: "set_timer"; move_seconds: number; poll_seconds: number }
  | { t: "submit_pickup"; game: string; party: Party; pickup: CopyId[] }
  | { t: "start" }
  | { t: "submit_turn"; game: string; base: string; pos: [number, number]; party: Party; as?: Party; pickup: CopyId[]; board: Record<string, CopyId[]>; happy: Record<string, number> }
  | { t: "submit_manifesto"; game: string; base: string; party: Party; as?: Party; cards: CardNo[] }
  | { t: "runner_claim" }
  | { t: "runner_release" }
  | { t: "replace_with_bot"; party: Party; bot: string; version: string }
  | { t: "abandon" }
  | { t: "sync"; version?: number }
  | { t: "ping" };

export interface LobbyView {
  code: string;
  status: "lobby" | "campaign" | "manifesto" | "finished" | "abandoned";
  host: { id: string; username: string };
  pack: { id: string; hash: string };
  params: Params;
  officialCandidate: boolean;
  /** Ranked games have fixed rules; the same facts are shown to anyone thinking of joining. */
  ranked: boolean;
  timer: { move_seconds: number; poll_seconds: number };
  seats: Record<Party, SeatSlot>;
  runner: { id: string; username: string } | null;
  members: { id: string; username: string; party: Party | null; connected: boolean }[];
  spectators: number;
  replaced: { party: Party; at_version: number }[];
}

export interface WelcomeView {
  id: string;
  username: string;
  admin: boolean;
  role: "player" | "spectator";
  party: Party | null;
}

export type ServerMsg =
  | { t: "welcome"; you: WelcomeView; lobby: LobbyView; sop: Sop | null; manifesto_submitted: Party[]; timer: TimerView | null }
  | { t: "lobby"; lobby: LobbyView }
  | { t: "sop"; sop: Sop }
  | { t: "accepted"; version: number; hash: string }
  | { t: "rejected"; code: string; message: string }
  | { t: "manifesto_status"; submitted: Party[] }
  | { t: "bot_turn"; stage: "turn" | "manifesto"; party: Party; bot: string; version: string; version_number: number }
  | { t: "runner"; runner: { id: string; username: string } | null }
  | { t: "finished"; sop: Sop; record: boolean }
  | { t: "abandoned" }
  | { t: "error"; code: string; message: string }
  | { t: "timer"; timer: TimerView | null }
  | { t: "event"; kind: "timeout" | "late_pickup" | "auto_pickup"; party: Party; text: string }
  | { t: "pong" };

/** What the clock is counting: a mover's time, or the pause for studying the opinion poll. Times are server clock milliseconds. */
export interface TimerView { phase: "move" | "poll"; party: Party | null; deadline: number; now: number; seconds: number }

export type { SeatAssignment };
