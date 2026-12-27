import { loadPack } from "@swingometer/engine";
import type { Pack, PackBundle } from "@swingometer/engine";
import uk2024 from "../../../packs/uk2024/pack.bundle.json";

// Compiled and validated at build time (`npm run pack`, and the pack tests), so the Worker skips re-validation at start-up.
export const PACKS: Record<string, Pack> = { uk2024: loadPack(uk2024 as unknown as PackBundle, { validate: false }) };
export const DEFAULT_PACK = "uk2024";
