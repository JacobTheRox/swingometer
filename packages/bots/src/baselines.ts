import { cardNo, copiesIn, boardOf, heldCardNos, validateManifesto } from "@swingometer/engine";
import type { CardNo, CopyId, Pack, Party, Sop, TurnBody } from "@swingometer/engine";
import { mulberry32, randInt, shuffle } from "./prng";
import { bestArrangement, bestManifesto, ensureLegal } from "./kit";
import type { Bot, BotContext } from "./kit";

function pickupsRandom(sop: Sop, rng: () => number): CopyId[] {
  const pile = copiesIn(sop, "P");
  if (sop.next![0] !== 1) return [pile[randInt(rng, pile.length)]];
  const a = pile[randInt(rng, pile.length)];
  const rest = pile.filter((c) => cardNo(c) !== cardNo(a));
  return [a, rest[randInt(rng, rest.length)]];
}

export function randomTurn(pack: Pack, sop: Sop, party: Party, rng: () => number): TurnBody {
  const pickup = pickupsRandom(sop, rng);
  const hand = copiesIn(sop, "H", party);
  const oldBoard = Object.values(boardOf(sop, party)).flat();
  const pool = [...hand, ...pickup];
  const entering = rng() < 0.6 && pool.length ? pool[randInt(rng, pool.length)] : null;
  const onBoard = shuffle(rng, entering ? [...oldBoard, entering] : oldBoard);
  const used: Record<number, CopyId[]> = {};
  for (const c of onBoard) {
    if (rng() > 0.85) continue; // back to hand
    const seats = shuffle(rng, [...Array(pack.seatCount).keys()]);
    for (const s of seats) {
      const here = (used[s] ??= []);
      if (here.length < 2 && !here.some((x) => cardNo(x) === cardNo(c))) { here.push(c); break; }
    }
  }
  const board: Record<string, CopyId[]> = {};
  for (const [s, v] of Object.entries(used)) if (v.length) board[s] = v;
  const happy: Record<string, number> = {};
  const taken = new Set<number>();
  for (const h of pack.happyOf[party]) {
    const pl = sop.happy[h];
    if (pl) taken.add(pl[0]);
  }
  for (const h of pack.happyOf[party]) {
    if (sop.happy[h] || rng() > 0.25) continue;
    const free = pack.targets[party].filter((s) => !taken.has(s));
    if (!free.length) continue;
    const s = free[randInt(rng, free.length)];
    happy[h] = s; taken.add(s);
  }
  return { pickup, board, happy };
}

function randomManifesto(pack: Pack, sop: Sop, party: Party, rng: () => number): CardNo[] {
  const held = heldCardNos(sop, party);
  for (let i = 0; i < 300; i++) {
    const set = held.filter(() => rng() < 0.5);
    if (validateManifesto(pack, sop, party, set).ok && set.length) return set;
  }
  return bestManifesto(pack, sop, party, () => rng()); // any legal set
}

/** B0 random bot (spec 9.6). */
export const randomBot: Bot = {
  id: "random", version: "1.0",
  async init() {},
  async planTurn(ctx: BotContext) {
    const rng = mulberry32(ctx.seed);
    return ensureLegal(ctx.pack, ctx.sop, ctx.party, randomTurn(ctx.pack, ctx.sop, ctx.party, rng)).body;
  },
  async chooseManifesto(ctx: BotContext) { return randomManifesto(ctx.pack, ctx.sop, ctx.party, mulberry32(ctx.seed)); },
};

/** Greedy: maximise the summed V over the party's four target seats, ignoring rivals and money (spec 9.6). */
export function greedyTurn(pack: Pack, sop: Sop, party: Party): TurnBody {
  const targets = pack.targets[party];
  const tset = new Set(targets);
  const w = (c: CopyId, s: number) => (tset.has(s) ? pack.v(cardNo(c), s) : 0);
  const standalone = (c: CopyId) => targets.reduce((t, s) => t + Math.max(0, pack.v(cardNo(c), s)), 0);
  const pile = copiesIn(sop, "P");
  const hand = copiesIn(sop, "H", party);
  const oldBoard = Object.values(boardOf(sop, party)).flat();
  const first = sop.next![0] === 1;
  // candidate pickups: the best few copies by standalone value (ties: lowest id)
  const ranked = [...pile].sort((a, b) => standalone(b) - standalone(a) || (cardNo(a) - cardNo(b)) || (a < b ? -1 : 1));
  const top = ranked.slice(0, 10);
  const options: CopyId[][] = [];
  if (first) { for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) if (cardNo(top[i]) !== cardNo(top[j])) options.push([top[i], top[j]]); }
  else for (const c of top) options.push([c]);
  let best: { pickup: CopyId[]; board: Record<string, CopyId[]>; value: number; tie: number } | null = null;
  for (const pickup of options) {
    const pool = [...hand, ...pickup];
    const entrants: (CopyId | null)[] = [null, ...pool.filter((c) => standalone(c) > 0)];
    for (const e of entrants) {
      const arr = bestArrangement(e ? [...oldBoard, e] : oldBoard, targets, w);
      const tie = pickup.reduce((t, c) => t + standalone(c), 0);
      if (!best || arr.value > best.value || (arr.value === best.value && tie > best.tie)) best = { pickup, board: arr.board, value: arr.value, tie };
    }
  }
  // happy cards: place both at once, in the target seats where the party's board is strongest (ties: lowest id)
  const happy: Record<string, number> = {};
  const taken = new Set<number>();
  for (const h of pack.happyOf[party]) { const pl = sop.happy[h]; if (pl) taken.add(pl[0]); }
  const strength = (s: number) => (best!.board[s] ?? []).reduce((t, c) => t + pack.v(cardNo(c), s), 0);
  for (const h of pack.happyOf[party]) {
    if (sop.happy[h]) continue;
    const free = targets.filter((s) => !taken.has(s)).sort((a, b) => strength(b) - strength(a) || a - b);
    if (free.length) { happy[h] = free[0]; taken.add(free[0]); }
  }
  return { pickup: best!.pickup, board: best!.board, happy };
}

export const greedyBot: Bot = {
  id: "greedy", version: "1.0",
  async init() {},
  async planTurn(ctx: BotContext) { return ensureLegal(ctx.pack, ctx.sop, ctx.party, greedyTurn(ctx.pack, ctx.sop, ctx.party)).body; },
  async chooseManifesto(ctx: BotContext) {
    const { pack, sop, party } = ctx;
    const targets = pack.targets[party];
    return bestManifesto(pack, sop, party, (set) => set.reduce((t, c) => t + targets.reduce((u, s) => u + pack.v(c, s), 0), 0));
  },
};
