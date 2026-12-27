import { env } from "cloudflare:test";
import { createBot, greedyTurn, mulberry32, randomTurn } from "@swingometer/bots";
import type { CardNo, Params, Party, Sop } from "@swingometer/engine";
import { PACKS } from "../src/packs";
import { Account, Client, api, makeAccount, register } from "./helpers";

export const pack = PACKS.uk2024;

export async function createGame(host: Account, body: { params?: Partial<Params>; official_candidate?: boolean; ranked?: boolean; timer?: { move_seconds: number; poll_seconds: number } } = {}): Promise<string> {
  // Tests that are not about the clocks switch them off, so nothing waits for a pause or times out.
  const r = await api("/api/games", { token: host.token, body: { timer: { move_seconds: 0, poll_seconds: 0 }, ...body } });
  if (r.status !== 200) throw new Error(`create game: ${JSON.stringify(r.data)}`);
  return r.data.code;
}
export async function seat(client: Client, party: Party) {
  client.send({ t: "claim_seat", party });
  await client.next((m) => (m.t === "lobby" && m.lobby.seats[party]?.kind === "human" && (m.lobby.seats[party] as { id: string }).id === client.acct.id) || m.t === "error");
}
export const lastSop = (c: Client): Sop | null => { for (let i = c.inbox.length - 1; i >= 0; i--) { const m = c.inbox[i]; if (m.t === "sop" || m.t === "finished") return m.sop; } return null; };

export interface Table {
  code: string;
  host: Account;
  admin: Account;
  /** Human clients by party. */
  humans: Partial<Record<Party, Client>>;
  /** A connection that never sends: it sees every push in order. */
  observer: Client;
  hostClient: Client;
  all: Client[];
  sop?: Sop;
}
/**
 * Create a game hosted by an administrator, seat `humans` (the first is the host) and give the rest bot seats.
 * `bots` maps parties to a built-in bot id.
 */
export async function table(opts: { humans: Party[]; bots?: Partial<Record<Party, string>>; params?: Partial<Params>; official?: boolean; hostIsAdmin?: boolean; ranked?: boolean; timer?: { move_seconds: number; poll_seconds: number } } = { humans: [] }): Promise<Table> {
  const admin = await makeAccount("admin");
  const host = opts.hostIsAdmin === false ? await register(admin) : admin;
  if (opts.hostIsAdmin === false) await api("/api/admin/settings", { token: admin.token, body: { host_policy: "anyone" } });
  const code = await createGame(host, { params: { rounds: 3, ...(opts.params ?? {}) }, official_candidate: opts.official, ranked: opts.ranked, ...(opts.timer ? { timer: opts.timer } : {}) });
  const hostClient = await new Client("host", host, code).connect();
  const humans: Table["humans"] = {};
  const all = [hostClient];
  for (const [i, party] of opts.humans.entries()) {
    const acct = i === 0 ? host : await register(admin);
    const c = i === 0 ? hostClient : await new Client(`p${i}`, acct, code).connect();
    if (i > 0) all.push(c);
    await seat(c, party);
    humans[party] = c;
  }
  for (const [party, bot] of Object.entries(opts.bots ?? {})) {
    hostClient.send({ t: "set_seat", party, kind: "bot", bot, version: "1.0" });
    await hostClient.next((m) => (m.t === "lobby" && m.lobby.seats[party]?.kind === "bot") || m.t === "error");
  }
  const watcher = await register(admin);
  const observer = await new Client("observer", watcher, code).connect();
  return { code, host, admin, humans, observer, hostClient, all: [...all, observer] };
}
export async function start(t: Table) {
  t.hostClient.send({ t: "start" });
  const m = await t.observer.next((x) => (x.t === "sop" && x.sop.version === 0) || x.t === "error");
  if (m.t === "error") throw new Error(`start: ${m.code} ${m.message}`);
  t.sop = (m as Extract<typeof m, { t: "sop" }>).sop;
  return t.sop;
}

/** Wait for the observer to see version `v` of the SoP. */
export const waitVersion = (t: Table, v: number) => t.observer.next<Extract<import("@swingometer/engine").ServerMsg, { t: "sop" }>>((m) => m.t === "sop" && m.sop.version >= v).then((m) => m.sop);

/**
 * Play the campaign and manifesto stages. Humans play random legal turns; bot seats are played by `runner` (a client) with the named built-in bot.
 * Returns the finished SoP as seen by the observer.
 */
export async function playToEnd(t: Table, bots: Partial<Record<Party, string>> = {}, runner: Client | null = t.hostClient, seed = 7): Promise<Sop> {
  const rng = mulberry32(seed);
  let sop = t.sop ?? (await waitVersion(t, 0));
  while (sop.status === "campaign") {
    const party = pack.partyAtTurn(sop.next![1]);
    const human = t.humans[party];
    const base = { game: t.code, base: sop.hash, pos: sop.next, party };
    if (human) {
      const body = randomTurn(pack, sop, party, rng);
      const r = await human.request({ t: "submit_turn", ...base, ...body });
      if (r.t !== "accepted") throw new Error(`${party} rejected at v${sop.version}: ${JSON.stringify(r)}`);
    } else {
      const bot = bots[party]!;
      await runner!.next((m) => m.t === "bot_turn" && m.stage === "turn" && m.party === party && m.version_number === sop.version);
      const body = bot === "greedy" ? greedyTurn(pack, sop, party) : randomTurn(pack, sop, party, rng);
      const r = await runner!.request({ t: "submit_turn", ...base, as: party, ...body });
      if (r.t !== "accepted") throw new Error(`bot ${party} rejected at v${sop.version}: ${JSON.stringify(r)}`);
    }
    sop = await waitVersion(t, sop.version + 1);
  }
  const man = sop;
  for (const party of pack.partyCodes) {
    const human = t.humans[party];
    const sub = { t: "submit_manifesto", game: t.code, base: man.hash, party } as const;
    if (human) {
      const cards = await createBot("greedy", "1.0").chooseManifesto({ pack, sop: man, party, seed: 1, budget: {} });
      const r = await human.request({ ...sub, cards });
      if (r.t !== "accepted") throw new Error(`manifesto ${party} rejected: ${JSON.stringify(r)}`);
    } else {
      await runner!.next((m) => m.t === "bot_turn" && m.stage === "manifesto" && m.party === party);
      const cards: CardNo[] = await createBot(bots[party]!, "1.0").chooseManifesto({ pack, sop: man, party, seed: 1, budget: {} });
      const r = await runner!.request({ ...sub, as: party, cards });
      if (r.t !== "accepted") throw new Error(`bot manifesto ${party} rejected: ${JSON.stringify(r)}`);
    }
  }
  const fin = await t.observer.next<Extract<import("@swingometer/engine").ServerMsg, { t: "finished" }>>((m) => m.t === "finished");
  return fin.sop;
}
export const D1 = () => env.DB;

/** Make a room's deadlines due now (the tests cannot wait for real minutes), then fire its alarm. */
export async function dueAlarm(code: string, patch: { idleAt?: number; clearAt?: number; clockNow?: boolean }): Promise<boolean> {
  const { env, runDurableObjectAlarm, runInDurableObject } = await import("cloudflare:test");
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
  await runInDurableObject(stub, async (inst) => {
    const room = inst as unknown as { load(): Promise<any>; save(): Promise<void> };
    const m = await room.load();
    if (patch.idleAt !== undefined) m.idleAt = patch.idleAt;
    if (patch.clearAt !== undefined) m.clearAt = patch.clearAt;
    if (patch.clockNow && m.clock) m.clock.deadline = Date.now() - 1;
    await room.save();
  });
  return runDurableObjectAlarm(stub);
}
