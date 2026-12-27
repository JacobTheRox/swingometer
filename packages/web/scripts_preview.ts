import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { loadPack, pollSeries } from "@swingometer/engine";
import { playGame } from "@swingometer/sim";
import { PollController } from "./src/polls/controller";
import { DARK, LIGHT, renderPollScreen } from "./src/polls/screen";
import type { PollModel } from "./src/polls/screen";

const pack = loadPack(JSON.parse(readFileSync("packs/uk2024/pack.bundle.json", "utf8")));
const lineup = Object.fromEntries(pack.partyCodes.map((q, i) => [q, { id: i % 2 ? "greedy" : "random", version: "1.0" }]));
const { final } = await playGame(pack, lineup, { ...pack.defaults, rounds: 8 }, 4242);
const steps = pollSeries(pack, final);
const model: PollModel = {
  parties: pack.parties.map((p) => ({ code: p.code, name: p.name, colour: p.colour })),
  seats: pack.seats.map((s) => ({ id: s.id, name: s.name, short: s.code, left: s.left, right: s.right })),
  steps, finished: true, rounds: 8,
};
mkdirSync("/tmp/polls", { recursive: true });
const shot = (name: string, ctl: PollController, w = 1280, h = 800, theme = LIGHT) => {
  const svg = renderPollScreen(model, ctl, w, h, theme);
  writeFileSync(`/tmp/polls/${name}.svg`, svg);
  writeFileSync(`/tmp/polls/${name}.png`, new Resvg(svg, { font: { loadSystemFonts: true }, fitTo: { mode: "width", value: w } }).render().asPng());
};
const c0 = new PollController(steps.length - 1, 10, 0); shot("1_poll0", c0);
const c3 = new PollController(steps.length - 1, 10, 3); shot("2_poll3_votes", c3);
const c5 = new PollController(steps.length - 1, 10, 5); c5.setMode("change"); shot("3_poll5_change", c5);
const c6 = new PollController(steps.length - 1, 10, 6); c6.hide(0); c6.hide(1); c6.hide(4); c6.hide(7); shot("4_hidden_four", c6);
const c9 = new PollController(steps.length - 1, 10, steps.length - 1); c9.isolate(3); c9.setMode("change"); shot("5_result_isolated", c9, 900, 700, DARK);
console.log("rendered", steps.length, "steps");
