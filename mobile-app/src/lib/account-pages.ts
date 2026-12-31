// Keep existing tab counts and local searches complete while bounding each response.
export async function accountPages<T extends { id: string }>(load: (before?: string) => Promise<(T & { nextPage?: string | null })[]>) {
  const rows = new Map<string, T>();
  const cursors = new Set<string>();
  let before: string | undefined;
  do {
    const page = await load(before);
    for (const item of page) rows.set(item.id, item);
    before = page.at(-1)?.nextPage ?? undefined;
    if (before) {
      if (cursors.has(before)) throw new Error('Sayfa yüklenemedi. Lütfen yenileyin.');
      cursors.add(before);
    }
  } while (before);
  return [...rows.values()];
}
