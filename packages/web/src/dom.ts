type Child = Node | string | number | false | null | undefined | Child[];
type Props = { [k: string]: unknown } & { class?: string; style?: string; on?: Record<string, (e: Event) => void> };

/** Minimal element builder: h("button", { class: "x", on: { click } }, "Label"). Text is always inserted as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = String(v);
    else if (k === "on") for (const [ev, fn] of Object.entries(v as Record<string, (e: Event) => void>)) el.addEventListener(ev, fn);
    else if (k in el && k !== "style" && k !== "list") (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  const add = (c: Child): void => { if (Array.isArray(c)) c.forEach(add); else if (c !== false && c !== null && c !== undefined) el.append(c instanceof Node ? c : document.createTextNode(String(c))); };
  children.forEach(add);
  return el;
}
export const clear = (el: Element): void => { while (el.firstChild) el.removeChild(el.firstChild); };
export const mount = (el: Element, ...children: Child[]): void => { clear(el); const f = document.createDocumentFragment(); for (const c of children.flat(5)) if (c !== false && c != null) f.append(c instanceof Node ? c : document.createTextNode(String(c))); el.append(f); };
