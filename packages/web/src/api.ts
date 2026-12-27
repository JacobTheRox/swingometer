export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}
export interface Config { api: string }
let config: Config = { api: "http://127.0.0.1:8787" };
export async function loadConfig(base = import.meta.env?.BASE_URL ?? "/"): Promise<Config> {
  try { const r = await fetch(`${base}config.json`, { cache: "no-store" }); if (r.ok) config = { ...config, ...(await r.json()) }; } catch { /* keep the default */ }
  // On the development server the site talks to your own machine unless told otherwise (?api=https://... in the address).
  if (import.meta.env?.DEV) config.api = new URLSearchParams(location.search).get("api") ?? "http://127.0.0.1:8787";
  return config;
}
export const apiBase = (): string => config.api;
export const wsBase = (): string => config.api.replace(/^http/, "ws");

const SESSION_KEY = "swingometer.session";
export const session = {
  get token(): string | null { try { return localStorage.getItem(SESSION_KEY); } catch { return null; } },
  set(token: string): void { try { localStorage.setItem(SESSION_KEY, token); } catch { /* ignore */ } },
  clear(): void { try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } },
};

export async function api<T = any>(path: string, body?: unknown, opts: { method?: string; token?: string | null } = {}): Promise<T> {
  const token = opts.token === undefined ? session.token : opts.token;
  let res: Response;
  try {
    res = await fetch(config.api + path, {
      method: opts.method ?? (body === undefined ? "GET" : "POST"),
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw new ApiError(0, "NETWORK", "Cannot reach the server. Check your connection and try again."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? "ERROR", data.message ?? `Request failed (${res.status})`, data);
  return data as T;
}
