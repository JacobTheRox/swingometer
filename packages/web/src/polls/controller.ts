/** State of the opinion-poll screen (docs/AMENDMENTS.md, P1). Pure: no DOM. */
export type PollMode = "votes" | "change";

export class PollController {
  step: number;
  mode: PollMode = "votes";
  hidden = new Set<number>();
  private listeners: (() => void)[] = [];
  constructor(public maxStep: number, public seatCount: number, initialStep = maxStep) { this.step = Math.min(initialStep, maxStep); }

  onChange(fn: () => void): void { this.listeners.push(fn); }
  private emit(): void { for (const fn of this.listeners) fn(); }

  /** More polls arrive as rounds finish; follow the newest one if the viewer was on the newest. */
  setMax(max: number): void {
    const follow = this.step === this.maxStep;
    this.maxStep = max;
    this.step = follow ? max : Math.min(this.step, max);
    this.emit();
  }
  go(delta: number): void { const s = Math.max(0, Math.min(this.maxStep, this.step + delta)); if (s !== this.step) { this.step = s; this.emit(); } }
  setMode(m: PollMode): void { if (m !== this.mode) { this.mode = m; this.emit(); } }
  hide(seat: number): void {
    if (this.hidden.has(seat) || this.hidden.size >= this.seatCount - 1) return; // always leave one seat on screen
    this.hidden.add(seat); this.emit();
  }
  show(seat: number): void { if (this.hidden.delete(seat)) this.emit(); }
  /** Double-click: this seat alone; every other goes to the rail. */
  isolate(seat: number): void {
    const next = new Set<number>();
    for (let s = 0; s < this.seatCount; s++) if (s !== seat) next.add(s);
    this.hidden = next; this.emit();
  }
  showAll(): void { if (this.hidden.size) { this.hidden = new Set(); this.emit(); } }
  visible(): number[] { return Array.from({ length: this.seatCount }, (_, s) => s).filter((s) => !this.hidden.has(s)); }
  hiddenList(): number[] { return [...this.hidden].sort((a, b) => a - b); }
  get canBack(): boolean { return this.step > 0; }
  get canForward(): boolean { return this.step < this.maxStep; }
}
