import { Link, type LinkProps } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ListingCard } from "@/components/listing/ListingCard";
import { Skeleton } from "@/components/ui/skeleton";
import type { ListingCard as Listing } from "@/lib/server/helpers";

/** A titled row of listing cards that scrolls sideways, like the app's home rails. */
export function ListingRail({
  title,
  subtitle,
  items,
  loading = false,
  seeAll,
  action,
}: {
  title: string;
  subtitle?: string;
  items: Listing[] | null | undefined;
  loading?: boolean;
  /** Where "Tümü" goes; omitted for rails without a full list. */
  seeAll?: LinkProps;
  /** Extra control next to the title (e.g. "Şehri değiştir"). */
  action?: React.ReactNode;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const sync = () => setEdges({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    el.addEventListener("scroll", sync);
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", sync);
    };
  }, [items, loading]);
  if (!loading && !items?.length) return null;
  return (
    <section className="py-3 sm:py-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <h2 className="break-words text-xl font-bold tracking-tight sm:text-2xl">{title}</h2>
          {subtitle ? <p className="truncate text-xs text-muted sm:text-sm">{subtitle}</p> : null}
        </div>
        <div className="ml-auto flex max-w-full flex-wrap items-center gap-3">
          {action}
          {(edges.left || edges.right) && (
            <div className="hidden items-center gap-1 md:flex">
              {([-1, 1] as const).map((dir) => (
                <button
                  type="button"
                  key={dir}
                  disabled={dir < 0 ? !edges.left : !edges.right}
                  aria-label={title + (dir < 0 ? " önceki ilanlar" : " sonraki ilanlar")}
                  className="grid size-9 place-items-center rounded-full border border-border bg-surface hover:border-primary hover:text-primary disabled:opacity-40"
                  onClick={() => {
                    const el = rail.current;
                    if (el)
                      el.scrollBy({
                        left: dir * el.clientWidth * 0.9,
                        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
                      });
                  }}
                >
                  {dir < 0 ? <ChevronLeft size={17} /> : <ChevronRight size={17} />}
                </button>
              ))}
            </div>
          )}
          {seeAll ? (
            <Link
              {...seeAll}
              className="inline-flex min-h-10 items-center text-sm font-medium text-primary hover:underline"
            >
              Tümü <ChevronRight className="size-4" />
            </Link>
          ) : null}
        </div>
      </div>
      <div
        ref={rail}
        className="-mx-4 flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:gap-3 [&::-webkit-scrollbar]:hidden"
      >
        {loading && !items?.length
          ? Array.from({ length: 5 }, (_, i) => (
              <div
                key={i}
                className="w-[176px] shrink-0 overflow-hidden rounded-[14px] border border-border bg-surface sm:w-[222px]"
              >
                <Skeleton className="aspect-[4/3] w-full rounded-none bg-border/50" />
                <div className="space-y-2 p-2.5">
                  <Skeleton className="h-5 w-20 rounded bg-border/70" />
                  <Skeleton className="h-4 w-4/5 rounded bg-border/50" />
                </div>
              </div>
            ))
          : items?.map((l) => <ListingCard key={l.id} listing={l} variant="rail" />)}
      </div>
    </section>
  );
}
