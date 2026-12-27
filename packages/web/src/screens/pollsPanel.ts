import { pollSeries } from "@swingometer/engine";
import type { Pack, Sop } from "@swingometer/engine";
import { h } from "../dom";
import { PollController } from "../polls/controller";
import { DARK, LIGHT, renderPollScreen } from "../polls/screen";
import type { PollModel } from "../polls/screen";
import * as theme from "../theme";

export const buildModel = (pack: Pack, sop: Sop): PollModel => ({
  parties: pack.parties.map((p) => ({ code: p.code, name: p.name, colour: p.colour })),
  seats: pack.seats.map((s) => ({ id: s.id, name: s.name, short: s.code, left: s.left, right: s.right })),
  steps: pollSeries(pack, sop),
  finished: sop.status === "finished",
  rounds: sop.params.rounds,
});

/**
 * The opinion-poll screen (docs/AMENDMENTS.md, P1) in a container. `update` takes a newer SoP as rounds finish.
 * Interaction is delegated: buttons carry `data-a`, seat tiles `data-tile` (double-click shows one seat alone).
 */
export function pollsPanel(pack: Pack, sop: Sop): { el: HTMLElement; update(s: Sop): void; dispose(): void } {
  let model = buildModel(pack, sop);
  const ctl = new PollController(model.steps.length - 1, pack.seatCount);
  const el = h("div", { class: "polls", tabindex: 0, role: "application", "aria-label": "Opinion polls" });
  const draw = () => {
    const w = el.clientWidth || 1200, hgt = el.clientHeight || 700;
    el.innerHTML = renderPollScreen(model, ctl, w, hgt, theme.effective() === "dark" ? DARK : LIGHT); // every string in the SVG is escaped by the renderer
  };
  ctl.onChange(draw);
  el.addEventListener("click", (e) => {
    const t = (e.target as Element).closest("[data-a]") as HTMLElement | null;
    if (!t || t.getAttribute("aria-disabled") === "true") return;
    const v = t.dataset.v ?? "";
    switch (t.dataset.a) {
      case "step": ctl.go(Number(v)); break;
      case "mode": ctl.setMode(v === "change" ? "change" : "votes"); break;
      case "hide": ctl.hide(Number(v)); break;
      case "show": ctl.show(Number(v)); break;
      case "showall": ctl.showAll(); break;
    }
  });
  el.addEventListener("dblclick", (e) => {
    if ((e.target as Element).closest("[data-a]")) return;
    const t = (e.target as Element).closest("[data-tile]") as HTMLElement | null;
    if (t) ctl.isolate(Number(t.dataset.tile));
  });
  const key = (e: KeyboardEvent) => { if (e.key === "ArrowLeft") ctl.go(-1); else if (e.key === "ArrowRight") ctl.go(1); };
  window.addEventListener("keydown", key);
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => draw()) : null;
  ro?.observe(el);
  theme.onChange(draw);
  queueMicrotask(draw);
  return {
    el,
    update(s) { model = buildModel(pack, s); ctl.setMax(model.steps.length - 1); },
    dispose() { window.removeEventListener("keydown", key); ro?.disconnect(); },
  };
}
