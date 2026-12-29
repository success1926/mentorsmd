"use client";

import { Modal } from "@/components/Modal";

// The Notebook's pop-ups: the site's own Modal with a title on top and the buttons at the end (`foot`).
export default function Dialog({ title, size = "s", foot, onClose, children }: { title: string; size?: "s" | "m" | "l"; foot?: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal open onClose={onClose} label={title} wide={size !== "s"}>
      <div className={`stack nb-dialog nb-dialog-${size}`}>
        <h2 className="modal-title">{title}</h2>
        {children}
        {foot && <div className="nb-btns nb-foot">{foot}</div>}
      </div>
    </Modal>
  );
}
