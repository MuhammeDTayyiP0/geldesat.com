import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUpRight, Bell, ChevronDown, ChevronRight, LogOut, Menu, PanelLeft, Pin, Search, X } from "lucide-react";
import { LogoMark } from "@/components/brand/LogoMark";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { signOut } from "@/lib/auth/client";
import { canVisit, scopeNames } from "@/lib/admin-access";
import type { adminCounters } from "@/lib/server/admin/dashboard";
import { ADMIN_NAV, ALL_NAV_ITEMS, type AdminNavItem } from "../nav";
import { Avatar, Menu as Popup } from "../ui";
import { useWorkspace } from "../workspace";
import "./workspace.css";

type Badges = Awaited<ReturnType<typeof adminCounters>>;
export function Navigation({
  path,
  badges,
  openSearch,
  theme,
  versions,
  compact,
  toggle,
}: {
  path: string;
  badges?: Badges;
  openSearch: () => void;
  theme: ReactNode;
  versions: ReactNode;
  compact: boolean;
  toggle: () => void;
}) {
  const { scope } = useWorkspace();
  const { user } = useCurrentUserState();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [pins, setPins] = useState<string[]>([]);
  const key = "gs:admin:pins:" + (user?.id ?? "");
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (Array.isArray(saved)) setPins(saved);
    } catch {
      /* optional preference */
    }
  }, [key]);
  useEffect(() => {
    setOpen(false);
  }, [path]);
  useEffect(() => {
    const mq = matchMedia("(min-width:1024px)");
    const close = () => setOpen(false);
    mq.addEventListener("change", close);
    return () => mq.removeEventListener("change", close);
  }, []);
  const visible = ALL_NAV_ITEMS.filter((i) => canVisit(scope, i.to));
  const current = visible.find((i) => i.to === path);
  const queues = visible.filter((i) => i.badge);
  const pending = queues.reduce((sum, i) => sum + (i.badge ? (badges?.[i.badge] ?? 0) : 0), 0);
  function pin(to: string) {
    const next = pins.includes(to) ? pins.filter((p) => p !== to) : [...pins, to];
    setPins(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* session only */
    }
  }
  function navItem(i: AdminNavItem, mini: boolean) {
    const count = i.badge && badges?.[i.badge];
    return (
      <Link
        key={i.to}
        to={i.to}
        onClick={() => setOpen(false)}
        title={i.label}
        aria-label={i.label}
        data-active={path === i.to}
        className="ws-item"
      >
        <i.icon size={17} />
        {!mini && (
          <>
            <span>{i.to === "/admin" ? "Genel bakış" : i.label}</span>
            {!!count && <b>{count}</b>}
          </>
        )}
      </Link>
    );
  }
  function sidebar(mini: boolean) {
    const favorites = visible.filter((i) => pins.includes(i.to));
    return (
      <>
        <div className="ws-logo">
          <LogoMark size={29} />
          {!mini && <span>GeldeSat</span>}
        </div>
        <nav aria-label="Yönetim bölümleri" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          {navItem(visible[0], mini)}
          {[{ group: "Sabitlenenler", items: favorites }, ...ADMIN_NAV.slice(1)].map((g) => {
            const items = g.items.filter((i) => canVisit(scope, i.to));
            if (!items.length || (mini && g.group === "Sabitlenenler")) return null;
            const expanded = mini || !hidden.includes(g.group);
            return (
              <section className="ws-group" key={g.group}>
                {!mini && (
                  <button
                    aria-expanded={expanded}
                    onClick={() => setHidden(expanded ? [...hidden, g.group] : hidden.filter((h) => h !== g.group))}
                  >
                    {g.group}
                    {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                )}
                {expanded && items.map((i) => navItem(i, mini))}
              </section>
            );
          })}
        </nav>
        <div className="ws-account">
          <Avatar name={user?.displayName} src={user?.profileImageUrl} size={32} />
          {!mini && (
            <div className="min-w-0 flex-1">
              <strong className="block truncate">{user?.displayName ?? "Yönetici"}</strong>
              <span className="text-xs text-muted">{scopeNames[scope]}</span>
            </div>
          )}
          <button aria-label="Çıkış yap" title="Çıkış yap" onClick={() => void signOut("/")}>
            <LogOut size={16} />
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <aside className="ws-sidebar hidden lg:flex">{sidebar(compact)}</aside>
      <header className="ws-top">
        <button className="ws-icon hidden lg:grid" aria-label="Menü genişliğini değiştir" onClick={toggle}>
          <PanelLeft size={18} />
        </button>
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger aria-label="Menüyü aç" className="ws-icon grid lg:hidden">
            <Menu size={19} />
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-xs" />
            <Dialog.Content aria-describedby={undefined} className="ws-sidebar ws-drawer flex">
              <Dialog.Title className="sr-only">Yönetim menüsü</Dialog.Title>
              <Dialog.Close className="ws-icon absolute top-4 right-3 grid" aria-label="Kapat">
                <X size={18} />
              </Dialog.Close>
              {sidebar(false)}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        <span className="hidden items-center gap-2 text-[13px] text-muted xl:flex">
          Yönetim <ChevronRight size={14} />
          <strong className="text-fg">{current?.label}</strong>
        </span>
        {current && (
          <button
            className="ws-icon hidden md:grid"
            aria-label="Sayfayı sabitle"
            title="Sayfayı sabitle"
            aria-pressed={pins.includes(path)}
            onClick={() => pin(path)}
          >
            <Pin size={16} />
          </button>
        )}
        <button className="ws-find" onClick={openSearch} aria-label="Hızlı arama">
          <Search size={17} />
          <span className="hidden sm:block">{scope === "owner" ? "İlan, üye veya sayfa ara" : "Sayfa ara"}</span>
          <kbd className="hidden md:block">Ctrl K</kbd>
        </button>
        {queues.length > 0 && (
          <Popup
            trigger={
              <button aria-label={pending + " bekleyen işlem"} className="ws-icon relative grid">
                <Bell size={18} />
                {pending > 0 && (
                  <i className="absolute top-1.5 right-1.5 size-2 rounded-full bg-danger ring-2 ring-surface" />
                )}
              </button>
            }
          >
            {queues.map((i) => (
              <Link
                key={i.to}
                to={i.to}
                search={
                  i.to === "/admin/magazalar"
                    ? { tab: "applications", status: "PENDING" }
                    : i.to === "/admin/finans"
                      ? { status: "PENDING" }
                      : {}
                }
                className="flex min-w-56 justify-between gap-6 rounded-lg px-3 py-2 hover:bg-elevated"
              >
                {i.label}
                <b>{i.badge ? (badges?.[i.badge] ?? "…") : null}</b>
              </Link>
            ))}
          </Popup>
        )}
        {theme}
        <a className="ws-icon hidden md:grid" href="/" aria-label="Siteye git" title="Siteye git">
          <ArrowUpRight size={18} />
        </a>
        {versions}
      </header>
    </>
  );
}
