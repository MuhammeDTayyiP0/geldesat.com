import { createPortal } from "react-dom";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Search,
  Moon,
  Sun,
  PanelLeft,
  Menu,
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  Check,
  TriangleAlert,
  X,
  RefreshCw,
  ArrowRight,
  CornerDownLeft,
  PanelLeftOpen,
  House,
} from "lucide-react";
import { useCurrentUser } from "@/lib/auth/use-current-user";
import { scopeNames, type Scope } from "@/lib/admin-access";
import { adminCounters } from "@/lib/server/admin/dashboard";
import { kinds, type Kind } from "@/lib/studio-schema";
import { type Page, chapters, allowed, readPlace, pages, fold, rootKey, type Board } from "./core";
import { Context, type Notice, useSpace } from "./session";
import { Modal, Face, Empty } from "./widgets";
import { Chapter } from "./Chapter";
import { Home } from "./Home";
import "./studio.css";
const Manager = lazy(() => import("./Desk")),
  Composer = lazy(() => import("./Editor")),
  Tools = lazy(() => import("./Tools"));
type Counts = Awaited<ReturnType<typeof adminCounters>>;
const work = (c?: Counts): [Page, number][] => [
  ["pending", c?.pending ?? 0],
  ["reports", c?.reports ?? 0],
  ["orders", c?.orders ?? 0],
  ["applications", c?.storeApplications ?? 0],
];
function Brand() {
  return (
    <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
      <path fill="#8b6af9" d="M1 15Q1 10 6 8L23 1Q27 0 28 4L31 12L1 25Z" />
      <path fill="#6441ea" d="M2 19Q2 14 7 14H33Q38 14 38 19V33Q38 38 33 38H8Q2 38 2 32Z" />
      <path fill="#fff" d="M24 21a6.6 6.6 0 1 0 2.5 7H20v-4h11v2a11 11 0 1 1-4-8Z" />
      <circle cx="33" cy="9" r="5" fill="#ff9764" />
    </svg>
  );
}
function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* optional */
  }
}
export function Studio({ scope, exit }: { scope: Scope; exit: () => void }) {
  const user = useCurrentUser(),
    cache = useQueryClient();
  const name = user?.displayName || user?.primaryEmail?.split("@")[0] || "Yönetici";
  const links = useMemo(() => chapters(scope), [scope]);
  const [hash, setHash] = useState(() => location.hash),
    [night, dark] = useState(() =>
      stored("gsv-color")
        ? stored("gsv-color") === "night"
        : document.documentElement.dataset.theme === "dark",
    ),
    [compact, shrink] = useState(() => stored("gsv-rail") === "mini");
  const { page, term } = readPlace(scope, hash);
  const current = links.find((g) => g.items.includes(page))!;
  const [expanded, expand] = useState(current.title),
    [drawer, show] = useState<"nav" | "search" | "news" | null>(null);
  const [message, notify] = useState<Notice | null>(null),
    [prompt, ask] = useState<{ q: string; resolve: (accept: boolean) => void } | null>(null);
  const confirm = useCallback(
    (q: string) => new Promise<boolean>((resolve) => ask({ q, resolve })),
    [],
  );
  const top = useRef<HTMLElement>(null);
  const counters = useQuery({
    queryKey: [rootKey, "counts", scope],
    queryFn: () => adminCounters(),
    refetchInterval: 60000,
  });
  const todo = work(counters.data).filter(([id]) => allowed(scope, id));
  const total = todo.reduce((n, [, k]) => n + k, 0);
  const open = useCallback(
    (id: Page, query = "") => {
      if (!allowed(scope, id)) return;
      show(null);
      const h = "#v2/" + id + (query ? "/" + encodeURIComponent(query) : "");
      if (location.hash !== h) location.hash = h;
      setHash(h);
    },
    [scope],
  );
  useEffect(() => {
    const change = () => {
      setHash(location.hash);
      show(null);
    };
    const key = (e: KeyboardEvent) => {
      if (
        !prompt &&
        !document.querySelector(".gsv dialog[open]") &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        show("search");
      }
    };
    window.addEventListener("hashchange", change);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("keydown", key);
    };
  }, [prompt]);
  useEffect(() => {
    expand(current.title);
    window.scrollTo(0, 0);
    top.current?.focus({ preventScroll: true });
    document
      .querySelector(".gsv .sky-rail [aria-current=page]")
      ?.scrollIntoView({ block: "nearest" });
  }, [current.title, hash]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => notify(null), message.bad ? 7000 : 3400);
    return () => clearTimeout(t);
  }, [message]);
  function answer(ok: boolean) {
    prompt?.resolve(ok);
    ask(null);
  }
  function toggleRail() {
    remember("gsv-rail", compact ? "full" : "mini");
    shrink(!compact);
  }
  const nav = (
    <nav aria-label="Yönetim bölümleri">
      {links.map((group, i) => {
        const { items, title, icon: Icon, heading } = group,
          active = group === current,
          many = items.length > 1;
        const count = todo.filter(([id]) => items.includes(id)).reduce((n, [, v]) => n + v, 0);
        return (
          <div key={title} className={heading ? "sky-nav-group" : ""}>
            {heading && <span className="sky-divider">{heading}</span>}
            <button
              className={"sky-nav-item" + (active ? " active" : "")}
              aria-label={many ? title : pages[items[0]]}
              title={many ? title : pages[items[0]]}
              aria-expanded={many ? expanded === title : undefined}
              aria-current={active && !many ? "page" : undefined}
              onClick={() => {
                if (!many) return open(items[0]);
                if (compact && !drawer) {
                  toggleRail();
                  expand(title);
                } else expand(expanded === title ? "" : title);
              }}
            >
              <Icon />
              <span>{many ? title : pages[items[0]]}</span>
              {count > 0 && <em>{count}</em>}
              {many && <ChevronDown />}
            </button>
            {many && expanded === title && (
              <div className="sky-nav-child">
                {items.map((id) => (
                  <button
                    key={id}
                    aria-current={id === page ? "page" : undefined}
                    onClick={() => open(id)}
                  >
                    {pages[id]}
                  </button>
                ))}
              </div>
            )}
            {i === links.length - 1 && (
              <a
                className="sky-nav-item sky-visit"
                href="/"
                title="Siteyi aç"
                target="_blank"
                rel="noreferrer"
              >
                <ArrowUpRight />
                <span>Siteyi aç</span>
              </a>
            )}
          </div>
        );
      })}
    </nav>
  );
  return (
    <Context.Provider value={{ scope, open, confirm, notify, night }}>
      <div className={"gsv" + (compact ? " mini" : "")} data-sky={night ? "night" : "light"}>
        <aside className="sky-rail">
          <button
            className="sky-brand"
            aria-label="GeldeSat ana ekranı"
            onClick={() => open("home")}
          >
            <Brand />
            <span>GeldeSat</span>
          </button>
          {nav}
          <div className="sky-profile">
            <Face name={name} src={user?.profileImageUrl} />
            <div>
              <strong>{name}</strong>
              <small>{scopeNames[scope]}</small>
            </div>
          </div>
        </aside>
        <div className="sky-main">
          <header className="sky-bar">
            <button
              className="sky-icon sky-desktop"
              title={compact ? "Menüyü genişlet" : "Menüyü daralt"}
              onClick={toggleRail}
            >
              {compact ? <PanelLeftOpen /> : <PanelLeft />}
            </button>
            <button className="sky-icon sky-mobile" aria-label="Menü" onClick={() => show("nav")}>
              <Menu />
            </button>
            <div className="sky-crumb">
              <button onClick={() => open("home")} aria-label="Başlangıç">
                <House />
              </button>
              <ChevronRight />
              {pages[page]}
            </div>
            <button className="sky-finder" aria-label="Panelde ara" onClick={() => show("search")}>
              <Search />
              <span>Panelde ara</span>
              <kbd>Ctrl K</kbd>
            </button>
            <button
              className="sky-icon sky-refresh"
              title="Verileri yenile"
              onClick={async () => {
                await cache.invalidateQueries({ queryKey: [rootKey] });
                notify({ text: "Veriler yeniden istendi." });
              }}
            >
              <RefreshCw className={counters.isFetching ? "sky-spin" : ""} />
            </button>
            <button
              className="sky-icon"
              aria-label={night ? "Açık tema" : "Koyu tema"}
              onClick={() => {
                dark(!night);
                remember("gsv-color", night ? "light" : "night");
              }}
            >
              {night ? <Sun /> : <Moon />}
            </button>
            <button
              className="sky-icon sky-bell"
              aria-label={"Bekleyen işler, " + total}
              onClick={() => show("news")}
            >
              <Bell />
              {total > 0 && <i />}
            </button>
            <div className="sky-version" role="group" aria-label="Panel sürümü">
              <button
                onClick={() => {
                  history.replaceState(history.state, "", location.pathname + location.search);
                  exit();
                }}
              >
                V1
              </button>
              <span>V2</span>
            </div>
          </header>
          <main className="sky-content" ref={top} tabIndex={-1}>
            {page !== "home" && <Chapter section={current} page={page} />}
            <Suspense
              key={hash}
              fallback={
                <div className="sky-loading" role="status">
                  Ekran hazırlanıyor…
                </div>
              }
            >
              {page === "home" ? (
                <Home name={name} counts={todo} groups={links} />
              ) : kinds.includes(page as Kind) ? (
                <Composer kind={page as Kind} term={term} />
              ) : [
                  "insights",
                  "broadcast",
                  "site",
                  "mobile",
                  "ota",
                  "moderation",
                  "system",
                  "flags",
                  "runs",
                ].includes(page) ? (
                <Tools page={page} />
              ) : (
                <Manager page={page as Board} term={term} />
              )}
            </Suspense>
          </main>
        </div>
        {drawer === "nav" && (
          <Modal name="GeldeSat" side close={() => show(null)}>
            {nav}
          </Modal>
        )}
        {drawer === "search" && <Find close={() => show(null)} />}
        {drawer === "news" && (
          <Modal name="Bekleyen işler" side close={() => show(null)}>
            <div className="sky-pad">
              {counters.error ? (
                <button className="sky-btn" onClick={() => counters.refetch()}>
                  Tekrar dene
                </button>
              ) : !total ? (
                <Empty>Bekleyen iş yok.</Empty>
              ) : (
                todo
                  .filter(([, n]) => n)
                  .map(([id, n]) => (
                    <button className="sky-jump" key={id} onClick={() => open(id)}>
                      {pages[id]}
                      <b>{n}</b>
                      <ArrowRight />
                    </button>
                  ))
              )}
            </div>
          </Modal>
        )}
        {prompt && (
          <Modal name="İşlemi onayla" compact close={() => answer(false)}>
            <div className="sky-pad">
              <p>{prompt.q}</p>
              <div className="sky-actions">
                <button className="sky-btn" onClick={() => answer(false)}>
                  Vazgeç
                </button>
                <button className="sky-btn fill" onClick={() => answer(true)}>
                  Onayla
                </button>
              </div>
            </div>
          </Modal>
        )}
        {message &&
          createPortal(
            <div className="sky-toast" role={message.bad ? "alert" : "status"}>
              {message.bad ? <TriangleAlert /> : <Check />}
              {message.text}
              <button onClick={() => notify(null)} aria-label="Kapat">
                <X />
              </button>
            </div>,
            (message.bad && document.querySelector(".gsv dialog[open]")) ||
              top.current ||
              document.body,
          )}
      </div>
    </Context.Provider>
  );
}
function Find({ close }: { close: () => void }) {
  const { open, scope } = useSpace();
  const [term, search] = useState(""),
    [pos, select] = useState(0);
  const ref = useRef<HTMLInputElement>(null),
    box = useRef<HTMLDivElement>(null);
  const q = term.trim();
  const results = chapters(scope).flatMap((g) =>
    g.items.map((id) => ({ id, icon: g.icon, copy: pages[id], from: g.title, query: "" })),
  );
  const hits = [
    ...results
      .filter((a) => q && ["listings", "users", "stores"].includes(a.id))
      .map((a) => ({ ...a, query: q, copy: a.copy + " içinde “" + q + "”" })),
    ...results.filter((a) => fold(a.copy + " " + a.from).includes(fold(q))),
  ];
  useEffect(() => {
    ref.current?.focus();
  }, []);
  useEffect(() => {
    box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [pos]);
  return (
    <Modal name="Panelde ara" close={close}>
      <div className="sky-search-field">
        <Search />
        <input
          ref={ref}
          type="search"
          placeholder="İşlem, ilan numarası veya üye adı"
          aria-label="Ara"
          maxLength={100}
          value={term}
          onChange={(e) => {
            search(e.target.value);
            select(0);
          }}
          onKeyDown={(e) => {
            if (!hits.length) return;
            if (e.key === "Enter") open(hits[pos].id, hits[pos].query);
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              select((pos + (e.key === "ArrowUp" ? -1 : 1) + hits.length) % hits.length);
            }
          }}
        />
      </div>
      <div ref={box} className="sky-hits" role="listbox">
        {hits.map(({ id, copy, icon: Icon, from, query }, i) => (
          <button
            role="option"
            key={id + query}
            aria-selected={i === pos}
            onClick={() => open(id, query)}
          >
            <Icon />
            <span>{copy}</span>
            <small>{from}</small>
            {i === pos && <CornerDownLeft />}
          </button>
        ))}
        {!hits.length && <Empty>Aramanızla eşleşen işlem yok.</Empty>}
      </div>
    </Modal>
  );
}
