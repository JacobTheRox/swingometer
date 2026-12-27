import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
const p = (s: string) => fileURLToPath(new URL(s, import.meta.url));
// The production site lives under /swingometer/ on GitHub Pages (spec D23); `VITE_BASE=/` serves it from the root in development.
export default defineConfig(({ command }) => ({
  base: process.env.VITE_BASE ?? (command === "build" ? "/swingometer/" : "/"),
  resolve: { alias: { "@swingometer/engine": p("../engine/src/index.ts"), "@swingometer/bots": p("../bots/src/index.ts") } },
  build: { outDir: "dist", sourcemap: true, target: "es2022" },
  server: { port: 5173 },
}));
