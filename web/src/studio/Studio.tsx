import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ArrowRight,
  ChartNoAxesCombined,
  Columns3,
  Search,
  ShieldCheck,
  Store,
  PanelsTopLeft,
  Cog,
  RefreshCw,
  X,
  Command,
  LayoutGrid,
  House,
  ChevronRight,
  Radio,
} from "lucide-react";
import { AreaChart, Area, ResponsiveContainer, CartesianGrid, XAxis, Tooltip } from "recharts";
import { permitted, scopeNames, type Scope, type Grant } from "@/lib/admin-access";
import { adminDashboard } from "@/lib/server/admin/dashboard";
import { labels, kinds, type Kind } from "@/lib/studio-schema";
import { go, Session, State, fmt, date } from "./core";
import "./studio.css";
const Editor = lazy(() => import("./Editor"));
const Desk = lazy(() => import("./Desk"));
const Tools = lazy(() => import("./Tools"));
const groups = [
  {
    name: "Bugün",
    Icon: House,
    items: {
      home: "Genel bakış",
      insights: "Kitle ve aramalar",
      audit: "İşlem geçmişi",
      runs: "Uyarılar",
    },
  },
  {
    name: "İncele",
    Icon: ShieldCheck,
    items: {
      pending: "Yayın bekleyenler",
      risks: "Risk radarı",
      reports: "Şikâyet dosyaları",
      reviews: "Puan ve yorumlar",
      trash: "Çöp kutusu",
      risk: labels.risk,
    },
  },
  {
    name: "Üyeler",
    Icon: Columns3,
    items: {
      users: "Üye dosyaları",
      inbox: "Destek kutusu",
      reply: labels.reply,
      restriction: labels.restriction,
      limit: labels.limit,
      broadcast: "Bildirim gönder",
      mail: labels.mail,
    },
  },
  {
    name: "Pazar",
    Icon: Store,
    items: {
      listings: "Tüm ilanlar",
      stores: "Mağazalar",
      applications: "Başvurular",
      orders: "Havaleler",
      ledger: "Kredi hareketleri",
      package: labels.package,
      plan: labels.plan,
      coupon: labels.coupon,
      refund: labels.refund,
    },
  },
  {
    name: "Yayın",
    Icon: PanelsTopLeft,
    items: {
      layout: labels.layout,
      banner: labels.banner,
      ad: labels.ad,
      campaign: labels.campaign,
      brand: labels.brand,
      seo: labels.seo,
      pages: "Metinler",
      categories: "Kategoriler",
      attributes: "İlan alanları",
    },
  },
  {
    name: "Kontrol",
    Icon: Cog,
    items: {
      flags: "Özellik anahtarları",
      site: "İletişim ve banka",
      mobile: "Mobil uygulama",
      ota: "Sürüm dağıtımı",
      system: "Sistem durumu",
      moderation: "İlan onayı",
      policy: labels.policy,
      word: labels.word,
      automatic: labels.automatic,
      maintenance: labels.maintenance,
      backup: labels.backup,
    },
  },
];
const rights: Record<string, Grant> = {
  insights: "dashboard",
  pending: "moderation",
  risks: "moderation",
  reports: "moderation",
  reviews: "moderation",
  trash: "moderation",
  listings: "moderation",
  users: "userRead",
  inbox: "support",
  orders: "finance",
  ledger: "finance",
  categories: "catalog",
  attributes: "catalog",
  pages: "catalog",
  ota: "technical",
  system: "technical",
};
const tools = [
  "insights",
  "runs",
  "broadcast",
  "flags",
  "site",
  "mobile",
  "ota",
  "system",
  "moderation",
];
const route = () => (typeof location === "undefined" ? "" : location.hash);
export function Studio({ scope, exit }: { scope: Scope; exit: () => void }) {
  const [hash, set] = useState(route),
    [q, search] = useState(""),
    [group, chooseGroup] = useState(""),
    [note, flash] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const apps = groups.flatMap((g, i) =>
    Object.entries(g.items)
      .filter(([id]) => id === "home" || permitted(scope, rights[id] ?? "owner"))
      .map(([id, name]) => ({ id, name, group: g.name, i, Icon: g.Icon })),
  );
  const [, raw, query] = hash.split("/");
  const app = apps.find((a) => a.id === raw) ?? apps[0];
  const { id } = app;
  let term = "";
  try {
    term = decodeURIComponent(query || "");
  } catch {
    term = "";
  }
  function open() {
    chooseGroup("");
    search("");
    if (!dialog.current?.open) dialog.current?.showModal();
    input.current?.focus();
  }
  function leave() {
    dialog.current?.close();
    search("");
  }
  useEffect(() => {
    const change = () => {
      set(route());
      window.scrollTo(0, 0);
      leave();
    };
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("hashchange", change);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    if (note) {
      const t = setTimeout(() => flash(""), 4200);
      return () => clearTimeout(t);
    }
  }, [note]);
  const results = apps.filter(
    (a) =>
      (!group || group === a.group) &&
      (a.name + " " + a.group).toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr")),
  );
  const shortcuts = apps.filter(
    (a) =>
      a.id !== "home" &&
      [
        "pending",
        "users",
        "orders",
        "inbox",
        "listings",
        "flags",
        "risks",
        "system",
        "ota",
        "pages",
        "categories",
        "attributes",
        "insights",
        "ledger",
      ].includes(a.id),
  );
  return (
    <Session.Provider value={{ scope, flash }}>
      <div className="gs-studio">
        <header>
          <div className="st-wrap st-bar">
            <button className="st-logo" onClick={() => go("home")}>
              <span className="st-symbol">
                <Command />
              </span>
              GeldeSat <em>Studio</em>
            </button>
            <button onClick={open} className="st-find" aria-label="İşlem ara">
              <Search size={17} />
              <span>Bir işlem bul</span>
              <kbd>Ctrl K</kbd>
            </button>
            <button className="st-apps" onClick={open}>
              <LayoutGrid size={17} /> Tüm araçlar
            </button>
            <div className="st-switch">
              <button
                onClick={() => {
                  history.replaceState(history.state, "", location.pathname + location.search);
                  exit();
                }}
              >
                V1
              </button>
              <b>V2</b>
            </div>
          </div>
        </header>
        <div className="st-wrap">
          <nav>
            <button
              onClick={() => go("home")}
              aria-current={id === "home" ? "page" : undefined}
              aria-label="Başlangıç"
            >
              <House size={17} />
            </button>
            {groups.map(
              (g, i) =>
                i > 0 &&
                apps.some((a) => a.i === i) && (
                  <button
                    key={g.name}
                    aria-current={app.i === i ? "page" : undefined}
                    onClick={() => {
                      open();
                      chooseGroup(g.name);
                    }}
                  >
                    {g.name}
                  </button>
                ),
            )}
            <small>{scopeNames[scope]}</small>
          </nav>
          <div className="st-head">
            <div>
              <small className="st-cap">
                {id === "home"
                  ? new Date().toLocaleDateString("tr-TR", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    })
                  : "Studio   /   " + app.group}
              </small>
              <h1>
                {app.name}
                <span>.</span>
              </h1>
            </div>
            <button onClick={() => client.invalidateQueries({ queryKey: ["studio"] })}>
              <RefreshCw size={15} /> Yenile
            </button>
          </div>
          <Suspense fallback={<p role="status">Yükleniyor…</p>} key={id + term}>
            {id === "home" ? (
              <>
                {permitted(scope, "dashboard") && <Overview owner={scope === "owner"} />}
                <div className="st-line">
                  <h2>Hızlı erişim</h2>
                  <button onClick={open}>
                    Tüm araçlar <ArrowRight size={16} />
                  </button>
                </div>
                <div className="st-short">
                  {shortcuts.slice(0, 6).map(({ id, name, Icon, group }) => (
                    <button key={id} onClick={() => go(id)}>
                      <Icon />
                      <small>{group}</small>
                      <strong>{name}</strong>
                      <ArrowUpRight size={16} />
                    </button>
                  ))}
                </div>
              </>
            ) : kinds.includes(id as Kind) ? (
              <Editor kind={id as Kind} term={term} />
            ) : tools.includes(id) ? (
              <Tools id={id} />
            ) : (
              <Desk id={id} term={term} />
            )}
          </Suspense>
        </div>
        <dialog ref={dialog} aria-label="Araçlar">
          <div className="st-line">
            <Search />
            <input
              ref={input}
              type="search"
              placeholder="İşlem, üye veya ilan ara…"
              value={q}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && results[0]) {
                  go(results[0].id);
                  leave();
                }
              }}
            />
            <button onClick={leave} aria-label="Kapat">
              <X />
            </button>
          </div>
          <div className="st-row st-categories">
            {["", ...new Set(apps.map((a) => a.group))].map((s) => (
              <button key={s} aria-pressed={s === group} onClick={() => chooseGroup(s)}>
                {s || "Tümü"}
              </button>
            ))}
          </div>
          {q && (
            <div className="st-row">
              {apps
                .filter((a) => ["users", "listings", "stores"].includes(a.id))
                .map((a) => (
                  <button
                    key={a.id}
                    onClick={() => {
                      go(a.id, q);
                      leave();
                    }}
                  >
                    {a.name} içinde ara
                  </button>
                ))}
            </div>
          )}
          <div className={"st-map" + (group ? " st-focused" : "")}>
            {groups.map(
              ({ name, Icon }) =>
                results.some((a) => a.group === name) && (
                  <section key={name}>
                    <h3>
                      <Icon size={17} />
                      {name}
                    </h3>
                    {results
                      .filter((a) => a.group === name)
                      .map((a) => (
                        <button
                          key={a.id}
                          onClick={() => {
                            go(a.id);
                            leave();
                          }}
                        >
                          {a.name}
                          <ChevronRight size={14} />
                        </button>
                      ))}
                  </section>
                ),
            )}
          </div>
          {!results.length && <p>Eşleşen araç yok.</p>}
        </dialog>
        {note && (
          <div role="status" className="st-note">
            {note}
          </div>
        )}
      </div>
    </Session.Provider>
  );
}
const metrics = {
  listings: "İlan",
  users: "Üye",
  messages: "Mesaj",
  reports: "Şikâyet",
  revenue: "Gelir (₺)",
};
function Overview({ owner }: { owner: boolean }) {
  const [days, period] = useState<7 | 30 | 90>(30),
    [key, metric] = useState<keyof typeof metrics>("listings");
  const query = useQuery({
    queryKey: ["studio", "dashboard", days],
    queryFn: () => adminDashboard({ data: { days } }),
    refetchInterval: 60000,
  });
  if (!query.data) return <State query={query} />;
  const { kpi: k, series, byCity, recentAudit } = query.data;
  const queue = [
    ["pending", "Yayın sırası", k.listings_pending],
    ["reports", "Açık şikâyet", k.reports_open],
    ["orders", "Havale onayı", k.orders_pending],
    ["applications", "Mağaza başvurusu", k.applications_pending],
  ] as const;
  return (
    <>
      <div className="st-stats">
        {[
          ["Yayındaki ilan", k.listings_live],
          ["Toplam üye", k.users_total],
          ["Bugün yeni ilan", k.listings_today],
          ["Son 5 dk. aktif", k.seen_recently],
        ].map(([s, n]) => (
          <div key={s}>
            <small>{s}</small>
            <strong>{fmt(+n)}</strong>
          </div>
        ))}
      </div>
      <div className="st-board">
        <section className="st-chart">
          <div className="st-line">
            <h2>
              <ChartNoAxesCombined size={20} /> Hareket
            </h2>
            <div className="st-row">
              {([7, 30, 90] as const).map((d) => (
                <button key={d} aria-pressed={days === d} onClick={() => period(d)}>
                  {d}g
                </button>
              ))}
            </div>
          </div>
          <div className="st-line">
            <b>{fmt(series.reduce((n, r) => n + r[key], 0))}</b>
            <select
              aria-label="Ölçüm"
              value={key}
              onChange={(e) => metric(e.target.value as typeof key)}
            >
              {Object.entries(metrics).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div style={{ height: 190 }}>
            <ResponsiveContainer>
              <AreaChart data={series} margin={{ top: 10, right: 16, left: 16, bottom: 0 }}>
                <defs>
                  <linearGradient id="st-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor="#bff485" stopOpacity={0.5} />
                    <stop offset="1" stopColor="#bff485" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#344d49" strokeDasharray="4 6" />
                <XAxis
                  dataKey="day"
                  tickFormatter={(s) => s.slice(5).split("-").reverse().join(".")}
                  tick={{ fill: "#c4d6d4", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <Tooltip
                  contentStyle={{ background: "#112724", border: "none", borderRadius: 10 }}
                />
                <Area
                  type="monotone"
                  name={metrics[key]}
                  dataKey={key}
                  stroke="#c3f89d"
                  strokeWidth={3}
                  fill="url(#st-fill)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="st-box">
          <h2>
            <Radio size={19} /> Bekleyen işler
          </h2>
          {queue.map(([id, label, n], i) => (
            <button className="st-task" disabled={!owner} key={id} onClick={() => go(id)}>
              <small>0{i + 1}</small>
              {label}
              <b>{fmt(n)}</b>
              {owner && <ArrowUpRight size={17} />}
            </button>
          ))}
        </section>
      </div>
      <div className="st-board">
        {owner && (
          <section className="st-box">
            <div className="st-line">
              <h2>Son işlemler</h2>
              <button onClick={() => go("audit")}>Geçmiş ↗</button>
            </div>
            {recentAudit.slice(0, 4).map((r) => (
              <div className="st-log" key={r.id}>
                <span>{r.summary}</span>
                <small>
                  {r.admin_name} · {date(r.created_at)}
                </small>
              </div>
            ))}
            {!recentAudit.length && <p>Henüz işlem yok.</p>}
          </section>
        )}
        <section className="st-box">
          <h2>Şehirlere göre ilanlar</h2>
          {byCity.slice(0, 5).map((r) => (
            <div key={r.city} className="st-city">
              {r.city}
              <meter value={r.n} max={byCity[0].n || 1} />
              {fmt(r.n)}
            </div>
          ))}
          {!byCity.length && <p>Şehir verisi yok.</p>}
        </section>
      </div>
    </>
  );
}
