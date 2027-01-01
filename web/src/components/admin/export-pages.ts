/** Abort on a changing result set rather than quietly exporting an incomplete file. */
export async function collectPages<T>(
  load: (page: number) => Promise<{ total: number; rows: T[] }>,
  id: (row: T) => string,
  progress: (done: number, total: number) => void,
  cancelled: () => boolean,
) {
  const result: T[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  for (let page = 1; ; page++) {
    if (cancelled()) return null;
    const current = await load(page);
    if (cancelled()) return null;
    total ??= current.total;
    if (current.total !== total || (!current.rows.length && result.length < total))
      throw new Error("Sonuçlar değişti. Dışa aktarmayı yeniden başlatın.");
    for (const row of current.rows) {
      const key = id(row);
      if (seen.has(key)) throw new Error("Liste değişti. Dışa aktarmayı yeniden başlatın.");
      seen.add(key);
      result.push(row);
    }
    progress(result.length, total);
    if (result.length === total) return result;
    if (result.length > total) throw new Error("Sonuç sayısı değişti.");
  }
}
