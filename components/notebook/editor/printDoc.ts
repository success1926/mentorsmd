import { INK_HEX, LINE_SPACING, MARKER_HEX, MAX_INDENT } from "@/lib/notebook/rich";

// Print just the document (Dec 22): its own clean page, without the menus, comments or counts around it.
const CSS = `@page{margin:1in}body{font:11.5pt/1.5 Georgia,serif;color:#111;margin:0}h1{font-size:20pt}h2{font-size:15pt}h3{font-size:12.5pt}h1,h2,h3{line-height:1.3;margin:.8em 0 .3em;break-after:avoid}p{margin:0 0 .6em}li>p{margin:0 0 .2em}a{color:inherit}
table{border-collapse:collapse;width:100%;margin:.6em 0}td,th{border:1px solid #999;padding:4pt 6pt;vertical-align:top;text-align:left}td>p,th>p{margin:0}tr{break-inside:avoid}blockquote{margin:.6em 0;padding-left:12pt;border-left:3px solid #bbb}
ul[data-type=taskList]{list-style:none;padding-left:0}ul[data-type=taskList] li{display:flex;gap:8px}ul[data-type=taskList] li>div{flex:1}mark{color:inherit}
.rt-size-small{font-size:.85em}.rt-size-large{font-size:1.3em}.rt-size-huge{font-size:1.7em}.rt-al-center{text-align:center}.rt-al-right{text-align:right}.rt-al-justify{text-align:justify}
${Object.entries(INK_HEX).map(([k, v]) => `.rt-ink-${k}{color:#${v}}`).join("")}${Object.entries(MARKER_HEX).map(([k, v]) => `.rt-hl-${k}{background:#${v}}`).join("")}
${Array.from({ length: MAX_INDENT }, (_, i) => `.rt-in-${i + 1}{margin-left:${(i + 1) * 24}pt}`).join("")}${Object.entries(LINE_SPACING).map(([k, v]) => `.rt-ls-${k}{line-height:${(v * 1.2).toFixed(2)}}`).join("")}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}`;

export function printDoc(html: string) {
  document.getElementById("rx-print")?.remove();
  const f = document.createElement("iframe");
  f.id = "rx-print";
  f.setAttribute("aria-hidden", "true");
  f.tabIndex = -1;
  f.style.cssText = "position:fixed;left:-9999px;top:0;width:8.5in;height:11in;border:0";
  f.onload = () => { f.contentWindow?.focus(); f.contentWindow?.print(); };
  f.srcdoc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${document.title.replace(/[<&]/g, "")}</title><style>${CSS}</style></head><body>${html}</body></html>`;
  document.body.append(f);
}
