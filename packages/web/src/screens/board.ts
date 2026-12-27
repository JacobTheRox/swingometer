import { boardOf, cardNo, copiesIn, pollSeries } from "@swingometer/engine";
import type { Party } from "@swingometer/engine";
import { costText, hideInfo, issueIcon, ISSUES, signedText, withInfo } from "../cards";
import { h } from "../dom";
import { labelColour, LIGHT, textOn } from "../polls/screen";
import { partyPill } from "../ui";
import type { GameController } from "./gameController";

/**
 * The whole table, five rows by twenty columns: two columns for each constituency. The first holds the first-named party's two card
 * spaces, the name, then the second party's two; the second holds a happy-card space top and bottom (filled with the party's colour
 * once used) around one tall space for third parties. Each card is edged in the colour of whoever played it.
 */
export function boardView(c: GameController): HTMLElement {
  hideInfo();
  const sop = c.sop!, pack = c.pack;
  const boards = Object.fromEntries(pack.partyCodes.map((q) => [q, boardOf(sop, q)]));
  const colour = (q: Party) => pack.parties.find((p) => p.code === q)!.colour;
  const labels = pollSeries(pack, sop).filter((s) => s.kind === "poll").at(-1)!.seats.map((s) => s.label);

  const card = (n: number, q: Party, small = false) => {
    const data = pack.cardById.get(n)!;
    const el = h("div", { class: `bcard${small ? " small" : ""}`, style: `--edge-colour:${colour(q)}`, "data-card": n, "data-party": q, tabIndex: 0, "aria-label": `${q} card ${n}, ${data.name}` },
      h("b", null, n),
      small ? h("span", { class: "who" }, q) : [h("span", { class: "cost" }, costText(data)),
        h("span", { class: "bpips" }, pack.issues.filter((i) => data.scores[i.code]).map((i) => h("span", { class: `bpip${data.scores[i.code] < 0 ? " neg" : ""}`, style: `--pip:${ISSUES[i.code].colour}`, title: `${i.name} ${signedText(data.scores[i.code])}` }, issueIcon(i.code, 11))))]);
    return withInfo(el, pack, n, c.myParty);
  };
  const happySlot = (q: Party, s: number) => {
    const used = pack.happyOf[q].find((id) => sop.happy[id]?.[0] === s);
    return h("div", { class: `bhappy${used ? " used" : ""}`, style: used ? `background:${colour(q)};color:${textOn(colour(q))};border-color:${colour(q)}` : "", "data-happy-slot": q, title: used ? `${q} happy card, placed in round ${sop.happy[used]![1]}` : `${q} happy card space` }, used ? "\u263a" : "");
  };

  const seat = (s: number) => {
    const d = pack.seats[s];
    const own = (q: Party, i: number) => { const cp = boards[q][s]?.[i]; return h("div", { class: "bslot", style: `--hint:${colour(q)}`, "data-slot": `${q}:${i}` }, cp ? card(cardNo(cp), q) : null); };
    const others = pack.partyCodes.filter((q) => q !== d.left && q !== d.right);
    const chip = labelColour(labels[s], (q) => pack.parties.find((p) => p.code === q)?.colour, LIGHT.tint, LIGHT.grey);
    return h("div", { class: "bseat", "data-bseat": s },
      h("div", { class: "bcol main" }, own(d.left, 0), own(d.left, 1),
        h("div", { class: "blabel" }, h("span", { class: "bname" }, d.name), h("span", { class: "status", style: `background:${chip};color:${labels[s] === "TIE" ? LIGHT.greyText : textOn(chip)}` }, labels[s])),
        own(d.right, 0), own(d.right, 1)),
      h("div", { class: "bcol side" }, happySlot(d.left, s),
        h("div", { class: "bthird", "data-third": s }, others.flatMap((q) => (boards[q][s] ?? []).map((cp) => card(cardNo(cp), q, true)))),
        happySlot(d.right, s)));
  };

  return h("section", { class: "board-wrap" },
    h("div", { class: "board-legend" }, pack.partyCodes.map((q) => h("span", null, partyPill(pack, q), h("span", { class: "muted small" }, ` ${copiesIn(sop, "H", q).length} in hand`))),
      h("span", { class: "spacer" }), h("span", { class: "muted small" }, `${copiesIn(sop, "P").length} cards in the pile \u00b7 hover a card for its details`)),
    h("div", { class: "board-scroll" }, h("div", { class: "board20" }, pack.seats.map((_, s) => seat(s)))));
}
