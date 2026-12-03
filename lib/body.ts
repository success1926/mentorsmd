// What a request sent, always as an object: no body, broken JSON, null or a
// plain value all become {}, so routes never crash on odd data.
export async function readBody(req: Request): Promise<any> {
  const b = await req.json().catch(() => null);
  return b && typeof b === "object" ? b : {};
}
