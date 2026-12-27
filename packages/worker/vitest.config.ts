import path from "node:path";
import { defineWorkersConfig, readD1Migrations } from "@cloudflare/vitest-pool-workers/config";

const root = path.resolve(__dirname, "../..");
export default defineWorkersConfig(async () => {
  const migrations = await readD1Migrations(path.join(__dirname, "migrations"));
  return {
    resolve: {
      alias: {
        "@swingometer/engine": path.join(root, "packages/engine/src/index.ts"),
        "@swingometer/bots": path.join(root, "packages/bots/src/index.ts"),
      },
    },
    test: {
      include: ["test/all.test.ts"],
      setupFiles: ["./test/apply-migrations.ts"],
      testTimeout: 60000,
      poolOptions: {
        workers: {
          singleWorker: true,
          isolatedStorage: false,
          wrangler: { configPath: "./wrangler.toml" },
          miniflare: { bindings: { SESSION_SECRET: "test-session-secret-0123456789", TEST_MIGRATIONS: migrations } },
        },
      },
    },
  };
});
