import { hideInfo } from "../cards";

export interface Payload { kind: "card" | "happy"; id: string; from: "pile" | "hand" | "seat" }
/** Whoever owns the page is told when a drag starts and ends, so that incoming updates do not redraw the thing being dragged. */
export interface DragHost { dragging: Payload | null; dragEnded(): void }

/** Make `el` draggable. While it is dragged, seats it cannot go to are greyed out. */
export function draggable<T extends HTMLElement>(el: T, payload: Payload, host: DragHost, fits: (seat: number) => boolean): T {
  el.draggable = true;
  el.addEventListener("dragstart", (e) => {
    host.dragging = payload;
    hideInfo();
    e.dataTransfer?.setData("text/plain", JSON.stringify(payload));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    el.classList.add("dragging");
    for (const seat of document.querySelectorAll<HTMLElement>("[data-seat]")) seat.classList.add(fits(Number(seat.dataset.seat)) ? "yes" : "no");
  });
  el.addEventListener("dragend", () => {
    el.classList.remove("dragging");
    for (const seat of document.querySelectorAll<HTMLElement>("[data-seat]")) seat.classList.remove("yes", "no", "over");
    host.dragging = null;
    host.dragEnded();
  });
  return el;
}

/** Accept a drop on `el` when `accepts` says so. Nested zones (a card inside a seat) take precedence over their parents. */
export function dropZone(el: HTMLElement, host: DragHost, accepts: (p: Payload) => boolean, onDrop: (p: Payload) => void): void {
  el.addEventListener("dragover", (e) => {
    const p = host.dragging;
    if (!p || !accepts(p)) return;
    e.preventDefault(); e.stopPropagation();
    el.classList.add("over");
  });
  el.addEventListener("dragleave", () => el.classList.remove("over"));
  el.addEventListener("drop", (e) => {
    const p = host.dragging;
    el.classList.remove("over");
    if (!p || !accepts(p)) return;
    e.preventDefault(); e.stopPropagation();
    host.dragging = null; // the redraw that follows may remove the dragged element before `dragend` fires
    onDrop(p);
  });
}
