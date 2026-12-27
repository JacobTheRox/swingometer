export type ThemeChoice = "system" | "light" | "dark";
const KEY = "swingometer.theme";

export function getChoice(): ThemeChoice {
  try { const v = localStorage.getItem(KEY); if (v === "light" || v === "dark") return v; } catch { /* storage blocked */ }
  return "system";
}
export function effective(choice: ThemeChoice = getChoice(), prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false): "light" | "dark" {
  return choice === "system" ? (prefersDark ? "dark" : "light") : choice;
}
/** Apply to the page: `data-theme` is "light" or "dark" only when the user has chosen; otherwise the stylesheet follows the system. */
export function apply(choice: ThemeChoice = getChoice()): void {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", choice);
}
export function set(choice: ThemeChoice): void { try { choice === "system" ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, choice); } catch { /* ignore */ } apply(choice); window.dispatchEvent(new Event("swingometer-theme")); }
export const next = (c: ThemeChoice): ThemeChoice => (c === "system" ? "light" : c === "light" ? "dark" : "system");
export const label = (c: ThemeChoice): string => (c === "system" ? "Theme: automatic" : c === "light" ? "Theme: light" : "Theme: dark");
export function onChange(fn: () => void): void {
  window.addEventListener("swingometer-theme", fn);
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", fn);
}
