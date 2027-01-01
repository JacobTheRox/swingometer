import { cpSync } from "node:fs";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Copies each compiled scenario pack to public/packs/<hash>.json so the site can fetch the pack a game names (spec 4.2, 13.1).
const dir = "packs/uk2024";
cpSync("bots", "packages/web/public/bots", { recursive: true });
const bundle = JSON.parse(readFileSync(join(dir, "pack.bundle.json"), "utf8"));
mkdirSync("packages/web/public/packs", { recursive: true });
copyFileSync(join(dir, "pack.bundle.json"), `packages/web/public/packs/${bundle.hash.replace("sha256:", "")}.json`);
console.log(`pack ${bundle.id} -> packs/${bundle.hash.slice(7, 19)}\u2026.json`);
