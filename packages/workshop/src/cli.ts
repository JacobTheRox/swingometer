// Bot workshop (spec 9.10, the M6 menus): npm run workshop
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

const SITE = process.env.SITE ?? "https://jacobtherox.github.io/swingometer";
const API = process.env.API ?? "https://swingometer-server.jacobtherox.workers.dev";
const rl = createInterface({ input: process.stdin, output: process.stdout });
const lines = rl[Symbol.asyncIterator]();
const ask = async (q: string) => { process.stdout.write(`${q}: `); return String((await lines.next()).value ?? "q").trim(); };
const sha = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");
const registry = () => JSON.parse(readFileSync("bots/registry.json", "utf8")) as { bots: any[] };
const save = (r: object) => writeFileSync("bots/registry.json", JSON.stringify(r, null, 2) + "\n");

async function pack() {
  const id = await ask("Bot code (e.g. heuristic)"), version = await ask("New version (e.g. 1.1)");
  if (!/^[a-z0-9-]+$/.test(id) || !/^[0-9.]+$/.test(version)) throw new Error("Use lower-case letters for the bot and digits and dots for the version.");
  const source = `packages/bots/release/${id}.ts`, dir = `bots/${id}@${version}`, reg = registry();
  if (!existsSync(source)) throw new Error(`There is no ${source}.`);
  if (existsSync(dir) || reg.bots.some((b) => b.id === id && b.version === version) || version === "1.0") throw new Error("That version exists already: releases are immutable.");
  const weightsFile = await ask("Weights file (blank for none)"), notes = await ask("Notes");
  const out = await build({ entryPoints: [source], bundle: true, format: "esm", platform: "browser", write: false });
  const code = out.outputFiles[0].contents;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/bot.js`, code);
  let weights = null;
  if (weightsFile) { copyFileSync(weightsFile, `${dir}/weights.bin`); weights = { path: `${id}@${version}/weights.bin`, sha256: sha(readFileSync(weightsFile)) }; }
  let commit = "unknown";
  try { commit = execSync("git rev-parse HEAD").toString().trim(); } catch { /* not a git folder */ }
  const pack_hash = JSON.parse(readFileSync("packs/uk2024/pack.bundle.json", "utf8")).hash;
  const entry = { id, version, kind: id, entry: `${id}@${version}/bot.js`, sha256: sha(code), weights, pack_hash, rules: "fptp-seats-1", feature_version: null, created: new Date().toISOString().slice(0, 10), notes, status: "released" };
  writeFileSync(`${dir}/meta.json`, JSON.stringify({ ...entry, git_commit: commit }, null, 2));
  reg.bots.push(entry);
  save(reg);
  console.log(`\nWritten ${dir} and bots/registry.json. Now:\n  git add bots\n  git commit -m "Release ${id} ${version}"\n  git push\nWait for "Publish the website", then choose Verify, then Register.`);
}

async function verify() {
  let bad = 0;
  for (const e of registry().bots) {
    for (const f of [{ path: e.entry, sha256: e.sha256 }, ...(e.weights ? [e.weights] : [])]) {
      const local = existsSync(`bots/${f.path}`) && sha(readFileSync(`bots/${f.path}`)) === f.sha256;
      const r = await fetch(`${SITE}/bots/${f.path}`);
      const live = r.ok && sha(new Uint8Array(await r.arrayBuffer())) === f.sha256;
      if (!local || !live) bad++;
      console.log(`${f.path}: repository ${local ? "OK" : "WRONG"}, live site ${live ? "OK" : "WRONG"}`);
    }
  }
  console.log(bad ? `${bad} problem(s): do not register.` : "All released files agree.");
  return bad === 0;
}

async function register() {
  if (!(await verify())) return;
  const post = async (path: string, body: object, token?: string) => {
    const r = await fetch(API + path, { method: "POST", headers: { Origin: new URL(SITE).origin, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    const j: any = await r.json();
    if (!r.ok) throw new Error(j.message ?? j.error);
    return j;
  };
  const { token } = await post("/api/login", { username: await ask("Admin username"), key: await ask("Account key") });
  for (const e of registry().bots) {
    await post("/api/admin/bots", { ...e, weights: e.weights ? e.weights.path : null }, token);
    console.log(`Registered ${e.id}@${e.version} (${e.status}).`);
  }
}

const menu: Record<string, () => Promise<unknown>> = { "1": pack, "2": verify, "3": register };
for (;;) {
  const choice = await ask("\n1 Package for release  2 Verify release  3 Register in D1  q Quit");
  if (choice === "q") break;
  try { await menu[choice]?.(); } catch (e: any) { console.log(`Failed: ${e.message}`); }
}
rl.close();
