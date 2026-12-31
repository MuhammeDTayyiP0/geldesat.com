import { Link, useNavigate } from "@tanstack/react-router";
import { Heart, ImageIcon, MapPin, Scale, Store } from "lucide-react";
import { useState } from "react";
import { cn, formatPrice, listingAge, listingHighlights } from "@/lib/utils";
import type { ListingCard as Listing } from "@/lib/server/helpers";
import { Badge } from "@/components/ui/badge";
import { toggleCompare, useCompareList } from "@/components/listing/CompareBar";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useFlag } from "@/lib/use-flag";
import { toggleFavorite } from "@/lib/server/social";
import { toast } from "sonner";
import { photoSrc, photoSrcSet } from "@/lib/images";
import { setFavorite, useFavoriteIds, useFavoritesHydrated } from "@/lib/favorites-store";

export function ListingCard({
  listing,
  variant = "grid",
  initialFavorite = false,
  priority = false,
  statusLabel,
  onFavoriteChange,
}: {
  listing: Listing;
  /** grid: responsive grid cell; list: horizontal row; rail: fixed-width card in a sideways row. */
  variant?: "grid" | "list" | "rail";
  initialFavorite?: boolean;
  /** Above the fold on load: fetch the photo right away instead of lazily. */
  priority?: boolean;
  statusLabel?: string;
  /** Called after the heart toggles, e.g. so the favorites page can drop the card. */
  onFavoriteChange?: (favorite: boolean) => void;
}) {
  const [favLoading, setFavLoading] = useState(false);
  const navigate = useNavigate();
  const { user } = useCurrentUserState();
  const favIds = useFavoriteIds(user?.id);
  const favHydrated = useFavoritesHydrated(user?.id);
  const fav = favHydrated ? favIds.has(listing.id) : initialFavorite;
  const compareOn = useFlag("ilan_karsilastirma");
  const compareList = useCompareList();
  const inCompare = compareOn && compareList.some((x) => x.id === listing.id);

  const img = listing.images[0];
  const featured =
    Boolean(listing.featured_until && new Date(listing.featured_until) > new Date()) ||
    Boolean(listing.boosts?.includes("VITRIN"));
  const acil = listing.boosts?.includes("ACIL");
  const kalin = listing.boosts?.includes("KALIN");
  const extra = listingHighlights(listing.attrs);
  const place = [listing.district, listing.city].filter(Boolean).join(", ");
  const prevPrice = listing.previous_price && listing.previous_price > listing.price ? listing.previous_price : null;
  const dropPct = prevPrice ? Math.round(((prevPrice - listing.price) / prevPrice) * 100) : 0;

  function handleCompare(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const res = toggleCompare({
      id: listing.id,
      title: listing.title,
      price: listing.price,
      currency: listing.currency,
      image: img ?? null,
    });
    if (res.full) toast.error("En fazla 4 ilanı karşılaştırabilirsiniz");
    else toast.success(res.added ? "Karşılaştırmaya eklendi" : "Karşılaştırmadan çıkarıldı");
  }

  function handleFav(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      toast.error("Favorilere eklemek için giriş yapın", {
        action: {
          label: "Giriş yap",
          onClick: () => {
            void navigate({ to: "/login", search: { redirect: window.location.pathname + window.location.search } });
          },
        },
      });
      return;
    }
    setFavLoading(true);
    toggleFavorite({ data: { listingId: listing.id } })
      .then((res) => {
        setFavorite(listing.id, res.favorite);
        onFavoriteChange?.(res.favorite);
        toast.success(res.favorite ? "İlan favorilerinize eklendi" : "İlan favorilerinizden çıkarıldı");
      })
      .catch(() => {
        toast.error("İşlem gerçekleştirilemedi");
      })
      .finally(() => setFavLoading(false));
  }

  const media = (
    <div
      className={
        variant === "list"
          ? "relative w-[128px] shrink-0 self-stretch overflow-hidden bg-elevated sm:w-[200px]"
          : "relative aspect-[4/3] w-full overflow-hidden bg-elevated"
      }
    >
      {img ? (
        <img
          src={photoSrc(img, 480)}
          srcSet={photoSrcSet(img, [240, 480, 800])}
          sizes={
            variant === "list"
              ? "(min-width: 640px) 200px, 128px"
              : variant === "rail"
                ? "222px"
                : "(min-width: 1024px) 300px, (min-width: 640px) 33vw, 50vw"
          }
          alt={listing.title}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center px-2 text-center">
          <div>
            <ImageIcon className="mx-auto size-6 text-subtle sm:size-8" />
            <p className="mt-1 line-clamp-1 text-[11px] font-medium text-muted sm:text-xs">
              {listing.category_name || "Fotoğraf yok"}
            </p>
          </div>
        </div>
      )}
      {!statusLabel && (featured || acil) ? (
        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          {acil ? (
            <Badge tone="urgent" className="px-1.5 py-0.5 text-[10px] tracking-wide">
              ACİL
            </Badge>
          ) : null}
          {!acil && featured && variant !== "list" ? (
            <Badge
              tone="primary"
              className="bg-surface/90 px-1.5 py-0.5 text-[10px] font-bold tracking-wide backdrop-blur-xs"
            >
              VİTRİN
            </Badge>
          ) : null}
        </div>
      ) : null}
      {compareOn && !statusLabel ? (
        <button
          type="button"
          onClick={handleCompare}
          aria-pressed={inCompare}
          aria-label={inCompare ? "Karşılaştırmadan çıkar" : "Karşılaştır"}
          title={inCompare ? "Karşılaştırmadan çıkar" : "Karşılaştır"}
          className={cn(
            "absolute left-1 bottom-1 z-10 grid size-10 place-items-center rounded-full backdrop-blur-xs transition-colors",
            inCompare ? "bg-primary-solid text-primary-fg" : "bg-black/65 text-white hover:bg-black/90",
          )}
        >
          <Scale className="size-4" />
        </button>
      ) : null}
      <button
        type="button"
        onClick={handleFav}
        disabled={favLoading}
        aria-pressed={fav}
        aria-label={fav ? "Favorilerden çıkar" : "Favoriye ekle"}
        className="absolute right-1 top-1 z-10 grid size-10 place-items-center rounded-full bg-surface/95 shadow-card transition-transform hover:scale-110 active:scale-95"
      >
        <Heart
          className={cn("size-[18px]", fav ? "fill-[#f04438] text-[#f04438]" : "fill-transparent text-brand")}
          strokeWidth={2.2}
        />
      </button>
      {statusLabel ? (
        <span className="absolute bottom-2 left-2 right-2">
          <Badge tone="warn">{statusLabel}</Badge>
        </span>
      ) : listing.images.length > 1 ? (
        <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums backdrop-blur-xs">
          <ImageIcon className="size-3" />
          1/{listing.images.length}
        </span>
      ) : null}
    </div>
  );

  const body = (
    <div className={cn("flex min-w-0 flex-1 flex-col gap-1 p-2.5 sm:p-3", variant === "list" && "sm:p-4")}>
      <div className="flex flex-wrap items-baseline gap-1.5">
        <p className="max-w-full break-words text-[clamp(16px,11cqw,20px)] font-bold leading-tight tracking-tight text-primary tabular-nums">
          {formatPrice(listing.price, listing.currency)}
        </p>
        {prevPrice ? (
          <>
            <span className="text-xs text-muted line-through tabular-nums">{formatPrice(prevPrice, listing.currency)}</span>
            {dropPct >= 1 ? (
              <span className="rounded bg-ok/12 px-1 py-0.5 text-[10px] font-bold text-ok tabular-nums">-%{dropPct}</span>
            ) : null}
          </>
        ) : null}
      </div>
      <h3
        className={cn(
          "line-clamp-2 min-h-[2.5em] text-sm leading-snug text-fg group-hover:text-primary sm:text-[15px]",
          kalin ? "font-bold" : "font-medium",
        )}
      >
        {listing.title}
      </h3>
      {extra.length ? <p className="line-clamp-2 text-xs leading-5 text-muted">{extra.join(" · ")}</p> : null}
      {listing.store_name ? (
        <p className="inline-flex min-w-0 items-center gap-1 text-xs font-medium text-primary">
          <Store className="size-3 shrink-0" />
          <span className="truncate">{listing.store_name}</span>
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap items-center gap-1 pt-1 text-xs text-muted">
        <span className="flex min-w-0 basis-full items-center gap-1 @min-[240px]:flex-1">
          {place ? <MapPin className="size-3 shrink-0" /> : null}
          <span className="truncate">{place || listing.category_name || ""}</span>
        </span>
        {listing.distance_km != null ? (
          <span className="shrink-0 rounded bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-muted tabular-nums">
            {listing.distance_km < 1 ? "<1" : listing.distance_km} km
          </span>
        ) : null}
        {variant !== "rail" ? (
          <span className="shrink-0" suppressHydrationWarning>
            {listingAge(listing.created_at)}
          </span>
        ) : null}
      </div>
    </div>
  );

  // The heart is a button, so it cannot sit inside the card's link; the link
  // covers the card from behind it instead.
  return (
    <div
      className={cn(
        "group @container relative flex min-w-0 overflow-hidden rounded-2xl focus-within:ring-2 focus-within:ring-primary border border-border bg-surface transition-[box-shadow,transform,border-color] duration-150 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lift",
        variant === "list" ? "min-h-[110px] flex-row" : "flex-col",
        variant === "rail" && "w-[176px] shrink-0 snap-start sm:w-[222px]",
        acil && variant === "list" && "border-urgent",
      )}
    >
      <Link
        to="/ilan/$slug"
        params={{ slug: listing.slug }}
        aria-label={`${listing.title}, ${formatPrice(listing.price, listing.currency)}, ${place}`}
        className="absolute inset-0 z-[1] rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      />
      {media}
      {body}
    </div>
  );
}
