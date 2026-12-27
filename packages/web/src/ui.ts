import { h } from "./dom";
import type { Pack } from "@swingometer/engine";

export const partyPill = (pack: Pack, code: string): HTMLElement => {
  const p = pack.parties.find((x) => x.code === code);
  const bg = p?.colour ?? "#888";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return h("span", { class: "pill", style: `background:${bg};color:${0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#14141a" : "#fff"}` }, code);
};
export const money = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : "0");
export const signed = (n: number): HTMLElement => h("span", { class: n > 0 ? "v-pos" : n < 0 ? "v-neg" : "" }, money(n));
export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard?.writeText(text).then(() => true, () => false) ?? Promise.resolve(false);
}
export function download(name: string, text: string, type = "text/plain"): void {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
}
export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
