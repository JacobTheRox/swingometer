import { loadPack } from "@swingometer/engine";
import type { Pack } from "@swingometer/engine";

const cache = new Map<string, Promise<Pack>>();
/** Fetch the scenario pack that a game names by hash, validate it (including its hash) and cache it. */
export function packFor(hash: string, base = import.meta.env?.BASE_URL ?? "/"): Promise<Pack> {
  let p = cache.get(hash);
  if (!p) {
    p = fetch(`${base}packs/${hash.replace("sha256:", "")}.json`).then(async (r) => {
      if (!r.ok) throw new Error("This game uses a scenario pack that this version of the site does not have.");
      const pack = loadPack(await r.json());
      if (pack.hash !== hash) throw new Error("The scenario pack does not match the game.");
      // Display-only correction: editing the pack itself would change its hash and orphan stored games.
      for (const party of Object.values((pack as any).parties ?? {}) as { name?: string }[]) if (party.name === "Liberal Democrat") party.name = "Liberal Democrats";
      return pack;
    });
    cache.set(hash, p);
  }
  return p;
}
