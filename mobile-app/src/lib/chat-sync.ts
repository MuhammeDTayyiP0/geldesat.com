export type ChatCursor = { at: string; id: string };

/** Update the watermark only once all pages have been applied to the same thread. */
export async function catchUpPages<T extends { syncFrom?: string; cursor?: ChatCursor | null }>(
  load: (cursor?: ChatCursor) => Promise<T>,
  apply: (page: T) => boolean,
  paged: boolean,
) {
  const fallback = new Date(Date.now() - 120_000).toISOString();
  let watermark: string | undefined;
  let cursor: ChatCursor | undefined;
  do {
    const page = await load(cursor);
    watermark ??= page.syncFrom ?? fallback;
    if (!apply(page)) return null;
    const next = paged ? (page.cursor ?? undefined) : undefined;
    if (next && cursor && cursor.at === next.at && cursor.id === next.id) throw new Error('Mesaj sayfası ilerlemedi.');
    cursor = next;
  } while (cursor);
  return watermark;
}
