import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
const p = (s: string) => fileURLToPath(new URL(s, import.meta.url));
export default defineConfig({
  resolve: {
    alias: {
      "@swingometer/engine": p("./packages/engine/src/index.ts"),
      "@swingometer/pack": p("./packages/pack/src/index.ts"),
      "@swingometer/bots": p("./packages/bots/src/index.ts"),
      "@swingometer/sim": p("./packages/sim/src/index.ts"),
    },
  },
  test: { include: ["packages/**/test/**/*.test.ts"], exclude: ["**/node_modules/**", "packages/worker/**"], testTimeout: 120000 },
});
