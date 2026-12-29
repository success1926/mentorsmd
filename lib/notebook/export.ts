// Word and Excel downloads of a Notebook file (the same look as AdmitMD's). Comments and highlights are left out, so
// the file is clean to send. PDF is Print (components/notebook/editor/printDoc.ts). Server only.
import { AlignmentType, Document, ExternalHyperlink, HeadingLevel, LevelFormat, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, UnderlineType, WidthType } from "docx";
import ExcelJS from "exceljs";
import { INK_HEX, MARKER_HEX, richParts, SIZE_PT, type RichBlock, type RichCell, type Run } from "@/lib/notebook/rich";
import { alignOf, compute, decimalsOf, excelFormula, FILL_COLORS, formulaOk, isFormula, parseDate, parseNum, type SheetData, shownRows, TEXT_COLORS, toSheet, type CellFmt } from "@/lib/notebook/sheet";

// How one cell of a sheet looks. Row 0 is the column names (always bold).
const COL_W = 120;
function look(g: SheetData, r: number, c: number) {
  const f: CellFmt = g.fmt?.c?.[`${r}:${c}`] ?? {};
  return { f, align: alignOf((r ? g.rows[r - 1] : g.cols)?.[c] ?? "", f), color: f.tc ? TEXT_COLORS[f.tc]?.[1] : undefined, fill: f.bg ? FILL_COLORS[f.bg]?.[1] : undefined };
}

// A sheet as a real Excel sheet: numbers are numbers, formulas are formulas, and the looks come along.
function xlsxGrid(ws: ExcelJS.Worksheet, g: SheetData) {
  const { m } = toSheet(g);
  const v = compute(m);
  m.forEach((row, r) => row.forEach((raw, c) => {
    const { f, align, color, fill } = look(g, r, c);
    const cell = ws.getCell(r + 1, c + 1);
    const text = v[r]![c]!;
    const n = r ? parseNum(text) : null;
    const d = r && f.nf === "d" ? parseDate(text) : null;
    if (isFormula(raw) && formulaOk(raw)) cell.value = { formula: excelFormula(raw), result: n ?? (text === "TRUE" ? true : text === "FALSE" ? false : text.startsWith("#") ? { error: text as "#VALUE!" } : text) };
    else if (f.cb && r && (text === "TRUE" || text === "FALSE" || !text)) cell.value = text === "TRUE";
    else cell.value = d ? new Date(Date.UTC(d[0], d[1] - 1, d[2])) : n ?? (text || null);
    // The dropdown stays a dropdown in Excel. Its own list is at most 255 letters and can't have a comma in a choice.
    const choices = f.dd === undefined ? null : g.fmt?.o?.[f.dd], joined = choices?.join(",") ?? "";
    if (choices?.length && joined.length <= 250 && !choices.some((x) => /[",]/.test(x))) cell.dataValidation = { type: "list", allowBlank: true, showErrorMessage: false, formulae: [`"${joined}"`] };
    const places = (x: number) => (x ? `.${"0".repeat(x)}` : "");
    const typed = n === null || isFormula(raw) ? "" : text.includes("%") ? `0${places((text.split(".")[1] ?? "").replace(/\D/g, "").length)}%` : text.includes("$") ? `"$"#,##0${places((text.split(".")[1] ?? "").length)}` : "";
    const nf = !f.nf ? typed : f.nf === "d" ? "mmm d, yyyy" : f.nf === "p" ? `0${places(decimalsOf(f))}%` : `${f.nf === "u" ? '"$"' : ""}#,##0${places(decimalsOf(f))}`;
    if (nf && r) cell.numFmt = nf;
    cell.font = { bold: r === 0 || !!f.b, italic: !!f.i, underline: !!f.u, strike: !!f.s, ...(color ? { color: { argb: `FF${color.slice(1).toUpperCase()}` } } : {}) };
    if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${fill.slice(1).toUpperCase()}` } };
    cell.alignment = { vertical: "top", wrapText: !!f.w || text.includes("\n"), ...(align === "l" && !f.al ? {} : { horizontal: align === "r" ? "right" : align === "c" ? "center" : "left" }) };
  }));
  const shown = shownRows(g);
  g.cols.forEach((_, c) => { ws.getColumn(c + 1).width = g.fmt?.w?.[c] ? Math.round(g.fmt.w[c]! / 7) : 2 + Math.max(10, ...shown.map((r) => Math.min(60, (r[c] ?? "").length))); });
  for (const [r, px] of Object.entries(g.fmt?.h ?? {})) ws.getRow(+r + 1).height = Math.round(px * 0.75);
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

export async function sheetToXlsx(title: string, g: SheetData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "MentorsMD";
  xlsxGrid(wb.addWorksheet(title.replace(/[[\]*?/\\:']/g, " ").trim().slice(0, 31) || "Sheet"), g);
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
