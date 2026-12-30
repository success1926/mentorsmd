"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FILL_COLORS, isDark, RULES, TEXT_COLORS, type ColFilter } from "@/lib/notebook/sheet";
import { Chevron } from "../icons";

// The small pieces of the sheet (Dec 29): toolbar buttons, menus, color boxes and the filter's menu. TableBar uses some too.

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const key = (s: string, m = mac) => (m ? s.replaceAll("Ctrl+", "⌘").replaceAll("Shift+", "⇧").replaceAll("Alt+", "⌥") : s);

// While the page first draws it has to match the server, which doesn’t know what computer this is.
export const useMac = () => useSyncExternalStore(() => () => undefined, () => mac, () => false);

export const PopCtx = createContext<{ kind: string; open: (kind: string, el: HTMLElement) => void }>({ kind: "", open: () => undefined });
export function Btn(p: { label: string; keys?: string; on?: boolean; off?: boolean; pop?: string; go?: () => void; children: ReactNode }) {
  const x = useContext(PopCtx), m = useMac();
  return (
    <button
      type="button"
      className="sh-btn"
      data-pop={p.pop}
      aria-label={p.label}
      title={p.keys ? `${p.label} (${key(p.keys, m)})` : p.label}
      aria-pressed={p.on}
      aria-haspopup={p.pop ? "menu" : undefined}
      aria-expanded={p.pop ? x.kind === p.pop : undefined}
      disabled={p.off}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => (p.pop ? x.open(p.pop, e.currentTarget) : p.go?.())}
    >
      {p.children}
      {p.pop && <Chevron dir="down" size={12} />}
    </button>
  );
}
export const I = ({ d }: { d: string }) => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

// A small menu, drawn above everything so the toolbar can scroll sideways on a phone.
export function Pop({ at, onClose, children }: { at: { kind: string; x: number; y: number }; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - el.offsetHeight - 8))}px`;
  }, [at]);
  useEffect(() => {
    const out = (e: Event) => { const t = e.target as Element; if (!ref.current?.contains(t) && !t.closest?.(`[data-pop="${at.kind}"]`)) close.current(); };
    const esc = (e: KeyboardEvent) => {
      const el = ref.current!;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close.current(); }
      const now = document.activeElement as HTMLElement | null, inside = !!now && el.contains(now);
      if (e.key === "ArrowRight" && inside && now.getAttribute("aria-haspopup") && now.getAttribute("aria-expanded") === "false") { e.preventDefault(); e.stopPropagation(); return now.click(); }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      if (now?.tagName === "SELECT" && inside) return;
      const box = (inside && now.closest<HTMLElement>(".sh-sub")) || el;
      const list = [...box.querySelectorAll<HTMLElement>("button, input, select")].filter((x) => x.closest(".sh-sub") === (box === el ? null : box) && !(x as HTMLButtonElement).disabled);
      const i = list.indexOf(now as HTMLElement);
      e.preventDefault();
      e.stopPropagation();
      list[(i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + list.length) % list.length]?.focus();
    };
    const moved = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close.current(); };
    document.addEventListener("pointerdown", out, true);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("resize", moved);
    return () => { document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", esc, true); window.removeEventListener("resize", moved); };
  }, [at.kind]);
  return createPortal(<div className="sh-pop" role="menu" ref={ref} onMouseDown={(e) => { if (!/^(INPUT|SELECT|OPTION|TEXTAREA)$/.test((e.target as Element).tagName)) e.preventDefault(); }}>{children}</div>, document.body);
}

// A menu as a list. null is a line between groups; sub opens to the side.
export type Item = null | false | { t: string; k?: string; go?: () => void; on?: boolean; off?: boolean; sub?: Item[] | ReactNode; style?: React.CSSProperties };
const isItems = (x: Item[] | ReactNode): x is Item[] => Array.isArray(x) && !x.some((y) => y && typeof y === "object" && "$$typeof" in y);
export function Menu({ items, done }: { items: Item[]; done: () => void }) {
  const [open, setOpen] = useState(-1);
  // No two lines in a row, and none at the ends.
  const list = items.filter((x): x is Exclude<Item, false> => x !== false).filter((x, i, all) => x || (i > 0 && all.slice(i + 1).some(Boolean) && all[i - 1] !== null));
  return (
    <>
      {list.map((x, i) => {
        if (!x) return <hr key={i} />;
        const tick = x.on !== undefined;
        return (
          <div key={i} className="sh-mi" onPointerEnter={(e) => { if (e.pointerType === "mouse") setOpen(x.sub ? i : -1); }}>
            <button type="button" role={tick ? "menuitemradio" : "menuitem"} aria-checked={tick ? x.on : undefined} aria-haspopup={x.sub ? "menu" : undefined} aria-expanded={x.sub ? open === i : undefined} disabled={x.off}
              onClick={() => { if (x.sub) return setOpen(open === i ? -1 : i); done(); x.go?.(); }}>
              <span style={x.style}>{x.t}</span>
              {x.sub ? <Chevron dir="right" size={13} /> : x.on ? <span aria-hidden="true">✓</span> : x.k ? <kbd>{key(x.k)}</kbd> : null}
            </button>
            {x.sub && open === i && <Side>{isItems(x.sub) ? <Menu items={x.sub} done={done} /> : x.sub}</Side>}
          </div>
        );
      })}
    </>
  );
}
function Side({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!, by = el.parentElement!.getBoundingClientRect();
    const right = by.right - 2 + el.offsetWidth < window.innerWidth - 8, left = by.left + 2 - el.offsetWidth;
    el.style.left = `${right ? by.right - 2 : Math.max(8, left)}px`;
    el.style.top = `${Math.max(8, Math.min(right || left > 8 ? by.top - 5 : by.bottom, window.innerHeight - el.offsetHeight - 8))}px`;
    el.style.visibility = "visible";
  });
  return <div className="sh-pop sh-sub" role="menu" ref={ref} style={{ visibility: "hidden" }}>{children}</div>;
}

// Google's own color grid: grays, brights, then lighter and darker ones.
const GRID = [
  "#000000", "#434343", "#666666", "#999999", "#b7b7b7", "#cccccc", "#d9d9d9", "#efefef", "#f3f3f3", "#ffffff",
  "#980000", "#ff0000", "#ff9900", "#ffff00", "#00ff00", "#00ffff", "#4a86e8", "#0000ff", "#9900ff", "#ff00ff",
  "#e6b8af", "#f4cccc", "#fce5cd", "#fff2cc", "#d9ead3", "#d0e0e3", "#c9daf8", "#cfe2f3", "#d9d2e9", "#ead1dc",
  "#dd7e6b", "#ea9999", "#f9cb9c", "#ffe599", "#b6d7a8", "#a2c4c9", "#a4c2f4", "#9fc5e8", "#b4a7d6", "#d5a6bd",
  "#cc4125", "#e06666", "#f6b26b", "#ffd966", "#93c47d", "#76a5af", "#6d9eeb", "#6fa8dc", "#8e7cc3", "#c27ba0",
  "#a61c00", "#cc0000", "#e69138", "#f1c232", "#6aa84f", "#45818e", "#3c78d8", "#3d85c6", "#674ea7", "#a64d79",
  "#85200c", "#990000", "#b45f06", "#bf9000", "#38761d", "#134f5c", "#1155cc", "#0b5394", "#351c75", "#741b47",
];
export function Swatches({ label, now, named, none, pick }: { label: string; now?: string; named?: "tc" | "bg"; none?: string; pick: (c: string | undefined) => void }) {
  const names = named ? Object.entries(named === "tc" ? TEXT_COLORS : FILL_COLORS) : [];
  const own = now && now[0] === "#" ? now : named && now ? (named === "tc" ? TEXT_COLORS : FILL_COLORS)[now]?.[1] : undefined;
  return (
    <div className="sh-sw" role="group" aria-label={label}>
      {none && <button type="button" className="sh-none" onClick={() => pick(undefined)}>{none}</button>}
      {names.length > 0 && <div className="sh-own">{names.map(([id, [name, hex]]) => <button key={id} type="button" className="sh-dot" style={{ background: hex }} aria-label={name} title={name} aria-pressed={now === id} onClick={() => pick(id)} />)}</div>}
      <div className="sh-grid">{GRID.map((hex) => <button key={hex} type="button" className="sh-cell" style={{ background: hex }} aria-label={hex} title={hex} aria-pressed={now === hex} onClick={() => pick(hex)}>{now === hex && <span style={{ color: isDark(hex) ? "#fff" : "#000" }}>✓</span>}</button>)}</div>
      <label className="sh-custom">Custom<input type="color" defaultValue={own ?? "#1f7a45"} onBlur={(e) => { if (e.target.dataset.set) pick(e.target.value); }} onInput={(e) => { (e.target as HTMLInputElement).dataset.set = "1"; }} /></label>
    </div>
  );
}
// A small color box in a pop-up: opens the grid under it.
export function ColorField({ label, value, none, onChange }: { label: string; value?: string; none: string; onChange: (c?: string) => void }) {
  const [open, setOpen] = useState(false);
  const hex = value && (value[0] === "#" ? value : (TEXT_COLORS[value] ?? FILL_COLORS[value])?.[1]);
  return (
    <span className="sh-cf">
      <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}><span className="sh-chip" style={{ background: hex ?? "transparent" }} />{label}</button>
      {open && <Swatches label={label} now={value} none={none} pick={(c) => { onChange(c); setOpen(false); }} />}
    </span>
  );
}

export function RuleSelect({ value, onChange, more, label = "Rule" }: { value: string; onChange: (op: string) => void; more?: [string, string][]; label?: string }) {
  return <select className="input" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{more?.map(([k, t]) => <option key={k} value={k}>{t}</option>)}{Object.entries(RULES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select>;
}

// A column's filter: sort, a rule, and the values to show.
export function Filter({ values, now, set, sort }: { values: string[]; now: ColFilter; set: (x: ColFilter) => void; sort: ((down: boolean) => void) | null }) {
  const [q, setQ] = useState("");
  const off = now.v ?? [], k = now.k ?? ["", "", ""];
  const list = values.filter((v) => v.toLowerCase().includes(q.trim().toLowerCase()));
  const show = (v: string[]) => set({ ...(v.length ? { v } : {}), ...(now.k ? { k: now.k } : {}) });
  const rule = (x: [string, string, string]) => set({ ...(off.length ? { v: off } : {}), ...(x[0] ? { k: x } : {}) });
  const need = RULES[k[0]]?.need ?? 0;
  return (
    <div className="sh-filter">
      {sort && <><button type="button" onClick={() => sort(false)}>Sort A to Z</button><button type="button" onClick={() => sort(true)}>Sort Z to A</button><hr /></>}
      <RuleSelect label="Filter by Condition" value={k[0]} more={[["", "Any Value"]]} onChange={(op) => rule([op, k[1], k[2]])} />
      {need > 0 && <input type="text" className="input" aria-label="Value" placeholder="Value" value={k[1]} onChange={(e) => rule([k[0], e.target.value, k[2]])} />}
      {need > 1 && <input type="text" className="input" aria-label="And" placeholder="And" value={k[2]} onChange={(e) => rule([k[0], k[1], e.target.value])} />}
      <hr />
      <input type="search" placeholder="Search" aria-label="Search the values" value={q} onChange={(e) => setQ(e.target.value)} />
      <label><input type="checkbox" checked={list.every((v) => !off.includes(v))} onChange={(e) => show(e.target.checked ? off.filter((x) => !list.includes(x)) : [...new Set([...off, ...list])])} /> Select All</label>
      <div className="sh-fl">
        {list.slice(0, 300).map((v) => <label key={v}><input type="checkbox" checked={!off.includes(v)} onChange={(e) => show(e.target.checked ? off.filter((x) => x !== v) : [...off, v])} /> {v || "Blank"}</label>)}
      </div>
      {list.length > 300 && <p className="sh-tip">Search to see the other {list.length - 300}.</p>}
    </div>
  );
}
