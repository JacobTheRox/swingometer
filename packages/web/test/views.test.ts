// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyTurn, loadPack, newGame } from "@swingometer/engine";
import type { ClientMsg, LobbyView, Pack, Sop } from "@swingometer/engine";
import { GameController } from "../src/screens/gameController";
import { lobbyView } from "../src/screens/lobby";
import { playView } from "../src/screens/play";
import { pollsPanel } from "../src/screens/pollsPanel";
import { authScreen } from "../src/screens/auth";
import * as theme from "../src/theme";
import { generateAccountKey, groupKey, normaliseKey } from "../src/keys";

const pack: Pack = loadPack(JSON.parse(readFileSync("packs/uk2024/pack.bundle.json", "utf8")));
const humans = Object.fromEntries(pack.partyCodes.map((q) => [q, { kind: "human" as const, id: `p_${q}`, username: q.toLowerCase() }]));
const seatsFor = (sop: Sop) => sop.seats;

function lobbyOf(sop: Sop | null, status: LobbyView["status"], seats = humans as LobbyView["seats"]): LobbyView {
  return { code: "ABC123", status, host: { id: "p_LAB", username: "lab" }, pack: { id: pack.id, hash: pack.hash }, params: { ...pack.defaults, rounds: 3 }, officialCandidate: true, ranked: false, timer: { move_seconds: 90, poll_seconds: 30 }, seats, runner: null, members: [], spectators: 0, replaced: [] };
}
function controller(over: { me: string; sop?: Sop | null; status?: LobbyView["status"]; seats?: LobbyView["seats"] }): { c: GameController; sent: ClientMsg[] } {
  const c = new GameController("ABC123");
  c.pack = pack;
  const sop = over.sop ?? null;
  c.sop = sop;
  c.you = { id: `p_${over.me}`, username: over.me.toLowerCase(), admin: false, role: "player", party: over.me };
  c.lobby = lobbyOf(sop, over.status ?? "campaign", over.seats);
  c.conn = "open";
  const sent: ClientMsg[] = [];
  c.act = (m) => { sent.push(m); };
  return { c, sent };
}
const started = (): Sop => newGame(pack, { ...pack.defaults, rounds: 3 }, seatsFor({ seats: Object.fromEntries(pack.partyCodes.map((q) => [q, { kind: "human", id: `p_${q}` }])) } as unknown as Sop), 5, "ABC123");

beforeEach(() => { document.body.innerHTML = ""; localStorage.clear(); document.documentElement.removeAttribute("data-theme"); });

describe("lobby view", () => {
  it("lets a player take an open seat, lets the host start only when full, and offers bot seats to the host", () => {
    const partial = { ...humans, REF: null, GRN: null } as LobbyView["seats"];
    const { c, sent } = controller({ me: "LAB", status: "lobby", seats: partial });
    c.you!.party = "LAB";
    const el = lobbyView(c);
    expect(el.textContent).toContain("ABC123");
    const start = [...el.querySelectorAll("button")].find((b) => b.textContent === "Start the game") as HTMLButtonElement;
    expect(start.disabled).toBe(true); // two seats still open
    const sel = el.querySelector('select[aria-label="Seat for REF"]') as HTMLSelectElement;
    sel.value = "greedy@1.0"; sel.dispatchEvent(new Event("change"));
    expect(sent.at(-1)).toEqual({ t: "set_seat", party: "REF", kind: "bot", bot: "greedy", version: "1.0" });
    const guest = controller({ me: "CON", status: "lobby", seats: { ...humans, GRN: null } as LobbyView["seats"] });
    guest.c.you!.party = "CON";
    const g = lobbyView(guest.c);
    expect([...g.querySelectorAll("button")].some((b) => b.textContent === "Start the game")).toBe(false);
    expect([...g.querySelectorAll("button")].some((b) => b.textContent === "Take this seat")).toBe(false); // already seated
    const free = controller({ me: "GRN", status: "lobby", seats: { ...humans, GRN: null } as LobbyView["seats"] });
    free.c.you!.party = null;
    const take = [...lobbyView(free.c).querySelectorAll("button")].find((b) => b.textContent === "Take this seat") as HTMLButtonElement;
    take.click();
    expect(free.sent.at(-1)).toEqual({ t: "claim_seat", party: "GRN" });
  });
});

const act = (el: Element, type: string) => { const e = new Event(type, { bubbles: true, cancelable: true }); el.dispatchEvent(e); return e; };
/** A campaign played out by taking the lowest pile copies and doing nothing else. */
function passedRounds(sop: Sop, rounds = 3): Sop {
  for (let r = 0; r < rounds; r++) for (const q of pack.partyCodes) {
    const need = sop.next![0] === 1 ? 2 : 1;
    const pick: string[] = [];
    for (const [k, l] of Object.entries(sop.cards)) { if (pick.length === need) break; if (l !== "P" || (pick.length && parseInt(pick[0]) === parseInt(k))) continue; pick.push(k); }
    const res = applyTurn(pack, sop, { game: sop.game, base: sop.hash, pos: sop.next!, party: q, pickup: pick, board: {}, happy: {} });
    if (!res.ok) throw new Error(res.code);
    sop = res.value;
  }
  return sop;
}
/** Render the play view and keep it in the document, redrawing whenever the controller changes (as the game screen does). */
function live(c: GameController) {
  const host = document.createElement("div");
  document.body.append(host);
  const draw = () => host.replaceChildren(playView(c));
  c.subscribe(draw); draw();
  return host;
}
const $ = <T extends Element = HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as unknown as T;
const seat = (root: ParentNode, s: number) => $(root, `.seat2[data-seat="${s}"]`);
const pileCard = (root: ParentNode, n: number) => $(root, `.pile-slot[data-n="${n}"] > .pc:not(.pile-under)`);

describe("play view: picking up and placing", () => {
  it("composes a legal first turn by clicking, and sends it", () => {
    const sop = started();
    const { c, sent } = controller({ me: "LAB", sop });
    const el = live(c);
    expect(el.textContent).toContain("Your turn");
    expect(el.querySelectorAll(".seat2")).toHaveLength(10);
    expect(el.querySelectorAll(".pile-slot")).toHaveLength(43);
    expect(el.textContent).not.toContain("Happy cards"); // no separate section any more
    const end = () => $<HTMLButtonElement>(el, ".actions .end-turn");
    expect(end().disabled).toBe(true);
    pileCard(el, 1).click(); pileCard(el, 2).click();
    expect(c.ui.draft!.pickup).toEqual(["1a", "2a"]);
    expect(el.querySelectorAll(".hand-cards .pc")).toHaveLength(2);
    ($(el, '.hand-cards .pc[data-card="1"]')).click();
    seat(el, 0).click();
    expect(c.ui.draft!.board).toEqual({ "0": ["1a"] });
    expect(seat(el, 0).querySelector(".mc")!.textContent).toContain("1");
    expect(end().disabled).toBe(false);
    end().click();
    const m = sent.at(-1) as Extract<ClientMsg, { t: "submit_turn" }>;
    expect(m).toMatchObject({ t: "submit_turn", party: "LAB", game: "ABC123", base: sop.hash });
    expect(applyTurn(pack, sop, { game: m.game, base: m.base, pos: m.pos, party: m.party, pickup: m.pickup, board: m.board, happy: m.happy }).ok).toBe(true);
  });
  it("shows each card as a pile of two, one when a copy is taken, and an empty slot when both are gone", () => {
    const sop = started();
    sop.cards["5a"] = "H:CON";
    sop.cards["7a"] = "H:CON"; sop.cards["7b"] = "H:LIB";
    const el = live(controller({ me: "LAB", sop }).c);
    expect($(el, '.pile-slot[data-n="3"]').querySelector(".pile-under")).not.toBeNull();
    expect($(el, '.pile-slot[data-n="5"]').querySelector(".pile-under")).toBeNull();
    expect($(el, '.pile-slot[data-n="5"]').querySelector(".pc")).not.toBeNull();
    expect($(el, '.pile-slot[data-n="7"]').querySelector(".pc")).toBeNull();
    expect($(el, '.pile-slot[data-n="7"]').querySelector(".empty-slot")).not.toBeNull();
    expect(el.textContent).not.toMatch(/\d left ·/);
  });
  it("shows a card's issues on its face and its effect in every constituency on hover, in euros for the Eurozone card", () => {
    const el = live(controller({ me: "LAB", sop: started() }).c);
    const face = pileCard(el, 14);
    expect(face.querySelectorAll(".pip")).toHaveLength(2); // ENV +3, ECO -1
    act(face, "mouseenter");
    const info = document.querySelector(".info")!;
    expect(info.textContent).toContain("Environment");
    expect(info.querySelectorAll(".info-seats > div")).toHaveLength(10);
    expect(info.querySelectorAll(".info-seats > div.target")).toHaveLength(4);
    act(face, "mouseleave");
    expect(document.querySelector(".info")).toBeNull();
    const euro = pack.cards.find((x) => /eurozone/i.test(x.name))!;
    expect(pileCard(el, euro.id).querySelector(".coin")!.textContent).toContain("\u20ac");
    expect(pileCard(el, 14).querySelector(".coin")!.textContent).toContain("\u00a3");
  });
  it("sorts the pile by cost and by an issue, in either direction", () => {
    const c = controller({ me: "LAB", sop: started() }).c;
    const el = live(c);
    const order = () => [...el.querySelectorAll(".pile-slot")].map((x) => Number((x as HTMLElement).dataset.n));
    const sel = $<HTMLSelectElement>(el, ".pile-panel select");
    sel.value = "cost"; act(sel, "change");
    const costs = order().map((n) => pack.money(n));
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
    [...el.querySelectorAll("button")].find((b) => b.textContent === "Low \u2192 high")!.click();
    const down = order().map((n) => pack.money(n));
    expect(down).toEqual([...down].sort((a, b) => b - a));
    const sel2 = $<HTMLSelectElement>(el, ".pile-panel select");
    sel2.value = "ENV"; act(sel2, "change");
    const env = order().map((n) => pack.cardById.get(n)!.scores.ENV ?? 0);
    expect(env).toEqual([...env].sort((a, b) => b - a));
  });
  it("greys out the constituencies a happy card cannot go in, on click and while dragging, and places it like any card", () => {
    const c = controller({ me: "LAB", sop: started() }).c;
    const el = live(c);
    const happy = () => $(el, '.hand-happy [data-happy="LAB-H1"]');
    expect(el.querySelectorAll(".hand-happy .happy-card")).toHaveLength(2);
    const greyed = () => [...el.querySelectorAll(".seat2.no")].map((x) => Number((x as HTMLElement).dataset.seat));
    act(happy(), "dragstart");
    expect(greyed()).toEqual([4, 5, 6, 7, 8, 9]); // LAB's targets are 0 to 3
    act(happy(), "dragend");
    expect(greyed()).toEqual([]);
    happy().click();
    expect(greyed()).toEqual([4, 5, 6, 7, 8, 9]);
    seat(el, 7).click(); // refused
    expect(c.ui.draft!.happy).toEqual({});
    seat(el, 2).click();
    expect(c.ui.draft!.happy).toEqual({ "LAB-H1": 2 });
    act($(el, '.hand-happy [data-happy="LAB-H2"]'), "dragstart");
    expect(greyed()).toContain(2); // the other happy card is already there
    act($(el, '.hand-happy [data-happy="LAB-H2"]'), "dragend");
  });
  it("drags a card from the pile to the hand, from the hand to a seat, and back again", () => {
    const c = controller({ me: "LAB", sop: started() }).c;
    const el = live(c);
    const drag = (from: Element, to: Element) => { act(from, "dragstart"); const over = act(to, "dragover"); if (over.defaultPrevented) act(to, "drop"); act(from, "dragend"); return over.defaultPrevented; };
    expect(drag(pileCard(el, 1), $(el, ".hand-panel"))).toBe(true);
    expect(c.ui.draft!.pickup).toEqual(["1a"]);
    expect(drag(pileCard(el, 2), seat(el, 3))).toBe(true); // straight from the pile to a seat
    expect(c.ui.draft!.pickup).toEqual(["1a", "2a"]);
    expect(c.ui.draft!.board).toEqual({ "3": ["2a"] });
    expect(drag($(el, '.hand-cards .pc[data-card="1"]'), seat(el, 4))).toBe(false); // only one card may leave the hand
    expect(drag(seat(el, 3).querySelector(".mc")!, seat(el, 5))).toBe(true);
    expect(c.ui.draft!.board).toEqual({ "5": ["2a"] });
    expect(drag(seat(el, 5).querySelector(".mc")!, $(el, ".hand-panel"))).toBe(true);
    expect(c.ui.draft!.board).toEqual({});
  });
  it("keeps a plan made while waiting when someone else moves", () => {
    let sop = started();
    const { c } = controller({ me: "CON", sop });
    const el = live(c);
    pileCard(el, 1).click(); pileCard(el, 2).click();
    $(el, '.hand-cards .pc[data-card="2"]').click(); seat(el, 4).click();
    expect(c.ui.draft!.board).toEqual({ "4": ["2a"] });
    const r = applyTurn(pack, sop, { game: sop.game, base: sop.hash, pos: sop.next!, party: "LAB", pickup: ["1a", "3a"], board: {}, happy: {} });
    if (!r.ok) throw new Error(r.code);
    c.sop = r.value; c.changed();
    expect(c.ui.draft!.pickup.sort()).toEqual(["1b", "2a"]); // copy a of card 1 has gone, so the other copy is planned
    expect(c.ui.draft!.board).toEqual({ "4": ["2a"] });
  });
  it("lets a player who ran out of time pay the pickup late", () => {
    const sop = { ...passedRounds(started(), 1), pending: { LAB: 1 }, next: [2, 3] as [number, number] };
    const { c, sent } = controller({ me: "LAB", sop });
    const el = live(c);
    expect(el.textContent).toContain("You owe a pickup");
    const now = () => [...el.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Pick up now"))!;
    expect(now().disabled).toBe(true);
    pileCard(el, 30).click();
    now().click();
    expect(sent.at(-1)).toEqual({ t: "submit_pickup", game: "ABC123", party: "LAB", pickup: ["30a"] });
  });
  it("makes a spectator's view read-only and offers the bot-runner button only to a player when nobody runs them", () => {
    const sop = started();
    const spec = controller({ me: "NONE", sop });
    spec.c.you!.party = null;
    expect(playView(spec.c).textContent).toContain("You are watching");
    const seats = { ...humans, CON: { kind: "bot", bot: "random", version: "1.0" } } as LobbyView["seats"];
    const p = controller({ me: "LAB", sop, seats });
    expect([...playView(p.c).querySelectorAll("button")].some((b) => b.textContent === "Run the bots")).toBe(true);
    p.c.lobby!.runner = { id: "p_LAB", username: "lab" };
    expect(playView(p.c).textContent).toContain("running the bots");
  });
  it("chooses a manifesto by clicking cards", () => {
    const sop = passedRounds(started());
    expect(sop.status).toBe("manifesto");
    const { c, sent } = controller({ me: "LAB", sop });
    const el = live(c);
    expect(el.textContent).toContain("Choose your manifesto");
    $(el, ".manifesto .pc").click();
    expect(c.ui.manifesto.size).toBe(1);
    expect(el.querySelectorAll(".manifesto .pc.sel")).toHaveLength(1);
    [...el.querySelectorAll("button")].find((b) => b.textContent === "Submit manifesto")!.click();
    expect(sent.at(-1)).toMatchObject({ t: "submit_manifesto", party: "LAB" });
  });
});

describe("board page", () => {
  it("lays out twenty columns: the first party's cards above the name, the second's below, third parties and happy cards beside", () => {
    const sop = started();
    sop.cards["1a"] = "B:LAB:0"; sop.cards["2a"] = "B:LAB:0"; sop.cards["3a"] = "B:CON:0"; sop.cards["4a"] = "B:GRN:0"; sop.happy["LAB-H1"] = [0, 1]; sop.happy["LIB-H1"] = [1, 1];
    const { c } = controller({ me: "LAB", sop });
    c.ui.tab = "board";
    const el = live(c);
    expect([...el.querySelectorAll(".hud-tabs button")].map((b) => b.textContent)).toEqual(["Play", "Board", "Opinion polls"]);
    const blocks = el.querySelectorAll(".bseat");
    expect(blocks).toHaveLength(10);
    for (const b of blocks) {
      expect(b.querySelectorAll(":scope > .bcol")).toHaveLength(2);
      expect([...b.querySelector(".bcol.main")!.children].map((x) => x.className.split(" ")[0])).toEqual(["bslot", "bslot", "blabel", "bslot", "bslot"]);
      expect([...b.querySelector(".bcol.side")!.children].map((x) => x.className.split(" ")[0])).toEqual(["bhappy", "bthird", "bhappy"]);
    }
    const hendon = blocks[0];
    const slots = [...hendon.querySelectorAll(".bslot")];
    expect(slots.map((x) => x.querySelector(".bcard")?.getAttribute("data-card") ?? "")).toEqual(["1", "2", "3", ""]); // LAB fills top then bottom; CON below
    expect(hendon.querySelector('.bthird .bcard[data-party="GRN"]')!.getAttribute("data-card")).toBe("4");
    expect(slots[0].querySelector(".bcard")!.getAttribute("style")).toContain(pack.parties.find((p) => p.code === "LAB")!.colour);
    const happy = [...hendon.querySelectorAll(".bhappy")];
    expect(happy[0].classList.contains("used")).toBe(true); expect(happy[1].classList.contains("used")).toBe(false);
    expect([...blocks[1].querySelectorAll(".bhappy")].map((x) => x.classList.contains("used"))).toEqual([false, true]); // LIB is Sheffield's second party
  });
});

describe("ranked games are made clear", () => {
  it("states the rules in the lobby and confirms before a player joins", () => {
    const { c, sent } = controller({ me: "GRN", status: "lobby", seats: { ...humans, GRN: null } as LobbyView["seats"] });
    c.you!.party = null;
    c.lobby!.ranked = true; c.lobby!.params = { ...c.lobby!.params, rounds: 10 }; c.lobby!.timer = { move_seconds: 120, poll_seconds: 30 };
    const el = lobbyView(c);
    expect(el.querySelector(".gamekind.ranked")!.textContent).toContain("Ranked \u00b7 10 rounds \u00b7 2 minutes a turn");
    const join = [...el.querySelectorAll("button")].find((b) => b.textContent === "Take this seat (ranked)")!;
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    join.click(); expect(sent).toHaveLength(0);
    join.click(); expect(sent.at(-1)).toEqual({ t: "claim_seat", party: "GRN" });
    expect(ask.mock.calls[0][0]).toContain("10 rounds, 2 minutes a turn");
    ask.mockRestore();
  });
  it("offers only the ranked rounds and turn times when hosting a ranked game", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ games: [] }), { status: 200 })));
    const { homeScreen } = await import("../src/screens/home");
    const el = await homeScreen({ id: "p_x", username: "x", role: "admin", can_host: true, may_host: true, live_game: null, stats: { games_played: 0, official_games: 0, firsts: 0, seats_won_total: 0 } }, () => undefined);
    [...el.querySelectorAll("button")].find((b) => b.textContent === "Ranked")!.click();
    const values = (label: string) => [...el.querySelector(`select[aria-label="${label}"]`)!.querySelectorAll("option")].map((o) => Number((o as HTMLOptionElement).value));
    expect(values("Rounds")).toEqual([10, 7]);
    expect(values("Time per turn")).toEqual([30, 60, 120, 180]);
    vi.unstubAllGlobals();
  });
});

describe("the clock", () => {
  it("swings the dial's needle from left to right as time runs out", async () => {
    const { timerDial, paintDial, clockText } = await import("../src/screens/timer");
    const now = Date.now();
    const src = { clock: { phase: "move" as const, party: "LAB", deadline: now + 60_000, now, seconds: 60 }, clockOffset: 0 };
    const el = timerDial(src);
    const angle = () => Number(/rotate\((-?\d+)/.exec(el.querySelector(".needle")!.getAttribute("transform")!)![1]);
    paintDial(el, src, now); expect(angle()).toBe(-90);
    paintDial(el, src, now + 30_000); expect(angle()).toBe(0);
    paintDial(el, src, now + 55_000); expect(el.classList.contains("urgent")).toBe(true);
    paintDial(el, src, now + 90_000); expect(angle()).toBe(90); expect(el.textContent).toContain("0:00");
    expect(clockText(125_000)).toBe("2:05");
    paintDial(el, { clock: null, clockOffset: 0 }); expect(el.classList.contains("off")).toBe(true);
  });
  it("shows everyone the poll during the pause, then returns them, unless they chose a tab themselves", () => {
    const { c } = controller({ me: "LAB", sop: started() });
    const on = (m: unknown) => (c as unknown as { onMessage(m: unknown): void }).onMessage(m);
    const clock = (phase: "poll" | "move") => ({ t: "timer", timer: { phase, party: null, deadline: Date.now() + 1000, now: Date.now(), seconds: 30 } });
    on(clock("poll")); expect(c.ui.tab).toBe("polls");
    on(clock("move")); expect(c.ui.tab).toBe("play");
    on(clock("poll")); c.ui.tab = "board"; c.ui.tabBeforePoll = null; // the viewer clicked "Board"
    on(clock("move")); expect(c.ui.tab).toBe("board");
    on({ t: "event", kind: "timeout", party: "CON", text: "Conservative ran out of time." });
    expect(c.toasts.map((t) => t.text)).toEqual(["Conservative ran out of time."]);
  });
});

describe("opinion poll panel", () => {
  it("steps, switches mode, hides, restores and isolates seats, and says nothing about an untouched seat", async () => {
    const panel = pollsPanel(pack, passedRounds(started()));
    document.body.append(panel.el);
    await new Promise<void>((r) => queueMicrotask(r));
    const click = (sel: string) => (panel.el.querySelector(sel) as Element).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(panel.el.textContent).toContain("Poll 3 of 3");
    click('[data-a="step"][data-v="-1"]'); expect(panel.el.textContent).toContain("Poll 2 of 3");
    click('[data-a="step"][data-v="-1"]'); click('[data-a="step"][data-v="-1"]');
    expect(panel.el.textContent).toContain("Poll 0 \u00b7 start"); expect(panel.el.textContent).toContain("TIE");
    click('[data-a="mode"][data-v="change"]');
    expect(panel.el.textContent).not.toMatch(/level|keeping pace|No change yet/);
    click('[data-a="hide"][data-v="2"]'); expect(panel.el.querySelector('[data-tile="2"]')).toBeNull(); expect(panel.el.textContent).toContain("HIDDEN");
    click('[data-a="show"][data-v="2"]'); expect(panel.el.querySelector('[data-tile="2"]')).not.toBeNull();
    (panel.el.querySelector('[data-tile="4"]') as Element).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(panel.el.querySelectorAll("[data-tile]")).toHaveLength(1);
    click('[data-a="showall"]'); expect(panel.el.querySelectorAll("[data-tile]")).toHaveLength(10);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" })); expect(panel.el.textContent).toContain("Poll 1 of 3");
    panel.dispose();
  });
});

describe("theme and sign-in", () => {
  it("cycles automatic, light, dark, remembers the choice and marks the page", () => {
    expect(theme.getChoice()).toBe("system");
    expect(theme.next("system")).toBe("light"); expect(theme.next("light")).toBe("dark"); expect(theme.next("dark")).toBe("system");
    theme.set("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(theme.getChoice()).toBe("dark");
    expect(theme.effective("dark", false)).toBe("dark");
    expect(theme.effective("system", true)).toBe("dark"); expect(theme.effective("system", false)).toBe("light");
    theme.set("system");
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });
  it("generates 26-character keys from the safe alphabet, groups and normalises them", () => {
    const k = generateAccountKey();
    expect(k).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(groupKey(k)).toMatch(/^([0-9A-Z]{5}-){5}[0-9A-Z]$/);
    expect(normaliseKey(groupKey(k).toLowerCase())).toBe(k);
    expect(normaliseKey("o1il")).toBe("0111");
  });
  it("registration needs the confirmation box and sends the hash-ready key, not a stored copy", async () => {
    const calls: { url: string; body: any }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ token: "T" }), { status: 200 }); }));
    const el = authScreen(() => undefined);
    document.body.append(el);
    (el.querySelectorAll(".tabs button")[1] as HTMLElement).click();
    const set = (n: string, v: string) => { (el.querySelector(`[name=${n}]`) as HTMLInputElement).value = v; };
    set("invite", "AAAAA-BBBBB-CCCCC-DDDDD"); set("username", "newplayer");
    (el.querySelector("form") as HTMLFormElement).dispatchEvent(new Event("submit", { cancelable: true }));
    expect(el.textContent).toContain("confirm that you have saved");
    expect(calls).toHaveLength(0);
    (el.querySelector("[name=saved]") as HTMLInputElement).checked = true;
    (el.querySelector("form") as HTMLFormElement).dispatchEvent(new Event("submit", { cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
    expect(calls[0].url).toContain("/api/register");
    expect(calls[0].body.key).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(localStorage.getItem("swingometer.session")).toBe("T");
    vi.unstubAllGlobals();
  });
});
