/** Bot moves and analysis, run in a Web Worker so that the page stays responsive (inline where there is none). */
import { botSeed, judgeGame } from "@swingometer/bots";
import type { GameRecord, Pack, Party, Sop } from "@swingometer/engine";

import { loadBot } from "./loader";

export type Job =
  | { job: "turn" | "manifesto"; bot: string; version: string; sop: Sop; party: Party }
  | { job: "judge"; record: GameRecord; judge?: string };

export async function execute(pack: Pack, j: Job): Promise<any> {
  if (j.job === "judge") return judgeGame(pack, j.record, j.judge);
  const bot = await loadBot(pack, j.bot, j.version);
  const ctx = { pack, sop: j.sop, party: j.party, seed: botSeed(j.sop.rng_seed, j.sop.version, j.party), budget: {} };
  return j.job === "turn" ? bot.planTurn(ctx) : bot.chooseManifesto(ctx);
}

let worker: Worker | null = null, next = 0;
const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
export function compute(pack: Pack, j: Job): Promise<any> {
  if (typeof Worker === "undefined") return execute(pack, j);
  if (!worker) {
    worker = new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.error) w?.fail(new Error(e.data.error)); else w?.ok(e.data.result);
    };
    worker.onerror = () => { waiting.forEach((w) => w.fail(new Error("The bot worker stopped."))); waiting.clear(); worker = null; };
  }
  return new Promise((ok, fail) => { waiting.set(++next, { ok, fail }); worker!.postMessage({ id: next, hash: pack.hash, j }); });
}
