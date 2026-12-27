import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import worker from "../src/index";
import { ORIGIN } from "./helpers";

describe("an empty database gives a helpful answer instead of 'Something went wrong'", () => {
  it("answers 503 DATABASE_NOT_READY, naming the fix, when the tables are missing", async () => {
    const emptyDb = { prepare: () => ({ bind: () => ({ first: async () => { throw new Error("D1_ERROR: no such table: players: SQLITE_ERROR"); }, run: async () => { throw new Error("no such table: players"); }, all: async () => { throw new Error("no such table: players"); } }) }), batch: async () => { throw new Error("no such table: players"); } };
    const res = await worker.fetch(new Request("https://server.test/api/login", { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.9" }, body: JSON.stringify({ username: "someone", key: "x".repeat(26) }) }), { ...env, DB: emptyDb as unknown as D1Database });
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("DATABASE_NOT_READY");
    expect(body.message).toMatch(/migrations/);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
  });
});
