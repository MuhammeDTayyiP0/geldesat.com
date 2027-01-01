import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AreaChart, Area, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import {
  ArrowRight,
  ChevronRight,
  Clock3,
  Landmark,
  ListChecks,
  MessageSquareWarning,
  RefreshCw,
  Store,
} from "lucide-react";
import { adminDashboard } from "@/lib/server/admin/dashboard";
import { photoSrc } from "@/lib/images";
import { useWorkspace } from "../workspace";
import { useSheets } from "../hooks";
import { money, n, nCompact, relative, age } from "../format";
import { Avatar, Thumb, ErrorState, SkeletonRows } from "../ui";

const metrics = {
  listings: "Yeni ilan",
  users: "Yeni üye",
  messages: "Mesaj",
  reports: "Şikâyet",
  revenue: "Tahsilat",
};
type Metric = keyof typeof metrics;
const dateLabel = (day: string) =>
  new Date(day + "T12:00:00").toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
export function Overview() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [metric, setMetric] = useState<Metric>("listings");
  const [cities, setCities] = useState(false);
  const { scope } = useWorkspace();
  const owner = scope === "owner";
  const { openListing, openUser } = useSheets();
  const q = useQuery({
    queryKey: ["admin", "dashboard", days, scope],
    queryFn: () => adminDashboard({ data: { days } }),
    refetchInterval: 60000,
  });
  const d = q.data;
  const k = d?.kpi ?? {};
  const fmt = (x: number) => (metric === "revenue" ? money(x) : n(x));
  const markets = cities
    ? d?.byCity.map((c) => ({ name: c.city, count: c.n }))
    : d?.byRoot.map((c) => ({ name: c.name, count: c.active })).sort((a, b) => b.count - a.count);
  const leading = markets?.slice(0, 6) ?? [];
  const queues = [
    {
      to: "/admin/moderasyon",
      icon: ListChecks,
      label: "İlan onayı",
      count: k.listings_pending,
      detail: d?.oldestPendingAt ? "En eski " + age(d.oldestPendingAt) : "İlan kuyruğu",
    },
    {
      to: "/admin/sikayetler",
      icon: MessageSquareWarning,
      label: "Açık şikâyet",
      count: k.reports_open,
      detail: "İlan ve mesajlar",
    },
    {
      to: "/admin/finans",
      icon: Landmark,
      label: "Havale",
      count: k.orders_pending,
      detail: money(k.pending_amount ?? 0) + " bekliyor",
    },
    {
      to: "/admin/magazalar",
      icon: Store,
      label: "Mağaza başvurusu",
      count: k.applications_pending,
      detail: "Kurumsal hesaplar",
    },
  ] as const;
  const now = new Date(q.dataUpdatedAt || Date.now());
  return (
    <div className="ws-home">
      <div className="ws-heading">
        <div>
          <h1>Genel bakış</h1>
          <p>
            {now.toLocaleDateString("tr-TR", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: "Europe/Istanbul",
            })}
            {d && " · " + n(k.seen_recently) + " üye son 5 dakikada aktif"}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            className="ws-icon grid"
            onClick={() => void q.refetch()}
            title="Verileri yenile"
            aria-label="Verileri yenile"
          >
            <RefreshCw size={16} className={q.isFetching ? "animate-spin" : ""} />
          </button>
          <div className="ws-segments">
            {([7, 30, 90] as const).map((v) => (
              <button key={v} aria-pressed={days === v} onClick={() => setDays(v)}>
                {v} gün
              </button>
            ))}
          </div>
        </div>
      </div>
      {q.error && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {!d && !q.error && <SkeletonRows rows={8} />}
      {d && (
        <>
          <div className="ws-board">
            <section className="ws-panel min-w-0">
              <div className="ws-panel-head">
                <h2>Platform hareketi</h2>
                <span className="text-xs text-muted">
                  {dateLabel(d.series[0].day)} – {dateLabel(d.series[d.series.length - 1].day)}
                </span>
              </div>
              <div className="ws-metrics">
                {(Object.keys(metrics) as Metric[]).map((m) => (
                  <button key={m} aria-pressed={m === metric} onClick={() => setMetric(m)}>
                    <span>{metrics[m]}</span>
                    <strong>
                      {m === "revenue" ? "₺" : ""}
                      {nCompact(d.series.reduce((a, r) => a + r[m], 0))}
                    </strong>
                  </button>
                ))}
              </div>
              <div
                className="mt-6 h-60 pr-5"
                role="img"
                aria-label={metrics[metric] + " · " + fmt(d.series.reduce((a, r) => a + r[metric], 0))}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={d.series} margin={{ top: 10, right: 8, bottom: 4, left: 0 }}>
                    <defs>
                      <linearGradient id="ws-area" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--color-primary)" stopOpacity=".24" />
                        <stop offset="100%" stopColor="var(--color-primary)" stopOpacity=".005" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 4" />
                    <XAxis
                      dataKey="day"
                      tickFormatter={dateLabel}
                      minTickGap={26}
                      axisLine={false}
                      tickLine={false}
                      tickMargin={10}
                      stroke="var(--color-muted)"
                      fontSize={11}
                    />
                    <YAxis
                      allowDecimals={false}
                      tickFormatter={nCompact}
                      axisLine={false}
                      tickLine={false}
                      width={50}
                      stroke="var(--color-muted)"
                      fontSize={11}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "var(--color-surface)",
                        border: "1px solid var(--color-border)",
                        borderRadius: 12,
                        fontSize: 13,
                      }}
                      labelFormatter={(v) => dateLabel(String(v))}
                      formatter={(v) => [fmt(Number(v)), metrics[metric]]}
                    />
                    <Area
                      dataKey={metric}
                      type="monotone"
                      strokeWidth={2.5}
                      stroke="var(--color-primary)"
                      fill="url(#ws-area)"
                      activeDot={{ r: 5 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="ws-today">
                <b>Bugün</b>
                <span>{n(k.listings_today)} ilan</span>
                <span>{n(k.users_today)} üye</span>
                <span>{money(k.paid_today)} tahsilat</span>
              </div>
            </section>
            <section className="ws-panel">
              <div className="ws-panel-head">
                <h2>Bekleyen işler</h2>
                <span className="ws-count">{n(queues.reduce((a, b) => a + b.count, 0))}</span>
              </div>
              {queues.map(({ to, icon: Icon, label, detail, count }) => {
                const body = (
                  <>
                    <span className="ws-symbol">
                      <Icon size={19} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong>{label}</strong>
                      <small>{detail}</small>
                    </span>
                    <b className="text-lg tabular-nums">{n(count)}</b>
                    {owner && <ChevronRight size={15} />}
                  </>
                );
                return owner ? (
                  <Link
                    key={to}
                    to={to}
                    search={
                      to === "/admin/magazalar"
                        ? { tab: "applications", status: "PENDING" }
                        : to === "/admin/finans"
                          ? { status: "PENDING" }
                          : {}
                    }
                    className="ws-line"
                  >
                    {body}
                  </Link>
                ) : (
                  <div key={to} className="ws-line">
                    {body}
                  </div>
                );
              })}
              <div className="flex items-center gap-2 px-5 py-4 text-xs text-muted">
                <Clock3 size={14} /> Son güncelleme{" "}
                {now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" })}
              </div>
            </section>
          </div>
          <div className="ws-board">
            <section className="ws-panel">
              <div className="ws-panel-head">
                <h2>
                  Yayındaki ilanlar <span className="text-muted">· {n(k.listings_live)}</span>
                </h2>
                <div className="ws-segments">
                  <button aria-pressed={!cities} onClick={() => setCities(false)}>
                    Kategori
                  </button>
                  <button aria-pressed={cities} onClick={() => setCities(true)}>
                    Şehir
                  </button>
                </div>
              </div>
              <div className="grid gap-5 p-5 pt-1">
                {leading.map((m, i) => (
                  <div className="flex items-center gap-3 text-sm" key={m.name}>
                    <span className="w-2/5 truncate sm:w-1/3" title={m.name}>
                      {m.name}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-elevated">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: (100 * m.count) / Math.max(1, leading[0].count) + "%", opacity: 1 - i * 0.105 }}
                      />
                    </div>
                    <b className="w-14 text-right tabular-nums">{n(m.count)}</b>
                  </div>
                ))}
                {!leading.length && <p className="text-sm text-muted">Henüz veri yok.</p>}
              </div>
            </section>
            {owner && (
              <section className="ws-panel">
                <div className="ws-panel-head">
                  <h2>Yeni üyeler</h2>
                  <Link to="/admin/kullanicilar" className="ws-all">
                    Tümü <ArrowRight size={14} />
                  </Link>
                </div>
                {d.recentUsers.slice(0, 4).map((u) => (
                  <button className="ws-line" key={u.user_id} onClick={() => openUser(u.user_id)}>
                    <Avatar name={u.display_name} src={u.avatar_url} />
                    <strong className="min-w-0 flex-1 truncate">{u.display_name}</strong>
                    <small>{relative(u.created_at)}</small>
                  </button>
                ))}
              </section>
            )}
          </div>
          {owner && (
            <div className="ws-board">
              <section className="ws-panel">
                <div className="ws-panel-head">
                  <h2>İnceleme sırası</h2>
                  <Link className="ws-all" to="/admin/moderasyon">
                    Kuyruğu aç <ArrowRight size={14} />
                  </Link>
                </div>
                {d.pending.map((r) => (
                  <button key={r.id} className="ws-line" onClick={() => openListing(r.id)}>
                    <Thumb src={r.cover ? photoSrc(r.cover, 240) : null} className="size-12" />
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate">{r.title}</strong>
                      <small>
                        {r.category_name} · {age(r.created_at)}
                      </small>
                    </span>
                    <b>{money(r.price, r.currency)}</b>
                  </button>
                ))}
                {!d.pending.length && <p className="px-5 pb-5 text-sm text-muted">Onay bekleyen ilan yok.</p>}
              </section>
              <section className="ws-panel">
                <div className="ws-panel-head">
                  <h2>Son işlemler</h2>
                  <Link className="ws-all" to="/admin/kayitlar">
                    Kayıtlar <ArrowRight size={14} />
                  </Link>
                </div>
                {d.recentAudit.slice(0, 5).map((r) => (
                  <div className="ws-line" key={r.id}>
                    <span>
                      <small>
                        {r.admin_name} · {relative(r.created_at)}
                      </small>
                      <span className="line-clamp-2 break-words">{r.summary}</span>
                    </span>
                  </div>
                ))}
                {!d.recentAudit.length && <p className="px-5 pb-5 text-sm text-muted">Henüz işlem yok.</p>}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
