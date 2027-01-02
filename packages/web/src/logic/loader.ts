/** Built-in bots, or a packaged release from bots/ whose hashes match the registry (spec 9.3, 9.4). */
import { createBot } from "@swingometer/bots";
import type { Bot } from "@swingometer/bots";
import type { Pack } from "@swingometer/engine";

const cache = new Map<string, Promise<{ bot: Bot; weights?: ArrayBuffer }>>();

async function verified(path: string, sha: string): Promise<ArrayBuffer> {
  const url = `${import.meta.env?.BASE_URL ?? "/"}bots/${path}`;
  // Releases are immutable, so a cached copy stays good; it is still hash-checked below.
  const store = typeof caches === "undefined" ? null : await caches.open("swingometer-bots").catch(() => null);
  let r = await store?.match(url);
  if (!r) {
    r = await fetch(url);
    if (!r.ok) throw new Error(`missing file ${path}`);
    await store?.put(url, r.clone());
  }
  const bytes = await r.arrayBuffer();
  const hex = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== sha) throw new Error(`hash mismatch for ${path}`);
  return bytes;
}

async function release(pack: Pack, id: string, version: string) {
  const reg = await (await fetch(`${import.meta.env?.BASE_URL ?? "/"}bots/registry.json`, { cache: "no-cache" })).json();
  const e = reg.bots.find((b: any) => b.id === id && b.version === version && b.status === "released");
  if (!e || e.pack_hash !== pack.hash) throw new Error("not released for this pack");
  const url = URL.createObjectURL(new Blob([await verified(e.entry, e.sha256)], { type: "text/javascript" }));
  const bot = (await import(/* @vite-ignore */ url)).default as Bot;
  const weights = e.weights ? await verified(e.weights.path, e.weights.sha256) : undefined;
  return { bot: { ...bot, id, version }, weights };
}

export async function loadBot(pack: Pack, id: string, version: string): Promise<Bot> {
  const key = `${id}@${version}:${pack.hash}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => { try { return { bot: createBot(id, version) }; } catch { return release(pack, id, version); } })();
    cache.set(key, p);
  }
  try {
    const { bot, weights } = await p;
    await (bot.init as (p: Pack, w?: ArrayBuffer) => Promise<void>)(pack, weights);
    return bot;
  } catch (err: any) {
    cache.delete(key);
    throw new Error(`This site cannot run the bot ${id} ${version} (${err?.message ?? err}).`);
  }
}
