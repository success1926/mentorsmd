// Smaller copies of photos: the website's own pictures and uploaded photos go
// through Vercel's image service, which sends a size that fits (as WebP) and
// lets browsers keep it. Any other address is used as it is.
const WIDTHS = [64, 128, 256, 384, 640, 828, 1200];
const ORIGIN = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/^(https?:\/\/[^/]+).*$/, "$1");

const canResize = (src: string) =>
  (src.startsWith("/images/") && /\.(jpe?g|png|webp)$/i.test(src)) || (ORIGIN.startsWith("https://") && src.startsWith(`${ORIGIN}/storage/v1/object/public/`) && !/\.(svg|gif)$/i.test(src));

const at = (src: string, w: number) => `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=75`;

// One size, for photos that are always small (about twice the size on screen).
export function photoSrc<T extends string | null | undefined>(src: T, width: number): T | string {
  if (!src || !canResize(src)) return src;
  return at(src, WIDTHS.find((w) => w >= width) || 1200);
}

// Several sizes; the browser picks with `sizes`. Spread onto an <img>.
export function photoSet(src: string, sizes: string, widths = [384, 640, 828, 1200]) {
  if (!canResize(src)) return { src };
  return { src: at(src, widths[widths.length - 1]), srcSet: widths.map((w) => `${at(src, w)} ${w}w`).join(", "), sizes };
}
