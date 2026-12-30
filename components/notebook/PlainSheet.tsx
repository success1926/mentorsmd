"use client";

import dynamic from "next/dynamic";
import { LoadingBlock } from "@/components/ui";
import { type SheetData, sheetChanges } from "@/lib/notebook/sheet";

const SheetGrid = dynamic(() => import("./sheet/SheetGrid"), { ssr: false, loading: () => <LoadingBlock lines={6} /> });
const MOST = 200;

// A sheet to read, not to edit, with every tab and its looks: earlier versions and the parent's page.
export function PlainSheet({ sheet, label = "Sheet" }: { sheet: SheetData; label?: string }) {
  return <SheetGrid grid={sheet} edit={false} label={label} onChange={() => undefined} />;
}

// What changed between two versions of a sheet, cell by cell.
export function SheetChanges({ was, now }: { was: SheetData; now: SheetData }) {
  const { cells, looks } = sheetChanges(was, now);
  if (!cells.length) return <p className="text-secondary">{looks ? "Same words and numbers. Only colors, formats or sizes changed." : "Nothing changed."}</p>;
  return (
    <div className="nb-plain">
      <table>
        <thead><tr><th>Cell</th><th>Before</th><th>This Version</th></tr></thead>
        <tbody>{cells.slice(0, MOST).map((c) => <tr key={c.at}><td><b>{c.at}</b></td><td>{c.was ? <del className="nb-del">{c.was}</del> : ""}</td><td>{c.now ? <ins className="nb-ins">{c.now}</ins> : ""}</td></tr>)}</tbody>
      </table>
      {cells.length > MOST && <p className="small text-muted">And {(cells.length - MOST).toLocaleString()} more cells.</p>}
    </div>
  );
}
