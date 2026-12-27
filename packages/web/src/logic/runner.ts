import { createBot, botSeed } from "@swingometer/bots";
import type { ClientMsg, Pack, ServerMsg, Sop } from "@swingometer/engine";

type BotTurn = Extract<ServerMsg, { t: "bot_turn" }>;

/**
 * Plays the bot seats of a game for the player who holds the runner role (spec 9.1). It answers each `bot_turn` once,
 * only while the SoP is the version the server announced, and hands its message to `send` (which paces it).
 */
export class BotRunner {
  private handled = new Set<string>();
  private busy: Promise<void> = Promise.resolve();
  constructor(private pack: Pack, private send: (m: ClientMsg) => void, private onProblem: (text: string) => void = () => undefined) {}

  forget(): void { this.handled.clear(); }
  handle(msg: BotTurn, sop: Sop | null): Promise<void> {
    this.busy = this.busy.then(() => this.run(msg, sop)).catch((e) => this.onProblem(String(e?.message ?? e)));
    return this.busy;
  }
  private async run(msg: BotTurn, sop: Sop | null): Promise<void> {
    if (!sop || sop.version !== msg.version_number) return; // stale announcement; a fresh one will follow
    const key = `${msg.stage}:${msg.party}:${msg.version_number}`;
    if (this.handled.has(key)) return;
    this.handled.add(key);
    let bot;
    try { bot = createBot(msg.bot, msg.version); } catch { this.onProblem(`This site cannot run the bot ${msg.bot} ${msg.version}.`); return; }
    await bot.init(this.pack);
    const ctx = { pack: this.pack, sop, party: msg.party, seed: botSeed(sop.rng_seed, sop.version, msg.party), budget: {} };
    if (msg.stage === "turn") {
      const body = await bot.planTurn(ctx);
      this.send({ t: "submit_turn", game: sop.game, base: sop.hash, pos: sop.next!, party: msg.party, as: msg.party, pickup: body.pickup, board: body.board, happy: body.happy });
    } else {
      const cards = await bot.chooseManifesto(ctx);
      this.send({ t: "submit_manifesto", game: sop.game, base: sop.hash, party: msg.party, as: msg.party, cards });
    }
  }
}
