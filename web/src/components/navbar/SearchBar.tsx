import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronRight,
  Hash,
  History,
  LayoutGrid,
  MapPin,
  Search,
  TrendingUp,
  X,
} from "lucide-react";
import React, { useEffect, useId, useRef, useState } from "react";
import { autocompleteSuggestions } from "@/lib/server/catalog";
import { useNearbyCity } from "@/lib/nearby-city";
import { TURKEY_CITIES } from "@/lib/data/locations";
import { useFlag } from "@/lib/use-flag";
import { parseSearch } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { MAIN_NAV_CATEGORIES, POPULAR_SEARCH_TERMS, RECENT_SEARCHES_KEY } from "./nav-data";

type AutocompleteData = Awaited<ReturnType<typeof autocompleteSuggestions>>;

export function AutocompleteSearchBar({
  onSearchSubmit,
  initialQuery = "",
  className,
}: {
  onSearchSubmit?: () => void;
  initialQuery?: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const homepage = useRouterState({select: (s) => s.location.pathname === "/"});
  const discovery = useFlag("kesif_v2");
  const nearby = useNearbyCity();
  const citySearch = discovery && homepage;
  const existing = useRouterState({ select: (s) => s.location.pathname === "/search" ? s.location.search : null });
  const current = parseSearch(existing ?? {});
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const routeKey = useRouterState({
    select: (s) => `${s.location.pathname}:${String((s.location.search as { category?: unknown }).category ?? "")}`,
  });
  const urlCategory = useRouterState({
    select: (s) => {
      const cat = (s.location.search as { category?: unknown }).category;
      return typeof cat === "string" ? cat : "all";
    },
  });

  const [query, setQuery] = useState(initialQuery);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(urlCategory);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<AutocompleteData | null>(null);

  // Shows the search being looked at, like /search?q=araba.
  useEffect(() => setQuery(initialQuery), [initialQuery]);
  useEffect(() => {
    setSelectedCategory(urlCategory);
  }, [routeKey, urlCategory]);

  const trimmedQuery = query.trim();

  // Debounced live autocomplete suggestions (categories, cities, #İlan No)
  useEffect(() => {
    if (!isOpen || trimmedQuery.length === 0) {
      setSuggestions(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void autocompleteSuggestions({ data: { q: trimmedQuery } })
        .then((res) => {
          if (!cancelled) setSuggestions((res as AutocompleteData | null) ?? null);
        })
        .catch(() => {
          if (!cancelled) setSuggestions(null);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedQuery, isOpen]);

  // localStorage'dan geçmiş aramaları yükle
  useEffect(() => {
    try {
      const stored = localStorage.getItem(RECENT_SEARCHES_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) setRecentSearches(parsed.slice(0, 6));
      }
    } catch {
      // LocalStorage desteği yoksa sessizce devam et
    }
  }, []);

  // Tıklama dışı algılama (Click outside)
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function saveSearchTerm(term: string) {
    const trimmed = term.trim();
    if (!trimmed) return;
    try {
      const updated = [trimmed, ...recentSearches.filter((t) => t.toLowerCase() !== trimmed.toLowerCase())].slice(0, 8);
      setRecentSearches(updated);
      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  }

  function removeRecentSearch(termToRemove: string, e: React.MouseEvent) {
    e.stopPropagation();
    const updated = recentSearches.filter((t) => t !== termToRemove);
    setRecentSearches(updated);
    try {
      localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  }

  function clearAllRecentSearches(e: React.MouseEvent) {
    e.stopPropagation();
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // ignore
    }
  }

  function buildSearch(term: string, selection = selectedCategory) {
    const category = selection === "all" ? undefined : selection;
    const next = {
      ...current,
      ...(citySearch ? { city: nearby.city ?? undefined } : {}),
      q: term.trim() || undefined,
      category,
      page: undefined,
    };
    if (category === current.category) return next;
    return {
      ...next,
      attrs: undefined,
      minYear: undefined,
      maxYear: undefined,
      minKm: undefined,
      maxKm: undefined,
      minM2: undefined,
      maxM2: undefined,
    };
  }

  function executeSearch(searchTerm: string, categorySlug?: string) {
    const finalTerm = searchTerm.trim();
    if (finalTerm) saveSearchTerm(finalTerm);
    setIsOpen(false);
    onSearchSubmit?.();
    void navigate({ to: "/search", search: buildSearch(finalTerm, categorySlug) });
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    executeSearch(query);
  }

  // Dinamik öneriler: Kullanıcı yazarken eşleşen popüler kelimeler ve sunucu önerileri
  const trimmedQ = trimmedQuery.toLocaleLowerCase("tr");
  const filteredPopular = trimmedQ
    ? POPULAR_SEARCH_TERMS.filter((t) => t.toLocaleLowerCase("tr").includes(trimmedQ))
    : POPULAR_SEARCH_TERMS.slice(0, 6);
  const suggestedCategories = trimmedQ ? (suggestions?.categories ?? []).slice(0, 5) : [];
  const suggestedCities = trimmedQ ? (suggestions?.cities ?? []).slice(0, 4) : [];
  const directListing = trimmedQ ? (suggestions?.listing ?? null) : null;

  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      <form onSubmit={handleFormSubmit} className="relative flex w-full flex-wrap items-center">
        {citySearch && <label className="order-last mt-2 flex h-9 w-full items-center gap-1 text-sm font-medium text-primary md:order-first md:mr-2 md:mt-0 md:w-auto">
          <MapPin size={16} />
          <select aria-label="Aranacak şehir" value={nearby.city ?? ""} onChange={(e) => nearby.setCity(e.target.value || null)} className="h-full max-w-32 rounded-md bg-surface md:max-w-24">
            <option value="">Tüm Türkiye</option>
            {TURKEY_CITIES.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
        </label>}
        {/* Kategori Seçici Seçeneği (Opsiyonel Sol Filtre) */}
        <div className="relative hidden lg:flex items-center">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="h-10 max-w-36 truncate pl-3 pr-7 text-xs font-medium text-muted bg-elevated/60 hover:bg-elevated border-y border-l border-border rounded-l-lg appearance-none cursor-pointer focus:outline-hidden transition-colors"
            aria-label="Kategori filtresi"
          >
            <option value="all">Tüm kategoriler</option>
            {selectedCategory !== "all" && !MAIN_NAV_CATEGORIES.some((c) => c.slug === selectedCategory) ? (
              <option value={selectedCategory}>{selectedCategory.replaceAll("-", " ")}</option>
            ) : null}
            {MAIN_NAV_CATEGORIES.map((cat) => (
              <option key={cat.id} value={cat.slug}>
                {cat.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 size-3 text-muted" />
        </div>

        {/* Ana Arama Inputu */}
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={isOpen}
            aria-controls={listboxId}
            aria-autocomplete="list"
            enterKeyHint="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsOpen(true);
            }}
            onFocus={() => setIsOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setIsOpen(false);
                return;
              }
              if (e.key === "ArrowDown" && isOpen && dropdownRef.current) {
                const first = dropdownRef.current.querySelector<HTMLElement>("a[href], button");
                if (first) {
                  e.preventDefault();
                  first.focus();
                }
              }
            }}
            placeholder="Marka, model veya ilan no"
            autoComplete="off"
            aria-label="İlan arama"
            className={cn(
              "w-full h-11 md:h-10 pl-10 pr-10 text-base md:text-sm text-fg bg-surface border border-border transition-all duration-150 focus:outline-hidden focus:border-primary focus:ring-2 focus:ring-primary/20",
              "rounded-lg lg:rounded-l-none lg:rounded-r-lg",
              isOpen && "ring-2 ring-primary/20 border-primary shadow-xs",
            )}
          />
          {query.trim().length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-fg rounded-full transition-colors"
              aria-label="Aramayı temizle"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {/* Arama İkon Butonu (Görsel ve Hızlı Tetikleyici) */}
        <button
          type="submit"
          className="ml-2 flex items-center justify-center h-10 px-4 bg-primary-solid hover:bg-primary-solid/90 text-primary-fg text-sm font-semibold rounded-lg shadow-xs transition-all active:scale-95"
          aria-label="Ara"
        >
          <span>Ara</span>
        </button>
      </form>

      {/* Autocomplete Dropdown Paneli */}
      {isOpen && (
        <div
          ref={dropdownRef}
          id={listboxId}
          role="listbox"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setIsOpen(false);
              inputRef.current?.focus();
              return;
            }
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && dropdownRef.current) {
              const items = Array.from(dropdownRef.current.querySelectorAll<HTMLElement>("a[href], button"));
              const idx = items.indexOf(document.activeElement as HTMLElement);
              if (idx === -1) return;
              e.preventDefault();
              if (e.key === "ArrowDown") items[Math.min(idx + 1, items.length - 1)]?.focus();
              else if (idx === 0) inputRef.current?.focus();
              else items[idx - 1]?.focus();
            }
          }}
          className="absolute left-0 right-0 top-full mt-1.5 z-50 max-h-[70dvh] overflow-x-hidden overflow-y-auto bg-surface rounded-xl border border-border shadow-lift divide-y divide-border/60 animate-in fade-in-50 zoom-in-95 duration-100"
        >
          {/* 1. Canlı Arama Hedefleri (Kullanıcı bir şey yazıyorsa) */}
          {trimmedQuery.length > 0 && (
            <div className="p-2 bg-elevated/40 space-y-1">
              {directListing ? (
                <Link
                  to="/ilan/$slug"
                  params={{ slug: directListing.slug }}
                  onClick={() => {
                    setIsOpen(false);
                    onSearchSubmit?.();
                  }}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-sm text-left bg-primary/8 hover:bg-primary/14 rounded-lg transition-colors group"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Hash className="size-4 shrink-0 text-primary" />
                    <span className="shrink-0 rounded bg-primary-solid px-1.5 py-0.5 text-[11px] font-bold text-primary-fg tabular-nums">
                      #{directListing.listing_no}
                    </span>
                    <span className="truncate font-medium text-fg">{directListing.title}</span>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted group-hover:translate-x-0.5 transition-transform" />
                </Link>
              ) : null}

              <button
                type="button"
                onClick={() => executeSearch(query)}
                className="w-full flex items-center justify-between px-3 py-2 text-sm text-left font-medium text-primary hover:bg-surface rounded-lg transition-colors group"
              >
                <div className="flex items-center gap-2.5 truncate">
                  <Search className="size-4 shrink-0 text-primary" />
                  <span className="truncate">
                    &quot;<span className="font-semibold text-fg">{query}</span>&quot; ile ara
                  </span>
                </div>
                <ChevronRight className="size-4 shrink-0 text-muted group-hover:translate-x-0.5 transition-transform" />
              </button>

              {/* Kategori Bazlı Hızlı Arama Butonları */}
              <div className="flex flex-wrap gap-1.5 px-3 pt-0.5">
                <span className="text-[11px] text-muted font-medium self-center mr-1">Kategoride:</span>
                {["emlak", "vasita", "alisveris"].map((cSlug) => {
                  const cat = MAIN_NAV_CATEGORIES.find((c) => c.slug === cSlug);
                  if (!cat) return null;
                  return (
                    <button
                      key={cSlug}
                      type="button"
                      onClick={() => executeSearch(query, cat.slug)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-muted hover:text-primary bg-surface hover:bg-elevated border border-border rounded-md transition-colors"
                    >
                      <cat.icon className="size-3 text-muted" />
                      <span>{cat.name} içinde</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Eşleşen Kategoriler & İller (Sunucu Autocomplete) */}
          {(suggestedCategories.length > 0 || suggestedCities.length > 0) && (
            <div className="p-2 space-y-2">
              {suggestedCategories.length > 0 ? (
                <div>
                  <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Kategoriler</p>
                  <div className="space-y-0.5">
                    {suggestedCategories.map((cat) => (
                      <Link
                        key={cat.slug}
                        to="/category/$slug"
                        params={{ slug: cat.slug }}
                        onClick={() => {
                          setIsOpen(false);
                          onSearchSubmit?.();
                        }}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm text-fg hover:bg-elevated rounded-lg transition-colors"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <LayoutGrid className="size-3.5 shrink-0 text-primary" />
                          <span className="truncate">{cat.name}</span>
                        </span>
                        <span className="shrink-0 text-[11px] text-muted">Kategori</span>
                      </Link>
                    ))}
                  </div>
                </div>
              ) : null}

              {suggestedCities.length > 0 ? (
                <div>
                  <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Konumlar</p>
                  <div className="space-y-0.5">
                    {suggestedCities.map((city) => (
                      <Link
                        key={city}
                        to="/search"
                        search={{
                          ...buildSearch(current.q ?? ""),
                          city,
                          district: undefined,
                          neighborhood: undefined,
                          nearLat: undefined,
                          nearLng: undefined,
                          maxDistanceKm: undefined,
                        }}
                        onClick={() => {
                          setIsOpen(false);
                          onSearchSubmit?.();
                        }}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm text-fg hover:bg-elevated rounded-lg transition-colors"
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <MapPin className="size-3.5 shrink-0 text-primary" />
                          <span className="truncate">{city}</span>
                        </span>
                        <span className="shrink-0 text-[11px] text-muted">Şehir</span>
                      </Link>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* 2. Son Aramalar (LocalStorage'dan) */}
          {recentSearches.length > 0 && (
            <div className="p-2">
              <div className="flex items-center justify-between px-3 py-1.5 text-xs font-semibold text-muted">
                <div className="flex items-center gap-1.5">
                  <History className="size-3.5 text-muted" />
                  <span>Son Aramalar</span>
                </div>
                <button
                  type="button"
                  onClick={clearAllRecentSearches}
                  className="text-[11px] text-subtle hover:text-danger font-medium transition-colors"
                >
                  Tümünü Temizle
                </button>
              </div>
              <div className="mt-1 space-y-0.5">
                {recentSearches.map((term) => (
                  <div
                    key={term}
                    className="flex items-center justify-between gap-1 px-1.5 py-0.5 text-sm text-fg hover:bg-elevated rounded-lg transition-colors group"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setQuery(term);
                        executeSearch(term);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 truncate px-1.5 py-1.5 text-left"
                    >
                      <History className="size-3.5 text-subtle shrink-0 group-hover:text-primary" />
                      <span className="truncate">{term}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => removeRecentSearch(term, e)}
                      className="p-1.5 text-subtle hover:text-danger rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity"
                      aria-label={`${term} aramasını sil`}
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 3. Popüler ve Trend Aramalar */}
          <div className="p-2">
            <div className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-muted">
              <TrendingUp className="size-3.5 text-warn" />
              <span>Arama önerileri</span>
            </div>
            <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-0.5">
              {filteredPopular.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setQuery(term);
                    executeSearch(term);
                  }}
                  className="flex items-center gap-2.5 px-3 py-2 text-sm text-left text-fg hover:bg-elevated rounded-lg transition-colors group"
                >
                  <Search className="size-3.5 text-subtle shrink-0 group-hover:text-primary transition-colors" />
                  <span className="truncate">{term}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 4. Alt Kısım: Detaylı Arama Linki */}
          <div className="p-2 bg-elevated/40 flex items-center justify-between text-xs text-muted px-4 py-2.5">
            <span>Fiyat, konum ve diğer filtreler</span>
            <Link
              to="/search"
              search={buildSearch(query)}
              onClick={() => setIsOpen(false)}
              className="font-semibold text-primary hover:underline inline-flex items-center gap-1"
            >
              <span>Detaylı Arama</span>
              <ChevronRight className="size-3" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

