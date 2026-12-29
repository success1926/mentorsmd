import { type SheetData, shownRows } from "@/lib/notebook/sheet";

// A sheet to read, not to edit: earlier versions and the parent's page.
export function PlainSheet({ sheet }: { sheet: SheetData }) {
  const [head, ...rows] = shownRows(sheet);
  return <div className="nb-plain"><table><thead><tr>{head?.map((c, i) => <th key={i}>{c}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>;
}
