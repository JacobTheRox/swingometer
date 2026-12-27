# Swingometer: setting it up and putting it online (milestone M5)

This guide takes you from the downloaded project to friends playing a full game online. It assumes you can use a terminal but have not used Cloudflare or GitHub Pages before. Every command is meant to be copied exactly. Where something may look different on your screen, the guide says so.

**What you are deploying**

| Part | Where it lives | Address |
|------|----------------|---------|
| The website (static files) | GitHub Pages, repository `swingometer` under the account `jacobtherox` | `https://jacobtherox.github.io/swingometer/` |
| The server (Worker, one Durable Object per live game, D1 database) | Cloudflare, free plan to start | `https://swingometer-server.jacobtherox.workers.dev` |

Both addresses are fixed by the specification (decision D23) and are already written into the project. If your Cloudflare account name is not `jacobtherox`, the Worker address printed in step 3.6 will differ: see "If your Worker address is different" in section 8.

**What has been checked, and what has not.** Everything in sections 1 and 2 was run during development on Linux (Node 22): the tests, the local server, the build and the five-client end-to-end game. It was **not** run on Windows, and in particular not on Windows on ARM; section 0.1 explains what that means for you. Sections 3 to 5 use Cloudflare's and GitHub's real services, which could not be reached from where this was built, so those commands are standard Wrangler and GitHub usage but have not been run against your accounts. If a command prints something unexpected, section 7 lists the likely causes.

---

## Upgrading from 1.1.x

Extract the new zip to a new folder and run `npm ci` there (keep your `database_id` in `packages/worker/wrangler.toml` if you had changed it). `npm run worker:dev` applies the new database migration (`0003`) itself; answer `y` if asked. A new folder has a new local database, so create your local administrator again (section 2.3). For a live database, run `npm run worker:migrate:remote` **before** deploying (the GitHub workflow does this for you).

## 0. What you need first

1. **Node.js 22 (the LTS version).** Check with `node --version`. Download from nodejs.org. The project was only tested on Node 22; newer "Current" releases (such as 26) have not been tried, so please do not use one.
2. **Git.** Check with `git --version`.
3. A **GitHub account** (`jacobtherox`) and a **Cloudflare account** (free; cloudflare.com, "Sign up"). Cloudflare may ask for an email confirmation; no card is needed for the free plan.
4. About 45 minutes the first time.

Unzip `swingometer-v1.2.zip` into a **short path outside Downloads**, for example `C:\dev\swingometer` (Windows) or `~/swingometer`. Downloads folders are often scanned or synchronised, which on Windows causes "resource busy" errors during installation. Open a terminal in that folder. All commands below are run from there unless it says otherwise.

### 0.1 Which computer are you on?

The server is run locally by Cloudflare's own runtime, called **workerd**, and Wrangler (the Cloudflare tool) cannot even start without it. It exists for macOS, Linux and Windows on ordinary (x64) processors. **It does not exist for Windows on ARM** (laptops with Snapdragon processors). On those, `npm ci` stops with `Unsupported platform: win32 arm64`.

| Your computer | What to do |
|---|---|
| macOS, Linux, or Windows on an ordinary Intel or AMD processor | Follow this guide exactly as written. |
| **Windows on ARM** (`node -p "process.arch"` prints `arm64`) | Choose **one** of A, B or C below, then continue. |

- **A. Install the x64 build of Node.js (simplest).** Windows 11 on ARM can run x64 programs by emulation. Uninstall the current Node.js (Settings, Apps), then from nodejs.org choose the **x64** Windows installer (the page also offers an ARM64 one; do not take it). Open a new terminal and check `node -p "process.arch"` prints `x64`. Then continue from 0.2. Everything in this guide should then work, a little more slowly. *Not tested by me: if the local server or the server tests misbehave under emulation, use B or C.*
- **B. Use WSL2 (Linux inside Windows).** In an administrator PowerShell run `wsl --install`, restart, open "Ubuntu", install Node.js 22 following nodejs.org's Linux instructions, copy the project into the Linux home folder (`cp -r /mnt/c/dev/swingometer ~/swingometer`; do not work inside `/mnt/c`) and follow this guide from there. Your Windows browser can open the local website. *Not tested by me.*
- **C. Skip the local server entirely and deploy from GitHub.** Nothing Cloudflare-related then runs on your computer. Install the website's tools with `npm ci --ignore-scripts` (section 1), skip section 2, and use **section 3B** instead of 3A. You lose the local rehearsal, but GitHub runs the full test suite (including the server tests) for you on every push, and section 5 is the real test anyway.

### 0.2 If an install stopped half-way (the "Cannot find module" errors)

When `npm ci` fails part-way, it leaves a damaged `node_modules` folder, and every later command then reports that some module "cannot be found". That is what the errors in your screenshot were: not a different folder layout, but an install that never finished. To recover:

1. Close editors and terminals using the folder. If Windows still says "resource busy" (`EBUSY`), restart the computer, or end any `node.exe`, `esbuild.exe` or `workerd.exe` in Task Manager.
2. In the project folder: `rmdir /s /q node_modules` (cmd) or `Remove-Item -Recurse -Force node_modules` (PowerShell).
3. Fix the cause (0.1), then run the install again.

The messages `npm warn deprecated ...` are harmless.

---

## 1. Install and run the tests

```
npm ci
npm run typecheck
npm test
```

**If you are using route C** (no Cloudflare tooling), use these instead; they cover everything except the server tests (which GitHub runs for you):

```
npm ci --ignore-scripts
npm run typecheck:main
npm run test:main
```
Expected: no type errors and `148 passed`. (`--ignore-scripts` skips the one install step that fails on Windows on ARM.)

Expected: no errors from `typecheck`; `npm test` ends with two summaries, the first with 148 tests passing (engine, bots, simulator, website logic and screens) and the second with 49 tests passing (the server, run inside Cloudflare's own local runtime; this part takes about a minute). If `npm ci` complains, run `npm install` instead.

If any test fails here, stop and tell me which; do not deploy.

---

## 2. Try everything on your own computer first

This is the "local stack": the real server code running on your machine with a throw-away database. Nothing here touches the internet. **It needs Cloudflare's runtime, so route C users skip to section 3B.**

### 2.1 Prepare the local server

```
cd packages/worker
copy .dev.vars.example .dev.vars          (Windows)       or:   cp .dev.vars.example .dev.vars
cd ../..
```

`.dev.vars` holds a pretend secret for local use and allows the local website address.

### 2.2 Start the server (this also creates the tables)

```
npm run worker:dev
```

It first creates the local database tables (if Wrangler asks "About to apply 2 migration(s)... continue?", answer `y`), then starts the server. Wait for `Ready on http://127.0.0.1:8787`. You may see a warning that it cannot fetch `workers.cloudflare.com`; it is harmless. **Leave this terminal open.**

Your local database is a private rehearsal copy kept in `packages/worker/.wrangler`. It is separate from the live one, and it is *replaced by a new empty one if you ever change `database_id` in `wrangler.toml`* (step 3.2): starting the server with `npm run worker:dev` always puts the tables back, but you then need to create your local administrator again (2.3).

### 2.3 Create yourself as the first administrator

In a **second** terminal in the project folder:

```
npm run admin:bootstrap -- yourname --apply local
```

Pick a username of 3 to 20 letters, digits, `_` or `-` (not `admin`, `system` or `bot`). It prints an **account key** like `0NQBN-V1142-BGYZ5-4Z3BB-7QMJT-3` and puts the administrator into the local database. **Copy the key now; it is shown once and cannot be recovered.** (Your key is your password.) Then delete the `bootstrap.sql` file it leaves behind.

If it says "Could not apply the SQL", the tables do not exist yet: start the server first (2.2) and run it again; the key it printed that time was not saved, so ignore it.

To see which tables the local database has: `npm run worker:db:check` (you should see `players`, `games`, `bots` and others).

### 2.3b Start the website

In a **third** terminal:
```
npm run web:dev
```
It prints `Local: http://localhost:5173/`. Open that address in your browser. Sign in with your username and account key.

### 2.4 The same check the developer ran

With the server running (Terminal 1), in a third terminal:

```
npm run e2e -- --user yourname --key XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-X
```
(Use the account key from step 2.2. The same command works in cmd, PowerShell and bash.)

It registers players, plays a full five-person game and a one-person-plus-four-bots game through the real server, and prints PASS lines ending `All end-to-end checks passed.` This should take under a minute.

### 2.5 Play a real game by yourself locally

1. In the website go to **Admin**, create 4 invite keys.
2. Open four private/incognito windows (each is a separate "player"), register each with an invite key and a new username (the page makes a key for each and asks you to save it).
3. In your own window, **Host a game**, then in each other window enter the game code and **Take this seat**.
4. Host presses **Start the game**. Play it through. Try **Opinion polls** at any time, and the **Votes / Change** buttons.
5. Try the dark mode button in the top bar.

---

## 3. Put the server on Cloudflare

Choose **3A** if Wrangler runs on your computer, or **3B** (no local tools) if you are on route C.

### 3A. With Wrangler on your computer

### 3.1 Log in

```
cd packages/worker
npx wrangler login
```
A browser window opens; allow Wrangler to access your Cloudflare account.

### 3.2 Create the database

```
npx wrangler d1 create swingometer
```
It prints a block containing `database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"`. Open `packages/worker/wrangler.toml` and replace the all-zero `database_id` with that value. Save the file. **Commit this change later (section 4); it is not a secret.**

### 3.3 Create the tables on the real database

```
npx wrangler d1 migrations apply swingometer --remote
```
Answer `y` if asked to confirm. Expected: `0001_init.sql` and `0002_seed_bots.sql` listed as applied.

### 3.4 Set the secret

Make up a long random secret (at least 40 characters; for example, run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and copy the result), then:

```
npx wrangler secret put SESSION_SECRET
```
Paste it when asked. Keep a copy in your password manager. **If this secret is changed later, every player is signed out** (their keys still work).

### 3.5 Deploy

```
npx wrangler deploy
```
Expected: it uploads and prints a line `https://swingometer-server.<something>.workers.dev`. The first deploy also creates the Durable Object classes `GameRoom` and `RateLimiter` (the `[[migrations]]` block in `wrangler.toml` does this; it must stay as it is).

### 3.6 Check the address and the settings

Open the printed address followed by `/api/bots` in a browser, for example `https://swingometer-server.jacobtherox.workers.dev/api/bots`. Expected: `{"error":"UNAUTHENTICATED", ...}`. That error is the correct answer: it means the server is alive and refuses strangers.

`ALLOWED_ORIGIN` in `wrangler.toml` is already `https://jacobtherox.github.io`. Leave it.

### 3.7 Create your administrator on the real database

From the project folder:

```
npm run admin:bootstrap -- yourname --apply remote
```
Save the printed account key (this is a **different** key from the local one, which is fine). Then delete the `bootstrap.sql` file it leaves behind.

---

### 3B. Without Wrangler: deploy from GitHub

GitHub's own machines do the Cloudflare work, using a key you give them. Do section 4.1 (create the repository and push) **first**, then:

1. **Create the database in the dashboard.** Cloudflare dashboard, *Storage & databases*, *D1 SQL database*, **Create database**, name it exactly `swingometer`. Open it and copy its **Database ID** (a long string with hyphens). In `packages/worker/wrangler.toml` replace the all-zero `database_id` with it, then `git add`, `git commit`, `git push`.
2. **Find your Account ID.** On the dashboard's Workers & Pages overview (or any account page) it is shown on the right-hand side; copy it.
3. **Create an API token.** Dashboard, your profile (top right), *API Tokens*, **Create Token**, use the template **Edit Cloudflare Workers**, then add one more permission, *Account* / *D1* / *Edit*, and create it. Copy the token (it is shown once). *Labels may differ slightly from these.*
4. **Add three secrets to GitHub.** Repository, *Settings*, *Secrets and variables*, *Actions*, **New repository secret**, three times:
   - `CLOUDFLARE_API_TOKEN`: the token from step 3.
   - `CLOUDFLARE_ACCOUNT_ID`: from step 2.
   - `SESSION_SECRET`: a long random value; get one with `node -p "require('crypto').randomBytes(32).toString('hex')"` and paste the result. Keep a copy in your password manager.
5. **Run it.** Repository, *Actions*, **Deploy the server**, **Run workflow**. It applies the database tables and deploys the Worker. Expected: green ticks; open the first step's log of "Deploy the Worker" to see the line with your `https://swingometer-server.<account>.workers.dev` address (compare with section 8 if it is not the `jacobtherox` address).
6. **Create your administrator** in the production database. On your computer run `npm run admin:bootstrap -- yourname --out bootstrap-prod.sql` (this works on any computer) and **save the account key it prints**. Open `bootstrap-prod.sql` in a text editor, copy everything in it, then in the dashboard open the `swingometer` database, the **Console** tab, paste, and run. Then delete `bootstrap-prod.sql`.
7. Optional: to deploy automatically whenever server files change, add a repository **variable** (not a secret) named `DEPLOY_WORKER` with the value `true`.

*Not tested by me: this workflow uses Cloudflare's `wrangler-action` and could not be run from where it was written. If it fails, the log names the step; section 7 lists the usual causes.*

## 4. Put the website on GitHub Pages

### 4.1 Create the repository and push

1. On github.com, create a new repository named exactly `swingometer` (under `jacobtherox`). Make it **public** (free GitHub Pages for a private repository needs a paid plan). Do not add a README or licence.
2. In the project folder:
```
git init
git add .
git commit -m "Swingometer v1.1: server and website (M4)"
git branch -M main
git remote add origin https://github.com/jacobtherox/swingometer.git
git push -u origin main
```

`.gitignore` already keeps secrets and generated files out (`.dev.vars`, `bootstrap*.sql`, `backups/`, `node_modules/`). Check with `git status` that no `.dev.vars` or `.sql` file is listed before pushing.

### 4.2 Turn on Pages

On GitHub open the repository, **Settings**, **Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**. (The wording may differ slightly.)

### 4.3 Let it build

Open the **Actions** tab. Two workflows run on the push: *Checks* (typecheck and all tests) and *Publish the website*. Wait for green ticks. If *Publish the website* did not run (it only runs when website files change), start it by hand: Actions, *Publish the website*, **Run workflow**.

Then open `https://jacobtherox.github.io/swingometer/`. Sign in with the production administrator key from step 3.7.

---

## 5. The first real game (the M5 test)

1. As administrator, open **Admin**. **Host policy** is "Administrators only" by default: leave it so, or choose "Administrators and approved players" and tick **Allow hosting** for a trusted friend.
2. **Invite keys**: create one per friend (default 14 days). Send each key privately. A key works once.
3. Each friend opens the site, chooses **Register**, enters the invite key and a username, **saves the account key it shows (download it or copy it)**, ticks the box and creates the account.
4. You **Host a game**, choosing **Unranked** (any length and timer) or **Ranked** (7 or 10 rounds; 30 seconds to 3 minutes a turn). Friends enter the game code (or use **Copy link**), take seats; fill any empty seats with **Bot: Random** or **Bot: Greedy**.
5. Start. Play all the rounds to the manifesto stage; all five manifestos are revealed together.
6. Afterwards, on the finished game page: the page says "Record replayed and verified". Use **Opinion polls** to step through the rounds.
7. To make it official: **Admin**, **Games**, enter the code, **Verify record**, then **Approve as official**.

**What "bots" means in this version.** Bot seats are played by the browser of whoever is the *bot runner*: the host by default (or, for an official-candidate game, an administrator). The runner must keep that tab open. If the runner closes it, bot seats wait; another player may press **Run the bots** after 30 seconds. Only the two simple built-in bots exist until milestone M6.

---

## 6. Checks the specification asks for (V1 to V10 that apply now)

### V1: CPU time per move on the free plan (limit 10 ms)
(On route C, read the figure in the dashboard, as the last sentence of this item says; `wrangler tail` needs Wrangler.)
The compute cost was measured on a developer machine: one move about 0.08 ms (median), the heaviest request in a game (the fifth manifesto: reveal, scoring, sealing) about 0.4 ms median and about 10 ms at the very slowest. The local runtime cannot report CPU time, so confirm on the real platform:
```
cd packages/worker
npx wrangler tail --format json
```
Play a game; each request prints an entry with a `cpuTime` figure in milliseconds. It should stay far below 10, with only the fifth-manifesto request near the top. (If `cpuTime` is not shown, look in the Cloudflare dashboard: **Workers & Pages**, `swingometer-server`, **Metrics**, CPU time.) If it ever exceeds 10 ms, tell me; the fallback is to run the check on the first manifesto reveal elsewhere.

### V3 and V5: idle cost and message counting
After a game, in the dashboard compare "requests" and Durable Object "duration" for the day: a full 8-round five-person game should be well inside the free allowance (the specification estimates roughly 70 incoming WebSocket messages, billed at 20 to 1).

### Backups (spec 13.4)
Run weekly, and before any change to the database:
```
npm run backup -- --user yourname --key XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-X
```
(If your Worker address is not the default, add `--base https://your-worker-address`.) It works on any computer. It writes `backups/<date>/<table>.json`. These files contain hashed keys and all game records: keep them on your computer, never in the repository (they are already in `.gitignore`).

### Monitoring (spec 13.4)
Check the Cloudflare dashboard weekly: **Workers & Pages**, `swingometer-server` for request counts, and **Storage & databases**, **D1**, `swingometer` for rows read and written. If either reaches half of the daily free allowance on any day, say so; the answer is the paid plan (about $5 a month), not a redesign.

---

## 7. If something goes wrong

| What you see | Likely cause and fix |
|--------------|----------------------|
| `Unsupported platform: win32 arm64` during `npm ci` | Windows on ARM: Cloudflare's runtime does not exist for it. See section 0.1, options A, B or C. Then clean up as in 0.2. |
| `EBUSY: resource busy or locked` and then `Cannot find module ...` for every command | A half-finished install (0.2). Move the project out of Downloads, restart, delete `node_modules`, install again. |
| `'tsc' is not recognized` or `Cannot find module ... node_modules\...` | The install did not complete; run `npm ci` again after 0.2 and read its **first** error, not the later ones. |
| `ADMIN_USER=... is not recognized` | That is bash syntax. Use the `--user` and `--key` options shown in this guide, which work in every shell. |
| Signing in says "The server's database has no tables yet" (or, in the server window, `no such table: players`) | The database exists but the migrations were never applied to *that* database. Locally: stop the server and start it with `npm run worker:dev` (it applies them first), then create the administrator again with `npm run admin:bootstrap -- yourname --apply local`. A changed `database_id` makes a new empty local database, which is the usual cause. Live site: run section 3.3, or *Deploy the server* (3B), and check `database_id` matches the database you created. |
| The website says "Cannot reach the server" | The Worker is not deployed or `config.json` points elsewhere. Open `https://swingometer-server.jacobtherox.workers.dev/api/bots` (section 3.6). If your Worker address is different, see section 8. |
| Sign-in works locally but in production says "Origin not allowed" | `ALLOWED_ORIGIN` must equal the site's origin exactly: `https://jacobtherox.github.io` (no path, no trailing slash). Edit `wrangler.toml`, then deploy again (`npx wrangler deploy`, or run the *Deploy the server* workflow). |
| "Wrong username or account key" | The key is case-insensitive and hyphens are optional, but it must be the key made for **that** database (local and production keys differ). After 10 wrong tries an account is locked for 15 minutes ("Too many failed sign-ins"). |
| `wrangler d1 migrations apply` fails with "database not found" | The `database_id` in `wrangler.toml` is still the all-zero placeholder, or you are logged in to a different Cloudflare account (`npx wrangler whoami`). |
| Deploy fails mentioning Durable Objects or `new_sqlite_classes` | Leave the `[[migrations]]` block in `wrangler.toml` untouched. The free plan needs SQLite-backed Durable Objects, which that block requests. |
| The game page says "Connecting…" for ever | The WebSocket is blocked. Check that you opened the site at the `https://jacobtherox.github.io/swingometer/` address, not a copy elsewhere; try another browser; some company networks block WebSockets. |
| "Too many attempts" when joining a game | Thirty wrong game codes in 15 minutes from one address. Wait. |
| A game seems stuck | The host can **Abandon** it (the page asks first); an administrator can abandon any live game from **Admin, Games**. Games with no activity expire by themselves: lobbies after 24 hours, games in play after 7 days. |
| "You are already in a live game" | One live game per account. Open the game banner on the home page, or ask an administrator to abandon it. |
| Bot seats do nothing | Nobody is running them. A player presses **Run the bots** (an official-candidate game needs an administrator to do so). The runner's tab must stay open. |
| The Pages workflow fails at `npm ci` | The lock file was not pushed: `git add package-lock.json`, commit and push. |
| A player lost their account key | **Admin, Players, Reset code** gives a 24-hour one-time code; the player uses **Lost key** on the sign-in page to choose a new key. |

To see what the server is doing live: `cd packages/worker && npx wrangler tail`.

---

## 8. Changing addresses

**If your Worker address is different** (for example your Cloudflare account name is not `jacobtherox`): edit `packages/web/public/config.json` so `api` is the address printed in step 3.5, commit and push; the site is republished. Nothing else needs to change (CORS depends on the website's address, not the Worker's).

**If the website will be somewhere else** (another GitHub account or a custom domain): change `ALLOWED_ORIGIN` in `packages/worker/wrangler.toml` (the origin only, e.g. `https://example.com`; several may be separated by commas), run `npx wrangler deploy`, and set `VITE_BASE` in the workflow if the site is not under `/swingometer/`.

---

## 9. Everyday operations

- **Release a change:** commit and push; GitHub tests and republishes the site. For the server run `npm run worker:deploy`. The database schema changes only through numbered files in `packages/worker/migrations/`; apply them with `npm run worker:migrate:remote` **after a backup**.
- **Roll back the server:** `cd packages/worker && npx wrangler rollback`.
- **Add an administrator:** sign in as an existing one, **Admin, Players, Make admin**.
- **Remove access:** **Admin, Players, Disable** blocks sign-in and every request immediately, even for someone already signed in.
- **Rotate the session secret:** repeat step 3.4 and redeploy; everyone must sign in again.
- **What is recorded:** every game's full record is kept for ever in the database; the live room's working storage is cleared 7 days after the game ends. An audit log of every administrator action is in **Admin** (and in the backup).

---

## 10. What this version does not do yet

- No bots beyond Random and Greedy, and no bot download or registration (milestone M6).
- No analysis, regret scores or the Workshop (milestones M7 onwards); `POST /api/admin/analysis` answers "not implemented".
- No replay screen with move-by-move playback; a finished game shows the opinion polls, and the record can be downloaded.
- No drag and drop: cards are placed by selecting a card and clicking a seat.
- The website was tested through the real server and with simulated pages, but **not in a real browser** (none was available where it was built). Expect small visual rough edges on first use and please report them with a screenshot.

## 11. Decisions that are yours

1. **Fiscal scores of three seats** (see `docs/GAP_REPORT.md` section 5): your formula and the specification give Barnsley South 2, Herefordshire North 3 and Bath 1; your spreadsheet row gives 1, 2 and 2. The pack currently follows the formula. This does not change the result of the game you supplied.
2. The conventions this build had to choose are listed in `docs/GAP_REPORT.md` section 6. Please read them before the first official game.
