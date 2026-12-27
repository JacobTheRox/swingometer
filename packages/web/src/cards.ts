import type { Pack, Party } from "@swingometer/engine";
import { h } from "./dom";

/** Colour and icon (24x24 stroke path) for each issue. The names come from the pack. */
export const ISSUES: Record<string, { colour: string; path: string }> = {
  ENV: { colour: "#2f9e5b", path: "M5 19c0-9 5-14 15-14 0 10-5 15-14 14zm0 0 8-8" },
  ECO: { colour: "#b8860b", path: "M4 20v-7m6 7V9m6 11v-5m4 5H3M4 9l6-5 5 4 5-5" },
  LAI: { colour: "#8a63d2", path: "M6 11h12v9H6zm3 0V7.5a3.5 3.5 0 0 1 6.8-1.2" },
  HEA: { colour: "#d9483b", path: "M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z" },
  WEL: { colour: "#cf5b98", path: "M12 20S4 15 4 9.5C4 6.8 6 5 8.2 5c1.6 0 3 .9 3.8 2.3C12.8 5.9 14.2 5 15.8 5 18 5 20 6.8 20 9.5 20 15 12 20 12 20z" },
  IMM: { colour: "#2a8dbd", path: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3.4 3.6 3.4 14.4 0 18M12 3c-3.4 3.6-3.4 14.4 0 18" },
  CIV: { colour: "#5a6ac4", path: "M12 4v16m-5 0h10M5 7h14M5 7l-2.6 6a3 3 0 0 0 5.2 0zm14 0-2.6 6a3 3 0 0 0 5.2 0z" },
  CRI: { colour: "#707a86", path: "M12 3l8 3v5.5c0 5-3.6 8.2-8 9.5-4.400-1.3-8-4.500-8-9.500V6z" },
  DEF: { colour: "#8a7a3d", path: "M12 3l2.7 5.6 6.100.8-4.500 4.2 1.100 6.100L12 16.800 6.600 19.700l1.100-6.100-4.500-4.2 6.100-.8z" },
};

export const signedText = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : "0");
/** Cards are costed in pounds; the Eurozone card is shown in euros for the joke, though it is still a sum of pounds. */
export const currencyOf = (cardName: string): string => (/eurozone/i.test(cardName) ? "\u20ac" : "\u00a3");
export function costText(card: { name: string; money: number }): string {
  const c = currencyOf(card.name);
  return card.money > 0 ? `+${c}${card.money}` : card.money < 0 ? `\u2212${c}${-card.money}` : `${c}0`;
}
export const dominantIssue = (scores: Record<string, number>): string => Object.entries(scores).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0]?.[0] ?? "ENV";

export type SortKey = "number" | "cost" | string; // otherwise an issue code
export type SortDir = 1 | -1; // 1: low to high
/** Card numbers in display order. Ties keep ascending card number, whichever way the sort runs. */
export function sortCards(pack: Pack, ids: number[], key: SortKey, dir: SortDir): number[] {
  const value = (n: number): number => {
    const c = pack.cardById.get(n)!;
    return key === "number" ? n : key === "cost" ? c.money : (c.scores[key] ?? 0);
  };
  return [...ids].sort((a, b) => (value(a) - value(b)) * dir || a - b);
}

export function issueIcon(code: string, size = 14): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", String(size)); svg.setAttribute("height", String(size)); svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", ISSUES[code]?.path ?? ""); p.setAttribute("fill", "none"); p.setAttribute("stroke", "currentColor"); p.setAttribute("stroke-width", "2.2"); p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
  svg.append(p);
  return svg;
}
export function issuePip(pack: Pack, code: string, value: number, size = 13): HTMLElement {
  const name = pack.issues.find((i) => i.code === code)?.name ?? code;
  return h("span", { class: `pip${value < 0 ? " neg" : ""}`, style: `--pip:${ISSUES[code]?.colour ?? "#777"}`, title: `${name} ${signedText(value)}` }, issueIcon(code, size), signedText(value));
}
const issuesOf = (pack: Pack, n: number): [string, number][] => pack.issues.map((i) => [i.code, pack.cardById.get(n)!.scores[i.code] ?? 0] as [string, number]).filter(([, v]) => v !== 0);

export interface FaceOptions { party?: Party | null; selected?: boolean; ribbon?: string; class?: string }
/** A full playing card: number, price, title and what it stands for. */
export function cardFace(pack: Pack, n: number, opts: FaceOptions = {}): HTMLElement {
  const card = pack.cardById.get(n)!;
  const band = ISSUES[dominantIssue(card.scores)]?.colour ?? "#777";
  const border = opts.party ? pack.parties.find((p) => p.code === opts.party)?.colour : undefined;
  return h("div", { class: `pc${opts.selected ? " sel" : ""}${opts.class ? ` ${opts.class}` : ""}`, style: `--band:${band}${border ? `;--edge-colour:${border}` : ""}`, "data-card": n },
    h("div", { class: "pc-top" }, h("span", { class: "pc-num" }, n), h("span", { class: `coin${card.money < 0 ? " spend" : card.money > 0 ? " raise" : ""}` }, costText(card))),
    h("div", { class: "pc-name" }, card.name),
    h("div", { class: "pc-pips" }, issuesOf(pack, n).map(([code, v]) => issuePip(pack, code, v))),
    opts.ribbon ? h("div", { class: "ribbon" }, opts.ribbon) : null);
}
/** A one-line card for a seat tile. */
export function miniCard(pack: Pack, n: number, party: Party): HTMLElement {
  const card = pack.cardById.get(n)!;
  return h("div", { class: "mc", style: `--edge-colour:${pack.parties.find((p) => p.code === party)?.colour}`, "data-card": n },
    h("span", { class: "mc-num" }, n), h("span", { class: "mc-name" }, card.name), h("span", { class: "mc-pips" }, issuesOf(pack, n).map(([c, v]) => h("span", { class: `dot${v < 0 ? " neg" : ""}`, style: `--pip:${ISSUES[c].colour}` }))));
}

// ---- hover details -------------------------------------------------------------------------------------------------

let pop: HTMLElement | null = null;
export function hideInfo(): void { pop?.remove(); pop = null; }

/** Everything about a card, including what it does per round in every constituency if played there. */
export function cardInfo(pack: Pack, n: number, party: Party | null): HTMLElement {
  const card = pack.cardById.get(n)!;
  const targets = new Set(party ? pack.targets[party] : []);
  return h("div", { class: "info", role: "tooltip" },
    h("div", { class: "info-head" }, h("strong", null, `#${n} ${card.name}`), h("span", { class: `coin${card.money < 0 ? " spend" : card.money > 0 ? " raise" : ""}` }, costText(card))),
    h("div", { class: "info-issues" }, issuesOf(pack, n).map(([code, v]) => h("div", null, issuePip(pack, code, v, 15), " ", pack.issues.find((i) => i.code === code)!.name))),
    h("div", { class: "info-sub" }, "Votes each round, if played in"),
    h("div", { class: "info-seats" }, pack.seats.map((s) => {
      const v = pack.v(n, s.id);
      return h("div", { class: targets.has(s.id) ? "target" : "" }, h("span", null, `${targets.has(s.id) ? "\u2605 " : ""}${s.name}`), h("b", { class: v > 0 ? "v-pos" : v < 0 ? "v-neg" : "" }, signedText(v)));
    })),
    h("div", { class: "info-foot" }, "In your manifesto it also adds 3\u00d7 these figures in every seat."));
}
export function showInfo(anchor: HTMLElement, pack: Pack, n: number, party: Party | null): void {
  hideInfo();
  pop = cardInfo(pack, n, party);
  document.body.append(pop);
  const a = anchor.getBoundingClientRect(), w = pop.offsetWidth || 300, hgt = pop.offsetHeight || 380;
  const left = a.right + 10 + w <= window.innerWidth ? a.right + 10 : Math.max(8, a.left - w - 10);
  const top = Math.max(8, Math.min(a.top - 20, window.innerHeight - hgt - 8));
  pop.style.left = `${left}px`; pop.style.top = `${top}px`;
}
/** Show the details while the pointer or keyboard focus is on `el`. */
export function withInfo<T extends HTMLElement>(el: T, pack: Pack, n: number, party: Party | null): T {
  el.addEventListener("mouseenter", () => showInfo(el, pack, n, party));
  el.addEventListener("focus", () => showInfo(el, pack, n, party));
  for (const ev of ["mouseleave", "blur", "dragstart", "click"]) el.addEventListener(ev, hideInfo);
  return el;
}
