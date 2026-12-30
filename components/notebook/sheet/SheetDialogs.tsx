"use client";

import { useState, type ReactNode } from "react";
import {
  AGGS, areaOf, areaText, CHECKS, cleanChoices, colName, fillOf, fnHelp, FUNCS, inkOf, isDark, isFormula, linkOf, listFor, MAX_CHOICES, momentOf, nameOk, parseNum, pattern, RULES, tabRef,
  type Area, type Book, type CellFmt, type Chart, type ChartKind, type Check, type Extras, type Rule, type Sh, type SheetLimits, type Worked,
} from "@/lib/notebook/sheet";
import Dialog from "../Dialog";
import { toast } from "../toast";
import { ColorField, I, key, RuleSelect } from "./SheetParts";
import { linkIn } from "./SheetRow";

// The sheet's pop-ups (Dec 29): sorting, rules, dropdowns, names, pivot tables, links, notes, charts and help.

export type Dlg = { k: "sort" | "rules" | "bands" | "checks" | "list" | "names" | "pivot" | "link" | "note" | "split" | "same" | "chart" | "format" | "functions" | "keys"; i?: number };
type At = { r: number; c: number };
// What the sheet lets them do. box: the picked cells, up to what's filled in. R, C: how far the words go.
export type Ctl = {
  b: Book; w: Worked[]; t: number; s: Sh; v: string[][]; box: Area; whole: boolean; cur: At; max: SheetLimits; R: number; C: number; names: string[];
  emit: (s: Sh) => void; emitBook: (b: Book) => void; addTab: (s: Sh) => void; put: (s: Sh, cells: { r: number; c: number; t?: string; f?: CellFmt | null }[]) => Sh; setX: (p: Partial<Extras>, base?: Sh) => void;
  setFmt: (fn: (f: CellFmt, at: At) => CellFmt) => void; setChart: (i: number, q: Chart | null) => void; lister: () => At[]; fmtAt: (r: number, c: number) => CellFmt;
  sortNow: (from: number, to: number, by: { c: number; down: boolean }[], c1?: number, c2?: number) => void; type: (t: string) => void; freeName: (n: string) => string; spelled: (b: Book) => Book; close: () => void;
};
const no = (t: string) => void toast(t, { error: true });
const Foot = ({ x, go, label = "Save", extra }: { x: Ctl; go: () => void; label?: string; extra?: ReactNode }) => <>{extra}<button type="button" className="btn btn-ghost btn-sm" onClick={x.close}>Cancel</button><button type="button" className="btn btn-primary btn-sm" onClick={go}>{label}</button></>;
const Range = ({ value, set, label = "Cells" }: { value: string; set: (t: string) => void; label?: string }) => <label className="sh-f">{label}<input className="input" type="text" spellCheck={false} value={value} onChange={(e) => set(e.target.value)} placeholder="A1:B10" /></label>;
const areaIn = (x: Ctl, t: string): Area | null => { const a = areaOf(t, x.max.rows + 1, x.max.cols); return a && (!a.tab || a.tab.toLowerCase() === x.names[x.t]!.toLowerCase()) ? a.b : null; };
// What a column is called: its heading, or its letter.
const heading = (x: Ctl, r: number, c: number, head: boolean) => (head && x.v[r]?.[c]?.trim() ? x.v[r]![c]!.slice(0, 40) : `Column ${colName(c)}`);
// The cells a tool works on: what's picked, or the block of filled cells around it.
const blockOf = (x: Ctl): Area => (x.box[0] < x.box[2] || x.box[1] < x.box[3] ? x.box : [0, 0, Math.max(0, x.R - 1), Math.max(0, x.C - 1)]);
const hasHead = (x: Ctl, b: Area) => { const row = (r: number) => x.v[r]?.slice(b[1], b[3] + 1) ?? []; return b[2] > b[0] && row(b[0]).every((t) => parseNum(t) === null) && (row(b[0] + 1).some((t) => parseNum(t) !== null) || (x.s.x?.z?.[0] ?? 1) > b[0]); };

export default function Dialogs({ d, x }: { d: Dlg; x: Ctl }) {
  switch (d.k) {
    case "sort": return <Sort x={x} />;
    case "rules": return <Rules x={x} />;
    case "bands": return <Bands x={x} />;
    case "checks": return <Checks x={x} />;
    case "list": return <Choices x={x} />;
    case "names": return <Names x={x} />;
    case "pivot": return <Pivot x={x} />;
    case "link": return <LinkBox x={x} />;
    case "note": return <Note x={x} />;
    case "split": return <Split x={x} />;
    case "same": return <Same x={x} />;
    case "chart": return <ChartEdit x={x} i={d.i ?? 0} />;
    case "format": return <Format x={x} />;
    case "functions": return <Functions x={x} />;
    case "keys": return <Keys x={x} />;
  }
}

function Sort({ x }: { x: Ctl }) {
  const b = blockOf(x), [head, setHead] = useState(() => hasHead(x, b)), [by, setBy] = useState([{ c: Math.max(b[1], Math.min(b[3], x.cur.c)), down: false }]);
  const cols = Array.from({ length: b[3] - b[1] + 1 }, (_, i) => b[1] + i), left = cols.find((c) => !by.some((q) => q.c === c));
  return (
    <Dialog title={`Sort ${areaText(b)}`} onClose={x.close} foot={<Foot x={x} label="Sort" go={() => { x.sortNow(b[0] + (head ? 1 : 0), b[2], by, b[1], b[3]); x.close(); }} />}>
      <label className="sh-ck"><input type="checkbox" checked={head} onChange={(e) => setHead(e.target.checked)} /> The first row is headings</label>
      {by.map((q, i) => (
        <div className="sh-line2" key={i}>
          <span>{i ? "Then by" : "Sort by"}</span>
          <select className="input" aria-label="Column" value={q.c} onChange={(e) => setBy(by.map((y, j) => (j === i ? { ...y, c: +e.target.value } : y)))}>{cols.map((c) => <option key={c} value={c}>{heading(x, b[0], c, head)}</option>)}</select>
          <select className="input" aria-label="Order" value={q.down ? "z" : "a"} onChange={(e) => setBy(by.map((y, j) => (j === i ? { ...y, down: e.target.value === "z" } : y)))}><option value="a">A to Z</option><option value="z">Z to A</option></select>
          {i > 0 && <button type="button" className="sh-btn" aria-label="Remove" onClick={() => setBy(by.filter((_, j) => j !== i))}>×</button>}
        </div>
      ))}
      {left !== undefined && by.length < 6 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBy([...by, { c: left, down: false }])}>Add Another Column</button>}
    </Dialog>
  );
}

const LOOKS: CellFmt[] = [{ bg: "#d9ead3" }, { bg: "#f4cccc" }, { bg: "#fff2cc" }, { bg: "#c9daf8" }, { tc: "#38761d", b: 1 }, { tc: "#990000", b: 1 }, { s: 1, tc: "#999999" }];
const SCALES = [["#ffffff", "#57bb8a"], ["#ffffff", "#e67c73"], ["#e67c73", "#ffffff", "#57bb8a"], ["#57bb8a", "#ffffff", "#e67c73"], ["#ffd666", "#57bb8a"]];
const lookStyle = (f: CellFmt): React.CSSProperties => ({ background: fillOf(f), color: inkOf(f) ?? (fillOf(f) ? "#1d2a23" : undefined), fontWeight: f.b ? 700 : 400, fontStyle: f.i ? "italic" : undefined, textDecoration: [f.u && "underline", f.s && "line-through"].filter(Boolean).join(" ") || undefined });
const saysRule = (q: Rule) => (q.op === "scale" ? "Color Scale" : q.op === "fx" ? q.a! : `${RULES[q.op]?.label ?? ""} ${q.a ?? ""}${q.z ? ` and ${q.z}` : ""}`);
function Rules({ x }: { x: Ctl }) {
  const all = x.s.x?.cf ?? [], fresh = (): Rule => ({ b: x.whole ? [x.box[0], x.box[1], x.max.rows, x.box[3]] : x.box, op: "full", f: LOOKS[0] });
  const [at, setAt] = useState<number | null>(all.some((q) => q.op !== "band") ? null : -1), [q, setQ] = useState<Rule>(fresh), [range, setRange] = useState(() => areaText(fresh().b));
  const edit = (i: number) => { const y = i < 0 ? fresh() : all[i]!; setQ(y); setRange(areaText(y.b)); setAt(i); };
  const keep = (list: Rule[]) => x.setX({ cf: list.length ? list : undefined });
  const save = () => {
    const b = areaIn(x, range), need = RULES[q.op]?.need ?? 0;
    if (!b) return no("Type the cells as a range, like B2:B20.");
    if (q.op === "fx" ? !isFormula((q.a ?? "").trim()) : (need > 0 && !q.a?.trim()) || (need > 1 && !q.z?.trim())) return no(q.op === "fx" ? "Start the formula with =, like =$B2>10." : "Fill in the value to compare with.");
    const y: Rule = q.op === "scale" ? { b, op: "scale", cs: q.cs ?? SCALES[0] } : { b, op: q.op, ...(q.op === "fx" || need ? { a: q.a!.trim() } : {}), ...(need > 1 ? { z: q.z!.trim() } : {}), f: q.f ?? {} };
    keep(at! < 0 ? [...all, y] : all.map((z, i) => (i === at ? y : z)));
    setAt(null);
  };
  const move = (i: number) => { const y = [...all]; [y[i - 1], y[i]] = [y[i]!, y[i - 1]!]; keep(y); };
  if (at === null) return (
    <Dialog title="Conditional Formatting" onClose={x.close} foot={<><button type="button" className="btn btn-ghost btn-sm" onClick={() => edit(-1)}>Add a Rule</button><button type="button" className="btn btn-primary btn-sm" onClick={x.close}>Done</button></>}>
      <p className="sh-tip" style={{ marginTop: 0 }}>When two rules fit a cell, the higher one wins.</p>
      <ul className="sh-rules">{all.map((y, i) => y.op !== "band" && (
        <li key={i}>
          <span className="sh-prev" style={y.op === "scale" ? { background: `linear-gradient(90deg, ${y.cs!.join(",")})` } : lookStyle(y.f ?? {})}>{y.op === "scale" ? "" : "123"}</span>
          <button type="button" onClick={() => edit(i)}><b>{saysRule(y)}</b><span>{areaText(y.b)}</span></button>
          {i > 0 && <button type="button" className="sh-btn" aria-label="Move Up" title="Move Up" onClick={() => move(i)}>↑</button>}
          <button type="button" className="sh-btn" aria-label="Delete Rule" title="Delete Rule" onClick={() => keep(all.filter((_, j) => j !== i))}>×</button>
        </li>
      ))}</ul>
    </Dialog>
  );
  const scale = q.op === "scale", f = q.f ?? {}, need = RULES[q.op]?.need ?? 0, set = (p: Partial<CellFmt>) => setQ({ ...q, f: Object.fromEntries(Object.entries({ ...f, ...p }).filter(([, v]) => v !== undefined)) as CellFmt });
  return (
    <Dialog title={at < 0 ? "Add a Rule" : "Edit Rule"} onClose={x.close} foot={<Foot x={x} go={save} />}>
      <Range value={range} set={setRange} />
      <label className="sh-f">Color These Cells When<RuleSelect value={q.op} more={[["scale", "Always, by How High or Low (Color Scale)"], ["fx", "A Formula Is True"]]} onChange={(op) => setQ({ ...q, op, cs: op === "scale" ? q.cs ?? SCALES[0] : undefined })} /></label>
      {(need > 0 || q.op === "fx") && <div className="sh-line2"><input className="input" aria-label="Value" placeholder={q.op === "fx" ? "=$B2>10" : "Value"} value={q.a ?? ""} onChange={(e) => setQ({ ...q, a: e.target.value })} />{need > 1 && <><span>and</span><input className="input" aria-label="And" value={q.z ?? ""} onChange={(e) => setQ({ ...q, z: e.target.value })} /></>}</div>}
      {q.op === "fx" && <p className="sh-tip">Write it for the first cell of the range. It moves along for the others.</p>}
      {scale ? <div className="sh-looks">{SCALES.map((cs) => <button key={String(cs)} type="button" className="sh-prev wide" aria-label={`Scale ${cs.length} colors`} aria-pressed={String(q.cs) === String(cs)} style={{ background: `linear-gradient(90deg, ${cs.join(",")})` }} onClick={() => setQ({ ...q, cs })} />)}</div>
        : <>
          <div className="sh-looks">{LOOKS.map((y, i) => <button key={i} type="button" className="sh-prev" aria-label={`Look ${i + 1}`} aria-pressed={JSON.stringify(y) === JSON.stringify(f)} style={lookStyle(y)} onClick={() => setQ({ ...q, f: y })}>123</button>)}</div>
          <div className="sh-line2">
            {(["b", "i", "u", "s"] as const).map((k, i) => <button key={k} type="button" className="sh-btn" aria-label={["Bold", "Italic", "Underline", "Strikethrough"][i]} aria-pressed={!!f[k]} onClick={() => set({ [k]: f[k] ? undefined : 1 })}>{[<b key="b">B</b>, <em key="i">I</em>, <u key="u">U</u>, <s key="s">S</s>][i]}</button>)}
            <ColorField label="Text" value={f.tc} none="Automatic" onChange={(tc) => set({ tc })} /><ColorField label="Fill" value={f.bg} none="No Fill" onChange={(bg) => set({ bg })} />
          </div>
        </>}
    </Dialog>
  );
}

const BANDS = [["#bdbdbd", "#ffffff", "#f3f3f3"], ["#4dd0e1", "#ffffff", "#e0f7fa"], ["#63d297", "#ffffff", "#e7f9ef"], ["#1f5c3d", "#ffffff", "#edf5f0"], ["#5b95f9", "#ffffff", "#e8f0fe"], ["#f7cb4d", "#ffffff", "#fef8e3"], ["#f46524", "#ffffff", "#ffe6dd"], ["#8989eb", "#ffffff", "#e8e7fc"]];
function Bands({ x }: { x: Ctl }) {
  const all = x.s.x?.cf ?? [], over = (p: Area, q: Area) => p[0] <= q[2] && p[2] >= q[0] && p[1] <= q[3] && p[3] >= q[1], at = all.findIndex((q) => q.op === "band" && over(q.b, x.box)), was = all[at];
  const [range, setRange] = useState(areaText(was?.b ?? blockOf(x))), [head, setHead] = useState(was ? !!was.cs?.[0] : true), [cs, setCs] = useState(was ? BANDS.find((q) => q[2] === was.cs?.[2]) ?? was.cs! : BANDS[2]!);
  const save = () => { const b = areaIn(x, range); if (!b) return no("Type the cells as a range, like A1:D20."); x.setX({ cf: [...all.filter((q, i) => i !== at && !(q.op === "band" && over(q.b, b))), { b, op: "band", cs: [head ? cs[0] || BANDS[0]![0]! : "", cs[1]!, cs[2]!] }] }); x.close(); };
  return (
    <Dialog title="Alternating Colors" onClose={x.close} foot={<Foot x={x} go={save} extra={was && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { const left = all.filter((_, i) => i !== at); x.setX({ cf: left.length ? left : undefined }); x.close(); }}>Remove</button>} />}>
      <Range value={range} set={setRange} />
      <label className="sh-ck"><input type="checkbox" checked={head} onChange={(e) => setHead(e.target.checked)} /> The first row is headings</label>
      <div className="sh-bandl">{BANDS.map((q, i) => <button key={i} type="button" aria-label={`Colors ${i + 1}`} aria-pressed={q[2] === cs[2]} onClick={() => setCs(q)}>{[head ? q[0]! : q[1]!, q[1]!, q[2]!, q[1]!].map((c, j) => <span key={j} style={{ background: c }} />)}</button>)}</div>
    </Dialog>
  );
}

function Checks({ x }: { x: Ctl }) {
  const list = x.s.x?.vr ?? [], now = x.fmtAt(x.cur.r, x.cur.c).vr, [q, setQ] = useState<Check>(now === undefined ? { op: "num" } : list[now] ?? { op: "num" });
  const [range, setRange] = useState(areaText(x.box)), need = CHECKS[q.op]?.need ?? 0;
  const lay = (rule: Check | null) => {
    const b = areaIn(x, range);
    if (!b) return no("Type the cells as a range, like B2:B20.");
    if (rule && ((need > 0 && !q.a?.trim()) || (need > 1 && !q.z?.trim()))) return no("Fill in the value to compare with.");
    // The same rule is kept once, however many cells have it.
    const clean = rule && { op: rule.op, ...(need ? { a: rule.a!.trim() } : {}), ...(need > 1 ? { z: rule.z!.trim() } : {}), ...(rule.no ? { no: 1 as const } : {}), ...(rule.tip?.trim() ? { tip: rule.tip.trim() } : {}) };
    let vr = [...list], at = clean ? vr.findIndex((y) => JSON.stringify(y) === JSON.stringify(clean)) : -1;
    if (clean && at < 0) {
      const inUse = new Set(Object.values(x.s.c).map((f) => f.vr)), free = vr.findIndex((_, i) => !inUse.has(i));
      at = free >= 0 ? free : vr.length;
      if (at >= 60) return no("This tab has too many different rules.");
      vr = [...vr]; vr[at] = clean;
    }
    const cells: { r: number; c: number; f: CellFmt | null }[] = [];
    for (let r = b[0]; r <= b[2]; r++) for (let c = b[1]; c <= b[3]; c++) { const f = { ...x.fmtAt(r, c) }; delete f.vr; if (clean) f.vr = at; if (Object.keys(f).length || x.fmtAt(r, c).vr !== undefined) cells.push({ r, c, f: Object.keys(f).length ? f : null }); }
    if (cells.length) x.setX({ vr: vr.length ? vr : undefined }, x.put(x.s, cells));
    x.close();
  };
  return (
    <Dialog title="Data Validation" onClose={x.close} foot={<Foot x={x} go={() => lay(q)} extra={now !== undefined && <button type="button" className="btn btn-ghost btn-sm" onClick={() => lay(null)}>Remove Rule</button>} />}>
      <Range value={range} set={setRange} />
      <label className="sh-f">What Can Be Typed<select className="input" value={q.op} onChange={(e) => setQ({ ...q, op: e.target.value })}>{Object.entries(CHECKS).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select></label>
      {need > 0 && <div className="sh-line2"><input className="input" aria-label="Value" placeholder="Value" value={q.a ?? ""} onChange={(e) => setQ({ ...q, a: e.target.value })} />{need > 1 && <><span>and</span><input className="input" aria-label="And" value={q.z ?? ""} onChange={(e) => setQ({ ...q, z: e.target.value })} /></>}</div>}
      <label className="sh-f">If Something Else Is Typed<select className="input" value={q.no ? "no" : "mark"} onChange={(e) => setQ({ ...q, no: e.target.value === "no" ? 1 : undefined })}><option value="mark">Show a Warning</option><option value="no">Refuse It</option></select></label>
      <label className="sh-f">Help Text (Optional)<input className="input" maxLength={200} value={q.tip ?? ""} onChange={(e) => setQ({ ...q, tip: e.target.value })} /></label>
      <p className="sh-tip">For a list of choices, use a dropdown instead.</p>
    </Dialog>
  );
}

const TINTS = ["", "#d9ead3", "#fff2cc", "#f4cccc", "#c9daf8", "#d9d2e9", "#fce5cd", "#d0e0e3", "#ead1dc", "#11734b", "#b10202", "#0a53a8", "#5a3286"];
function Choices({ x }: { x: Ctl }) {
  const dd = x.fmtAt(x.cur.r, x.cur.c).dd, was = dd === undefined ? [] : x.s.o?.[dd] ?? [];
  const [text, setText] = useState(was.join("\n")), [tints, setTints] = useState<Record<string, string>>(() => Object.fromEntries(was.map((t, i) => [t, (dd !== undefined && x.s.x?.oc?.[dd]?.[i]) || ""])));
  const list = cleanChoices(text.split("\n"));
  const save = () => {
    const cells = x.lister();
    if (!list.length) return no("Add at least one choice.");
    if (!cells.length) return no("Pick the cells it goes on first.");
    const y = listFor(x.s, list);
    if (!y) return no("This sheet has too many different dropdowns.");
    const oc = [...(x.s.x?.oc ?? [])];
    while (oc.length <= y[1]) oc.push([]);
    oc[y[1]] = list.map((t) => tints[t] ?? "");
    x.setX({ oc: oc.some((q) => q.some(Boolean)) ? oc : undefined }, x.put(y[0], cells.map(({ r, c }) => { const f: CellFmt = { ...x.fmtAt(r, c), dd: y[1] }; delete f.cb; return { r, c, f }; })));
    x.close();
  };
  return (
    <Dialog title="Dropdown" onClose={x.close} foot={<>{dd !== undefined && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { x.setFmt((f) => ({ ...f, dd: undefined })); x.close(); }}>Remove Dropdown</button>}<button type="button" className="btn btn-primary btn-sm" onClick={save}>Save</button></>}>
      <label className="sh-lists">Choices, one on each line
        <textarea autoFocus rows={6} value={text} placeholder={"Not Started\nIn Progress\nDone"} onChange={(e) => setText(e.target.value)} />
      </label>
      {list.length > 0 && list.length <= 30 && <div className="sh-tints" role="group" aria-label="Colors">{list.map((t) => <label key={t}><span className="sh-pill" style={tints[t] ? { background: tints[t], color: isDark(tints[t]!) ? "#fff" : "#1d2a23" } : undefined}>{t}</span><select aria-label={`Color for ${t}`} value={tints[t] ?? ""} onChange={(e) => setTints({ ...tints, [t]: e.target.value })}>{TINTS.map((c, i) => <option key={c} value={c} style={c ? { background: c, color: isDark(c) ? "#fff" : "#000" } : undefined}>{["No Color", "Green", "Yellow", "Red", "Blue", "Purple", "Orange", "Teal", "Pink", "Dark Green", "Dark Red", "Dark Blue", "Dark Purple"][i]}</option>)}</select></label>)}</div>}
      <p className="sh-tip">Goes on the cells you picked. Pick a whole column by clicking its letter. Up to {MAX_CHOICES} choices.</p>
    </Dialog>
  );
}

function Names({ x }: { x: Ctl }) {
  const [n, setN] = useState(""), [range, setRange] = useState(`${tabRef(x.names[x.t]!)}${areaText(x.box)}`);
  const keep = (nr: Record<string, string>) => x.emitBook({ ...x.spelled(x.b), nr });
  const add = () => {
    const name = n.trim(), a = areaOf(range, x.max.rows + 1, x.max.cols), tab = a?.tab ? x.names.find((q) => q.toLowerCase() === a.tab!.toLowerCase()) : x.names[x.t];
    if (!nameOk(name)) return no("Use letters, numbers and _ for the name, with no spaces, like Shadow_Hours.");
    if (!a || !tab) return no("Type the cells as a range, like B2:B20.");
    keep({ ...Object.fromEntries(Object.entries(x.b.nr).filter(([k]) => k.toLowerCase() !== name.toLowerCase())), [name]: `${tabRef(tab)}${areaText(a.b)}` });
    setN("");
  };
  return (
    <Dialog title="Named Ranges" onClose={x.close} foot={<button type="button" className="btn btn-primary btn-sm" onClick={x.close}>Done</button>}>
      <p className="sh-tip" style={{ marginTop: 0 }}>Give cells a name, then use it in formulas, like =SUM(Hours).</p>
      {Object.keys(x.b.nr).length > 0 && <ul className="sh-rules">{Object.entries(x.b.nr).map(([k, v]) => <li key={k}><button type="button" onClick={() => { setN(k); setRange(v); }}><b>{k}</b><span>{v}</span></button><button type="button" className="sh-btn" aria-label={`Delete ${k}`} onClick={() => keep(Object.fromEntries(Object.entries(x.b.nr).filter(([q]) => q !== k)))}>×</button></li>)}</ul>}
      <div className="sh-line2"><label className="sh-f">Name<input className="input" value={n} maxLength={60} onChange={(e) => setN(e.target.value)} placeholder="Hours" /></label><Range value={range} set={setRange} /></div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={add}>Save Name</button>
    </Dialog>
  );
}

function Pivot({ x }: { x: Ctl }) {
  const [range, setRange] = useState(areaText(blockOf(x))), b = areaIn(x, range), cols = b ? Array.from({ length: b[3] - b[1] + 1 }, (_, i) => i) : [];
  const nums = cols.filter((i) => x.v.slice(b![0] + 1, b![2] + 1).some((row) => parseNum(row[b![1] + i] ?? "") !== null));
  const [row, setRow] = useState(0), [col, setCol] = useState(-1), [val, setVal] = useState(nums.find((i) => i !== 0) ?? Math.min(1, cols.length - 1)), [how, setHow] = useState(nums.length ? "SUM" : "COUNTA");
  const go = () => {
    if (!b || b[2] === b[0]) return no("Pick the cells with your list, headings and all.");
    const full = `${tabRef(x.names[x.t]!)}${areaText(b).replace(/([A-Z]+)(\d+)/g, "$$$1$$$2")}`;
    x.addTab({ m: [[`=PIVOT(${full},${row + 1},${col + 1},${val + 1},"${how}")`, "", "", ""]], c: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`0:${i}`, { b: 1 as const }])), w: { 0: 180 }, h: {}, o: [], x: { z: [1, 0] }, name: x.freeName("Pivot Table") });
    x.close();
  };
  const pick = (label: string, value: number, set: (n: number) => void, none = false) => <label className="sh-f">{label}<select className="input" value={value} onChange={(e) => set(+e.target.value)}>{none && <option value={-1}>None</option>}{cols.map((i) => <option key={i} value={i}>{heading(x, b![0], b![1] + i, true)}</option>)}</select></label>;
  return (
    <Dialog title="Pivot Table" onClose={x.close} foot={<Foot x={x} label="Create" go={go} />}>
      <p className="sh-tip" style={{ marginTop: 0 }}>Adds up a list by group, on a new tab. It changes along with the list.</p>
      <Range label="List, With Its Headings" value={range} set={setRange} />
      {b && <>{pick("A Row for Each", row, setRow)}{pick("A Column for Each", col, setCol, true)}<div className="sh-line2">{pick("Values From", val, setVal)}<label className="sh-f">Shown As<select className="input" value={how} onChange={(e) => setHow(e.target.value)}>{AGGS.map((a) => <option key={a} value={a}>{({ SUM: "Sum", AVERAGE: "Average", COUNT: "Count of Numbers", COUNTA: "Count", MAX: "Largest", MIN: "Smallest", MEDIAN: "Median", COUNTUNIQUE: "Count of Different Ones", PRODUCT: "Product" } as Record<string, string>)[a] ?? a}</option>)}</select></label></div></>}
    </Dialog>
  );
}

function LinkBox({ x }: { x: Ctl }) {
  const { r, c } = x.cur, f = x.fmtAt(r, c), raw = x.s.m[r]?.[c] ?? "", [url, setUrl] = useState(f.ln ?? linkIn(raw, x.v[r]?.[c] ?? "", f) ?? ""), [text, setText] = useState(raw);
  const save = () => { const ln = linkOf(url); if (!ln) return no("That doesn’t look like a web address."); const words = isFormula(raw) ? raw : text.trim() || url.trim(); x.emit(x.put(x.s, [{ r, c, t: words, f: { ...f, ln } }])); x.close(); };
  return (
    <Dialog title="Link" onClose={x.close} foot={<Foot x={x} go={save} extra={f.ln && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { const y = { ...f }; delete y.ln; x.emit(x.put(x.s, [{ r, c, f: Object.keys(y).length ? y : null }])); x.close(); }}>Remove Link</button>} />}>
      {!isFormula(raw) && <label className="sh-f">Words to Show<input className="input" value={text} maxLength={x.max.cell} onChange={(e) => setText(e.target.value)} /></label>}
      <label className="sh-f">Web Address or Email<input className="input" autoFocus inputMode="url" value={url} placeholder="https://" onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }} /></label>
    </Dialog>
  );
}
function Note({ x }: { x: Ctl }) {
  const { r, c } = x.cur, f = x.fmtAt(r, c), [text, setText] = useState(f.nt ?? "");
  const save = (t: string) => { const y = { ...f }; delete y.nt; if (t.trim()) y.nt = t; x.emit(x.put(x.s, [{ r, c, f: Object.keys(y).length ? y : null }])); x.close(); };
  return (
    <Dialog title="Note" onClose={x.close} foot={<Foot x={x} go={() => save(text)} extra={f.nt && <button type="button" className="btn btn-ghost btn-sm" onClick={() => save("")}>Delete Note</button>} />}>
      <label className="sh-lists">Shows when someone clicks the cell<textarea autoFocus rows={5} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></label>
    </Dialog>
  );
}

const SEPS: [string, string][] = [["auto", "Detect Automatically"], [",", "Comma"], [";", "Semicolon"], [".", "Period"], [" ", "Space"], ["own", "Custom"]];
function Split({ x }: { x: Ctl }) {
  const [sep, setSep] = useState("auto"), [own, setOwn] = useState(""), c = x.box[1], rows = Array.from({ length: x.box[2] - x.box[0] + 1 }, (_, i) => x.box[0] + i).filter((r) => x.v[r]?.[c]);
  const real = sep === "own" ? own : sep !== "auto" ? sep : [",", ";", "\t", "|", "/", " "].map((q) => [q, rows.filter((r) => x.v[r]![c]!.includes(q)).length] as const).reduce((a, q) => (q[1] > a[1] ? q : a), ["", 0] as readonly [string, number])[0];
  const parts = rows.map((r) => ({ r, list: real ? x.v[r]![c]!.split(real).map((t) => t.trim()).filter((t) => real !== " " || t) : [x.v[r]![c]!] })), most = Math.max(1, ...parts.map((p) => p.list.length));
  const go = () => {
    if (most < 2) return no("Nothing here splits that way.");
    if (c + most > x.max.cols) return no("There’s no room to the right.");
    if (parts.some((p) => p.list.some((_, i) => i && x.v[p.r]?.[c + i]))) return no("The cells to the right have words in them. Add empty columns first.");
    x.emit(x.put(x.s, parts.flatMap((p) => p.list.map((t, i) => ({ r: p.r, c: c + i, t })))));
    x.close();
  };
  return (
    <Dialog title="Split Text to Columns" onClose={x.close} foot={<Foot x={x} label="Split" go={go} />}>
      <div className="sh-line2"><label className="sh-f">Split At<select className="input" value={sep} onChange={(e) => setSep(e.target.value)}>{SEPS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>{sep === "own" && <label className="sh-f">Custom<input className="input" autoFocus maxLength={10} value={own} onChange={(e) => setOwn(e.target.value)} /></label>}</div>
      {rows.length ? <table className="sh-look"><tbody>{parts.slice(0, 4).map((p) => <tr key={p.r}>{Array.from({ length: Math.min(most, 6) }, (_, i) => <td key={i}>{p.list[i]}</td>)}</tr>)}</tbody></table> : <p className="sh-tip">Pick the cells with the words to split first.</p>}
    </Dialog>
  );
}

function Same({ x }: { x: Ctl }) {
  const b = blockOf(x), [head, setHead] = useState(() => hasHead(x, b)), cols = Array.from({ length: b[3] - b[1] + 1 }, (_, i) => b[1] + i), [on, setOn] = useState(cols);
  const go = () => {
    const seen = new Set<string>(), keep: number[] = [], from = b[0] + (head ? 1 : 0), to = Math.min(b[2], x.R - 1);
    for (let r = from; r <= to; r++) { const k = JSON.stringify(on.map((c) => (x.v[r]?.[c] ?? "").trim().toLowerCase())); if (seen.has(k)) continue; seen.add(k); keep.push(r); }
    const gone = to - from + 1 - keep.length;
    if (gone > 0) x.emit(x.put(x.s, Array.from({ length: to - from + 1 }, (_, i) => cols.map((c) => { const r = keep[i]; return { r: from + i, c, t: r === undefined ? "" : x.s.m[r]?.[c] ?? "", f: r === undefined ? null : x.s.c[`${r}:${c}`] ?? null }; })).flat()));
    toast(gone > 0 ? `Removed ${gone} duplicate row${gone === 1 ? "" : "s"}. ${keep.length} left.` : "There were no duplicates.");
    x.close();
  };
  return (
    <Dialog title={`Remove Duplicates in ${areaText(b)}`} onClose={x.close} foot={<Foot x={x} label="Remove Duplicates" go={() => (on.length ? go() : no("Pick at least one column to compare."))} />}>
      <label className="sh-ck"><input type="checkbox" checked={head} onChange={(e) => setHead(e.target.checked)} /> The first row is headings</label>
      <p className="sh-tip">Rows are the same when these columns match. The first one stays.</p>
      <div className="sh-cks">{cols.map((c) => <label key={c} className="sh-ck"><input type="checkbox" checked={on.includes(c)} onChange={(e) => setOn(e.target.checked ? [...on, c].sort((p, q) => p - q) : on.filter((q) => q !== c))} /> {heading(x, b[0], c, head)}</label>)}</div>
    </Dialog>
  );
}

const KINDS: [ChartKind, string, string][] = [["col", "Column", "M5 20V10M12 20V4M19 20v-7M3 20h18"], ["bar", "Bar", "M4 5h10M4 12h16M4 19h7M4 3v18"], ["line", "Line", "M3 17l5-6 5 4 8-10"], ["area", "Area", "M3 20V14l5-5 5 4 8-8v15z"], ["pie", "Pie", "M12 3a9 9 0 109 9h-9zM15 3a7 7 0 016 6h-6z"], ["dots", "Scatter", "M6 17h.01M10 11h.01M14 14h.01M18 6h.01M8 6h.01M3 21h18M3 3v18"]];
function ChartEdit({ x, i }: { x: Ctl; i: number }) {
  const q = x.s.x?.ch?.[i], [range, setRange] = useState(q ? areaText(q.b) : ""), [title, setTitle] = useState(q?.t ?? "");
  if (!q) return null;
  const set = (p: Partial<Chart>) => { const y = { ...q, ...p }; if (!y.t) delete y.t; if (!y.st) delete y.st; x.setChart(i, y); };
  const done = () => { const b = areaIn(x, range); if (!b) return no("Type the cells as a range, like A1:C10."); if (areaText(b) !== areaText(q.b) || title.trim() !== (q.t ?? "")) set({ b, t: title.trim() }); x.close(); };
  return (
    <Dialog title="Chart" onClose={done} foot={<><button type="button" className="btn btn-ghost btn-sm" onClick={() => { x.setChart(i, null); x.close(); }}>Delete Chart</button><button type="button" className="btn btn-primary btn-sm" onClick={done}>Done</button></>}>
      <div className="sh-kinds" role="group" aria-label="Kind">{KINDS.map(([k, t, d]) => <button key={k} type="button" aria-pressed={q.k === k} onClick={() => set({ k })}><I d={d} />{t}</button>)}</div>
      <label className="sh-f">Title<input className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title.trim() !== (q.t ?? "") && set({ t: title.trim() })} /></label>
      <Range label="Cells, With Their Headings" value={range} set={setRange} />
      {(q.k === "col" || q.k === "bar" || q.k === "area") && <label className="sh-ck"><input type="checkbox" checked={!!q.st} onChange={(e) => set({ st: e.target.checked ? 1 : undefined })} /> Stack the columns on each other</label>}
      <p className="sh-tip">The first column is the names, and each other column is its own color. Drag the chart to move it, or its corner to make it bigger.</p>
    </Dialog>
  );
}

const PATS: [string, string][] = [["#,##0", "1,235"], ["#,##0.00", "1,234.50"], ["$#,##0.00", "$1,234.50"], ["0.0%", "12.3%"], ["0000", "0042"], ['0.0,,"M"', "1.5M"], ['0 "hours"', "12 hours"], ["m/d/yyyy", "9/26/2026"], ["mmmm d, yyyy", "September 26, 2026"], ["dddd, mmm d", "Saturday, Sep 26"], ["yyyy-mm-dd", "2026-09-26"], ["h:mm AM/PM", "3:59 PM"]];
function Format({ x }: { x: Ctl }) {
  const f = x.fmtAt(x.cur.r, x.cur.c), [p, setP] = useState(f.np ?? "#,##0.00"), here = x.v[x.cur.r]?.[x.cur.c] ?? "", like = parseNum(here) !== null || momentOf(here) ? here : /[ymdhs]/i.test(p.replace(/"[^"]*"/g, "")) ? "9/26/2026 3:59 PM" : "1234.5";
  const save = () => { if (!p.trim()) return no("Type a format, like #,##0.00."); x.setFmt((q) => ({ ...q, nf: "k", np: p.trim(), d: undefined })); x.close(); };
  return (
    <Dialog title="Custom Format" onClose={x.close} foot={<Foot x={x} label="Use" go={save} />}>
      <label className="sh-f">Format<input className="input" autoFocus spellCheck={false} maxLength={80} value={p} onChange={(e) => setP(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }} /></label>
      <p className="sh-tip">{like} shows as <b>{pattern(like, p) || "nothing"}</b></p>
      <div className="sh-pats">{PATS.map(([q, t]) => <button key={q} type="button" onClick={() => setP(q)}><code>{q}</code><span>{t}</span></button>)}</div>
    </Dialog>
  );
}

function Functions({ x }: { x: Ctl }) {
  const [q, setQ] = useState(""), w = q.trim().toLowerCase(), list = FUNCS.filter((n) => !w || n.toLowerCase().includes(w) || fnHelp(n)!.say.toLowerCase().includes(w));
  return (
    <Dialog title="Functions" size="m" onClose={x.close}>
      <input className="input" type="search" autoFocus aria-label="Search functions" placeholder={`Search ${FUNCS.length} functions`} value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="sh-tip" style={{ marginTop: 0 }}>Start with =, like =B2*C2. Put words in quotes. Click one to use it in the cell.</p>
      <ul className="sh-fns">{list.map((n) => { const h = fnHelp(n)!; return <li key={n}><button type="button" onClick={() => { x.close(); x.type(`=${n}(`); }}><b>{n}<i>({h.args})</i></b><span>{h.say}</span></button></li>; })}</ul>
      {!list.length && <p className="sh-tip">No function matches “{q}”.</p>}
    </Dialog>
  );
}

const SHORT: [string, [string, string][]][] = [
  ["Getting Around", [["Move", "Arrows"], ["Next cell, next row", "Tab / Enter"], ["Jump to the edge", "Ctrl+Arrows"], ["Start, last filled cell", "Ctrl+Home / End"], ["Next, previous tab", "Ctrl+Shift+PgDn / PgUp"], ["Leave the sheet", "Esc, then Tab"]]],
  ["Picking Cells", [["Pick more", "Shift+Arrows"], ["Pick another block", "Ctrl+Click"], ["These cells, then all", "Ctrl+A"], ["Whole column, whole row", "Ctrl+Space / Shift+Space"]]],
  ["Typing", [["Edit the cell", "Enter / F2"], ["New line in a cell", "Alt+Enter"], ["Fill every picked cell", "Ctrl+Enter"], ["Fill down, fill right", "Ctrl+D / R"], ["Keep a cell name fixed ($)", "F4"], ["Today’s date, time now", "Ctrl+; / Ctrl+Shift+;"], ["Clear cells", "Delete"], ["Undo, redo", "Ctrl+Z / Y"], ["Copy, cut, paste", "Ctrl+C / X / V"], ["Paste values only", "Ctrl+Shift+V"], ["Tick a checkbox", "Space"], ["Open a dropdown", "Enter"]]],
  ["Looks", [["Bold, italic, underline", "Ctrl+B / I / U"], ["Strikethrough", "Ctrl+Shift+X"], ["Left, center, right", "Ctrl+Shift+L / E / R"], ["Number, time, date", "Ctrl+Shift+1 / 2 / 3"], ["Currency, percent", "Ctrl+Shift+4 / 5"], ["Outer borders, no borders", "Alt+Shift+7 / 6"], ["Clear formatting", "Ctrl+\\"]]],
  ["Tools", [["Sum", "Alt+="], ["Link, open link", "Ctrl+K / Alt+Enter"], ["Note", "Shift+F2"], ["Find, replace", "Ctrl+F / Ctrl+Shift+H"], ["Show formulas", "Ctrl+`"], ["New tab", "Shift+F11"], ["Insert, delete rows", "Ctrl+Alt+= / Ctrl+Alt+-"], ["Move picked rows", "Alt+↑ / ↓"], ["Move picked columns", "Alt+← / →"]]],
];
function Keys({ x }: { x: Ctl }) {
  return (
    <Dialog title="Keyboard Shortcuts" size="m" onClose={x.close}>
      {SHORT.map(([h, list]) => <section key={h}><h3 className="sh-h">{h}</h3><dl className="sh-keys">{list.map(([a, k]) => <div key={a}><dt>{a}</dt><dd><kbd>{key(k)}</kbd></dd></div>)}</dl></section>)}
      <p className="sh-tip">To move a row or column, click its number or letter, then drag it. To move cells, drag the edge of what you picked. To fill cells, drag the small square at its corner.</p>
    </Dialog>
  );
}
