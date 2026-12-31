import { buildPageRange } from "./page-range";
import { Link } from "@tanstack/react-router";
import type { CatalogSearch } from "@/lib/search-params";
import { cn } from "@/lib/utils";

const STEP = "rounded-lg border border-border px-3.5 py-2 text-sm font-medium transition-colors hover:bg-elevated";
const OFF = "pointer-events-none opacity-40";

/**
 * Real links, so pages can be crawled and opened in a new tab. A page change
 * keeps what is in the URL; filters typed but not applied stay out of it.
 */
export function Pagination({
  page,
  pages,
  search,
  slug,
}: {
  page: number;
  pages: number;
  search: CatalogSearch;
  /** Category page slug; without it the links go to /search. */
  slug?: string;
}) {
  if (pages <= 1) return null;
  const link = (target: number) => {
    const nextSearch: CatalogSearch = { ...search, page: target <= 1 ? undefined : String(target) };
    return slug
      ? ({ to: "/category/$slug", params: { slug }, search: nextSearch } as const)
      : ({ to: "/search", search: nextSearch } as const);
  };
  return (
    <nav aria-label="Sayfalar" className="mt-8">
      <div className="flex items-center justify-between gap-2 sm:hidden">
        {page <= 1 ? (
          <span aria-disabled="true" className={cn(STEP, OFF)}>
            ← Önceki
          </span>
        ) : (
          <Link {...link(page - 1)} className={STEP}>
            ← Önceki
          </Link>
        )}
        <span className="text-xs font-bold text-fg">
          Sayfa {page} / {pages}
        </span>
        {page >= pages ? (
          <span aria-disabled="true" className={cn(STEP, OFF)}>
            Sonraki →
          </span>
        ) : (
          <Link {...link(page + 1)} className={STEP}>
            Sonraki →
          </Link>
        )}
      </div>
      <div className="hidden flex-wrap items-center justify-center gap-1 sm:flex">
        {page <= 1 ? (
          <span aria-disabled="true" className={cn(STEP, OFF)}>
            ← Önceki
          </span>
        ) : (
          <Link {...link(page - 1)} className={STEP}>
            ← Önceki
          </Link>
        )}
        {buildPageRange(page, pages).map((p, i) =>
          p === "..." ? (
            <span key={`e${i}`} className="grid size-10 select-none place-items-center text-muted">
              …
            </span>
          ) : (
            <Link
              key={p}
              {...link(p)}
              aria-current={p === page ? "page" : undefined}
              className={cn(
                "grid size-10 place-items-center rounded-lg text-sm font-semibold transition-colors",
                p === page ? "bg-primary-solid text-primary-fg shadow-2xs" : "border border-border hover:bg-elevated",
              )}
            >
              {p}
            </Link>
          ),
        )}
        {page >= pages ? (
          <span aria-disabled="true" className={cn(STEP, OFF)}>
            Sonraki →
          </span>
        ) : (
          <Link {...link(page + 1)} className={STEP}>
            Sonraki →
          </Link>
        )}
      </div>
    </nav>
  );
}
