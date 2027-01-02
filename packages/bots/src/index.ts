export * from "./prng";
export * from "./kit";
export * from "./baselines";
export * from "./heuristic";
export * from "./judge";
export * from "./search";
import { searchBot } from "./search";
import { heuristicBot } from "./heuristic";
import { greedyBot, randomBot } from "./baselines";
import type { Bot } from "./kit";
const BOTS: Record<string, Bot> = { "random@1.0": randomBot, "greedy@1.0": greedyBot, "heuristic@1.0": heuristicBot, "search@1.0": searchBot };
export function createBot(id: string, version: string): Bot {
  const b = BOTS[`${id}@${version}`];
  if (!b) throw new Error(`Unknown bot ${id}@${version}`);
  return b;
}
export const BOT_IDS = Object.keys(BOTS);
