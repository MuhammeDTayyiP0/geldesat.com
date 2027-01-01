import { createContext, useContext, useEffect } from "react";
import { useFlag } from "@/lib/use-flag";
import { publicView, countEvent } from "@/lib/server/studio-public";
export type View = Awaited<ReturnType<typeof publicView>>;
export const Site = createContext<View>([]);
export function event(
  event: "Arama" | "Sonuçsuz" | "Tıklama" | "Gösterim" | "Filtre",
  label: string,
  city = "",
) {
  if (label) void countEvent({ data: { event, label, city } }).catch(() => {});
}
export function useSearchEvent(
  q: string | undefined,
  city: string | undefined,
  total: number,
  filters: string,
) {
  const enabled = useFlag("studio_site");
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => {
      const term = q?.trim().toLocaleLowerCase("tr") || "";
      if (term) event(total ? "Arama" : "Sonuçsuz", term, city);
      if (filters) event("Filtre", filters, city);
    }, 600);
    return () => clearTimeout(timer);
  }, [enabled, q, city, total, filters]);
}
export function usePrioritized<T extends { id: string }>(cats: T[]) {
  const featured = useContext(Site).find((r) => r.kind === "layout")?.fields.featured;
  if (!featured) return cats;
  const order = featured.split(",").map((s) => s.trim()),
    rank = (v: T) => (order.includes(v.id) ? order.indexOf(v.id) : Infinity);
  return [...cats].sort((a, b) => rank(a) - rank(b));
}
