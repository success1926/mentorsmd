// The Notebook's icons. All drawn on the same 24-square grid, colored by the text around them.
type P = { size?: number; className?: string };
const svg = (d: string, { size = 18, className }: P) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
export const Chevron = ({ dir = "right", ...p }: P & { dir?: "left" | "right" | "up" | "down" }) => svg({ left: "M15 6l-6 6 6 6", right: "M9 6l6 6-6 6", up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6" }[dir], p);
export const FolderIcon = (p: P) => svg("M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", p);
export const DocIcon = (p: P) => svg("M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6", p);
export const SheetIcon = (p: P) => svg("M4 4h16v16H4zM4 9.5h16M4 14.7h16M10 4v16", p);
export const EssayIcon = (p: P) => svg("M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19zM14.5 6.5l3 3", p);
export const PlusIcon = (p: P) => svg("M12 5v14M5 12h14", p);
export const SearchIcon = (p: P) => svg("M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5", p);
export const CommentIcon = (p: P) => svg("M4 5h16v11H10l-4 4v-4H4z", p);
export const ExpandIcon = (p: P) => svg("M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", p);
export const LockIcon = (p: P) => svg("M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3", p);
export const TypeIcon = ({ type, ...p }: P & { type: string }) => (type === "SHEET" ? <SheetIcon {...p} /> : type === "DOC" ? <DocIcon {...p} /> : <EssayIcon {...p} />);
