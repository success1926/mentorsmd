import { photoSet } from "@/lib/photo";
import { focusPosition, stripFocus } from "@/lib/imageFocus";

// The "painted" brush-stroke panels (Dec 2026 redesign). The paint itself is
// four small image files (public/images/home/paint-*.webp), drawn behind the
// panel by CSS (.paint-* in app/styles/public.css).
export type Paint = "lav" | "plum" | "rose" | "blue";
export const PAINTS: Paint[] = ["plum", "rose", "blue"];

// Always the same dark color for the same id (mentor profiles).
export function paintFor(id: string): Paint {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PAINTS[h % PAINTS.length];
}

// A panel with one picture centered in it. Nothing shows without a picture.
export function PaintPicture({ src, alt = "", paint = "lav", priority = false }: { src: string; alt?: string; paint?: Paint; priority?: boolean }) {
  if (!src) return null;
  return (
    <div className={`paint-frame paint-${paint} paint-picture`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img {...photoSet(stripFocus(src), "(max-width: 900px) 92vw, 1000px")} alt={alt} style={{ objectPosition: focusPosition(src) }} {...(priority ? { fetchPriority: "high" as const } : { loading: "lazy" as const })} decoding="async" />
    </div>
  );
}
