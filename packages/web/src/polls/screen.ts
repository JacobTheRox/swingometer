import type { Party, PollStep } from "@swingometer/engine";
import { cellOrigin, domainOf, gridLayout, yOf } from "./layout";
import type { PollController } from "./controller";

export interface PollTheme { tint: string; bg: string; panel: string; panelEdge: string; text: string; muted: string; axis: string; grey: string; greyText: string; button: string; buttonOn: string; buttonText: string; negative: string }
export const LIGHT: PollTheme = { tint: "#f4f2ec", bg: "#f3f1ec", panel: "#ffffff", panelEdge: "#d9d5cc", text: "#1d1d1b", muted: "#6b675f", axis: "#8c877c", grey: "#cfcbc2", greyText: "#4a473f", button: "#e6e2d8", buttonOn: "#1d1d1b", buttonText: "#ffffff", negative: "#b3261e" };
export const DARK: PollTheme = { tint: "#e7e8ee", bg: "#15161a", panel: "#202228", panelEdge: "#34373f", text: "#ececf0", muted: "#9a9ca6", axis: "#6c6f7a", grey: "#4a4d57", greyText: "#e6e6ea", button: "#2d3038", buttonOn: "#ececf0", buttonText: "#15161a", negative: "#ff8a80" };

export interface PollModel {
  parties: { code: Party; name: string; colour: string }[];
  seats: { id: number; name: string; short: string; left: Party; right: Party }[];
  steps: PollStep[];
  finished: boolean;
  rounds: number;
}

/** Black or white text, whichever reads better on `hex` (WCAG relative luminance). */
export function textOn(hex: string): string {
  const c = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#14141a" : "#ffffff";
}
/** Mix two #rrggbb colours: t = 1 gives `a`, t = 0 gives `b`. */
export function blend(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return "#" + pa.map((x, i) => Math.round(x * t + pb[i] * (1 - t)).toString(16).padStart(2, "0")).join("");
}
/** How much of the party colour a status band keeps; the rest is a pale tint (docs/AMENDMENTS.md, P1). */
export const BAND_STRENGTH: Record<string, number> = { SAFE: 1, LIKELY: 0.72, LEAN: 0.48, TILT: 0.26 };
/**
 * Chip colour for a status label such as "LEAN CON": the less safe the seat, the lighter. Mixing with a pale tint (not with grey,
 * which turns orange into brown) keeps each party's hue. `TIE` is plain grey.
 */
export function labelColour(label: string, partyColour: (code: string) => string | undefined, tint: string, grey: string): string {
  const [band, code] = label.split(" ");
  const c = code ? partyColour(code) : undefined;
  return c && band in BAND_STRENGTH ? blend(c, tint, BAND_STRENGTH[band]) : grey;
}
const esc = (s: string | number): string => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmt = (n: number): string => (n < 0 ? "\u2212" : "") + Math.abs(n);
const TOP = 48, BOTTOM = 78, RAIL = 156, GAP = 10, PAD = 12;

function stepTitle(model: PollModel, step: number): string {
  if (step === 0) return "Poll 0 \u00b7 start of the game";
  if (model.finished && step === model.rounds + 1) return "Result \u00b7 after the manifestos";
  return `Poll ${step} of ${model.rounds} \u00b7 end of round ${step}`;
}

function button(x: number, y: number, w: number, h: number, label: string, action: string, value: string, theme: PollTheme, opts: { on?: boolean; disabled?: boolean } = {}): string {
  const fill = opts.on ? theme.buttonOn : theme.button, text = opts.on ? theme.buttonText : theme.text;
  return `<g data-a="${action}" data-v="${esc(value)}" role="button" tabindex="0" aria-label="${esc(label)}" aria-disabled="${!!opts.disabled}" style="cursor:${opts.disabled ? "default" : "pointer"}" opacity="${opts.disabled ? 0.35 : 1}">`
    + `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="${fill}"/>`
    + `<text x="${x + w / 2}" y="${y + h / 2 + 5}" text-anchor="middle" font-size="14" font-weight="600" fill="${text}">${esc(label)}</text></g>`;
}
const eyeIcon = (x: number, y: number, off: boolean, color: string): string =>
  `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 9 C4 3.5 14 3.5 17 9 C14 14.5 4 14.5 1 9 Z"/><circle cx="9" cy="9" r="2.6"/>${off ? '<path d="M2 16 L16 2"/>' : ""}</g>`;

function seatTile(model: PollModel, ctl: PollController, seatId: number, w: number, h: number, ox: number, oy: number, theme: PollTheme): string {
  const seat = model.seats[seatId];
  const step = model.steps[ctl.step];
  const ps = step.seats[seatId];
  const colour = (p: Party) => model.parties.find((x) => x.code === p)!.colour;
  const change = ctl.mode === "change";
  const out: string[] = [];
  out.push(`<g transform="translate(${ox} ${oy})" data-tile="${seatId}">`);
  out.push(`<rect width="${w}" height="${h}" rx="10" fill="${theme.panel}" stroke="${theme.panelEdge}"/>`);
  const fs = Math.max(11, Math.min(16, h / 16));
  out.push(`<text x="${PAD}" y="${PAD + fs}" font-size="${fs + 1}" font-weight="700" fill="${theme.text}">${esc(seat.name)}</text>`);
  out.push(`<text x="${PAD}" y="${PAD + fs * 2 + 1}" font-size="${Math.max(10, fs - 3)}" fill="${theme.muted}">${esc(seat.left)} v ${esc(seat.right)}</text>`);
  // eye button (hides this seat)
  out.push(`<g data-a="hide" data-v="${seatId}" role="button" tabindex="0" aria-label="Hide ${esc(seat.name)}" style="cursor:pointer"><rect x="${w - 34}" y="6" width="28" height="26" rx="6" fill="none"/>${eyeIcon(w - 29, 10, false, theme.muted)}</g>`);

  const lines: string[] = [];
  // a seat nobody has played in yet has nothing to report ("level, keeping pace" would be noise)
  const quiet = model.parties.every((p) => !ps.related[p.code] || (ps.votes[p.code] === 0 && (ps.change?.[p.code] ?? 0) === 0));
  if (change && !quiet) {
    const lead = ps.lead;
    if (!ps.change) lines.push("No change yet");
    else if (step.kind === "result") lines.push("Manifesto swing since the last poll");
    else if (lead) {
      lines.push(lead.gap === 0 ? `${lead.first} and ${lead.second} level` : `${lead.first} leads ${lead.second} by ${lead.gap}`);
      if (lead.overtakeRounds !== null) { lines.push(`${lead.second} gaining ${-lead.rate}/round`); lines.push(`overtakes in ${lead.overtakeRounds} round${lead.overtakeRounds === 1 ? "" : "s"}`); }
      else lines.push(lead.rate > 0 ? `${lead.second} falling away ${lead.rate}/round` : `${lead.second} keeping pace`);
    }
  }
  const small = Math.max(10, fs - 3);
  lines.forEach((t, i) => out.push(`<text x="${PAD}" y="${PAD + fs * 2 + 17 + i * (small + 3)}" font-size="${small}" fill="${theme.muted}">${esc(t)}</text>`));
  const cTop = PAD + fs * 2 + (change ? 14 + Math.max(1, lines.length) * (small + 3) + 8 : 14), cBottom = h - 24;
  const related = model.parties.filter((p) => ps.related[p.code]);
  // scale shared across every available step of this seat
  const all: number[] = [];
  for (const s of model.steps) { const x = s.seats[seatId]; for (const p of related) all.push(change ? (x.change ? x.change[p.code] : 0) : x.votes[p.code]); }
  const dom = domainOf(all);
  const numFs = Math.max(10, Math.min(18, h / 13));
  const lo = cTop + numFs + 6, hi = cBottom - numFs - 8; // room above and below the bars for their numbers
  const y0 = yOf(0, dom, lo, hi);
  const n = Math.max(related.length, 1), colW = (w - PAD * 2) / n, bw = Math.min(colW * 0.6, 56);
  out.push(`<line x1="${PAD}" y1="${y0}" x2="${w - PAD}" y2="${y0}" stroke="${theme.axis}" stroke-width="1"/>`);
  related.forEach((p, i) => {
    const cx = PAD + colW * i + colW / 2;
    const v = change ? (ps.change ? ps.change[p.code] : 0) : ps.votes[p.code];
    const y1 = yOf(v, dom, lo, hi);
    const up = v >= 0;
    if (!change) {
      const top = Math.min(y0, y1), height = Math.max(Math.abs(y1 - y0), v === 0 ? 0 : 1);
      out.push(`<rect x="${cx - bw / 2}" y="${top}" width="${bw}" height="${height}" fill="${colour(p.code)}" rx="2"/>`);
    } else if (ps.change && v !== 0) {
      const head = Math.min(11, Math.abs(y1 - y0) * 0.6 + 4), tip = y1, dir = up ? 1 : -1;
      out.push(`<line x1="${cx}" y1="${y0}" x2="${cx}" y2="${tip + dir * head * 0.6}" stroke="${colour(p.code)}" stroke-width="4" stroke-linecap="round"/>`);
      out.push(`<polygon points="${cx},${tip} ${cx - head * 0.75},${tip + dir * head} ${cx + head * 0.75},${tip + dir * head}" fill="${colour(p.code)}"/>`);
    }
    const ly = up ? y1 - 5 : y1 + numFs + 2;
    out.push(`<text x="${cx}" y="${v === 0 ? y0 - 5 : ly}" text-anchor="middle" font-size="${numFs}" font-weight="700" fill="${v < 0 ? theme.negative : theme.text}">${change && v > 0 ? "+" : ""}${fmt(v)}</text>`);
    const pw = Math.min(colW - 6, 46), pf = Math.max(10, numFs - 4);
    out.push(`<rect x="${cx - pw / 2}" y="${h - 22}" width="${pw}" height="17" rx="8" fill="${colour(p.code)}"/><text x="${cx}" y="${h - 9.5}" text-anchor="middle" font-size="${pf}" font-weight="700" fill="${textOn(colour(p.code))}">${esc(p.code)}</text>`);
  });
  out.push(`</g>`);
  return out.join("");
}

function statusBar(model: PollModel, ctl: PollController, W: number, H: number, theme: PollTheme): string {
  const step = model.steps[ctl.step];
  const colourOf = (code: string) => model.parties.find((p) => p.code === code)?.colour;
  const n = model.seats.length, cw = (W - PAD * 2 - GAP * (n - 1)) / n;
  const out: string[] = [`<g transform="translate(0 ${H - BOTTOM})">`];
  model.seats.forEach((s, i) => {
    const x = PAD + i * (cw + GAP);
    const label = step.seats[i].label;
    const fill = labelColour(label, colourOf, theme.tint, theme.grey);
    const txt = label === "TIE" ? theme.greyText : textOn(fill);
    const nameFs = Math.max(9, Math.min(13, cw / 9));
    out.push(`<text x="${x + cw / 2}" y="16" text-anchor="middle" font-size="${nameFs}" font-weight="600" fill="${theme.muted}">${esc(cw > 92 ? s.name : s.short)}</text>`);
    out.push(`<rect x="${x}" y="24" width="${cw}" height="36" rx="8" fill="${fill}"/>`);
    out.push(`<text x="${x + cw / 2}" y="47" text-anchor="middle" font-size="${Math.max(10, Math.min(14, cw / 8))}" font-weight="700" fill="${txt}">${esc(label)}</text>`);
  });
  out.push("</g>");
  return out.join("");
}

/** The whole screen as one SVG string. Interactions are `data-a` actions (step, mode, hide, show, showall) and `data-tile` double-clicks. */
export function renderPollScreen(model: PollModel, ctl: PollController, W: number, H: number, theme: PollTheme = LIGHT): string {
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif">`];
  out.push(`<rect width="${W}" height="${H}" fill="${theme.bg}"/>`);
  // top bar: [-1] top-left, the Votes / Change menu beside it, title, [+1] top-right
  out.push(button(PAD, 8, 52, 32, "\u22121", "step", "-1", theme, { disabled: !ctl.canBack }));
  out.push(button(PAD + 64, 8, 78, 32, "Votes", "mode", "votes", theme, { on: ctl.mode === "votes" }));
  out.push(button(PAD + 148, 8, 84, 32, "Change", "mode", "change", theme, { on: ctl.mode === "change" }));
  out.push(`<text x="${W / 2 + 60}" y="30" text-anchor="middle" font-size="15" font-weight="700" fill="${theme.text}">${esc(stepTitle(model, ctl.step))}</text>`);
  out.push(button(W - PAD - 52, 8, 52, 32, "+1", "step", "+1", theme, { disabled: !ctl.canForward }));

  const hiddenSeats = ctl.hiddenList();
  const railW = hiddenSeats.length ? RAIL : 0;
  const areaW = W - PAD * 2 - railW - (railW ? GAP : 0), areaH = H - TOP - BOTTOM - PAD;
  const vis = ctl.visible();
  const g = gridLayout(vis.length, areaW, areaH, GAP);
  vis.forEach((seatId, i) => { const o = cellOrigin(g, i, GAP); out.push(seatTile(model, ctl, seatId, g.cellW, g.cellH, PAD + o.x, TOP + o.y, theme)); });

  if (railW) {
    const rx = W - PAD - RAIL;
    out.push(`<g transform="translate(${rx} ${TOP})"><text x="0" y="12" font-size="11" font-weight="700" fill="${theme.muted}">HIDDEN</text>`);
    hiddenSeats.forEach((s, i) => {
      const y = 22 + i * 34;
      out.push(`<g data-a="show" data-v="${s}" role="button" tabindex="0" aria-label="Show ${esc(model.seats[s].name)}" style="cursor:pointer"><rect x="0" y="${y}" width="${RAIL}" height="30" rx="7" fill="${theme.panel}" stroke="${theme.panelEdge}"/>${eyeIcon(8, y + 6, true, theme.muted)}<text x="32" y="${y + 20}" font-size="11.5" fill="${theme.text}">${esc(model.seats[s].name.length > 19 ? model.seats[s].name.slice(0, 18) + "\u2026" : model.seats[s].name)}</text></g>`);
    });
    out.push(button(0, 28 + hiddenSeats.length * 34, RAIL, 28, "Show all", "showall", "", theme));
    out.push("</g>");
  }
  out.push(statusBar(model, ctl, W, H, theme));
  out.push("</svg>");
  return out.join("");
}
