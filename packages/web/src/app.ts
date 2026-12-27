export interface Me {
  id: string; username: string; role: string; can_host: boolean; may_host: boolean; live_game: string | null;
  stats: { games_played: number; official_games: number; firsts: number; seats_won_total: number };
}
