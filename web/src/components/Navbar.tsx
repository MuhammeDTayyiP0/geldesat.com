import { signedInLink } from "@/lib/auth/login-link";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Bell,
  ChevronDown,
  Heart,
  LayoutGrid,
  MapPin,
  Menu,
  MessageCircle,
  Plus,
  Search,
  User,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { SignedIn, SignedOut } from "@/lib/auth/gates";
import { subscribeChatStream } from "@/lib/chat-stream";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { unreadCount } from "@/lib/server/social";
import { setUnread, useUnread } from "@/lib/unread-store";
import { LogoMark } from "@/components/brand/LogoMark";
import { cn } from "@/lib/utils";
import { MAIN_NAV_CATEGORIES } from "./navbar/nav-data";
import type { MegaCategory } from "./navbar/nav-data";
import { AutocompleteSearchBar } from "./navbar/SearchBar";

// Menus that only appear after a hover, a click or sign-in load on demand, so
// they stay out of the code every page downloads first.
const loadMegaMenu = () => import("./navbar/MegaMenu");
const MegaMenuOverlay = lazy(() => loadMegaMenu().then((m) => ({ default: m.MegaMenuOverlay })));
const AllCategoriesMegaMenu = lazy(() => loadMegaMenu().then((m) => ({ default: m.AllCategoriesMegaMenu })));
const MobileNavigationDrawer = lazy(() =>
  import("./navbar/MobileNavigationDrawer").then((m) => ({ default: m.MobileNavigationDrawer })),
);
const UserAccountDropdown = lazy(() =>
  import("./navbar/UserAccountDropdown").then((m) => ({ default: m.UserAccountDropdown })),
);

export interface NavbarProps {
  className?: string;
}

export function Navbar({ className }: NavbarProps) {
  const path = useRouterState({select: (s) => s.location.pathname});
  const hasSearch = path === "/" || path === "/search";
  const { user, isPending } = useCurrentUserState();
  const { messages: msgUnread, notifications: noteUnread } = useUnread();
  const [admin, setAdmin] = useState(false);

  // Mega menü hover kontrolü
  const [hoveredCategory, setHoveredCategory] = useState<MegaCategory | null>(null);
  const [allCategoriesHovered, setAllCategoriesHovered] = useState(false);
  const currentQuery = useRouterState({
    select: (s) => {
      const q = (s.location.search as { q?: unknown }).q;
      return typeof q === "string" || typeof q === "number" ? String(q) : "";
    },
  });
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const allCategoriesOpenedAtRef = useRef(0);

  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    };
  }, []);

  const closeMenusImmediate = useCallback(() => {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    setHoveredCategory(null);
    setAllCategoriesHovered(false);
  }, []);

  // Kategori şeridi taşıyorsa sağ kenarda solma efekti göster
  const stripRef = useRef<HTMLDivElement>(null);
  const [stripOverflows, setStripOverflows] = useState(false);
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const update = () => setStripOverflows(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, []);

  // Mobil drawer durumu (kodu ilk açılışta yüklenir, sonra kapanış animasyonu için mounted kalır)
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileDrawerLoaded, setMobileDrawerLoaded] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  // SSE ve unread yükleyici
  useEffect(() => {
    if (!user) {
      setUnread({ messages: 0, notifications: 0, deletionPurgeAt: null });
      setAdmin(false);
      return;
    }

    function fetchStats() {
      unreadCount()
        .then((c) => {
          setUnread({ messages: c.messages, notifications: c.notifications, deletionPurgeAt: c.deletionPurgeAt ?? null });
          setAdmin(c.admin);
        })
        .catch(() => undefined);
    }

    // One message fires several inbox events; they share a single request.
    let statsTimer: ReturnType<typeof setTimeout> | null = null;
    function loadStats() {
      if (statsTimer) clearTimeout(statsTimer);
      statsTimer = setTimeout(fetchStats, 400);
    }

    fetchStats();

    // The header owns the inbox side of the shared chat stream and re-broadcasts
    // it as a window event for the inbox page.
    const unsubscribe = subscribeChatStream((data) => {
      if (data.type === "new_message") {
        // The chat being read does not add to the badge.
        if (window.location.pathname !== `/mesajlar/${String(data.conversationId)}`) setUnread((prev) => ({ ...prev, messages: prev.messages + 1 }));
        window.dispatchEvent(new CustomEvent("geldesat:inbox", { detail: data }));
      } else if (data.type === "read_update" || data.type === "inbox_ping" || data.type === "stream_resumed") {
        loadStats();
        window.dispatchEvent(new CustomEvent("geldesat:inbox", { detail: data }));
      } else if (data.type === "notification") {
        loadStats();
      }
    });
    window.addEventListener("geldesat:inbox", loadStats);
    // The chat stream pushes changes; this only catches what it may have missed.
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") loadStats();
    }, 60000);

    return () => {
      unsubscribe();
      if (statsTimer) clearTimeout(statsTimer);
      window.removeEventListener("geldesat:inbox", loadStats);
      window.clearInterval(tick);
    };
  }, [user]);

  // Mega menü için yumuşak hover gecikmesi
  function handleCategoryMouseEnter(cat: MegaCategory) {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    setAllCategoriesHovered(false);
    setHoveredCategory(cat);
  }

  function handleCategoryMouseLeave() {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    hoverTimeoutRef.current = setTimeout(() => {
      setHoveredCategory(null);
    }, 150);
  }

  function handleAllCategoriesMouseEnter() {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    allCategoriesOpenedAtRef.current = Date.now();
    setHoveredCategory(null);
    setAllCategoriesHovered(true);
  }

  // Şeritten ve açılan panelden tamamen çıkınca (örn. üst navbara) her iki menüyü de kapat
  function handleStripMouseLeave() {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    hoverTimeoutRef.current = setTimeout(() => {
      setHoveredCategory(null);
      setAllCategoriesHovered(false);
    }, 150);
  }

  return (
    <header className={cn("site-header sticky top-0 z-40 w-full bg-surface shadow-xs", className)}>
      {/* =========================================================================
          KATMAN 1: ÜST KATMAN (Logo, Arama, Mesajlar, Favoriler, Profil, İlan Ver)
          ========================================================================= */}
      <div className="relative z-20 border-b border-border bg-surface/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          {/* Sol: Hamburger Butonu (Mobil) + Logo */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setMobileDrawerLoaded(true);
                setMobileDrawerOpen(true);
              }}
              className="grid size-10 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg md:hidden"
              aria-label="Menüyü Aç"
              aria-expanded={mobileDrawerOpen}
            >
              <Menu className="size-6" />
            </button>

            <Link to="/" className="flex items-center gap-2 group">
              <LogoMark className="size-8 text-brand transition-transform group-hover:scale-105" />
              <span className="text-xl font-bold tracking-tight text-brand">GeldeSat</span>
            </Link>
          </div>

          {/* Orta: Arama Çubuğu (Masaüstünde Geniş Autocomplete, Mobilde Buton) */}
          <div className="hidden min-w-0 md:flex flex-1 max-w-2xl lg:mx-4">
            <AutocompleteSearchBar initialQuery={currentQuery} />
          </div>

          {/* Sağ: İkonlar, Giriş/Profil ve İlan Ver Butonu */}
          <div className="flex items-center gap-1 sm:gap-2">
            {/* Mobilde Arama Açma Butonu */}
            <button
              type="button"
              onClick={() => setMobileSearchOpen((prev) => !prev)}
              className={cn(
                "grid size-10 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg md:hidden transition-colors",
                hasSearch && "hidden",
                mobileSearchOpen && "bg-elevated text-primary",
              )}
              aria-label="Arama Yap"
              aria-expanded={mobileSearchOpen}
            >
              <Search className="size-5" />
            </button>

            {/* Mobilde Harita Kısayolu */}
            <Link
              to="/harita"
              className="grid size-10 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg md:hidden transition-colors"
              aria-label="Haritada Ara"
            >
              <MapPin className="size-5" />
            </Link>

            {/* Mobilde Bildirimler (Giriş yapılmışsa rozetle) */}
            <SignedIn>
              <Link
                to="/bildirimler"
                className="relative grid size-10 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg md:hidden transition-colors"
                aria-label={noteUnread > 0 ? `Bildirimler (${noteUnread} yeni)` : "Bildirimler"}
              >
                <Bell className="size-5" />
                {noteUnread > 0 && (
                  <span className="absolute right-2 top-2 size-2 rounded-full bg-danger-solid ring-2 ring-surface" />
                )}
              </Link>
            </SignedIn>

            {/* Masaüstü Mesajlar (Mobilde alt barda olduğu için md:grid ile gösterilir) */}
            <Link
              {...signedInLink(Boolean(user), "/mesajlar")}
              className="relative hidden md:grid size-10 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg transition-colors"
              aria-label={msgUnread > 0 ? `Mesajlar (${msgUnread} okunmamış)` : "Mesajlar"}
            >
              <MessageCircle className={cn("size-5 transition-colors", msgUnread > 0 && "text-primary")} />
              {msgUnread > 0 && (
                <span className="absolute -top-0.5 -right-0.5">
                  <span className="absolute -inset-0.5 animate-ping rounded-full bg-primary-solid opacity-40" />
                  <span className="relative flex min-w-4.5 h-4.5 items-center justify-center rounded-full bg-primary-solid px-1 text-[10px] font-bold leading-none text-primary-fg tabular-nums shadow-xs">
                    {msgUnread > 99 ? "99+" : msgUnread}
                  </span>
                </span>
              )}
            </Link>

            {/* Masaüstü Favoriler */}
            <Link
              {...signedInLink(Boolean(user), "/favoriler")}
              className="hidden md:grid size-10 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg transition-colors"
              aria-label="Favorilerim"
            >
              <Heart className="size-5" />
            </Link>

            {/* Masaüstü Bildirimler */}
            <SignedIn>
              <Link
                to="/bildirimler"
                className="relative hidden md:grid size-10 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg transition-colors"
                aria-label={noteUnread > 0 ? `Bildirimler (${noteUnread} yeni)` : "Bildirimler"}
              >
                <Bell className="size-5" />
                {noteUnread > 0 && (
                  <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-danger-solid ring-2 ring-surface" />
                )}
              </Link>
            </SignedIn>

            {/* Masaüstü Kullanıcı Giriş / Profil Menüsü (Mobilde alt barda ve çekmecede vardır) */}
            <div className="hidden md:flex items-center">
              {isPending ? (
                <div className="h-9 w-20 animate-pulse rounded-lg bg-elevated" />
              ) : (
                <>
                  <SignedOut>
                    <Link
                      to="/login"
                      className="flex items-center gap-1.5 h-10 px-3 text-xs sm:text-sm font-semibold text-fg hover:text-primary hover:bg-elevated rounded-lg transition-colors"
                    >
                      <User className="size-4 text-muted" />
                      <span>Giriş Yap</span>
                    </Link>
                  </SignedOut>

                  <SignedIn>
                    <Suspense fallback={<div className="size-10" aria-hidden="true" />}>
                      <UserAccountDropdown admin={admin} />
                    </Suspense>
                  </SignedIn>
                </>
              )}
            </div>

            {/* Masaüstü "İlan Ver" Butonu (Mobilde alt barda ortada havada duran yuvarlak buton olduğu için md:flex) */}
            <Link
              to="/ilan-ver"
              className="ml-1 sm:ml-2 hidden md:flex items-center gap-1.5 h-10 px-3.5 sm:px-4.5 rounded-lg font-bold text-xs sm:text-sm text-primary-fg bg-primary-solid hover:bg-primary-solid/90 shadow-sm hover:shadow-md active:scale-95 transition-all duration-150"
            >
              <Plus className="size-4 stroke-[2.8]" />
              <span className="tracking-tight">İlan Ver</span>
            </Link>
          </div>
        </div>

        {/* Mobilde Arama Çubuğu Açıldığında Gösterilen Panel */}
        {!hasSearch && mobileSearchOpen && (
          <div className="p-3 border-t border-border bg-surface md:hidden animate-in fade-in-50 duration-150">
            <AutocompleteSearchBar initialQuery={currentQuery} onSearchSubmit={() => setMobileSearchOpen(false)} />
          </div>
        )}
      </div>

      {/* =========================================================================
          KATMAN 2: ALT KATMAN (Yatay Kategori Şeridi ve Hover Mega-Menü Desteği)
          ========================================================================= */}
      <nav
        aria-label="Ana kategoriler"
        onMouseLeave={handleStripMouseLeave}
        onPointerEnter={() => void loadMegaMenu()}
        className={cn("relative z-10 hidden border-b border-border/80 bg-surface/98 backdrop-blur-md",path !== "/" && "md:block")}
      >
        <div className="mx-auto flex h-11 max-w-6xl items-center px-4">
          {/* 1. "Tüm Kategoriler" Butonu */}
          <div
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") handleAllCategoriesMouseEnter();
            }}
            className="relative h-full flex items-center pr-3 border-r border-border/70"
          >
            <button
              type="button"
              aria-expanded={allCategoriesHovered}
              aria-haspopup="true"
              onClick={() => {
                if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
                setHoveredCategory(null);
                if (allCategoriesHovered && Date.now() - allCategoriesOpenedAtRef.current < 350) return;
                setAllCategoriesHovered((open) => !open);
              }}
              className={cn(
                "flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-bold transition-colors",
                allCategoriesHovered ? "bg-primary-solid text-primary-fg" : "text-fg hover:bg-elevated",
              )}
            >
              <LayoutGrid className="size-3.5" />
              <span>Tüm Kategoriler</span>
              <ChevronDown
                className={cn("size-3 transition-transform duration-150", allCategoriesHovered && "rotate-180")}
              />
            </button>
          </div>

          {/* 2. Yatay Kategori Linkleri */}
          <div className="relative flex-1 min-w-0 h-full">
          <div ref={stripRef} className="h-full flex items-center gap-1 overflow-x-auto no-scrollbar pl-2">
            {MAIN_NAV_CATEGORIES.map((cat) => {
              const isHovered = hoveredCategory?.id === cat.id;
              return (
                <div
                  key={cat.id}
                  onMouseEnter={() => handleCategoryMouseEnter(cat)}
                  className="relative h-full flex items-center"
                >
                  <Link
                    to="/category/$slug"
                    params={{ slug: cat.slug }}
                    aria-expanded={isHovered}
                    onClick={() => {
                      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
                      setHoveredCategory(null);
                      setAllCategoriesHovered(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        handleCategoryMouseEnter(cat);
                      } else if (e.key === "Escape") {
                        handleCategoryMouseLeave();
                      }
                    }}
                    className={cn(
                      "flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium whitespace-nowrap transition-colors",
                      isHovered ? "bg-elevated text-primary font-semibold shadow-2xs" : "text-muted hover:text-fg hover:bg-elevated/70",
                    )}
                  >
                    <cat.icon className={cn("size-3.5", isHovered ? "text-primary" : "text-muted")} />
                    <span>{cat.name}</span>
                    {cat.badge && (
                      <span className="ml-0.5 px-1.5 py-0.5 text-[10px] font-bold text-warn bg-warn/10 rounded-full">
                        {cat.badge}
                      </span>
                    )}
                  </Link>
                </div>
              );
            })}
          </div>
          {stripOverflows && (
            <div className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-surface to-transparent" />
          )}
          </div>

          {/* 3. Sağ Kısayollar (Harita, Vitrin vb.) */}
          <div className="flex items-center gap-2 pl-3 border-l border-border/70">
            <Link
              to="/harita"
              className="flex items-center gap-1 text-xs font-semibold text-muted hover:text-primary transition-colors py-1 px-2 rounded-md hover:bg-elevated"
            >
              <MapPin className="size-3.5 text-primary" />
              <span>Harita</span>
            </Link>
          </div>
        </div>

        {/* Hover Mega Menü Açılır Panelleri */}
        <Suspense fallback={null}>
          {allCategoriesHovered && <AllCategoriesMegaMenu onClose={closeMenusImmediate} />}
          {hoveredCategory && <MegaMenuOverlay activeCategory={hoveredCategory} onClose={closeMenusImmediate} />}
        </Suspense>
      </nav>

      {/* Mobil Hamburger Çekmecesi */}
      {mobileDrawerLoaded ? (
        <Suspense fallback={null}>
          <MobileNavigationDrawer
            isOpen={mobileDrawerOpen}
            onClose={() => setMobileDrawerOpen(false)}
            unreadMsgCount={msgUnread}
            unreadNoteCount={noteUnread}
            admin={admin}
          />
        </Suspense>
      ) : null}
    </header>
  );
}

// Geriye dönük uyumluluk için Header adı ile de export edilir
export { Navbar as Header };
