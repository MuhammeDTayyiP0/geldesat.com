import { useCompareList, removeCompare, clearCompare } from "./comparison";
import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowLeftRight, ImageIcon, Trash2, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { photoSrc } from "@/lib/images";
import { cn, formatPrice } from "@/lib/utils";

export function CompareBar() {
  const items = useCompareList();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [cookieOpen, setCookieOpen] = useState(false);

  useEffect(() => {
    const sync = () => setCookieOpen(document.documentElement.dataset.cookieBanner === "1");
    sync();
    window.addEventListener("geldesat:ui-bars", sync);
    return () => window.removeEventListener("geldesat:ui-bars", sync);
  }, []);

  if (
    cookieOpen ||
    items.length < 1 ||
    pathname === "/karsilastir" ||
    pathname.startsWith("/ilan-ver") ||
    pathname.startsWith("/mesajlar/")
  ) {
    return null;
  }

  const isListingDetail = pathname.startsWith("/ilan/");

  return (
    <aside
      aria-label="Karşılaştırma listesi"
      className={cn(
        "fixed left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-3xl -translate-x-1/2",
        isListingDetail
          ? "bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-5"
          : "bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:bottom-5",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-border bg-surface/95 px-3.5 py-2.5 shadow-lg backdrop-blur-md">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none]">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex max-w-[170px] shrink-0 items-center gap-2 rounded-xl border border-border bg-elevated/70 py-1 pl-1 pr-1.5"
            >
              <div className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-elevated">
                {item.image ? (
                  <img src={photoSrc(item.image, 240)} alt="" className="size-full object-cover" />
                ) : (
                  <ImageIcon className="size-4 text-subtle" />
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-fg">{item.title}</p>
                <p className="truncate text-[11px] font-semibold tabular-nums text-primary">
                  {formatPrice(item.price, item.currency)}
                </p>
              </div>
              <button
                type="button"
                aria-label={`${item.title} karşılaştırmadan kaldır`}
                onClick={() => removeCompare(item.id)}
                className="grid size-5 shrink-0 place-items-center rounded-full text-muted hover:bg-surface hover:text-fg"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={clearCompare}
            aria-label="Karşılaştırmayı temizle"
            className="h-9 px-2.5 text-muted hover:text-danger"
          >
            <Trash2 className="size-4" />
            <span className="hidden sm:inline">Temizle</span>
          </Button>
          <Link to="/karsilastir" className={buttonVariants({ size: "sm", className: "h-9 whitespace-nowrap" })}>
            <ArrowLeftRight className="size-4" /> Karşılaştır ({items.length})
          </Link>
        </div>
      </div>
    </aside>
  );
}
