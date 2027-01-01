import {lazy, Suspense} from "react";
import { Navigation } from "./v2/Navigation";
import { WorkspaceContext } from "./workspace";
import { canVisit, scopeNames } from "@/lib/admin-access";
import { useFlag } from "@/lib/use-flag";
import { ErrorState, Spinner } from "./ui";
import { adminAccess } from "@/lib/server/admin/dashboard";
import * as Drawer from "@radix-ui/react-dialog";
import { useEffect, useState, type ReactNode } from "react";
import { getRouteApi, Link, useRouterState } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Command as CommandIcon,
  LogOut,
  Menu as MenuIcon,
  Monitor,
  Moon,
  PanelLeftClose,
  Search,
  Sun,
  X,
} from "lucide-react";
import { LogoMark } from "@/components/brand/LogoMark";
import { signOut } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { setThemePref, useThemePref, type ThemePref } from "@/lib/theme";
import type { RootLoaderData } from "@/lib/use-flag";
import { cn } from "@/lib/utils";
import { adminCounters } from "@/lib/server/admin/dashboard";
import { CategoryPickerDialog } from "./CategoryPickerDialog";
import { CommandPalette } from "./CommandPalette";
import { useSheets } from "./hooks";
import { CategoryPickerProvider, SheetProvider } from "./providers";
import { ListingSheetBody } from "./ListingSheet";
import { UserSheetBody } from "./UserSheet";
import { ADMIN_NAV, ALL_NAV_ITEMS } from "./nav";
import { Avatar, ConfirmProvider, Kbd, Sheet } from "./ui";

const root = getRouteApi("__root__");
const SIDEBAR_STORAGE_KEY = "admin:sidebar:collapsed";
const THEME_CYCLE: ThemePref[] = ["light", "dark", "system"];
const THEME_META: Record<ThemePref, { label: string; icon: typeof Sun }> = {
  light: { label: "Açık tema", icon: Sun },
  dark: { label: "Koyu tema", icon: Moon },
  system: { label: "Sistem teması", icon: Monitor },
};

/** Providers + chrome for every /admin screen. */
const Studio=lazy(()=>import("@/studio/Studio").then(m=>({default:m.Studio})));

export function AdminShell({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: 1 },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <ConfirmProvider>
        <CategoryPickerProvider render={(p) => <CategoryPickerDialog {...p} />}>
          <SheetProvider>
            <Chrome>{children}</Chrome>
          </SheetProvider>
        </CategoryPickerProvider>
      </ConfirmProvider>
    </QueryClientProvider>
  );
}

function Chrome({ children }: { children: ReactNode }) {
  const { user } = useCurrentUserState();
  const enabled = useFlag("admin_v2");
  const access = useQuery({
    queryKey: ["admin-access", user?.id],
    queryFn: () => adminAccess(),
    refetchInterval: 60000,
  });
  const scope = access.data;
  const pref = "gs:workspace:" + (user?.id ?? "");
  const [choice, setChoice] = useState(false);
  useEffect(() => {
    try {
      setChoice(localStorage.getItem(pref) === "v2");
    } catch {
      /* optional */
    }
  }, [pref]);
  const v2 = enabled && choice;
  function switchVersion(next: boolean) {
    setChoice(next);
    try {
      localStorage.setItem(pref, next ? "v2" : "v1");
    } catch {
      /* optional */
    }
  }
  if (!scope && access.error) return <ErrorState error={access.error} onRetry={() => void access.refetch()} />;
  if (!scope)
    return (
      <div className="grid min-h-dvh place-items-center">
        <Spinner />
      </div>
    );
  if (v2) return <Suspense fallback={<Spinner />}><Studio key={user?.id} scope={scope} exit={()=>switchVersion(false)} /></Suspense>;
  const versions = (
    <div
      role="group"
      aria-label="Panel sürümü"
      className="flex shrink-0 rounded-lg border border-border bg-elevated p-0.5 text-xs font-bold"
    >
      {[false, true].map((next) =>
        next && !enabled && scope === "owner" ? (
          <Link
            key="setup"
            to="/admin/ayarlar"
            search={{ panel: "admin_v2" }}
            title="V2 erişimini yapılandır"
            aria-label="V2 erişimini yapılandır"
            className="grid h-8 min-w-9 place-items-center rounded-md px-2 text-muted hover:text-primary"
          >
            V2
          </Link>
        ) : (
          <button
            key={String(next)}
            type="button"
            aria-pressed={v2 === next}
            disabled={next && !enabled}
            title={next && !enabled ? "Ayarlar → Özellik anahtarları → admin_v2" : "Panel sürümünü değiştir"}
            onClick={() => switchVersion(next)}
            className="h-8 min-w-9 rounded-md px-2 text-muted aria-pressed:bg-surface aria-pressed:text-primary aria-pressed:shadow-sm disabled:opacity-50"
          >
            {next ? "V2" : "V1"}
          </button>
        ),
      )}
    </div>
  );
  return <LegacyPanel versions={versions} scope={scope}>{children}</LegacyPanel>;
}

function LegacyPanel({children, versions, scope}: {children: ReactNode;versions: ReactNode;scope:import("@/lib/admin-access").Scope}) {
  const {user}=useCurrentUserState();
  const v2=false;
  const pathname = useRouterState({ select: (s) => s.location.pathname.replace(/\/+$/, "") || "/" });
  const theme = useThemePref((root.useLoaderData() as RootLoaderData | undefined)?.theme ?? "system");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1") setCollapsed(true);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage access errors
      }
      return next;
    });
  }

  function cycleTheme() {
    const idx = THEME_CYCLE.indexOf(theme);
    setThemePref(THEME_CYCLE[(idx + 1) % THEME_CYCLE.length]);
  }

  const ThemeIcon = THEME_META[theme].icon;

  const counters = useQuery({
    queryKey: ["admin", "counters"],
    queryFn: () => adminCounters(),
    refetchInterval: 25_000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => setMobileOpen(false), [pathname]);

  useEffect(() => {
    const mq = matchMedia("(min-width:1024px)");
    const close = () => setMobileOpen(false);
    mq.addEventListener("change", close);
    return () => mq.removeEventListener("change", close);
  }, []);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMobileOpen(false);
        setPaletteOpen((o) => !o);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const allowed = ALL_NAV_ITEMS.filter((i) => canVisit(scope, i.to));
  const content =
    !canVisit(scope, pathname) || (pathname === "/admin" && scope !== "owner" && scope !== "analyst") ? (
      <div className="mx-auto max-w-3xl py-10">
        <h1 className="mb-5 text-2xl font-semibold">{scopeNames[scope]} çalışma alanı</h1>
        <div className="grid gap-3 sm:grid-cols-2">
          {allowed.slice(1).map((i) => (
            <Link
              className="flex items-center gap-3 rounded-xl border border-border bg-surface p-5 hover:border-primary"
              key={i.to}
              to={i.to}
            >
              <i.icon className="size-5 text-primary" />
              {i.label}
            </Link>
          ))}
        </div>
      </div>
    ) : (
      children
    );
  const current =
    ALL_NAV_ITEMS.find((i) => i.to === pathname) ??
    ALL_NAV_ITEMS.find((i) => i.to !== "/admin" && pathname.startsWith(i.to));
  const badges = counters.data;

  const renderNav = (isCollapsed: boolean) => (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {ADMIN_NAV.filter((g) => g.items.some((i) => canVisit(scope, i.to))).map((group) => (
        <div key={group.group}>
          {!isCollapsed ? (
            <p className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-white/35">
              {group.group}
            </p>
          ) : null}
          <ul className="space-y-0.5">
            {group.items
              .filter((i) => canVisit(scope, i.to))
              .map((item) => {
                const active = item.to === "/admin" ? pathname === "/admin" : pathname.startsWith(item.to);
                const count = item.badge && badges ? badges[item.badge] : 0;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      title={isCollapsed ? item.label : undefined}
                      className={cn(
                        "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                        active ? "bg-white/12 text-white" : "text-white/65 hover:bg-white/6 hover:text-white",
                        isCollapsed && "justify-center px-0",
                      )}
                    >
                      <item.icon
                        className={cn(
                          "size-[18px] shrink-0",
                          active ? "text-white" : "text-white/50 group-hover:text-white/80",
                        )}
                      />
                      {!isCollapsed ? <span className="flex-1 truncate">{item.label}</span> : null}
                      {count ? (
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-px text-[10px] font-bold tabular-nums",
                            item.badge === "reports"
                              ? "bg-red-500 text-white"
                              : item.badge === "orders"
                                ? "bg-violet-500 text-white"
                                : "bg-amber-400 text-ink",
                            isCollapsed && "absolute right-1 top-0.5",
                          )}
                        >
                          {count > 99 ? "99+" : count}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const renderBrand = (isCollapsed: boolean) => (
    <div
      className={cn(
        "flex h-16 shrink-0 items-center gap-2.5 border-b border-white/8 px-4",
        isCollapsed && "justify-center px-0",
      )}
    >
      <span className="flex size-9 items-center justify-center rounded-xl bg-white">
        <LogoMark size={22} className="text-[#0a2342]" />
      </span>
      {!isCollapsed ? (
        <div className="min-w-0 leading-tight">
          <p className="text-sm font-bold text-white">GeldeSat</p>
          <p className="text-[11px] text-white/45">Yönetim konsolu</p>
        </div>
      ) : null}
    </div>
  );

  const renderFooter = (isCollapsed: boolean) => (
    <div className={cn("border-t border-white/8 p-3", isCollapsed && "px-2")}>
      <div
        className={cn(
          "flex items-center gap-2.5 rounded-lg px-2 py-1.5",
          isCollapsed && "flex-col justify-center gap-2 px-0",
        )}
      >
        <Avatar name={user?.displayName} src={user?.profileImageUrl} size={30} className="border-white/20" />
        {!isCollapsed ? (
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-xs font-semibold text-white">{user?.displayName ?? "Yönetici"}</p>
            <p className="truncate text-[11px] text-white/45">{user?.primaryEmail ?? ""}</p>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => void signOut("/")}
          title="Çıkış yap"
          aria-label="Çıkış yap"
          className="rounded-lg p-1.5 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
        >
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );

  return (
    <WorkspaceContext.Provider value={{ v2, scope }}>
      <div
        className={v2 ? "ws-root bg-bg text-fg" : "flex min-h-dvh bg-bg text-fg"}
        data-compact={collapsed}
        data-page={pathname.split("/")[2] ?? "home"}
      >
        {v2 ? (
          <Navigation
            path={pathname}
            badges={badges}
            compact={collapsed}
            toggle={toggleCollapsed}
            versions={versions}
            openSearch={() => setPaletteOpen(true)}
            theme={
              <button
                className="ws-icon grid"
                title={THEME_META[theme].label}
                aria-label={THEME_META[theme].label}
                onClick={cycleTheme}
              >
                <ThemeIcon size={17} />
              </button>
            }
          />
        ) : (
          <>
            {/* Desktop sidebar */}
            <aside
              className={cn(
                "sticky top-0 hidden h-dvh shrink-0 flex-col bg-[#0f1524] transition-[width] duration-200 lg:flex",
                collapsed ? "w-[68px]" : "w-64",
              )}
            >
              {renderBrand(collapsed)}
              {renderNav(collapsed)}
              {renderFooter(collapsed)}
            </aside>

            {/* Mobile drawer */}
            <Drawer.Root open={mobileOpen} onOpenChange={setMobileOpen}>
              <Drawer.Portal>
                <Drawer.Overlay className="fixed inset-0 z-50 bg-ink/50" />
                <Drawer.Content
                  aria-describedby={undefined}
                  className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-[#0f1524] shadow-2xl"
                >
                  <Drawer.Title className="sr-only">Yönetim menüsü</Drawer.Title>
                  <Drawer.Close aria-label="Kapat" className="absolute right-3 top-4 p-1.5 text-white">
                    <X className="size-5" />
                  </Drawer.Close>
                  {renderBrand(false)}
                  {renderNav(false)}
                  <div className="space-y-1 border-t border-white/8 px-3 pt-2">
                    <button
                      type="button"
                      onClick={cycleTheme}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium text-white/75 transition-colors hover:bg-white/8 hover:text-white"
                    >
                      <span>{THEME_META[theme].label}</span>
                      <ThemeIcon className="size-4" />
                    </button>
                    <a
                      href="/"
                      className="flex items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium text-white/75 transition-colors hover:bg-white/8 hover:text-white"
                    >
                      <span>Siteye git</span>
                      <ArrowUpRight className="size-4" />
                    </a>
                  </div>
                  {renderFooter(false)}
                </Drawer.Content>
              </Drawer.Portal>
            </Drawer.Root>
          </>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {!v2 && (
            <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b border-border bg-surface/90 px-4 backdrop-blur md:px-6">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-lg p-2 text-muted hover:bg-elevated hover:text-fg lg:hidden"
                aria-label="Menüyü aç"
              >
                <MenuIcon className="size-5" />
              </button>
              <button
                type="button"
                onClick={toggleCollapsed}
                className="hidden rounded-lg p-2 text-muted hover:bg-elevated hover:text-fg lg:block"
                aria-label={collapsed ? "Kenar çubuğunu genişlet" : "Kenar çubuğunu daralt"}
              >
                <PanelLeftClose className={cn("size-5 transition-transform", collapsed && "rotate-180")} />
              </button>
              <div className="hidden min-w-0 items-center gap-1.5 text-sm md:flex">
                <span className="text-muted">Yönetim</span>
                <span className="text-subtle">/</span>
                <span className="truncate font-semibold">{current?.label ?? "Kontrol paneli"}</span>
              </div>
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="ml-auto flex min-w-0 h-9 w-full max-w-sm items-center gap-2 rounded-lg border border-border bg-bg px-3 text-sm text-subtle transition-colors hover:border-primary/40 md:ml-6"
              >
                <Search className="size-4" />
                <span className="flex-1 truncate text-left">İlan, üye, kategori ara…</span>
                <span className="hidden items-center gap-0.5 sm:flex">
                  <Kbd>
                    <CommandIcon className="size-2.5" />
                  </Kbd>
                  <Kbd>K</Kbd>
                </span>
              </button>
              <button
                type="button"
                onClick={cycleTheme}
                title={THEME_META[theme].label}
                aria-label={THEME_META[theme].label}
                className="hidden rounded-lg p-2 text-muted hover:bg-elevated hover:text-fg md:inline-flex"
              >
                <ThemeIcon className="size-4" />
              </button>
              <a
                href="/"
                className="hidden shrink-0 items-center gap-1 rounded-lg px-2.5 py-2 text-sm font-medium text-muted hover:bg-elevated hover:text-fg md:inline-flex"
              >
                Siteye git <ArrowUpRight className="size-4" />
              </a>
              {versions}
            </header>
          )}
          <main className={v2 ? "ws-main" : "min-w-0 flex-1 px-4 py-5 md:px-6 md:py-6 xl:px-8"}>{content}</main>
        </div>

        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      </div>
      <SheetHost key={scope} />
    </WorkspaceContext.Provider>
  );
}

function SheetHost() {
  const { stack, back, close } = useSheets();
  const top = stack[stack.length - 1];
  return (
    <Sheet
      open={Boolean(top)}
      onOpenChange={(o) => {
        if (!o) {
          if (stack.length > 1) back();
          else close();
        }
      }}
      title={top?.type === "user" ? "Üye ayrıntıları" : "İlan ayrıntıları"}
    >
      {top ? (
        top.type === "listing" ? (
          <ListingSheetBody key={`l:${top.id}`} id={top.id} canGoBack={stack.length > 1} />
        ) : (
          <UserSheetBody key={`u:${top.id}`} id={top.id} canGoBack={stack.length > 1} />
        )
      ) : null}
    </Sheet>
  );
}
