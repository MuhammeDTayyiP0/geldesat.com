import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSql } from "@/lib/db";
import { liveSql } from "@/lib/listing-status";
import { asJson, num } from "@/lib/utils";
import { adminMiddleware, dashboardMiddleware, staffMiddleware, IST, likeTerm, ts, tsOrNull } from "./common";

const KPI_SQL = `with
  l as (
    select
      count(*) as listings_total,
      count(*) filter (where status='ACTIVE' and (expires_at is null or expires_at > now())) as listings_live,
      count(*) filter (where status='PENDING') as listings_pending,
      count(*) filter (where status='ACTIVE' and expires_at <= now()) as listings_expired,
      count(*) filter (where status='REJECTED') as listings_rejected,
      count(*) filter (where created_at >= $1::timestamptz) as listings_today,
      count(*) filter (where created_at > now() - interval '7 days') as listings_7d,
      count(*) filter (where created_at > now() - interval '14 days' and created_at <= now() - interval '7 days') as listings_prev_7d,
      coalesce(sum(view_count), 0) as views_total,
      min(created_at) filter (where status='PENDING') as oldest_pending_at
    from listings
  ),
  p as (
    select
      count(*) as users_total,
      count(*) filter (where created_at >= $1::timestamptz) as users_today,
      count(*) filter (where created_at > now() - interval '7 days') as users_7d,
      count(*) filter (where created_at > now() - interval '14 days' and created_at <= now() - interval '7 days') as users_prev_7d,
      count(*) filter (where last_seen_at > now() - interval '1 day') as users_active_24h,
      count(*) filter (where banned_at is not null) as users_banned,
      count(*) filter (where deletion_requested_at is not null) as users_closing
    from profiles
  ),
  m as (
    select
      count(*) filter (where created_at >= $1::timestamptz) as messages_today,
      count(*) filter (where created_at > now() - interval '7 days') as messages_7d,
      count(*) filter (where created_at > now() - interval '14 days' and created_at <= now() - interval '7 days') as messages_prev_7d
    from messages
  ),
  r as (
    select
      count(*) filter (where status='OPEN') as reports_open,
      count(*) filter (where created_at > now() - interval '7 days') as reports_7d
    from reports
  )
select
  l.*, p.*, m.*, r.*,
  (select count(*) from conversations where updated_at > now() - interval '7 days') as conversations_7d,
  (select count(*) from credit_orders where status='PENDING') as orders_pending,
  (select count(*) from store_applications where status='PENDING') as applications_pending,
  (select coalesce(sum(price),0) from credit_orders where status='PENDING') as pending_amount,
  (select coalesce(sum(price),0) from credit_orders where status='PAID' and resolved_at >= $1::timestamptz) as paid_today,
  (select count(*) from profiles where last_seen_at >= now() - interval '5 minutes') as seen_recently,
  (select count(*) from stores) as stores_total,
  (select count(*) from reviews) as reviews_total,
  (select count(*) from phone_reveals where created_at > now() - interval '7 days') as phone_reveals_7d,
  (select count(*) from favorites where created_at > now() - interval '7 days') as favorites_7d,
  (select count(*) from categories) as categories_total
from l cross join p cross join m cross join r`;

/** Start of "today" in Turkish time, as an ISO timestamp. */
async function todayStart(sql: Awaited<ReturnType<typeof getSql>>): Promise<string> {
  const rows = await sql.query<{ t: string }>(
    `select ((now() at time zone '${IST}')::date::timestamp at time zone '${IST}')::text as t`,
  );
  return rows[0]?.t ?? new Date().toISOString();
}

/** Everything the dashboard shows, in one round trip from the client. */
export const adminDashboard = createServerFn({ method: "POST" })
  .middleware([dashboardMiddleware])
  .validator(z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30) }).optional())
  .handler(async ({ data, context }) => {
    const sql = await getSql();
    return loadDashboard(sql,data?.days??30,context.scope==="owner");
  });

export async function loadDashboard(sql: Awaited<ReturnType<typeof getSql>>,daysWindow:7|30|90,includeMembers:boolean){
    const daysBack=daysWindow-1;
    const since = await todayStart(sql);
    const kpiRows = await sql.query<Record<string, unknown>>(KPI_SQL, [since]);
    const k = kpiRows[0] ?? {};
    const kpi = Object.fromEntries(
      Object.entries(k).filter(([key]) => key !== "oldest_pending_at").map(([key, v]) => [key, num(v)]),
    ) as Record<string, number>;

    // Daily series for the selected window, bucketed in Turkish time.
    const dayExpr = `to_char((created_at at time zone '${IST}')::date, 'YYYY-MM-DD')`;
    const start = `(((now() at time zone '${IST}')::date - $1::int)::timestamp at time zone '${IST}')`;
    const [days, l, u, m, r, revenue] = await Promise.all([
      sql.query<{ day: string }>(
        `select to_char(d, 'YYYY-MM-DD') as day
         from generate_series((now() at time zone '${IST}')::date - $1::int, (now() at time zone '${IST}')::date, interval '1 day') d`,
        [daysBack],
      ),
      sql.query<{ day: string; n: number }>(`select ${dayExpr} as day, count(*) as n from listings where created_at >= ${start} group by 1`, [daysBack]),
      sql.query<{ day: string; n: number }>(`select ${dayExpr} as day, count(*) as n from profiles where created_at >= ${start} group by 1`, [daysBack]),
      sql.query<{ day: string; n: number }>(`select ${dayExpr} as day, count(*) as n from messages where created_at >= ${start} group by 1`, [daysBack]),
      sql.query<{ day: string; n: number }>(`select ${dayExpr} as day, count(*) as n from reports where created_at >= ${start} group by 1`, [daysBack]),
      sql.query<{ day: string; n: number }>(`select to_char((resolved_at at time zone '${IST}')::date,'YYYY-MM-DD') as day, sum(price) as n from credit_orders where status='PAID' and resolved_at >= ${start} group by 1`, [daysBack]),
    ]);
    const toMap = (rows: Array<{ day: string; n: number }>) => new Map(rows.map((x) => [x.day, num(x.n)]));
    const [lm, um, mm, rm] = [toMap(l), toMap(u), toMap(m), toMap(r)];
    const payments = toMap(revenue);
    const series = days.map(({ day }) => ({
      day,
      listings: lm.get(day) ?? 0,
      users: um.get(day) ?? 0,
      messages: mm.get(day) ?? 0,
      reports: rm.get(day) ?? 0,
      revenue: payments.get(day) ?? 0,
    }));

    const [byRoot, byStatus, byCity, pending, recentUsers, recentAudit] = await Promise.all([
      sql.query<{ id: string; name: string; active: number; total: number }>(
        `with recursive tree as (
           select id, id as root_id from categories where parent_id is null
           union all
           select c.id, t.root_id from categories c join tree t on c.parent_id = t.id
         )
         select r.id, r.name,
                count(l.id) filter (where ${liveSql()}) as active,
                count(l.id) as total
         from tree t
         join categories r on r.id = t.root_id
         left join listings l on l.category_id = t.id
         group by r.id, r.name, r.sort_order
         order by active desc, r.sort_order`,
      ),
      // Expired listings get their own slice instead of counting as live.
      sql.query<{ status: string; n: number }>(
        "select case when status = 'ACTIVE' and expires_at <= now() then 'EXPIRED' else status end as status, count(*) as n from listings group by 1",
      ),
      sql.query<{ city: string; n: number }>(
        `select l.city, count(*) as n from listings l
         where ${liveSql()} and l.city is not null and l.city <> ''
         group by l.city order by n desc limit 8`,
      ),
      sql.query<Record<string, unknown>>(
        `select l.id, l.listing_no, l.title, l.price, l.currency, l.city, l.created_at,
                case when jsonb_array_length(l.images) > 0 then l.images->>0 end as cover,
                c.name as category_name, coalesce(p.display_name, 'Üye') as seller_name
         from listings l
         join categories c on c.id = l.category_id
         left join profiles p on p.user_id = l.user_id
         where l.status = 'PENDING'
         order by l.created_at asc limit 6`,
      ),
      sql.query<Record<string, unknown>>(
        `select p.user_id, p.display_name, p.avatar_url, p.city, p.created_at, u.email
         from profiles p left join "user" u on u.id = p.user_id
         order by p.created_at desc limit 6`,
      ),
      sql.query<Record<string, unknown>>(
        `select a.id, a.action, a.target_type, a.target_id, a.summary, a.created_at,
                coalesce(p.display_name, 'Yönetici') as admin_name
         from admin_audit_log a left join profiles p on p.user_id = a.admin_id
         order by a.created_at desc limit 8`,
      ),
    ]);

    return {
      kpi,
      oldestPendingAt: tsOrNull(k.oldest_pending_at),
      series,
      byRoot: byRoot.map((x) => ({ id: x.id, name: x.name, active: num(x.active), total: num(x.total) })),
      byStatus: Object.fromEntries(byStatus.map((x) => [x.status, num(x.n)])) as Record<string, number>,
      byCity: byCity.map((x) => ({ city: x.city, n: num(x.n) })),
      pending: !includeMembers ? [] : pending.map((x) => ({
        id: String(x.id),
        listing_no: num(x.listing_no),
        title: String(x.title),
        price: num(x.price),
        currency: String(x.currency ?? "TRY"),
        city: x.city ? String(x.city) : null,
        created_at: ts(x.created_at),
        cover: x.cover ? String(x.cover) : null,
        category_name: String(x.category_name),
        seller_name: String(x.seller_name),
      })),
      recentUsers: !includeMembers ? [] : recentUsers.map((x) => ({
        user_id: String(x.user_id),
        display_name: String(x.display_name ?? ""),
        avatar_url: x.avatar_url ? String(x.avatar_url) : null,
        city: x.city ? String(x.city) : null,
        email: x.email ? String(x.email) : null,
        created_at: ts(x.created_at),
      })),
      recentAudit: !includeMembers ? [] : recentAudit.map(mapAudit),
    };
}

/** Sidebar badges; cheap enough to poll. */
export const adminCounters = createServerFn({ method: "GET" })
  .middleware([staffMiddleware])
  .handler(async () => {
    const sql = await getSql();
    const rows = await sql.query<Record<string, unknown>>(
      `select
         (select count(*) from listings where status='PENDING') as pending,
         (select count(*) from reports where status='OPEN') as reports,
         (select count(*) from credit_orders where status='PENDING') as orders,
         (select count(*) from store_applications where status='PENDING') as store_applications`,
    );
    return {
      pending: num(rows[0]?.pending),
      reports: num(rows[0]?.reports),
      orders: num(rows[0]?.orders),
      storeApplications: num(rows[0]?.store_applications),
    };
  });

export function mapAudit(x: Record<string, unknown>) {
  return {
    id: String(x.id),
    action: String(x.action),
    target_type: String(x.target_type),
    target_id: x.target_id ? String(x.target_id) : null,
    summary: String(x.summary ?? ""),
    /** Extra details as JSON text (shipped as a string so any shape serializes). */
    meta: x.meta == null ? null : JSON.stringify(asJson<unknown>(x.meta, null)),
    created_at: ts(x.created_at),
    admin_id: x.admin_id ? String(x.admin_id) : null,
    admin_name: String(x.admin_name ?? "Yönetici"),
  };
}

export type AuditEntry = ReturnType<typeof mapAudit>;

/** Command palette: jump to a listing, member, category or store. */
export const adminGlobalSearch = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .validator(z.object({ q: z.string().trim().min(1).max(100) }))
  .handler(async ({ data }) => {
    const sql = await getSql();
    const like = likeTerm(data.q);
    // "#1000234" or "1000 234" is a listing number too.
    const number = data.q.replace(/^#/, "").replace(/\s/g, "");
    const digits = /^\d{4,15}$/.test(number) ? number : null;
    const [listings, users, categories, stores] = await Promise.all([
      sql.query<Record<string, unknown>>(
        `select l.id, l.listing_no, l.title, l.status
         from listings l
         where l.listing_no = $2::bigint or l.id = $3 or l.title ilike $1
         order by (l.listing_no = $2::bigint) is true desc, l.created_at desc limit 6`,
        [like, digits, data.q],
      ),
      sql.query<Record<string, unknown>>(
        `select p.user_id, p.display_name, u.email, p.role
         from profiles p left join "user" u on u.id = p.user_id
         where p.user_id = $2 or p.display_name ilike $1 or u.email ilike $1 or p.phone ilike $1
         order by p.created_at desc limit 6`,
        [like, data.q],
      ),
      sql.query<Record<string, unknown>>(
        `select c.id, c.name, pc.name as parent_name
         from categories c left join categories pc on pc.id = c.parent_id
         where c.name ilike $1 or c.id = $2 or c.slug = $2
         order by length(c.name), c.name limit 8`,
        [like, data.q],
      ),
      sql.query<Record<string, unknown>>(
        "select id, name, slug from stores where name ilike $1 or slug ilike $1 order by name limit 4",
        [like],
      ),
    ]);
    return {
      listings: listings.map((x) => ({ id: String(x.id), listing_no: num(x.listing_no), title: String(x.title), status: String(x.status) })),
      users: users.map((x) => ({
        user_id: String(x.user_id),
        display_name: String(x.display_name ?? ""),
        email: x.email ? String(x.email) : null,
        role: String(x.role),
      })),
      categories: categories.map((x) => ({ id: String(x.id), name: String(x.name), parent_name: x.parent_name ? String(x.parent_name) : null })),
      stores: stores.map((x) => ({ id: String(x.id), name: String(x.name), slug: String(x.slug) })),
    };
  });

export const adminAccess=createServerFn({method:"GET"}).middleware([staffMiddleware]).handler(async ({context})=>context.scope);
