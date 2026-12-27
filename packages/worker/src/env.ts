export interface Env {
  DB: D1Database;
  GAME_ROOM: DurableObjectNamespace<import("./gameRoom").GameRoom>;
  RATE: DurableObjectNamespace<import("./rateLimiter").RateLimiter>;
  SESSION_SECRET: string;
  ALLOWED_ORIGIN: string;
  VERIFY_ON_SEAL?: string;
}
export interface PlayerRow {
  id: string; username: string; role: string; disabled: number; can_host: number; created: number;
  games_played: number; official_games: number; firsts: number; seats_won_total: number;
}
