import type { CategoryRow } from "@/lib/server/helpers";
export function sortedCats(list: CategoryRow[]) {
  return [...list].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "tr"));
}
