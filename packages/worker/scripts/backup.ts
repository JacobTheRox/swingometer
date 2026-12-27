import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Downloads every table through the administrator export route (spec 13.4) into backups/<date>/<table>.json.
//   npm run backup -- --user you --key XXXXX-XXXXX-...      (optional: --base https://your-worker-address)
// The files contain account-key hashes and the records of every game: keep them private.
const flag = (n: string): string | undefined => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const BASE = flag("base") ?? process.env.BASE ?? "https://swingometer-server.jacobtherox.workers.dev";
const ORIGIN = flag("origin") ?? process.env.ORIGIN ?? "https://jacobtherox.github.io";
const TABLES = ["players", "credentials", "invites", "reset_codes", "settings", "active_membership", "games", "participation", "analysis", "scores", "bots", "audit_log"];

async function call(path: string, body?: unknown, token?: string) {
  const res = await fetch(BASE + path, { method: body === undefined ? "GET" : "POST", headers: { Origin: ORIGIN, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(data)}`);
  return data as any;
}
const login = await call("/api/login", { username: flag("user") ?? process.env.ADMIN_USER, key: flag("key") ?? process.env.ADMIN_KEY });
const dir = join("backups", new Date().toISOString().slice(0, 10));
mkdirSync(dir, { recursive: true });
let total = 0;
for (const table of TABLES) {
  const rows: unknown[] = [];
  let cursor = 0;
  for (;;) {
    const page = await call(`/api/admin/export?table=${table}&cursor=${cursor}`, undefined, login.token);
    rows.push(...page.rows);
    if (page.next === null) break;
    cursor = page.next;
  }
  writeFileSync(join(dir, `${table}.json`), JSON.stringify(rows, null, 1));
  total += rows.length;
  console.log(`${table.padEnd(18)} ${rows.length} rows`);
}
console.log(`\nSaved ${total} rows to ${dir}`);
