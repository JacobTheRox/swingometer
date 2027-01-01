// packages/engine/src/types.ts
var ok = (value) => ({ ok: true, value });
var err = (code, message) => ({ ok: false, code, message });

// packages/engine/src/sha256.ts
var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
var W = new Uint32Array(64);
function sha256Bytes(data) {
  const h = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]);
  const len = data.length;
  const padded = new Uint8Array(len + 9 + 63 >> 6 << 6);
  padded.set(data);
  padded[len] = 128;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor(len * 8 / 4294967296), false);
  dv.setUint32(padded.length - 4, len * 8 >>> 0, false);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const a2 = W[i - 15], b2 = W[i - 2];
      const s0 = (a2 >>> 7 | a2 << 25) ^ (a2 >>> 18 | a2 << 14) ^ a2 >>> 3;
      const s1 = (b2 >>> 17 | b2 << 15) ^ (b2 >>> 19 | b2 << 13) ^ b2 >>> 10;
      W[i] = W[i - 16] + s0 + W[i - 7] + s1 >>> 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (let i = 0; i < 64; i++) {
      const S1 = (e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7);
      const ch = e & f ^ ~e & g;
      const t1 = hh + S1 + ch + K[i] + W[i] >>> 0;
      const S0 = (a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10);
      const maj = a & b ^ a & c ^ b & c;
      const t2 = S0 + maj >>> 0;
      hh = g;
      g = f;
      f = e;
      e = d + t1 >>> 0;
      d = c;
      c = b;
      b = a;
      a = t1 + t2 >>> 0;
    }
    h[0] = h[0] + a >>> 0;
    h[1] = h[1] + b >>> 0;
    h[2] = h[2] + c >>> 0;
    h[3] = h[3] + d >>> 0;
    h[4] = h[4] + e >>> 0;
    h[5] = h[5] + f >>> 0;
    h[6] = h[6] + g >>> 0;
    h[7] = h[7] + hh >>> 0;
  }
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) odv.setUint32(i * 4, h[i], false);
  return out;
}
var enc = new TextEncoder();
var utf8 = (s) => enc.encode(s);
function toHex(b) {
  let s = "";
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0");
  return s;
}
var sha256Hex = (s) => toHex(sha256Bytes(utf8(s)));
var hashString = (s) => "sha256:" + sha256Hex(s);

// packages/engine/src/json.ts
function canonicalJson(value) {
  const parts = [];
  write(value, parts);
  return parts.join("");
}
function writeString(s, out) {
  let r = '"';
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    if (ch === 34) r += '\\"';
    else if (ch === 92) r += "\\\\";
    else if (ch < 32) r += "\\u" + ch.toString(16).padStart(4, "0");
    else r += s[i];
  }
  out.push(r + '"');
}
function write(v, out) {
  if (v === null) {
    out.push("null");
    return;
  }
  switch (typeof v) {
    case "boolean":
      out.push(v ? "true" : "false");
      return;
    case "string":
      writeString(v, out);
      return;
    case "number":
      if (!Number.isSafeInteger(v) || Object.is(v, -0)) throw new Error(`canonicalJson: non-integer or -0 number ${v}`);
      out.push(String(v));
      return;
    case "object": {
      if (Array.isArray(v)) {
        out.push("[");
        for (let i = 0; i < v.length; i++) {
          if (i) out.push(",");
          write(v[i], out);
        }
        out.push("]");
        return;
      }
      const o = v;
      const keys = Object.keys(o).filter((k) => o[k] !== void 0).sort();
      out.push("{");
      for (let i = 0; i < keys.length; i++) {
        if (i) out.push(",");
        writeString(keys[i], out);
        out.push(":");
        write(o[keys[i]], out);
      }
      out.push("}");
      return;
    }
    default:
      throw new Error(`canonicalJson: unsupported type ${typeof v}`);
  }
}
var hashValue = (v) => hashString(canonicalJson(v));

// packages/engine/src/rules.ts
var fptpSeats1 = {
  id: "fptp-seats-1",
  seatWinner(votes, flip) {
    const entries = Object.entries(votes);
    const top = Math.max(...entries.map(([, v]) => v));
    const tied = entries.filter(([, v]) => v === top).map(([p]) => p);
    return tied.length === 1 ? tied[0] : flip(tied);
  },
  gameResult(seatsWon) {
    const entries = Object.entries(seatsWon);
    const best = Math.max(...entries.map(([, n]) => n));
    const winners = entries.filter(([, n]) => n === best).map(([p]) => p);
    const ranks = {};
    for (const [p, n] of entries) ranks[p] = 1 + entries.filter(([, m]) => m > n).length;
    return { winners, ranks };
  },
  seatLabel(votes) {
    const fv = Object.entries(votes).map(([p, v]) => [p, Math.max(v, 0)]).sort((a, b) => b[1] - a[1]);
    const T = fv.reduce((t, [, v]) => t + v, 0);
    if (T === 0) return "TIE";
    const maj = fv[0][1] - fv[1][1];
    if (maj === 0) return "TIE";
    const band = 20 * maj < T ? "TILT" : 10 * maj < T ? "LEAN" : 5 * maj < T ? "LIKELY" : "SAFE";
    return `${band} ${fv[0][0]}`;
  }
};
var REGISTRY = { [fptpSeats1.id]: fptpSeats1 };

// packages/engine/src/state.ts
var cardNo = (c) => parseInt(c, 10);
function compareCopies(a, b) {
  return cardNo(a) - cardNo(b) || (a < b ? -1 : a > b ? 1 : 0);
}
var sortCopies = (xs) => [...xs].sort(compareCopies);
function parseLoc(x) {
  if (x === "P") return { k: "P" };
  const parts = x.split(":");
  if (parts[0] === "H") return { k: "H", p: parts[1] };
  return { k: "B", p: parts[1], s: Number(parts[2]) };
}
function hashSop(sop) {
  const { hash: _h, manifesto_submitted: _m, ...rest } = sop;
  return hashValue(rest);
}
function decodeCards(sop) {
  const m = /* @__PURE__ */ new Map();
  for (const [c, l] of Object.entries(sop.cards)) m.set(c, parseLoc(l));
  return m;
}
function copiesIn(sop, kind, party) {
  const out = [];
  for (const [c, l] of Object.entries(sop.cards)) {
    if (kind === "P" ? l === "P" : kind === "H" ? l === `H:${party}` : l.startsWith(`B:${party}:`)) out.push(c);
  }
  return sortCopies(out);
}
function boardOf(sop, party) {
  const b = {};
  for (const [c, l] of Object.entries(sop.cards)) {
    if (l.startsWith(`B:${party}:`)) (b[l.split(":")[2]] ??= []).push(c);
  }
  for (const s of Object.keys(b)) b[s] = sortCopies(b[s]);
  return b;
}
function snapshotBoards(pack, sop) {
  const snap = {};
  for (const q of pack.partyCodes) {
    const b = boardOf(sop, q);
    if (Object.keys(b).length) snap[q] = b;
  }
  return snap;
}
function heldCardNos(sop, party) {
  const s = /* @__PURE__ */ new Set();
  for (const [c, l] of Object.entries(sop.cards)) if (l === `H:${party}` || l.startsWith(`B:${party}:`)) s.add(cardNo(c));
  return [...s].sort((a, b) => a - b);
}

// packages/engine/src/scoring.ts
function tallies(pack, snaps) {
  const t = {};
  for (const q of pack.partyCodes) t[q] = Array.from({ length: pack.seatCount }, () => new Array(pack.cards.length).fill(0));
  for (const snap of snaps) {
    for (const [p, seats] of Object.entries(snap)) {
      for (const [sKey, copies] of Object.entries(seats)) {
        const s = Number(sKey);
        for (const copy of copies) {
          const ci = pack.cardIndex.get(cardNo(copy));
          t[p][s][ci] += pack.V[ci][s];
        }
      }
    }
  }
  return t;
}
var budgetOf = (pack, cards) => {
  let b = 0;
  for (const c of cards) b += pack.money(c);
  return b;
};

// packages/engine/src/turn.ts
var isObj = (x) => typeof x === "object" && x !== null && !Array.isArray(x);
function applyTurn(pack, sop, sub, opts = {}) {
  if (sop.status !== "campaign" || !sop.next) return err("E_STATUS", "The game is not in the campaign stage.");
  if (!isObj(sub) || sub.game !== sop.game || !Array.isArray(sub.pickup) || !isObj(sub.board) || !isObj(sub.happy) || !Array.isArray(sub.pos))
    return err("E_UNKNOWN_FORMAT", "Malformed turn submission.");
  const [r, t] = sop.next;
  const party = pack.partyAtTurn(t);
  if (sub.party !== party || sub.pos[0] !== r || sub.pos[1] !== t) return err("E_NOT_YOUR_TURN", `It is round ${r}, turn ${t}: ${party} to move.`);
  if (!opts.skipBase && sub.base !== sop.hash) return err("E_STALE", "The submission was based on an out-of-date state.");
  if ((sop.pending?.[party] ?? 0) > 0) return err("E_PENDING_PICKUP", "You still owe a pickup from an earlier turn that timed out.");
  const loc = decodeCards(sop);
  const hand = /* @__PURE__ */ new Set(), oldBoard = /* @__PURE__ */ new Set();
  for (const [c, l] of loc) {
    if (l.k === "H" && l.p === party) hand.add(c);
    else if (l.k === "B" && l.p === party) oldBoard.add(c);
  }
  const need = r === 1 ? 2 : 1;
  if (sub.pickup.length !== need || new Set(sub.pickup).size !== sub.pickup.length)
    return err("E_PICKUP_COUNT", `Exactly ${need} card${need === 1 ? "" : "s"} must be picked up.`);
  for (const c of sub.pickup) {
    const l = typeof c === "string" ? loc.get(c) : void 0;
    if (!l || l.k !== "P") return err("E_PICKUP_NOT_IN_PILE", `${c} is not in the pile.`);
  }
  if (r === 1 && cardNo(sub.pickup[0]) === cardNo(sub.pickup[1])) return err("E_FIRST_TURN_PAIR", "The two first-turn pickups must be different cards.");
  const available = /* @__PURE__ */ new Set([...hand, ...sub.pickup, ...oldBoard]);
  const newBoard = /* @__PURE__ */ new Map();
  for (const [seatKey, copies] of Object.entries(sub.board)) {
    const s = Number(seatKey);
    if (!/^\d+$/.test(seatKey) || s >= pack.seatCount) return err("E_SEAT_UNKNOWN", `Unknown seat ${seatKey}.`);
    if (!Array.isArray(copies)) return err("E_UNKNOWN_FORMAT", "Board entries must be arrays.");
    if (copies.length > 2) return err("E_SEAT_CAP", "A seat already holds two cards.");
    if (new Set(copies.map((c) => cardNo(c))).size !== copies.length) return err("E_SAME_CARD_IN_SEAT", "A party may not hold both copies of one card in the same seat.");
    for (const c of copies) {
      if (!available.has(c)) return err("E_BOARD_UNKNOWN_COPY", `${c} is not available to ${party}.`);
      if (newBoard.has(c)) return err("E_BOARD_DUPLICATE", `${c} appears twice on the board.`);
      newBoard.set(c, s);
    }
  }
  let entering = 0;
  for (const c of newBoard.keys()) if (!oldBoard.has(c)) entering++;
  if (entering > 1) return err("E_TOO_MANY_HAND_TO_BOARD", "Only one card may move from hand to board each turn.");
  const targets = new Set(pack.targets[party]);
  const placedNow = Object.entries(sub.happy);
  const seatsUsed = [];
  for (const [h, pl] of Object.entries(sop.happy)) if (pl && pack.happyById.get(h).party === party) seatsUsed.push(pl[0]);
  for (const [h, seat] of placedNow) {
    const def = pack.happyById.get(h);
    if (!def || def.party !== party || sop.happy[h] !== null) return err("E_HAPPY_NOT_AVAILABLE", `Happy card ${h} cannot be placed.`);
    if (!Number.isInteger(seat) || !targets.has(seat)) return err("E_HAPPY_SEAT_NOT_TARGET", `Happy card ${h} must go in one of ${party}'s target seats.`);
    seatsUsed.push(seat);
  }
  if (new Set(seatsUsed).size !== seatsUsed.length) return err("E_HAPPY_SAME_SEAT", "A party's two happy cards may not share a seat.");
  const cards = { ...sop.cards };
  for (const c of available) cards[c] = `H:${party}`;
  for (const [c, s] of newBoard) cards[c] = `B:${party}:${s}`;
  const happy = { ...sop.happy };
  for (const [h, seat] of placedNow) happy[h] = [seat, r];
  const next = { ...sop, cards, happy, rounds_done: sop.rounds_done };
  advancePosition(pack, next, r, t);
  next.version = sop.version + 1;
  next.prev = sop.hash;
  next.hash = opts.noHash ? "" : hashSop(next);
  return ok(next);
}
function advancePosition(pack, next, r, t) {
  if (t < pack.partyCodes.length) {
    next.next = [r, t + 1];
    return;
  }
  next.rounds_done = [...next.rounds_done, snapshotBoards(pack, next)];
  if (r === next.params.rounds) {
    next.status = "manifesto";
    next.next = null;
    next.manifesto_submitted = [];
  } else next.next = [r + 1, 1];
}

// packages/engine/src/manifesto.ts
function balancedSubsetExists(pack, sop, party) {
  let sums = /* @__PURE__ */ new Set();
  for (const c of heldCardNos(sop, party)) {
    const m = pack.money(c);
    const nxt = new Set(sums);
    nxt.add(m);
    for (const s of sums) nxt.add(s + m);
    sums = nxt;
    if (sums.has(0)) return true;
  }
  return false;
}
function validateManifesto(pack, sop, party, cards) {
  if (!Array.isArray(cards) || !cards.every((c) => Number.isInteger(c))) return err("E_UNKNOWN_FORMAT", "A manifesto is a list of card numbers.");
  const set = [...new Set(cards)].sort((a, b) => a - b);
  if (set.length === 0) {
    if (!sop.params.frs_enabled && !balancedSubsetExists(pack, sop, party)) return ok(set);
    return err("E_MANIFESTO_EMPTY", "A manifesto must contain at least one card.");
  }
  const held = new Set(heldCardNos(sop, party));
  if (!set.every((c) => held.has(c))) return err("E_MANIFESTO_UNHELD", "A manifesto may only contain cards the party holds.");
  if (!sop.params.frs_enabled && budgetOf(pack, set) !== 0) return err("E_MANIFESTO_BUDGET", "With the fiscal option off, the manifesto budget must be exactly zero.");
  return ok(set);
}

// packages/engine/src/fallback.ts
function minimalTurn(_pack, sop, party) {
  const pile = copiesIn(sop, "P");
  const need = sop.next[0] === 1 ? 2 : 1;
  const pickup = [];
  for (const c of pile) {
    if (pickup.length === need) break;
    if (need === 2 && pickup.length === 1 && cardNo(pickup[0]) === cardNo(c)) continue;
    pickup.push(c);
  }
  return { pickup, board: boardOf(sop, party), happy: {} };
}

// packages/bots/src/kit.ts
var toSubmission = (sop, party, body) => ({
  game: sop.game,
  base: sop.hash,
  pos: sop.next,
  party,
  pickup: body.pickup,
  board: body.board,
  happy: body.happy
});
var stats = { fallbacks: 0 };
function ensureLegal(pack, sop, party, body) {
  const r = applyTurn(pack, sop, toSubmission(sop, party, body), { skipBase: true, noHash: true });
  if (r.ok) return { body, fallback: false };
  stats.fallbacks++;
  return { body: minimalTurn(pack, sop, party), fallback: true };
}
function bestArrangement(copies, seats, weight) {
  const rows = copies.map((c) => ({ c, best: Math.max(0, ...seats.map((s) => weight(c, s))) })).sort((a, b) => b.best - a.best || (a.c < b.c ? -1 : 1));
  const suffix = new Array(rows.length + 1).fill(0);
  for (let i = rows.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + rows[i].best;
  const used = {};
  let bestVal = 0;
  let bestAssign = {};
  const go = (i, val) => {
    if (val + suffix[i] <= bestVal) return;
    if (i === rows.length) {
      if (val > bestVal) {
        bestVal = val;
        bestAssign = Object.fromEntries(Object.entries(used).map(([s, v]) => [s, [...v]]));
      }
      return;
    }
    const { c } = rows[i];
    for (const s of seats) {
      const w = weight(c, s);
      if (w <= 0) continue;
      const here = used[s] ??= [];
      if (here.length >= 2 || here.some((x) => cardNo(x) === cardNo(c))) continue;
      here.push(c);
      go(i + 1, val + w);
      here.pop();
    }
    go(i + 1, val);
  };
  go(0, 0);
  const board = {};
  for (const [s, v] of Object.entries(bestAssign)) if (v.length) board[s] = v;
  return { board, value: bestVal };
}
function bestManifesto(pack, sop, party, score) {
  const held = heldCardNos(sop, party);
  if (held.length > 20) throw new Error("bestManifesto: more than 20 held cards; use a heuristic search");
  let best = null, bestScore = -Infinity;
  for (let mask = 1; mask < 1 << held.length; mask++) {
    const set = [];
    for (let i = 0; i < held.length; i++) if (mask & 1 << i) set.push(held[i]);
    if (!validateManifesto(pack, sop, party, set).ok) continue;
    const sc = score(set);
    if (sc > bestScore) {
      bestScore = sc;
      best = set;
    }
  }
  return best ?? [];
}

// packages/bots/src/prng.ts
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// packages/bots/src/heuristic.ts
var PARAMS = { sigma0: 6, sigma1: 30, denial: 0.5, breadth: 6, tie: 0.3, spread: 500, samples: 200 };
var pdf = (z) => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
function cdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const q = pdf(z) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z > 0 ? 1 - q : q;
}
var nums = (cs) => [...new Set(cs.map(cardNo))];
function model(pack, sop, party) {
  const N = sop.params.rounds, left = N - sop.rounds_done.length, pm = sop.params.policy_mult;
  const round = sop.next?.[0] ?? N;
  const sigma = PARAMS.sigma0 + PARAMS.sigma1 * (left / N);
  const seats = [...Array(pack.seatCount).keys()];
  const tal = tallies(pack, sop.rounds_done);
  const votes = (q, kept, board, happy) => {
    const budget = budgetOf(pack, kept);
    const mult = budget >= 0 ? sop.params.frs_mult_surplus : sop.params.frs_mult_deficit;
    return seats.map((s) => {
      let v = sop.params.frs_enabled ? budget * pack.seats[s].frs * mult : 0;
      for (const h of pack.happyOf[q]) {
        const placed = sop.happy[h];
        const from = placed ? placed[1] : happy[h] === s ? round : null;
        if (from !== null && (placed ? placed[0] : happy[h]) === s) v += sop.params.happy_value * Math.max(0, N - from + 1);
      }
      for (const c of kept) v += tal[q][s][pack.cardIndex.get(c)] + pm * pack.v(c, s);
      for (const [t, copies] of Object.entries(board))
        for (const copy of copies) if (kept.includes(cardNo(copy))) v += left * pack.v(cardNo(copy), Number(t));
      return v;
    });
  };
  const rivals = pack.partyCodes.filter((q) => q !== party).map((q) => {
    const board = boardOf(sop, q);
    const w = seats.map((s) => (board[s] ?? []).reduce((t, c) => t + Math.max(0, pack.v(cardNo(c), s)), 0) + pack.happyOf[q].filter((h) => sop.happy[h]?.[0] === s).length * sop.params.happy_value * left + (pack.targets[q].includes(s) ? 1 : 0.1));
    const total = w.reduce((a, b) => a + b, 0);
    const held = nums([...copiesIn(sop, "H", q), ...Object.values(board).flat()]);
    const kept = held.filter((c) => seats.reduce((t, s) => t + w[s] / total * (tal[q][s][pack.cardIndex.get(c)] + (pm + (Object.values(board).flat().some((x) => cardNo(x) === c) ? left : 0)) * pack.v(c, s)), 0) > 0);
    return { q, held, votes: votes(q, kept, board, {}) };
  });
  const best = seats.map((s) => Math.max(...rivals.map((r2) => r2.votes[s])));
  const seatsFor = (v) => v.reduce((t, x, s) => t + cdf((x - best[s]) / sigma) + PARAMS.tie * Math.tanh((x - best[s]) / (4 * sigma)), 0);
  const choose = (held, board, happy) => {
    let kept = [], score = seatsFor(votes(party, [], board, happy));
    for (const pool = nums(held); ; ) {
      let add = null;
      for (const c of pool) if (!kept.includes(c)) {
        const x = seatsFor(votes(party, [...kept, c], board, happy));
        if (x > score + 1e-9) {
          score = x;
          add = c;
        }
      }
      if (add === null) return { score, kept };
      kept = [...kept, add];
    }
  };
  const value = (held, board, happy) => choose(held, board, happy).score;
  const exact = (kept) => seatsFor(votes(party, kept, boardOf(sop, party), {}));
  const density = (v) => v.map((x, s) => {
    const other = Math.max(...rivals.filter((q) => q.votes !== v).map((q) => q.votes[s]));
    return pdf((x - other) / sigma) / sigma;
  });
  const mine = [...copiesIn(sop, "H", party), ...Object.values(boardOf(sop, party)).flat()];
  const own = votes(party, choose(mine, boardOf(sop, party), {}).kept, boardOf(sop, party), {});
  const r = seats.map((s) => pdf((own[s] - best[s]) / sigma) / sigma);
  const denial = (pickup) => pickup.reduce((sum, copy) => {
    if (copiesIn(sop, "P").filter((c) => cardNo(c) === cardNo(copy)).length !== 1) return sum;
    return sum + PARAMS.denial * rivals.filter((q) => !q.held.includes(cardNo(copy))).reduce((t, q) => {
      const threat = seats.reduce((a, s) => a + r[s] * cdf((q.votes[s] - own[s]) / sigma), 0) / (r.reduce((a, b) => a + b, 0) || 1);
      const d = density(q.votes);
      return t + threat * seats.reduce((a, s) => a + d[s] * Math.max(0, pack.v(cardNo(copy), s)) * (pm + left), 0);
    }, 0);
  }, 0);
  const quick = (c) => seats.reduce((t, s) => t + r[s] * Math.max(0, pack.v(cardNo(c), s)), 0);
  const pickups = (breadth) => {
    const pile = copiesIn(sop, "P").filter((c, i, a) => a.findIndex((d) => cardNo(d) === cardNo(c)) === i);
    const top = [...pile].sort((a, b) => quick(b) - quick(a)).slice(0, breadth);
    for (const c of [...pile].sort((a, b) => denial([b]) - denial([a])).slice(0, 2)) if (!top.includes(c)) top.push(c);
    return sop.next[0] === 1 ? top.flatMap((a, i) => top.slice(i + 1).map((b) => [a, b])) : top.map((c) => [c]);
  };
  const board0 = boardOf(sop, party);
  const winning = seats.filter((s) => cdf((own[s] - best[s]) / sigma) > 0.6).length;
  const width = round <= 2 ? 3 : Math.min(4, Math.max(2, winning + 1));
  const reach = seats.map((s) => {
    const two = nums(mine).map((c) => Math.max(0, pack.v(c, s))).sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
    const invested = (board0[s]?.length ?? 0) + (pack.happyOf[party].some((id) => sop.happy[id]?.[0] === s) ? 2 : 0);
    return cdf((own[s] + left * two - best[s]) / sigma) + 0.1 * invested + (pack.targets[party].includes(s) ? 0.05 : 0);
  });
  const focus = [...seats].sort((a, b) => reach[b] - reach[a]).slice(0, width);
  const boards = (hand, only = seats) => {
    const old = Object.values(boardOf(sop, party)).flat();
    const order = [...only].sort((a, b) => r[b] - r[a]);
    const entrants = [null, ...[...hand].filter((c) => quick(c) > 0).sort((a, b) => quick(b) - quick(a)).slice(0, PARAMS.breadth)];
    return entrants.map((e) => bestArrangement(e ? [...old, e] : old, order, (c, s) => r[s] * pack.v(cardNo(c), s)).board);
  };
  const happyWorth = (held, board) => {
    const left2 = N - round + 1, h = sop.params.happy_value;
    const placed = pack.happyOf[party].flatMap((id) => sop.happy[id] ? [sop.happy[id][0]] : []);
    const free = pack.targets[party].filter((s) => !placed.includes(s));
    const cards = pack.happyOf[party].length - placed.length;
    const mine2 = votes(party, choose(held, board, {}).kept, board, {});
    const info = free.map((s) => {
      const shown = rivals.some((q) => boardOf(sop, q.q)[s]?.length || pack.happyOf[q.q].some((id) => sop.happy[id]?.[0] === s));
      const sd = (l) => Math.hypot(PARAMS.sigma0 + PARAMS.sigma1 * l / N, PARAMS.spread * (shown ? 0.4 : 1) * (l / N) ** 2);
      const now = sd(left2), later = sd(left2 - 1);
      return { s, mean: (mine2[s] - best[s]) * (shown ? 1 : 1 - left2 / N), now, later, shift: Math.sqrt(Math.max(0, now * now - later * later)) };
    });
    const gain = (m, sd, l) => cdf((m + h * l) / sd) - cdf(m / sd);
    const rng = mulberry32(1);
    const normal = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    const draws = Array.from({ length: PARAMS.samples }, () => info.map((x) => gain(x.mean + x.shift * normal(), x.later, left2 - 1)));
    const worth = (now) => {
      const placedNow = info.filter((x) => now.includes(x.s)).reduce((t, x) => t + gain(x.mean, x.now, left2), 0);
      const waiting = draws.reduce((t, d) => t + d.filter((_, i) => !now.includes(free[i])).sort((a, b) => b - a).slice(0, Math.max(0, cards - now.length)).reduce((a, b) => a + b, 0), 0);
      return placedNow + waiting / draws.length;
    };
    let choices = [[]];
    for (let k = 0; k < cards; k++)
      choices = [...choices, ...choices.filter((c) => c.length === k).flatMap((c) => free.filter((s) => !c.length || s > c[c.length - 1]).map((s) => [...c, s]))];
    return { worth, choices, cards };
  };
  return { focus, happyWorth, value, exact, denial, pickups, boards, seats, round };
}
var round_ = (sop) => sop.next[0];
function heuristicTurn(pack, sop, party) {
  const m = model(pack, sop, party);
  const hand = copiesIn(sop, "H", party);
  const onBoard = Object.values(boardOf(sop, party)).flat();
  let best = { pickup: [], board: {}, x: -Infinity };
  for (const pickup of m.pickups(PARAMS.breadth)) {
    const held = [...hand, ...onBoard, ...pickup], bonus = m.denial(pickup);
    for (const board of m.boards([...hand, ...pickup], m.focus)) {
      const x = m.value(held, board, {}) + bonus;
      if (x > best.x) best = { pickup, board, x };
    }
  }
  const { worth, choices } = m.happyWorth([...hand, ...onBoard, ...best.pickup], best.board);
  let seats = [], top = worth([]);
  for (const c of choices.filter((x) => x.every((s) => m.focus.includes(s) || round_(sop) === sop.params.rounds))) {
    const x = worth(c);
    if (x > top + 1e-9) {
      top = x;
      seats = c;
    }
  }
  const unused = pack.happyOf[party].filter((h) => !sop.happy[h]);
  const happy = Object.fromEntries(seats.map((seat, i) => [unused[i], seat]));
  return { pickup: best.pickup, board: best.board, happy };
}
var heuristicBot = {
  id: "heuristic",
  version: "1.0",
  async init() {
  },
  async planTurn({ pack, sop, party }) {
    return ensureLegal(pack, sop, party, heuristicTurn(pack, sop, party)).body;
  },
  async chooseManifesto({ pack, sop, party }) {
    const m = model(pack, sop, party);
    return bestManifesto(pack, sop, party, m.exact);
  }
};
export {
  heuristicBot as default
};
