export type Child = Node | string | number | null | undefined | false | readonly Child[];
type AttrValue = string | number | boolean | null | undefined | ((e: Event) => void);

/** Tiny element builder. `on*` props become listeners; `text` sets textContent; `value` sets the property. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, AttrValue> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'value') (el as unknown as HTMLInputElement).value = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

function append(el: Node, children: readonly Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(typeof c === 'object' ? (c as Node) : document.createTextNode(String(c)));
  }
}

export interface Mark {
  start: number;
  end: number;
  status: string;
}

/**
 * Render `full.slice(start, end)` with marked words wrapped in
 * `<span class="m-{status}">`. Marks use absolute offsets into `full`.
 */
export function renderMarked(
  full: string,
  start: number,
  end: number,
  marks: readonly Mark[],
): DocumentFragment {
  const frag = document.createDocumentFragment();
  let pos = start;
  for (const m of [...marks].sort((a, b) => a.start - b.start)) {
    if (m.start < pos || m.end > end) continue;
    if (m.start > pos) frag.appendChild(document.createTextNode(full.slice(pos, m.start)));
    frag.appendChild(h('span', { class: `m-${m.status}`, text: full.slice(m.start, m.end) }));
    pos = m.end;
  }
  if (pos < end) frag.appendChild(document.createTextNode(full.slice(pos, end)));
  return frag;
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
