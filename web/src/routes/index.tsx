import {usePrioritized} from "@/studio/view";
import {HomeOrder} from "@/studio/Public";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, Clock, LocateFixed, MapPin, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { homeListings, listCategoryRoots, searchCatalog, statsHome } from "@/lib/server/catalog";
import { myRecentListings } from "@/lib/server/social";
import type { ListingCard as Listing } from "@/lib/server/helpers";
import { ListingCard } from "@/components/listing/ListingCard";
import { CardGridSkeleton } from "@/components/listing/ListingGridSkeleton";
import { ListingRail } from "@/components/home/ListingRail";
import { categoryVisual } from "@/components/admin/categories/icons";
import { Button } from "@/components/ui/button";
import { AutocompleteSearchBar } from "@/components/navbar/SearchBar";
import { Showcase } from "@/components/home/Showcase";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { TURKEY_CITIES } from "@/lib/data/locations";
import { useNearbyCity } from "@/lib/nearby-city";
import { useFlag } from "@/lib/use-flag";
import { formatNumber } from "@/lib/utils";
import { DEFAULT_OG_IMAGE, jsonLd } from "@/lib/seo";

export const Route = createFileRoute("/")({
  loader: async () => {
    const [cats, rails, stats] = await Promise.all([listCategoryRoots(), homeListings(), statsHome()]);
    return { cats, rails, stats };
  },
  head: () => {
    const BASE = "https://www.geldesat.com";
    return {
      meta: [
        { title: "GeldeSat — Türkiye İlan Platformu | Ücretsiz İlan Ver" },
        { name: "description", content: "GeldeSat — Türkiye'nin ücretsiz ilan platformu. Emlak, vasıta, ikinci el eşya ve hizmet ilanlarını saniyeler içinde verin. Güvenli iletişim, anlık mesajlaşma." },
        { name: "robots", content: "index,follow" },
        { name: "keywords", content: "ücretsiz ilan, ikinci el, emlak ilanları, vasıta ilanları, sahibinden satılık, kiralık, GeldeSat" },
        // Open Graph
        { property: "og:site_name", content: "GeldeSat" },
        { property: "og:locale", content: "tr_TR" },
        { property: "og:type", content: "website" },
        { property: "og:url", content: BASE },
        { property: "og:title", content: "GeldeSat — Türkiye İlan Platformu" },
        { property: "og:description", content: "Emlak, vasıta ve ikinci el ilanlar. Ücretsiz ilan verin, güvenli alın satın." },
        { property: "og:image", content: DEFAULT_OG_IMAGE },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        // Twitter / X
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: "GeldeSat — Türkiye İlan Platformu" },
        { name: "twitter:description", content: "Emlak, vasıta ve ikinci el ilanlar. Ücretsiz ilan verin, güvenli alın satın." },
        { name: "twitter:image", content: DEFAULT_OG_IMAGE },
      ],
      links: [{ rel: "canonical", href: BASE }],
      scripts: [
        {
          type: "application/ld+json",
          children: jsonLd({
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: "GeldeSat",
            alternateName: "geldesat.com",
            url: BASE,
            inLanguage: "tr-TR",
            publisher: { "@type": "Organization", name: "GeldeSat", url: BASE },
            potentialAction: {
              "@type": "SearchAction",
              target: {
                "@type": "EntryPoint",
                urlTemplate: `${BASE}/search?q={search_term_string}`,
              },
              "query-input": "required name=search_term_string",
            },
          }),
        },
        {
          // HowTo — "İlan nasıl verilir?" zengin sonuçlara çıkar
          type: "application/ld+json",
          children: jsonLd({
            "@context": "https://schema.org",
            "@type": "HowTo",
            name: "GeldeSat'ta Ücretsiz İlan Nasıl Verilir?",
            description: "GeldeSat'ta birkaç adımda ücretsiz ilan verin, alıcılarla doğrudan buluşun.",
            step: [
              { "@type": "HowToStep", position: 1, name: "Üye Olun", text: "Ücretsiz hesap oluşturun veya Google ile giriş yapın." },
              { "@type": "HowToStep", position: 2, name: "İlan Verin", text: "'İlan Ver' butonuna tıklayın ve kategori seçin." },
              { "@type": "HowToStep", position: 3, name: "Fotoğraf Ekleyin", text: "Ürününüzün net fotoğraflarını yükleyin." },
              { "@type": "HowToStep", position: 4, name: "Yayınlayın", text: "Fiyatı ve açıklamayı girdikten sonra ilanınızı ücretsiz yayınlayın." },
            ],
          }),
        },
      ],
    };
  },

  component: Home,
});

function Home() {
  const { cats, rails, stats } = Route.useLoaderData();
  const fiyatDusenler = useFlag("fiyat_dususu_vitrini");
  const discovery = useFlag("kesif_v2");
  const { city } = useNearbyCity();
  const showcase = rails.featured.some((l) => l.images.length);
  return (
    <div className="mx-auto max-w-6xl px-4">
      <HomeOrder><section className="pt-4 sm:pt-6">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-brand sm:text-3xl">Ne arıyorsunuz?</h1>
          <p className="text-sm text-muted">
            {stats.listings > 0 ? `${formatNumber(stats.listings)} ilan${stats.cities ? ` · ${stats.cities} şehir` : ""}` : "Emlak, vasıta ve ikinci el ilanları"}
          </p>
        </div>
        <AutocompleteSearchBar className="z-30 md:hidden" />
      </section>

      <CategoryStrip roots={usePrioritized(cats.roots)} counts={cats.counts} />

      {discovery && showcase ? <Showcase title="Vitrin" items={rails.featured} /> : null}
      {discovery && city ? <NearbyRail /> : null}
      <ListingRail
        title="Acil satılık"
        subtitle="Sahibi hızlı satmak istiyor"
        items={rails.urgent}
        seeAll={{ to: "/search", search: { urgent: "1" } }}
      />
      {!discovery || !showcase ? <ListingRail title="Vitrin" items={rails.featured} seeAll={{ to: "/search", search: { featured: "1" } }} /> : null}
      {fiyatDusenler && rails.priceDropped?.length ? (
        <ListingRail
          title="Fiyatı düşenler"
          items={rails.priceDropped}
          seeAll={{ to: "/search", search: { priceDropped: "1" } }}
        />
      ) : null}
      {!discovery || !city ? <NearbyRail /> : null}
      <RecentRail />

      <LatestFeed initial={rails.latest} pages={rails.latestPages} /></HomeOrder>
    </div>
  );
}

function CategoryStrip({
  roots,
  counts,
}: {
  roots: { id: string; name: string; slug: string; icon: string | null }[];
  counts: Record<string, number>;
}) {
  return (
    <nav aria-label="Kategoriler" className="-mx-4 overflow-x-auto px-4 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <ul className="flex gap-1 sm:gap-2 lg:grid lg:grid-cols-10">
        {roots.map((c) => {
          const { icon: Icon, tint, darkTint } = categoryVisual(c.icon);
          return (
            <li key={c.id} className="shrink-0">
              <Link
                to="/category/$slug"
                params={{ slug: c.slug }}
                className="group flex w-[94px] hover:bg-surface flex-col items-center gap-1.5 rounded-xl p-1 text-center lg:w-full"
              >
                <span
                  className="category-chip-icon grid size-14 place-items-center rounded-[18px] transition-transform group-hover:-translate-y-0.5"
                  style={{ "--cat-tint": tint, "--cat-tint-dark": darkTint } as React.CSSProperties}
                >
                  <Icon className="size-[26px]" strokeWidth={1.9} />
                </span>
                <span className="line-clamp-3 w-full text-xs font-medium leading-tight text-fg">{c.name}</span>
                {counts[c.id] ? <span className="-mt-1 text-[11px] text-subtle">{formatNumber(counts[c.id])}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function NearbyRail() {
  const { city, hydrated, locating, locate, setCity } = useNearbyCity();
  const [items, setItems] = useState<Listing[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!city) return setItems(null);
    let alive = true;
    setItems(null);
    searchCatalog({ data: { city, limit: 12, page: 1, sort: "date_desc", skipCount: true } })
      .then((r) => alive && setItems(r.listings))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [city, attempt]);

  if (!hydrated) return null;

  if (city && failed) return <div className="my-4 flex flex-wrap items-center gap-3 text-sm" role="alert">
    {city} ilanları yüklenemedi.
    <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n+1)}>Tekrar dene</Button>
    <Button variant="ghost" size="sm" onClick={() => setCity(null)}>Şehri temizle</Button>
  </div>;
  const picker = (
    <select
      aria-label="Şehrinizi seçin"
      value={city ?? ""}
      onChange={(e) => {
        setCity(e.target.value || null);
        setPicking(false);
      }}
      className="h-10 min-w-32 flex-1 rounded-lg border border-border bg-surface px-2 text-sm sm:flex-none"
    >
      <option value="">Şehir seçin</option>
      {TURKEY_CITIES.map((c) => (
        <option key={c.id} value={c.name}>
          {c.name}
        </option>
      ))}
    </select>
  );

  if (!city) {
    return (
      <section className="py-3">
        <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-border bg-surface p-3.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <LocateFixed className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Yakınınızdaki ilanlar</p>
            <p className="text-xs text-muted">{locating ? "Konumunuz alınıyor…" : "Konumunuzu kullanın veya şehrinizi seçin"}</p>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Button size="sm" variant="outline" disabled={locating} onClick={() => void locate().then((err) => err && toast.error(err))}>
              <LocateFixed className="size-4" /> Konumumu kullan
            </Button>
            {picker}
          </div>
        </div>
      </section>
    );
  }

  return (
    <>
      <ListingRail
        title={`${city} civarında`}
        items={items}
        loading={items === null}
        seeAll={{ to: "/search", search: { city } }}
        action={
          picking ? (
            picker
          ) : (
            <button type="button" onClick={() => setPicking(true)} className="inline-flex min-h-10 items-center gap-1 text-sm text-muted hover:text-fg">
              <MapPin className="size-3.5" /> Şehri değiştir
            </button>
          )
        }
      />
      {items && items.length === 0 ? (
        <div className="flex flex-wrap items-center gap-2 py-3 text-sm text-muted">
          <MapPin className="size-4" /> {city} için henüz ilan yok.
          {picking ? (
            picker
          ) : (
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => setPicking(true)}>
              Şehri değiştir
            </button>
          )}
        </div>
      ) : null}
    </>
  );
}

/** The signed-in user's recently viewed listings that are still on the air. */
function RecentRail() {
  const { user } = useCurrentUserState();
  const [items, setItems] = useState<Listing[] | null>(null);

  useEffect(() => {
    if (!user) return setItems(null);
    let alive = true;
    myRecentListings()
      .then((rows) => alive && setItems(rows.filter((r) => r.live).slice(0, 12)))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [user]);

  if (!user || !items?.length) return null;
  return <ListingRail title="Son baktıklarınız" items={items} seeAll={{ to: "/son-bakilanlar" }} />;
}

function LatestFeed({ initial, pages }: { initial: Listing[]; pages: number }) {
  const [items, setItems] = useState(initial);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);

  async function more() {
    setBusy(true);
    try {
      const r = await searchCatalog({ data: { page: page + 1, limit: 24, sort: "newest" } });
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...r.listings.filter((x) => !seen.has(x.id))];
      });
      setPage(page + 1);
    } catch {
      toast.error("İlanlar yüklenemedi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="pb-10 pt-4">
      <h2 className="mb-2.5 text-xl font-bold tracking-tight sm:text-2xl">Yeni ilanlar</h2>
      {items.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-border bg-surface p-10 text-center">
          <Sparkles className="mx-auto size-7 text-subtle" />
          <p className="mt-2 font-medium">Henüz ilan yok</p>
          <p className="text-sm text-muted">İlk ilanı siz verin; ilan vermek ücretsiz.</p>
          <Link to="/ilan-ver" className="mt-3 inline-block text-sm font-medium text-primary hover:underline">
            İlan ver
          </Link>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {items.map((l, i) => (
              <ListingCard key={l.id} listing={l} priority={i < 4} />
            ))}
          </div>
          {busy ? <CardGridSkeleton count={4} className="mt-2.5 sm:mt-4 sm:grid-cols-3 lg:grid-cols-4" /> : null}
          {page < pages ? (
            <div className="mt-6 flex justify-center">
              <Button variant="outline" onClick={() => void more()} disabled={busy}>
                {busy ? "Yükleniyor…" : "Daha fazla ilan göster"}
              </Button>
            </div>
          ) : (
            <p className="mt-6 flex items-center justify-center gap-1.5 text-sm text-muted">
              <Clock className="size-4" /> Hepsini gördünüz ·
              <Link to="/search" className="inline-flex items-center font-medium text-primary hover:underline">
                Aramaya git <ChevronRight className="size-4" />
              </Link>
            </p>
          )}
        </>
      )}
    </section>
  );
}
