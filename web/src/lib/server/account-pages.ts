import { z } from "zod";

export const accountPage = z.object({ before: z.string().max(1024).optional(), paged: z.boolean().optional() });
export type PageOptions = z.infer<typeof accountPage>;

const cursorShape = z.object({ id: z.string().min(1).max(256), at: z.string().min(1).max(64), pin: z.string().max(64).nullable() });
export function decodePage(options?: PageOptions) {
  if (!options?.paged || !options.before) return null;
  try {
    return cursorShape.parse(JSON.parse(Buffer.from(options.before, "base64url").toString("utf8")));
  } catch {
    throw new Error("Geçersiz sayfa bilgisi.");
  }
}

/** Preserve Postgres microseconds for the final row, even when many rows share a timestamp. */
export function trimPage(rows: Record<string, unknown>[], options?: PageOptions) {
  if (!options?.paged || rows.length <= 100) return rows;
  const result = rows.slice(0, 100);
  const last = result[99];
  last.nextPage = Buffer.from(JSON.stringify({ id: last.id, at: last.page_at, pin: last.page_pin ?? null })).toString("base64url");
  return result;
}
