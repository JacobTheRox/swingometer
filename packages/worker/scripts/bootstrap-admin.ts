import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";

// Creates the first administrator. Prints the account key ONCE and writes SQL to run against the database:
//   npm run admin:bootstrap -- <username> --apply local     (creates the administrator in your local database)
//   npm run admin:bootstrap -- <username> --apply remote    (creates the administrator in the live database)
// Without --apply it only writes the SQL (--out bootstrap.sql) for you to run yourself, for example in the Cloudflare dashboard console.
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const username = process.argv[2];
if (!username || !/^[A-Za-z0-9_-]{3,20}$/.test(username) || ["admin", "system", "bot"].includes(username.toLowerCase())) {
  console.error("usage: bootstrap-admin <username>   (3 to 20 letters, digits, _ or -; not 'admin', 'system' or 'bot')");
  process.exit(2);
}
const ai = process.argv.indexOf("--apply");
const apply = ai >= 0 ? process.argv[ai + 1] : null;
if (apply !== null && apply !== "local" && apply !== "remote") { console.error("--apply must be local or remote"); process.exit(2); }
const oi = process.argv.indexOf("--out");
const out = oi >= 0 ? process.argv[oi + 1] : "bootstrap.sql";
const key = Array.from(randomBytes(26), (b) => CROCKFORD[b & 31]).join("");
const id = "p_" + randomBytes(6).toString("hex");
const hash = createHash("sha256").update(key).digest("hex");
const now = Date.now();
writeFileSync(out, [
  `INSERT INTO players (id, username, role, can_host, created) VALUES ('${id}', '${username}', 'admin', 1, ${now});`,
  `INSERT INTO credentials (player_id, kind, hash, updated) VALUES ('${id}', 'account_key', '${hash}', ${now});`,
  `INSERT INTO audit_log (ts, actor, action, target, details) VALUES (${now}, 'bootstrap', 'admin.create', '${id}', NULL);`,
  "",
].join("\n"));
const shown = key.match(/.{1,5}/g)!.join("-");
console.log(`Administrator "${username}" (${id})`);
console.log(`Account key (shown once, keep it safe): ${shown}`);
console.log(`SQL written to ${out}`);
if (apply) {
  // Run Wrangler from packages/worker so it finds wrangler.toml and uses the same local database as `npm run worker:dev`.
  const r = spawnSync("npx", ["wrangler", "d1", "execute", "swingometer", `--${apply}`, `--file=${resolve(out)}`], { cwd: resolve(import.meta.dirname, ".."), stdio: "inherit", shell: true });
  if (r.status !== 0) { console.error(`\nCould not apply the SQL (${apply}). Is the database set up (setup.md sections 2.1 / 3)? The key above has NOT been saved anywhere, so do not use it; run the command again.`); process.exit(1); }
  console.log(`\nAdministrator created in the ${apply} database. Delete ${out} now; it is no longer needed.`);
}
