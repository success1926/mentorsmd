// Word and Excel downloads of a Notebook file (the same look as AdmitMD's). Comments and highlights are left out, so
// the file is clean to send. PDF is Print (components/notebook/editor/printDoc.ts). Server only.
import { AlignmentType, Document, ExternalHyperlink, HeadingLevel, LevelFormat, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, UnderlineType, WidthType } from "docx";
import ExcelJS from "exceljs";
import { INK_HEX, MARKER_HEX, richParts, SIZE_PT, type RichBlock, type RichCell, type Run } from "@/lib/notebook/rich";
import { alignOf, boldTop, cellName, computeBook, decimalsOf, excelFormula, fillOf, FONTS, formulaOk, freezeOf, inkOf, isDark, isErr, isFormula, linkOf, momentOf, nameOf, parseNum, renameTab, rowsOff, show, tabRef, toBook, type Book, type CellFmt, type Check, type Rule, type Sh, type SheetData } from "@/lib/notebook/sheet";

const COL_W = 120;
const argb = (hex: string) => ({ argb: `FF${hex.slice(1).toUpperCase()}` });
// Words on a dark fill turn white unless they have a color, as on the screen.
const inkFor = (f: CellFmt) => inkOf(f) ?? (fillOf(f) && isDark(fillOf(f)!) ? "#ffffff" : undefined);
const LINES = ["thin", "thin", "medium", "dashed", "dotted", "double"] as const;
const places = (n: number) => (n ? `.${"0".repeat(n)}` : "");
// The number format Excel needs to show a value the way the sheet does.
function xlsxFormat(f: CellFmt, text: string): string {
  const d = places(decimalsOf(f)), decimals = (t: string) => (t.split(".")[1] ?? "").replace(/\D/g, "").length;
  switch (f.nf) {
    case "n": return `#,##0${d}`; case "u": case "c": return `"$"#,##0${d}`; case "p": return `0${d}%`; case "s": return `0${d}E+00`; case "x": return "@";
    case "a": return `"$ "#,##0${d};"$ ("#,##0${d}")";"$ -"`; case "d": return "mmm d, yyyy"; case "t": return "h:mm AM/PM"; case "z": return "mmm d, yyyy h:mm AM/PM"; case "h": return "[h]:mm:ss"; case "k": return f.np ?? "";
  }
  if (parseNum(text) !== null) return text.includes("%") ? `0${places(decimals(text))}%` : text.includes("$") ? `"$"#,##0${places(decimals(text))}` : "";
  return /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(text) ? "m/d/yyyy" : /^\d{1,2}:\d\d [AP]M$/i.test(text) ? "h:mm AM/PM" : "";
}
const quoted = (t: string) => `"${t.replace(/"/g, '""')}"`;
// A rule's value: a number, a day, or words.
const asked = (t: string) => { const n = parseNum(t), m = n === null ? momentOf(t) : null, day = { today: "TODAY()", tomorrow: "TODAY()+1", yesterday: "TODAY()-1" }[t.trim().toLowerCase()]; return day ?? (n !== null ? String(n) : m ? String(m.n) : quoted(t.trim())); };
// "Is this so for the cell?" as an Excel formula about its first cell.
function ruleFormula(op: string, a: string, z: string, at: string): string {
  const v = asked(a), t = quoted(a.trim()), n = a.trim().length;
  switch (op) {
    case "empty": return `LEN(TRIM(${at}))=0`; case "full": return `LEN(TRIM(${at}))>0`;
    case "has": return `ISNUMBER(SEARCH(${t},${at}))`; case "hasnot": return `NOT(ISNUMBER(SEARCH(${t},${at})))`; case "starts": return `LEFT(${at},${n})=${t}`; case "ends": return `RIGHT(${at},${n})=${t}`; case "is": return `TRIM(${at})=${t}`;
    case "dis": return `AND(ISNUMBER(${at}),INT(${at})=INT(${v}))`; case "dbefore": return `AND(ISNUMBER(${at}),INT(${at})<INT(${v}))`; case "dafter": return `AND(ISNUMBER(${at}),INT(${at})>INT(${v}))`;
    case "gt": return `AND(${at}<>"",${at}>${v})`; case "ge": return `AND(${at}<>"",${at}>=${v})`; case "lt": return `AND(${at}<>"",${at}<${v})`; case "le": return `AND(${at}<>"",${at}<=${v})`; case "eq": return `AND(${at}<>"",${at}=${v})`; case "ne": return `${at}<>${v}`;
    case "btw": return `AND(${at}<>"",${at}>=${v},${at}<=${asked(z)})`; case "nbtw": return `OR(${at}="",${at}<${v},${at}>${asked(z)})`;
    case "num": return `ISNUMBER(${at})`; case "date": return `AND(ISNUMBER(${at}),${at}>=1)`; case "email": return `AND(ISNUMBER(SEARCH("?@?*.?",${at})),ISERROR(FIND(" ",${at})))`; case "url": return `OR(LEFT(${at},4)="http",ISNUMBER(SEARCH("?.?",${at})))`;
  }
  return "TRUE";
}
function xlsxRules(ws: ExcelJS.Worksheet, rules: Rule[]) {
  rules.forEach((q, i) => {
    const [r1, c1, r2, c2] = q.b, ref = `${cellName(r1, c1)}:${cellName(r2, c2)}`, at = cellName(r1, c1), priority = i * 3 + 1;
    const style = (f: CellFmt): Partial<ExcelJS.Style> => { const ink = inkFor(f), bg = fillOf(f); return { font: { ...(f.b ? { bold: true } : {}), ...(f.i ? { italic: true } : {}), ...(f.u ? { underline: true } : {}), ...(f.s ? { strike: true } : {}), ...(ink ? { color: argb(ink) } : {}) }, ...(bg ? { fill: { type: "pattern", pattern: "solid", bgColor: argb(bg) } } : {}) }; };
    const when = (formula: string, f: CellFmt, p: number): ExcelJS.ConditionalFormattingRule => ({ type: "expression", formulae: [formula], style: style(f), priority: p });
    if (q.op === "scale") {
      const cs = q.cs ?? [];
      if (cs.length > 1) ws.addConditionalFormatting({ ref, rules: [{ type: "colorScale", priority, cfvo: [{ type: "min" }, ...(cs.length > 2 ? [{ type: "percentile" as const, value: 50 }] : []), { type: "max" }], color: cs.map(argb) } as unknown as ExcelJS.ConditionalFormattingRule] });
    } else if (q.op === "band") {
      const [head, odd, even] = q.cs ?? [], n = r1 + 1;
      ws.addConditionalFormatting({ ref, rules: [...(head ? [when(`ROW()=${n}`, { bg: head, b: 1 }, priority)] : []), ...(odd && odd !== "#ffffff" ? [when(`MOD(ROW()-${n},2)=1`, { bg: odd }, priority + 1)] : []), ...(even && even !== "#ffffff" ? [when(`MOD(ROW()-${n},2)=0`, { bg: even }, priority + 2)] : [])] });
    } else if (q.op !== "fx" || formulaOk(q.a ?? "")) ws.addConditionalFormatting({ ref, rules: [when(q.op === "fx" ? excelFormula(q.a!) : ruleFormula(q.op, q.a ?? "", q.z ?? "", at), q.f ?? {}, priority)] });
  });
}
const checkOf = (q: Check, at: string): ExcelJS.DataValidation => ({ type: "custom", allowBlank: true, showErrorMessage: true, errorStyle: q.no ? "stop" : "warning", error: q.tip || "This cell has a rule, and that doesn’t fit it.", formulae: [ruleFormula(q.op, q.a ?? "", q.z ?? "", at)] });

// One tab as a real Excel sheet: numbers are numbers, dates are dates, formulas are formulas, and the looks come along.
function xlsxTab(ws: ExcelJS.Worksheet, s: Sh, v: string[][]) {
  const old = boldTop(s.x), at = (k: string) => k.split(":").map(Number) as [number, number], under = new Set<string>();
  for (const [r1, c1, r2, c2] of s.x?.g ?? []) for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== r1 || c !== c1) under.add(`${r}:${c}`);
  const draw = (r: number, c: number) => {
    const k = `${r}:${c}`, f = s.c[k] ?? {}, raw = s.m[r]?.[c] ?? "", text = v[r]?.[c] ?? "", cell = ws.getCell(r + 1, c + 1);
    const n = f.nf === "x" ? null : parseNum(text), when = n === null && f.nf !== "x" ? momentOf(text) : null, nf = xlsxFormat(f, isFormula(raw) && !f.nf ? "" : text);
    // A date only becomes a real one when Excel will show it the way it reads here.
    const value: string | number | boolean | null = n ?? (when && nf ? when.n : text === "TRUE" ? true : text === "FALSE" ? false : text || null), link = f.ln ?? linkOf(/^(https?:\/\/|www\.)\S+$/i.test(text) ? text : "");
    if (!under.has(k)) {
      if (isFormula(raw) && formulaOk(raw)) cell.value = { formula: excelFormula(raw), result: isErr(text) ? { error: (/^#(N\/A|REF!|NAME\?|DIV\/0!|NULL!|VALUE!|NUM!)$/.test(text) ? text : "#VALUE!") as "#VALUE!" } : value ?? "" };
      else if (f.cb && !text) cell.value = false;
      else if (link && text) cell.value = { text, hyperlink: link };
      else cell.value = value;
    }
    // The dropdown stays a dropdown in Excel. Its own list is at most 255 letters and can't have a comma in a choice.
    const choices = f.dd === undefined ? null : s.o?.[f.dd], joined = choices?.join(",") ?? "", rule = f.vr === undefined ? undefined : s.x?.vr?.[f.vr];
    if (choices?.length && joined.length <= 250 && !choices.some((x) => /[",]/.test(x))) cell.dataValidation = { type: "list", allowBlank: true, showErrorMessage: false, formulae: [`"${joined}"`] };
    else if (rule) cell.dataValidation = checkOf(rule, cellName(r, c));
    if (nf) cell.numFmt = nf;
    const ink = inkFor(f) ?? (link ? "#1155cc" : undefined), fill = fillOf(f), align = alignOf(text, f);
    cell.font = { bold: (old && r === 0) || !!f.b, italic: !!f.i, underline: !!f.u || !!link, strike: !!f.s, ...(f.fs ? { size: f.fs } : {}), ...(f.ff ? { name: FONTS[f.ff]![0] } : {}), ...(ink ? { color: argb(ink) } : {}) };
    if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: argb(fill) };
    if (f.bd) { const side = { style: LINES[f.bs ?? 1]!, color: argb(f.bc ?? "#000000") }; cell.border = { ...(f.bd.includes("t") ? { top: side } : {}), ...(f.bd.includes("r") ? { right: side } : {}), ...(f.bd.includes("b") ? { bottom: side } : {}), ...(f.bd.includes("l") ? { left: side } : {}) }; }
    cell.alignment = { vertical: f.va === "m" ? "middle" : f.va === "b" || (!old && !f.va) ? "bottom" : "top", wrapText: !!f.w || text.includes("\n"), ...(align === "l" && !f.al ? {} : { horizontal: align === "r" ? "right" : align === "c" ? "center" : "left" }) };
    if (f.nt) cell.note = f.nt;
  };
  for (let r = 0; r < v.length; r++) for (let c = 0; c < (v[r]?.length ?? 0); c++) if (v[r]![c] || s.c[`${r}:${c}`] || (old && r === 0)) draw(r, c);
  for (const k of Object.keys(s.c)) { const [r, c] = at(k); if (r >= v.length || c >= (v[r]?.length ?? 0)) draw(r, c); }
  const cols = v[0]?.length ?? 0;
  for (let c = 0; c < cols; c++) ws.getColumn(c + 1).width = s.w[c] ? Math.round((s.w[c]! / 7) * 10) / 10 : old ? 2 + Math.max(10, ...v.map((r, i) => Math.min(60, show(r[c] ?? "", s.c[`${i}:${c}`]).length))) : 16.4;
  for (const c of s.x?.hc ?? []) ws.getColumn(c + 1).hidden = true;
  for (const [r, px] of Object.entries(s.h)) ws.getRow(+r + 1).height = Math.round(px * 0.75);
  for (const r of rowsOff(s, v)) ws.getRow(r + 1).hidden = true;
  for (const [r1, c1, r2, c2] of s.x?.g ?? []) ws.mergeCells(r1 + 1, c1 + 1, r2 + 1, c2 + 1);
  if (s.x?.fl) ws.autoFilter = { from: { row: s.x.fl.r + 1, column: s.x.fl.c1 + 1 }, to: { row: Math.max(s.x.fl.r + 2, v.length), column: s.x.fl.c2 + 1 } };
  if (s.x?.tab) ws.properties.tabColor = argb(s.x.tab);
  xlsxRules(ws, s.x?.cf ?? []);
  const [ySplit, xSplit] = freezeOf(s.x);
  ws.views = [{ ...(ySplit || xSplit ? { state: "frozen", ySplit, xSplit } : { state: "normal" }), ...(s.x?.gl === 0 ? { showGridLines: false } : {}) } as ExcelJS.WorksheetView];
}
// Every tab, with names Excel takes (31 letters, each once) and the formulas that use them following along.
function xlsxGrid(wb: ExcelJS.Workbook, g: SheetData, title: string, used: Set<string>) {
  let b: Book = toBook(g);
  const many = b.tabs.length > 1 || !!b.tabs[0]!.name, spelled = b.tabs.map((s, i) => ({ ...s, name: nameOf(s, i) }));
  b = { ...b, tabs: spelled };
  spelled.forEach((s, i) => { const name = freeTab(many ? s.name : title, used); if (name !== s.name) b = renameTab(b, i, name); });
  const w = computeBook(b);
  b.tabs.forEach((s, i) => xlsxTab(wb.addWorksheet(s.name!), s, w[i]!.v));
  for (const [name, at] of Object.entries(b.nr)) { const q = /^(.*)!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(at); if (q) try { wb.definedNames.add(`${tabRef(q[1]!.replace(/^'|'$/g, "").replace(/''/g, "'")).slice(0, -1)}!$${q[2]}$${q[3]}${q[4] ? `:$${q[4]}$${q[5]}` : ""}`, name); } catch { /* a name Excel doesn't take */ } }
}
function freeTab(want: string, used: Set<string>): string {
  const base = (want || "Sheet").replace(/[[\]*?/\\:]/g, " ").replace(/^'|'$/g, " ").trim().slice(0, 31) || "Sheet";
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
  used.add(name.toLowerCase());
  return name;
}

export async function sheetToXlsx(title: string, g: SheetData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "MentorsMD";
  xlsxGrid(wb, g, title, new Set());
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const ALIGN = { center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED } as const;
function docxRuns(runs: Run[]): (TextRun | ExternalHyperlink)[] {
  return runs.flatMap((r): (TextRun | ExternalHyperlink)[] => {
    const parts = r.text.split("\n").map((text, i) => new TextRun({
      text, break: i ? 1 : undefined, bold: r.bold, italics: r.italic, strike: r.strike, color: r.ink ? INK_HEX[r.ink] : r.href ? "1D4ED8" : undefined,
      underline: r.underline || r.href ? { type: UnderlineType.SINGLE } : undefined, size: r.size ? SIZE_PT[r.size] * 2 : undefined,
      shading: r.marker ? { type: ShadingType.CLEAR, color: "auto", fill: MARKER_HEX[r.marker] } : undefined,
    }));
    return r.href ? [new ExternalHyperlink({ link: r.href, children: parts })] : parts;
  });
}
function docxRich(b: RichBlock, list: number): Paragraph {
  const level = Math.min(b.level ?? 0, 5);
  const boxes = b.tag === "li" && b.list === "task" ? [{ text: b.done ? "☑ " : "☐ " }] : [];
  return new Paragraph({
    children: docxRuns([...boxes, ...b.runs]),
    ...(b.tag === "h1" ? { heading: HeadingLevel.HEADING_1 } : b.tag === "h2" ? { heading: HeadingLevel.HEADING_2 } : b.tag === "h3" ? { heading: HeadingLevel.HEADING_3 } : {}),
    ...(b.tag === "li" && b.list === "ul" ? { bullet: { level } } : b.tag === "li" && b.list === "ol" ? { numbering: { reference: "numbers", level, instance: list } } : b.indent || (b.tag === "li" && b.list === "task") ? { indent: { left: 480 * ((b.indent ?? 0) + (b.tag === "li" ? level : 0)) } } : {}),
    ...(b.align ? { alignment: ALIGN[b.align] } : {}),
    spacing: { after: b.tag === "li" ? 60 : 160, ...(b.spacing ? { line: Math.round(240 * b.spacing) } : {}) },
  });
}
// Widths of a table's columns, as shares: the ones dragged by hand, else all the same.
const cellShare = (c: RichCell) => c.width || c.span * COL_W;

export async function htmlToDocx(title: string, html: string): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [new Paragraph({ text: title, heading: HeadingLevel.TITLE, spacing: { after: 240 } })];
  let list = 0;
  // Each numbered list starts again at 1.
  const block = (b: RichBlock) => {
    if (b.tag === "li" && b.list === "ol" && b.n === 1 && !b.level) list++;
    return docxRich(b, list);
  };
  for (const b of richParts(html)) {
    if (!("rows" in b)) {
      children.push(block(b));
      continue;
    }
    if (!b.rows.length) continue;
    children.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: b.rows.map((r) => {
        const all = r.reduce((n, c) => n + cellShare(c), 0);
        return new TableRow({
          tableHeader: r.every((c) => c.head),
          children: r.map((c) => new TableCell({
            width: { size: Math.round((cellShare(c) / all) * 100), type: WidthType.PERCENTAGE }, columnSpan: c.span, rowSpan: c.down,
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            ...(c.head ? { shading: { type: ShadingType.CLEAR, color: "auto", fill: "F1EDFF" } } : {}),
            children: c.blocks.length ? c.blocks.map((x) => block(c.head ? { ...x, runs: x.runs.map((y) => ({ ...y, bold: true })) } : x)) : [new Paragraph("")],
          })),
        });
      }),
    }), new Paragraph(""));
  }
  const levels = Array.from({ length: 6 }, (_, i) => ({ level: i, format: i % 3 === 1 ? LevelFormat.LOWER_LETTER : i % 3 === 2 ? LevelFormat.LOWER_ROMAN : LevelFormat.DECIMAL, text: `%${i + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (i + 1), hanging: 360 } } } }));
  return Packer.toBuffer(new Document({
    creator: "MentorsMD", title, numbering: { config: [{ reference: "numbers", levels }] },
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 } } }, children }],
  }));
}
