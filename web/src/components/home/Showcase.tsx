import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { ListingCard } from "@/lib/server/helpers";
import { photoSrc, photoSrcSet } from "@/lib/images";
import { cn, formatPrice } from "@/lib/utils";

/** Use the seller's own photos. A store never inherits another seller's promotions. */
export function Showcase({ items, title, store = false }: { items: ListingCard[]; title: string; store?: boolean }) {
  const [offset, setOffset] = useState(0);
  const photos = items.filter((l) => l.images[0]);
  if (!photos.length) return null;
  const start = offset % photos.length;
  const visible = [...photos.slice(start), ...photos.slice(0, start)].slice(0, 3);
  return (
    <section aria-label={title} className="my-4 overflow-hidden rounded-2xl bg-ink text-white">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 sm:px-5">
        <h2 className="break-words text-xl font-semibold tracking-tight">{title}</h2>
        <div className="ml-auto flex items-center gap-3">
          {!store && (
            <Link
              to="/search"
              search={{ featured: "1" }}
              className="inline-flex items-center gap-1 text-sm font-medium hover:underline"
            >
              Tümü <ArrowUpRight size={15} />
            </Link>
          )}
          {photos.length > 1 && (
            <>
              <span aria-live="polite" className="text-xs tabular-nums text-white/80">
                {start + 1} / {photos.length}
              </span>
              <div className="flex gap-1">
                {([-1, 1] as const).map((step) => (
                  <button
                    type="button"
                    key={step}
                    aria-label={step === 1 ? "Sonraki ilan" : "Önceki ilan"}
                    onClick={() => setOffset((i) => (i + photos.length + step) % photos.length)}
                    className="grid size-10 place-items-center rounded-full bg-white/10 transition-colors hover:bg-white/25"
                  >
                    {step === 1 ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <div
        className={cn(
          "grid gap-1.5 p-1.5 pt-0",
          visible.length === 3 ? "sm:grid-cols-[1.4fr_1fr_1fr]" : visible.length === 2 && "sm:grid-cols-2",
        )}
      >
        {visible.map((item, i) => (
          <Link
            key={item.id}
            to="/ilan/$slug"
            params={{ slug: item.slug }}
            className={cn(
              "group relative isolate flex min-w-0 flex-col justify-end overflow-hidden rounded-xl bg-white/10 p-4 focus-visible:outline-offset-[-3px]",
              store ? "min-h-44" : "min-h-56 lg:min-h-64",
              i !== 0 && "hidden sm:flex",
            )}
          >
            <img
              alt=""
              src={photoSrc(item.images[0], 800)}
              srcSet={photoSrcSet(item.images[0], [480, 800, 1200])}
              sizes={visible.length === 1 ? "100vw" : "(min-width: 640px) 45vw, 100vw"}
              className="absolute inset-0 -z-20 size-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
            <div className="absolute inset-0 -z-10 bg-linear-to-t from-black/95 via-black/45 to-transparent" />
            <span className="mb-1 text-sm font-medium">{[item.district, item.city].filter(Boolean).join(", ")}</span>
            <span className="line-clamp-2 text-base font-medium">{item.title}</span>
            <strong className="mt-1 break-words text-xl tracking-tight lg:text-2xl tabular-nums">
              {formatPrice(item.price, item.currency)}
            </strong>
          </Link>
        ))}
      </div>
    </section>
  );
}
