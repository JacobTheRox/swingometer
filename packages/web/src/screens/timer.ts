import type { TimerView } from "@swingometer/engine";
import { h } from "../dom";

export interface ClockSource { clock: TimerView | null; clockOffset: number }

export const remainingMs = (clock: TimerView, offset: number, now = Date.now()): number => Math.max(0, clock.deadline - (now + offset));
export const clockText = (ms: number): string => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/** A swingometer used as a clock: the needle swings from left to right as time runs out. */
export function timerDial(src: ClockSource): HTMLElement {
  const el = h("div", { class: "dial", role: "timer" });
  el.innerHTML = `<svg viewBox="0 0 120 68" aria-hidden="true">
    <path class="arc a1" d="M10 60 A50 50 0 0 1 35 16.700" /><path class="arc a2" d="M35 16.700 A50 50 0 0 1 85 16.700" /><path class="arc a3" d="M85 16.700 A50 50 0 0 1 110 60" />
    <g class="needle"><line x1="60" y1="60" x2="60" y2="18" /></g><circle cx="60" cy="60" r="6" class="hub" /></svg><span class="dial-text"></span>`;
  paintDial(el, src);
  return el;
}
export function paintDial(el: Element, src: ClockSource, now = Date.now()): void {
  const c = src.clock;
  const text = el.querySelector(".dial-text")!, needle = el.querySelector<SVGGElement>(".needle")!;
  el.classList.toggle("off", !c);
  el.classList.toggle("poll", c?.phase === "poll");
  if (!c) { text.textContent = ""; needle.setAttribute("transform", "rotate(-90 60 60)"); el.classList.remove("urgent"); return; }
  const ms = remainingMs(c, src.clockOffset, now);
  const used = c.seconds > 0 ? 1 - Math.min(1, ms / (c.seconds * 1000)) : 1;
  needle.setAttribute("transform", `rotate(${Math.round(-90 + used * 180)} 60 60)`);
  text.textContent = clockText(ms);
  el.classList.toggle("urgent", c.phase === "move" && ms <= 10_000);
}
