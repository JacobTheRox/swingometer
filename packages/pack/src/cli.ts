import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalJson } from "@swingometer/engine";
import { compilePack } from "./compile";

// Usage: tsx packages/pack/src/cli.ts [packs/uk2024]   -> writes pack.bundle.json and dist/packs/<hash>.json
const dir = process.argv[2] ?? "packs/uk2024";
const bundle = compilePack(dir);
const json = canonicalJson(bundle);
writeFileSync(join(dir, "pack.bundle.json"), json + "\n");
const out = join("dist", "packs");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, bundle.hash.replace("sha256:", "") + ".json"), json + "\n");
console.log(`${bundle.id} v${bundle.version}: ${bundle.cards.length} cards, ${bundle.seats.length} seats, ${bundle.parties.length} parties`);
console.log(`hash ${bundle.hash}`);
