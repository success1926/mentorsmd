// Text the database can't store: the hidden "zero" character, and half of an
// emoji (left when text is cut through the middle of one). Dropped from
// everything that's saved or searched (lib/prisma.ts).
const BAD = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export const safeText = (s: string) => s.replace(BAD, "");

export function safeValues<T>(v: T, depth = 0): T {
  if (typeof v === "string") return safeText(v) as unknown as T;
  if (!v || typeof v !== "object" || depth > 12) return v;
  if (Array.isArray(v)) return v.map((x) => safeValues(x, depth + 1)) as unknown as T;
  // Plain objects only: dates, files and database values stay as they are.
  if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) return v;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) out[k] = safeValues((v as Record<string, unknown>)[k], depth + 1);
  return out as T;
}
