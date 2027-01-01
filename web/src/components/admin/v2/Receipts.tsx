import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { adminReceipts } from "@/lib/server/admin/business";
import { money, nCompact } from "../format";
import { ErrorState, SkeletonRows } from "../ui";
export function Receipts() {
  const [period, setPeriod] = useState(7);
  const q = useQuery({ queryKey: ["admin", "receipts"], queryFn: () => adminReceipts() });
  const data = q.data?.slice(-period) ?? [];
  const total = data.reduce((s, r) => s + r.amount, 0);
  const count = data.reduce((s, r) => s + r.orders, 0);
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <SkeletonRows rows={3} />;
  return (
    <section className="ws-panel mb-5">
      <div className="ws-panel-head">
        <h2>Günlük tahsilat</h2>
        <div className="ws-segments">
          {[7, 14, 30].map((d) => (
            <button key={d} aria-pressed={period === d} onClick={() => setPeriod(d)}>
              {d} gün
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-4 px-5 pb-5 md:grid-cols-[210px_minmax(0,1fr)]">
        <div className="flex flex-wrap content-center gap-3 md:flex-col md:justify-center">
          <strong className="text-3xl tracking-tight">{money(total)}</strong>
          <p className="text-sm text-muted">
            {count} ödeme · Ortalama {count ? money(total / count) : "—"}
          </p>
        </div>
        <div className="h-40 min-w-0">
          <ResponsiveContainer>
            <BarChart data={data}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 5" />
              <XAxis
                dataKey="day"
                tickFormatter={(v) => v.slice(8) + "." + v.slice(5, 7)}
                fontSize={11}
                tickLine={false}
                axisLine={false}
                stroke="var(--color-muted)"
              />
              <YAxis
                tickFormatter={nCompact}
                width={45}
                fontSize={11}
                tickLine={false}
                axisLine={false}
                stroke="var(--color-muted)"
              />
              <Tooltip
                cursor={{ fill: "var(--color-elevated)" }}
                contentStyle={{
                  background: "var(--color-surface)",
                  borderRadius: 12,
                  borderColor: "var(--color-border)",
                }}
                formatter={(v) => [money(Number(v)), "Tahsilat"]}
              />
              <Bar
                dataKey="amount"
                maxBarSize={34}
                radius={[5, 5, 0, 0]}
                fill="var(--color-primary)"
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
