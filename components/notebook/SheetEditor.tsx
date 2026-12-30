"use client";

import { useEffect, useState } from "react";
import { type SheetData } from "@/lib/notebook/sheet";
import { adopt, edit, flush, newest } from "./editor/liveDoc";
import { ClashBar, useLiveDraft } from "./live";
import SheetGrid from "./sheet/SheetGrid";
import "./sheet/sheet.css";

// A Notebook sheet: the grid, saved the way documents are (./live).
export default function SheetEditor({ docId, draftId, name, sheet, version, editable, onChange, onTab }: { docId: string; draftId: string; name: string; sheet: SheetData; version: number; editable: boolean; onChange?: (g: SheetData) => void; onTab?: (i: number) => void }) {
  const { swap } = useLiveDraft(docId, draftId, version);
  const [g, setG] = useState<SheetData>(() => newest(draftId, version, { sheet }).sheet);
  // A newer copy from the server replaces this one unless something here isn't saved. So does "Use the Other Version" (swap).
  useEffect(() => { if (adopt(draftId, version)) setG(sheet); }, [draftId, version, sheet]);
  useEffect(() => { if (swap) setG((was) => newest(draftId, 0, { sheet: was }).sheet); }, [draftId, swap]);
  useEffect(() => () => void flush(draftId), [draftId]);
  useEffect(() => { onChange?.(g); }, [g]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="nb-sheet">
      {editable && <ClashBar id={draftId} />}
      <SheetGrid key={swap} grid={editable ? g : sheet} edit={editable} label={name || "Sheet"} onTabShown={onTab} onChange={(next) => { setG(next); edit(draftId, { sheet: next }); }} />
    </div>
  );
}
