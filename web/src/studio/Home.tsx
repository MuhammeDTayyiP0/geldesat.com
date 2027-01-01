import { useState, useId } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  UsersRound,
  Tags,
  MessageCircleMore,
  ArrowDownRight,
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  ClipboardCheck,
  ShieldAlert,
  Store,
  Wallet,
  ChevronRight,
  Activity,
  Coins,
  CheckCheck,
} from "lucide-react";
import { adminDashboard } from "@/lib/server/admin/dashboard";
import { permitted } from "@/lib/admin-access";
import { Valley } from "./Valley";
import { number, money, date, pages, type Page, type Section, rootKey } from "./core";
import { useSpace } from "./session";
import { Select, Face, PanelLink, Empty, Wait } from "./widgets";
type Data = Awaited<ReturnType<typeof adminDashboard>>;
type Key = "listings" | "users" | "messages" | "revenue" | "reports";
type Queue = [Page, number][];
const metrics = [
  ["listings", "Yayındaki ilan", "listings_live", Tags, "#7650ed", "listings"],
  ["users", "Toplam üye", "users_total", UsersRound, "#1683e7", "users"],
  ["messages", "Bugünkü mesaj", "messages_today", MessageCircleMore, "#059e83", "insights"],
  ["revenue", "Bugünkü gelir", "paid_today", Coins, "#eb7b31", "orders"],
] as const;
const lines = {
  listings: "İlanlar",
  users: "Üyeler",
  messages: "Mesajlar",
  revenue: "Gelir",
  reports: "Şikâyetler",
};
const tasks = {
  pending: [ClipboardCheck, "violet", "Onay bekleyen ilan"],
  reports: [ShieldAlert, "coral", "Açık şikâyet"],
  orders: [Wallet, "jade", "Havale talebi"],
  applications: [Store, "azure", "Mağaza başvurusu"],
} as const;
function curve(values: number[], w: number, h: number, cap: number) {
  const dx = w / (values.length - 1);
  return values
    .map((v, i) => {
      const y = h - (h * v) / cap,
        x = i * dx,
        half = x - dx / 2;
      return i ? `C${half} ${h - (h * values[i - 1]) / cap} ${half} ${y} ${x} ${y}` : `M0 ${y}`;
    })
    .join("");
}
function Spark({ data, color }: { data: number[]; color: string }) {
  const id = useId().replaceAll(":", "");
  const p = curve(data, 100, 31, Math.max(...data, 1));
  return (
    <svg viewBox="-1 -3 102 38" preserveAspectRatio="none" className="sky-spark" aria-hidden="true">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".26" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={p + "V35 H0Z"} fill={"url(#" + id + ")"} />
      <path
        d={p}
        fill="none"
        vectorEffect="non-scaling-stroke"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
const Istanbul = "Europe/Istanbul";
export function Home({ name, counts, groups }: { name: string; counts: Queue; groups: Section[] }) {
  const { open, night, scope } = useSpace();
  const now = new Date(),
    hour = Number(
      now.toLocaleString("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: Istanbul }),
    );
  const greeting =
    hour < 5 ? "İyi geceler" : hour < 12 ? "Günaydın" : hour < 18 ? "İyi günler" : "İyi akşamlar";
  const canSee = permitted(scope, "dashboard");
  const queue = counts.filter(([, n]) => n > 0);
  const total = queue.reduce((a, [, n]) => a + n, 0);
  const start = queue[0]?.[0] ?? groups.flatMap((g) => g.items).find((s) => s !== "home") ?? "home";
  return (
    <div className="sky-home">
      <section className="sky-banner">
        <Valley night={night} evening={hour >= 16 || hour < 6} />
        <div className="sky-welcome">
          <small>
            <CalendarDays />
            {now.toLocaleDateString("tr-TR", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: Istanbul,
            })}
          </small>
          <h1>
            {greeting}, {name.split(" ")[0]}
          </h1>
          <p>
            {total ? (
              <>
                <strong>{number(total)} işlem</strong> incelemeni bekliyor.
              </>
            ) : counts.length ? (
              "Bekleyen işleri buradan takip edebilirsin."
            ) : (
              "Çalışma alanın hazır."
            )}
          </p>
          <button onClick={() => open(start)}>
            {total ? "İncelemeye başla" : pages[start]}
            <ArrowRight />
          </button>
        </div>
      </section>
      {canSee ? (
        <Dashboard counts={counts} />
      ) : (
        <>
          <div className="sky-quick">
            {groups
              .flatMap((g) => g.items)
              .filter((id) => id !== "home")
              .map((id) => {
                const Icon = groups.find((g) => g.items.includes(id))!.icon;
                return (
                  <button key={id} onClick={() => open(id)} className="sky-sheet">
                    <span className="sky-orb violet">
                      <Icon />
                    </span>
                    {pages[id]}
                    <ArrowUpRight />
                  </button>
                );
              })}
          </div>
          {!!counts.length && <QueueList counts={counts} />}
        </>
      )}
    </div>
  );
}
function Dashboard({ counts }: { counts: Queue }) {
  const { scope, open } = useSpace(),
    owner = scope === "owner";
  const [days, range] = useState<7 | 30 | 90>(30);
  const q = useQuery({
    queryKey: [rootKey, "home", scope, days],
    queryFn: () => adminDashboard({ data: { days } }),
    refetchInterval: 60000,
    placeholderData: (prev) => prev,
  });
  if (!q.data) return <Wait query={q} />;
  const d = q.data,
    k = d.kpi;
  return (
    <>
      <div className="sky-kpis">
        {metrics.map(([field, label, id, Icon, color, to]) => {
          const trend = d.series.map((r) => r[field]),
            last = trend.at(-1) ?? 0,
            prev = trend.at(-2) ?? 0,
            diff = last - prev;
          const hint = field === "listings" || field === "users";
          return (
            <button
              key={field}
              className="sky-sheet sky-kpi"
              onClick={() => open(owner ? to : "insights")}
              style={{ "--spark": color } as React.CSSProperties}
              title={label + " · Son " + Math.min(days, 14) + " gün"}
            >
              <div>
                <span className="sky-orb">
                  <Icon />
                </span>
                {label}
              </div>
              <b>{field === "revenue" ? money(k[id]) : number(k[id])}</b>
              <small
                className={hint ? (last ? "up" : "") : diff > 0 ? "up" : diff < 0 ? "down" : ""}
              >
                {hint ? (
                  <>
                    <strong>+{number(last)}</strong> bugün
                  </>
                ) : diff ? (
                  <>
                    {diff > 0 ? <ArrowUpRight /> : <ArrowDownRight />}
                    <strong>
                      {prev
                        ? "%" + number(Math.round(Math.abs(diff / prev) * 100))
                        : field === "revenue"
                          ? money(Math.abs(diff))
                          : number(diff)}
                    </strong>{" "}
                    düne göre
                  </>
                ) : (
                  "Dünle aynı"
                )}
              </small>
              <Spark color={color} data={trend.slice(-14)} />
            </button>
          );
        })}
      </div>
      <div className="sky-columns">
        <Graph series={d.series} days={days} change={range} />
        {owner ? <QueueList counts={counts} last={d.oldestPendingAt} /> : <Categories data={d} />}
      </div>
      {owner && (
        <div className="sky-columns">
          <Pending data={d} />
          <Categories data={d} />
        </div>
      )}
      <div className="sky-columns">
        {owner && (
          <section className="sky-sheet">
            <div className="sky-caption">
              <h2>Yönetici hareketleri</h2>
              <PanelLink onClick={() => open("audit")}>Geçmiş</PanelLink>
            </div>
            {d.recentAudit.slice(0, 5).map((a) => (
              <div key={a.id} className="sky-feed">
                <Face name={a.admin_name} />
                <div>
                  <strong>{a.admin_name}</strong>
                  <p>{a.summary}</p>
                </div>
                <small>{date(a.created_at)}</small>
              </div>
            ))}
            {!d.recentAudit.length && <Empty>Henüz işlem yok.</Empty>}
          </section>
        )}
        <section className="sky-sheet">
          <div className="sky-caption">
            <h2>İlan yoğunluğu</h2>
            <Activity />
          </div>
          {d.byCity.slice(0, 6).map((r) => (
            <div className="sky-city" key={r.city}>
              <span>{r.city || "Belirtilmedi"}</span>
              <i>
                <b style={{ width: (r.n / (d.byCity[0].n || 1)) * 100 + "%" }} />
              </i>
              <strong>{number(r.n)}</strong>
            </div>
          ))}
          {!d.byCity.length && <Empty>Şehir verisi bulunmuyor.</Empty>}
        </section>
      </div>
    </>
  );
}
function QueueList({ counts, last }: { counts: Queue; last?: string | null }) {
  const { open } = useSpace();
  const sum = counts.reduce((n, [, v]) => n + v, 0);
  return (
    <section className="sky-sheet sky-queue">
      <div className="sky-caption">
        <h2>Bekleyen işler</h2>
        <span className="sky-count">{number(sum)}</span>
      </div>
      {counts.map(([id, n]) => {
        const [Icon, color, label] = tasks[id as keyof typeof tasks];
        return (
          <button key={id} onClick={() => open(id)}>
            <span className={"sky-orb " + color}>
              <Icon />
            </span>
            {label}
            <strong>{number(n)}</strong>
            <ChevronRight />
          </button>
        );
      })}
      <small>
        {last ? (
          <>
            <CalendarDays />
            En eski ilan {date(last, true)}
          </>
        ) : sum ? (
          "İlgili işlemi seçerek inceleyebilirsin."
        ) : (
          <>
            <CheckCheck />
            Tüm işler tamamlandı
          </>
        )}
      </small>
    </section>
  );
}
function Graph({
  series,
  days,
  change,
}: {
  series: Data["series"];
  days: number;
  change: (n: 7 | 30 | 90) => void;
}) {
  const [primary, set] = useState<Key>("listings"),
    [hover, mark] = useState<number | null>(null);
  const second = primary === "users" ? "listings" : "users";
  const keys: Key[] = primary === "revenue" ? [primary] : [primary, second];
  const max = Math.max(4, ...series.flatMap((p) => keys.map((k) => p[k])));
  const size = 10 ** Math.floor(Math.log10(max / 4)),
    step = Math.ceil(max / 4 / size) * size,
    cap = step * 4;
  const index = Math.min(hover ?? -1, series.length - 1);
  const left = (index * 100) / (series.length - 1);
  const value = (n: number) => (primary === "revenue" ? money(n) : number(n));
  const ticks = Array.from({ length: series.length === 7 ? 7 : 6 }, (_, i) =>
    Math.round(((series.length - 1) * i) / (series.length === 7 ? 6 : 5)),
  );
  return (
    <section className="sky-sheet sky-graph">
      <div className="sky-caption">
        <h2>Pazar hareketi</h2>
        <Select
          label="Tarih aralığı"
          value={String(days)}
          choices={{ 7: "Son 7 gün", 30: "Son 30 gün", 90: "Son 90 gün" }}
          change={(s) => change(+s as 7 | 30 | 90)}
        />
      </div>
      <div className="sky-key">
        <i />
        <Select label="Veri seç" choices={lines} value={primary} change={(s) => set(s as Key)} />
        {keys.length > 1 && (
          <>
            <i />
            {lines[second]}
          </>
        )}
      </div>
      <div
        className="sky-plot"
        role="slider"
        aria-label="Günlük hareket"
        aria-valuemin={1}
        aria-valuemax={series.length}
        aria-valuenow={index < 0 ? series.length : index + 1}
        aria-valuetext={
          index < 0
            ? "Son gün"
            : date(series[index].day, true) +
              " " +
              keys.map((k) => lines[k] + " " + value(series[index][k])).join(", ")
        }
        tabIndex={0}
        onFocus={() => mark(series.length - 1)}
        onBlur={() => mark(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            mark(
              Math.min(series.length - 1, Math.max(0, index + (e.key === "ArrowLeft" ? -1 : 1))),
            );
          }
        }}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          mark(Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (series.length - 1))));
        }}
        onPointerLeave={() => mark(null)}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div className="sky-y" key={i} style={{ bottom: i * 25 + "%" }}>
            <small>
              {new Intl.NumberFormat("tr-TR", {
                notation: "compact",
                maximumFractionDigits: 1,
              }).format(i * step)}
            </small>
          </div>
        ))}
        <svg viewBox="0 0 640 190" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="sky-chart" x2="0" y2="1">
              <stop stopColor="#8560ff" stopOpacity=".3" />
              <stop offset="1" stopColor="#8560ff" stopOpacity=".015" />
            </linearGradient>
          </defs>
          {keys.map((k, i) => {
            const p = curve(
              series.map((r) => r[k]),
              640,
              190,
              cap,
            );
            return (
              <g key={k}>
                {!i && <path d={p + "V190H0Z"} fill="url(#sky-chart)" />}
                <path
                  d={p}
                  stroke={i ? "var(--sun)" : "var(--purple)"}
                  strokeWidth={i ? 2.35 : 2.9}
                  fill="none"
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                />
              </g>
            );
          })}
        </svg>
        {ticks.map((i, n) => (
          <small
            key={i}
            className={"sky-x" + ([0, 2, ticks.length - 1].includes(n) ? "" : " sky-x-minor")}
            style={{
              left: (i / (series.length - 1)) * 100 + "%",
              transform:
                n === 0
                  ? "none"
                  : n === ticks.length - 1
                    ? "translateX(-100%)"
                    : "translateX(-50%)",
            }}
          >
            {date(series[i].day, true)}
          </small>
        ))}
        {index >= 0 && (
          <div className="sky-guide" style={{ left: left + "%" }}>
            {keys.map((k, i) => (
              <i
                key={k}
                style={{
                  bottom: (series[index][k] * 100) / cap + "%",
                  background: i ? "var(--sun)" : "var(--purple)",
                }}
              />
            ))}
            <div style={left > 57 ? { right: 10 } : { left: 10 }}>
              {date(series[index].day, true)}
              {keys.map((k) => (
                <strong key={k}>
                  {lines[k]} <b>{value(series[index][k])}</b>
                </strong>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
function Pending({ data }: { data: Data }) {
  const { open } = useSpace();
  return (
    <section className="sky-sheet">
      <div className="sky-caption">
        <h2>İnceleme sırası</h2>
        <PanelLink onClick={() => open("pending")}>Tümü</PanelLink>
      </div>
      {data.pending.slice(0, 5).map((p) => (
        <button
          className="sky-review"
          key={p.id}
          onClick={() => open("pending", String(p.listing_no))}
        >
          <Face photo src={p.cover} name={p.title} />
          <div>
            <strong>{p.title}</strong>
            <small>{[p.category_name, p.city].filter(Boolean).join(" · ")}</small>
          </div>
          <b>{money(p.price, p.currency)}</b>
          <ChevronRight />
        </button>
      ))}
      {!data.pending.length && <Empty>Onay bekleyen ilan yok.</Empty>}
    </section>
  );
}
function Categories({ data }: { data: Data }) {
  const total = data.byRoot.reduce((s, c) => s + c.active, 0);
  const rows = data.byRoot
    .filter((r) => r.active)
    .sort((a, b) => b.active - a.active)
    .slice(0, 4);
  const colors = ["var(--purple)", "#ff9367", "#47b3c1", "#e9a5dc"];
  let offset = 0;
  const stops = rows.map((r, i) => {
    const prev = offset;
    offset += (r.active * 100) / total;
    return colors[i] + " " + prev + "% " + offset + "%";
  });
  return (
    <section className="sky-sheet">
      <div className="sky-caption">
        <h2>Kategori dağılımı</h2>
      </div>
      {total ? (
        <div className="sky-donut">
          <div
            style={{
              background:
                "conic-gradient(" +
                [...stops, "var(--surface) " + offset + "% 100%"].join(",") +
                ")",
            }}
          >
            <span>
              <strong>{number(total)}</strong>ilan
            </span>
          </div>
          {rows.map((r, i) => (
            <p key={r.id}>
              <i style={{ background: colors[i] }} />
              {r.name}
              <b>%{number(Math.round((r.active * 100) / total))}</b>
            </p>
          ))}
        </div>
      ) : (
        <Empty>Yayındaki ilanlar burada görünür.</Empty>
      )}
    </section>
  );
}
