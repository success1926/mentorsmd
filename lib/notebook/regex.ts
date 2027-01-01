// Patterns for REGEXMATCH, REGEXREPLACE and REGEXEXTRACT. They're typed by people and also run on the server, where
// JavaScript's own patterns could take minutes on a bad one. This reads the text once, following every way the pattern
// could match side by side, so the time is never more than its length times the pattern's. The same patterns as Google
// Sheets (RE2): no look-ahead and no back-references.

type Piece =
  | { k: "ch"; re: RegExp | null } // one character (null: any but a new line)
  | { k: "at"; t: "^" | "$" | "b" | "B" }
  | { k: "seq"; of: Piece[] }
  | { k: "or"; of: Piece[] }
  | { k: "rep"; of: Piece; lo: number; hi: number; lazy: boolean }
  | { k: "grp"; of: Piece; n: number }; // n 0: not kept
type Step = { op: "ch"; re: RegExp | null } | { op: "at"; t: string } | { op: "split"; a: number; b: number } | { op: "go"; a: number } | { op: "save"; n: number } | { op: "done" };
const MAX_STEPS = 2000, MAX_PATTERN = 500;
export type Pattern = { steps: Step[]; groups: number };
export type Match = { at: number; end: number; parts: (string | undefined)[] };

export function readPattern(src: string): Pattern {
  const bad = (): never => { throw new SyntaxError("pattern"); };
  if (src.length > MAX_PATTERN) bad();
  const flag = src.startsWith("(?i)") ? "i" : "";
  const p = Array.from(flag ? src.slice(4) : src);
  let i = 0, groups = 0;
  const one = (t: string): Piece => { try { return { k: "ch", re: new RegExp(`^(?:${t})$`, `${flag}su`) }; } catch { try { return { k: "ch", re: new RegExp(`^(?:${t})$`, `${flag}s`) }; } catch { return bad(); } } };
  const either = (): Piece => { const of = [seq()]; while (p[i] === "|") { i++; of.push(seq()); } return of.length > 1 ? { k: "or", of } : of[0]!; };
  const seq = (): Piece => { const of: Piece[] = []; while (i < p.length && p[i] !== "|" && p[i] !== ")") of.push(repeated()); return { k: "seq", of }; };
  const repeated = (): Piece => {
    let x = atom();
    for (;;) {
      let lo: number, hi: number;
      if (p[i] === "*") { lo = 0; hi = Infinity; i++; }
      else if (p[i] === "+") { lo = 1; hi = Infinity; i++; }
      else if (p[i] === "?") { lo = 0; hi = 1; i++; }
      else {
        const m = p[i] === "{" ? /^\{(\d{1,4})(,(\d{1,4})?)?\}/.exec(p.slice(i, i + 12).join("")) : null;
        if (!m) return x;
        lo = Number(m[1]); hi = m[2] ? (m[3] ? Number(m[3]) : Infinity) : lo;
        if (hi < lo) bad();
        i += m[0].length;
      }
      if (x.k === "at") bad();
      const lazy = p[i] === "?";
      if (lazy) i++;
      x = { k: "rep", of: x, lo, hi, lazy };
    }
  };
  const atom = (): Piece => {
    const c = p[i++]!;
    if (c === "(") {
      let n = 0;
      if (p[i] === "?") { if (p[i + 1] !== ":") bad(); i += 2; } else n = ++groups;
      const of = either();
      if (p[i++] !== ")") bad();
      return { k: "grp", of, n };
    }
    if (c === "[") {
      let t = "[";
      if (p[i] === "^") t += p[i++];
      if (p[i] === "]") { t += "\\]"; i++; }
      for (;;) { const q = p[i++]; if (q === undefined) bad(); if (q === "]") break; t += q === "\\" ? q + (p[i++] ?? bad()) : q === "[" ? "\\[" : q; }
      return one(`${t}]`);
    }
    if (c === "\\") {
      const e = p[i++] ?? bad();
      if (e === "b" || e === "B") return { k: "at", t: e };
      if (/[1-9]/.test(e) || (/[a-z]/i.test(e) && !/[dwsnrtfv]/i.test(e))) bad();
      return one(/[a-z]/i.test(e) ? `\\${e}` : e.replace(/[\\^$.*+?()[\]{}|/]/, "\\$&"));
    }
    if (c === "^" || c === "$") return { k: "at", t: c };
    if (c === ".") return { k: "ch", re: null };
    if (c === "*" || c === "+" || c === "?") bad();
    return one(c.replace(/[\\^$.*+?()[\]{}|/]/, "\\$&"));
  };
  const tree = either();
  if (i < p.length) bad();
  const steps: Step[] = [];
  const put = (s: Step) => { if (steps.length >= MAX_STEPS) bad(); return steps.push(s) - 1; };
  const split = (first: number, second: number, lazy: boolean): Step => ({ op: "split", a: lazy ? second : first, b: lazy ? first : second });
  const build = (x: Piece): void => {
    if (x.k === "ch") put({ op: "ch", re: x.re });
    else if (x.k === "at") put({ op: "at", t: x.t });
    else if (x.k === "seq") x.of.forEach(build);
    else if (x.k === "grp") { if (x.n) put({ op: "save", n: x.n * 2 }); build(x.of); if (x.n) put({ op: "save", n: x.n * 2 + 1 }); }
    else if (x.k === "or") {
      const outs: number[] = [];
      x.of.forEach((y, j) => {
        if (j === x.of.length - 1) return build(y);
        const s = put({ op: "go", a: 0 });
        build(y);
        outs.push(put({ op: "go", a: 0 }));
        steps[s] = { op: "split", a: s + 1, b: steps.length };
      });
      for (const o of outs) steps[o] = { op: "go", a: steps.length };
    } else {
      // Something that adds no steps (an empty group) is the same once or a million times.
      for (let n = 0; n < x.lo; n++) { const was = steps.length; build(x.of); if (steps.length === was) break; }
      if (x.hi === Infinity) { const s = put({ op: "go", a: 0 }); build(x.of); put({ op: "go", a: s }); steps[s] = split(s + 1, steps.length, x.lazy); }
      else {
        const open: number[] = [];
        for (let n = x.lo; n < x.hi; n++) { open.push(put({ op: "go", a: 0 })); build(x.of); }
        for (const s of open) steps[s] = split(s + 1, steps.length, x.lazy);
      }
    }
  };
  build(tree);
  put({ op: "done" });
  return { steps, groups };
}

const isWord = (c: string | undefined) => !!c && /^[A-Za-z0-9_]$/.test(c);
// The first match from `from` on (places count whole characters, so an emoji is one). spend: told how much work was done.
export function findMatch({ steps, groups }: Pattern, text: string[], from: number, spend: (n: number) => void): Match | null {
  type Way = { pc: number; caps: number[] };
  const seen = new Int32Array(steps.length).fill(-1);
  let hit: number[] | null = null;
  const add = (list: Way[], pc0: number, caps0: number[], at: number) => {
    const todo: Way[] = [{ pc: pc0, caps: caps0 }];
    while (todo.length) {
      const { pc, caps } = todo.pop()!;
      if (seen[pc] === at) continue;
      seen[pc] = at;
      const s = steps[pc]!;
      if (s.op === "go") todo.push({ pc: s.a, caps });
      else if (s.op === "split") todo.push({ pc: s.b, caps }, { pc: s.a, caps });
      else if (s.op === "save") { const c = [...caps]; c[s.n] = at; todo.push({ pc: pc + 1, caps: c }); }
      else if (s.op === "at") {
        const edge = isWord(text[at - 1]) !== isWord(text[at]);
        if (s.t === "^" ? at === 0 : s.t === "$" ? at === text.length : s.t === "b" ? edge : !edge) todo.push({ pc: pc + 1, caps });
      } else list.push({ pc, caps });
    }
  };
  let now: Way[] = [];
  for (let at = from; at <= text.length; at++) {
    if (!hit) add(now, 0, [at], at);
    if (!now.length) { if (hit) break; spend(1); continue; }
    spend(now.length + 1);
    const next: Way[] = [], c = text[at];
    for (const w of now) {
      const s = steps[w.pc]!;
      if (s.op === "done") { hit = [...w.caps]; hit[1] = at; break; } // the ways after this one matter less
      if (s.op === "ch" && c !== undefined && (s.re ? s.re.test(c) : c !== "\n")) add(next, w.pc + 1, w.caps, at + 1);
    }
    now = next;
  }
  if (!hit) return null;
  const h: number[] = hit;
  return { at: h[0]!, end: h[1]!, parts: Array.from({ length: groups + 1 }, (_, g) => (h[g * 2] === undefined || h[g * 2 + 1] === undefined ? undefined : text.slice(h[g * 2]!, h[g * 2 + 1]!).join(""))) };
}
// Every match swapped. $1 to $9 are the groups, $$ a dollar sign.
export function swapMatches(p: Pattern, words: string, to: string, spend: (n: number) => void): string {
  const text = Array.from(words);
  let out = "", at = 0;
  while (at <= text.length) {
    const m = findMatch(p, text, at, spend);
    if (!m) break;
    out += text.slice(at, m.at).join("") + to.replace(/\$(\$|\d)/g, (_all, d: string) => (d === "$" ? "$" : m.parts[Number(d)] ?? ""));
    spend(to.length);
    if (m.end > m.at) at = m.end;
    else { out += text[m.at] ?? ""; at = m.at + 1; }
  }
  return out + text.slice(at).join("");
}
