import type { Env } from "./env";
import { findRoute } from "./routes";
import { HttpError, corsHeaders, originAllowed } from "./util";
import { ipKey, isLive, rateStub } from "./store";

export { GameRoom } from "./gameRoom";
export { RateLimiter } from "./rateLimiter";

const json = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const origin = req.headers.get("Origin");
    const cors = corsHeaders(env, origin);
    try {
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

      // WebSocket: /api/games/{code}/ws. The session is checked in the room's first message (`hello`), never from the URL.
      const ws = url.pathname.match(/^\/api\/games\/([A-Z0-9]{6})\/ws$/);
      if (ws) {
        if (req.headers.get("Upgrade") !== "websocket") throw new HttpError(426, "UPGRADE_REQUIRED", "Expected a WebSocket upgrade.");
        if (!originAllowed(env, origin)) throw new HttpError(403, "BAD_ORIGIN", "Origin not allowed.");
        const code = ws[1];
        const g = await env.DB.prepare("SELECT status FROM games WHERE code = ?").bind(code).first<{ status: string }>();
        if (!g || !isLive(g.status)) {
          // Guessing game codes costs the guesser: 30 misses per 15 minutes per hashed address.
          const ok = await (await rateStub(env, "guess:" + (await ipKey(req)))).hit(30, 15 * 60_000);
          throw new HttpError(ok ? 404 : 429, ok ? "NO_SUCH_GAME" : "TOO_MANY_ATTEMPTS", ok ? "No live game has that code." : "Too many attempts.");
        }
        return env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code)).fetch(req);
      }

      const found = findRoute(req.method, url.pathname);
      if (!found) throw new HttpError(404, "NOT_FOUND", "No such route.");
      if (origin && !originAllowed(env, origin)) throw new HttpError(403, "BAD_ORIGIN", "Origin not allowed.");
      const result = await found.run(req, env, found.m, url);
      return json(result, 200, cors);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.code, message: e.message, ...e.extra }, e.status, cors);
      if (/no such table/i.test(String((e as Error)?.message ?? e))) {
        console.error("database has no tables:", e);
        return json({ error: "DATABASE_NOT_READY", message: "The server's database has no tables yet. Apply the migrations first (setup.md: section 2.1 for your own computer, 3.3 or 3B for the live site)." }, 503, cors);
      }
      console.error("unhandled", e);
      return json({ error: "INTERNAL", message: "Something went wrong." }, 500, cors);
    }
  },
} satisfies ExportedHandler<Env>;
