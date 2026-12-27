import "./styles.css";
import { ApiError, api, loadConfig, session } from "./api";
import type { Me } from "./app";
import { h, mount } from "./dom";
import { adminScreen } from "./screens/admin";
import { authScreen } from "./screens/auth";
import { gameScreen } from "./screens/game";
import { homeScreen } from "./screens/home";
import * as theme from "./theme";
import { errText } from "./ui";

const root = document.getElementById("app")!;
let me: Me | null = null;
let current: { dispose(): void } | null = null;

const go = (hash: string) => { if (location.hash === hash) void route(); else location.hash = hash; };

/** The mark: a little swingometer. */
function brand(): HTMLElement {
  const a = h("a", { class: "brand", href: "#/" });
  a.innerHTML = `<svg viewBox="0 0 48 28" width="44" height="26" aria-hidden="true"><path d="M4 25A20 20 0 0 1 24 5" fill="none" stroke="#e4003b" stroke-width="7"/><path d="M24 5A20 20 0 0 1 44 25" fill="none" stroke="#0087dc" stroke-width="7"/><line x1="24" y1="25" x2="34" y2="11" stroke="currentColor" stroke-width="3.500" stroke-linecap="round"/><circle cx="24" cy="25" r="3.500" fill="currentColor"/></svg>`;
  a.append("Swingometer");
  return a;
}

function shell(content: HTMLElement | HTMLElement[], full = false): void {
  const choice = theme.getChoice();
  const header = h("header", { class: "top" },
    brand(),
    h("nav", null, me ? h("a", { class: "btn", href: "#/" }, "Home") : null, me?.role === "admin" ? h("a", { class: "btn", href: "#/admin" }, "Admin") : null),
    h("button", { title: "Change between automatic, light and dark", on: { click: () => { theme.set(theme.next(theme.getChoice())); shell(content, full); } } }, theme.label(choice)),
    me ? h("span", { class: "who" }, me.username) : null,
    me ? h("button", { class: "link", on: { click: () => { session.clear(); me = null; void route(); } } }, "Sign out") : null);
  mount(root, header, Array.isArray(content) ? h("main", { class: full ? "full" : "" }, content) : content.tagName === "MAIN" || content.querySelector(":scope > main") ? content : h("main", { class: full ? "full" : "" }, content));
}

async function route(): Promise<void> {
  current?.dispose(); current = null;
  if (!session.token) { me = null; shell(authScreen(() => void boot())); return; }
  if (!me) {
    try { me = await api<Me>("/api/me"); }
    catch (e) { if (e instanceof ApiError && e.status === 401) { session.clear(); shell(authScreen(() => void boot())); return; } shell(h("div", { class: "card" }, h("h2", null, "Cannot reach the server"), h("p", { class: "err" }, errText(e)), h("button", { on: { click: () => void route() } }, "Try again"))); return; }
  }
  const path = location.hash.replace(/^#/, "") || "/";
  try {
    const game = path.match(/^\/g\/([A-Za-z0-9]{6})$/);
    if (game) { const g = gameScreen(game[1].toUpperCase()); current = g; shell(g.el, true); return; }
    if (path === "/admin" && me.role === "admin") { shell(await adminScreen()); return; }
    me = await api<Me>("/api/me"); // keep the home page's live-game banner current
    shell(await homeScreen(me, go));
  } catch (e) { shell(h("div", { class: "card" }, h("p", { class: "err" }, errText(e)), h("a", { class: "btn", href: "#/" }, "Home"))); }
}
async function boot(): Promise<void> { me = null; await route(); }

theme.apply();
window.addEventListener("hashchange", () => void route());
void loadConfig().then(boot);
