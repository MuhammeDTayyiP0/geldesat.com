import { Link } from "@tanstack/react-router";
import { ArrowUpDown, MapPin, SlidersHorizontal } from "lucide-react";
import type { CatalogSearch } from "@/lib/search-params";
import { useFlag } from "@/lib/use-flag";

export function ResultsTools({
  search,
  count,
  onFilter,
  onSort,
}: {
  search: CatalogSearch;
  count: number;
  onFilter: () => void;
  onSort: () => void;
}) {
  const map = useFlag("haritada_ara");
  return (
    <div className="sticky top-[calc(65px+env(safe-area-inset-top,0px))] z-20 -mx-4 mb-3 border-y border-border bg-surface/95 px-3 py-1 backdrop-blur-md md:top-[110px] lg:static lg:mx-0 lg:flex lg:justify-end lg:border-0 lg:bg-transparent lg:p-0">
      <div className="grid grid-cols-[1.3fr_1fr_1fr] items-center gap-1 text-sm font-semibold lg:block">
        <button
          type="button"
          onClick={onFilter}
          className="flex h-11 items-center justify-center gap-1 rounded-md bg-primary-solid text-primary-fg lg:hidden"
        >
          <SlidersHorizontal size={16} /> Filtrele{count ? ` (${count})` : ""}
        </button>
        <button type="button" onClick={onSort} className="flex h-11 items-center justify-center gap-1 lg:hidden">
          <ArrowUpDown size={16} /> Sırala
        </button>
        <Link
          to="/harita"
          search={map ? { ...search, page: undefined } : {}}
          className="flex h-11 items-center justify-center gap-1 text-primary lg:h-9 lg:rounded-md lg:border lg:border-border lg:bg-surface lg:px-4"
        >
          <MapPin size={16} />{" "}
          {map ? (
            <>
              <span className="lg:hidden">Harita</span>
              <span className="hidden lg:inline">Sonuçları haritada gör</span>
            </>
          ) : (
            "Harita"
          )}
        </Link>
      </div>
    </div>
  );
}
