import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

/**
 * Small counters keyed by hashed IP or username (spec 7.1, 7.5). One object per key.
 * `fail` records a failure; `locked` says how long (ms) the key stays locked; `hit` counts every call against a window.
 */
export class RateLimiter extends DurableObject<Env> {
  async locked(limit: number, windowMs: number, lockMs: number): Promise<number> {
    const now = Date.now();
    const until = (await this.ctx.storage.get<number>("until")) ?? 0;
    if (until > now) return until - now;
    const fails = ((await this.ctx.storage.get<number[]>("fails")) ?? []).filter((t) => t > now - windowMs);
    if (fails.length >= limit) { await this.ctx.storage.put("until", now + lockMs); return lockMs; }
    return 0;
  }
  async fail(windowMs: number): Promise<void> {
    const now = Date.now();
    const fails = ((await this.ctx.storage.get<number[]>("fails")) ?? []).filter((t) => t > now - windowMs);
    fails.push(now);
    await this.ctx.storage.put("fails", fails);
    await this.ctx.storage.setAlarm(now + windowMs + 60_000);
  }
  async reset(): Promise<void> { await this.ctx.storage.deleteAll(); }
  /** Count a call; returns true while within `limit` calls per `windowMs`. */
  async hit(limit: number, windowMs: number): Promise<boolean> {
    const now = Date.now();
    const hits = ((await this.ctx.storage.get<number[]>("hits")) ?? []).filter((t) => t > now - windowMs);
    hits.push(now);
    await this.ctx.storage.put("hits", hits);
    await this.ctx.storage.setAlarm(now + windowMs + 60_000);
    return hits.length <= limit;
  }
  override async alarm(): Promise<void> { await this.ctx.storage.deleteAll(); }
}
