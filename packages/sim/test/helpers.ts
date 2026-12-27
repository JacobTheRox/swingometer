import { readFileSync } from "node:fs";
import { loadBundle } from "@swingometer/sim";
export const pack = loadBundle(readFileSync("packs/uk2024/pack.bundle.json", "utf8"));
