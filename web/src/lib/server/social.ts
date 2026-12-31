import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { asIso } from "@/lib/utils";
import {
  canReviewSeller,
  ensureProfile,
  firstInWindow,
  hasOpenReport,
  isActiveAdmin,
  listingSelect,
  insertListingReport,
  mapListing,
  notify,
  rateLimit,
  REVIEW_NOT_ELIGIBLE,
  saveReview,
} from "./helpers";
import { sweepExpiryReminders } from "./ops";
import { sweepRetention } from "./retention";
import { sweepMessageDigests } from "./message-digest";
import { unreadMessageCount } from "./chat";
import { clearRecent, recentListings } from "./recently-viewed";

export const toggleFavorite = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ listingId: z.string() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await ensureProfile(context.userId);
    const ex = await sql.query<{ user_id: string }>(
      "select user_id from favorites where user_id=$1 and listing_id=$2",
      [context.userId, data.listingId],
    );
    if (ex[0]) {
      await sql.query("delete from favorites where user_id=$1 and listing_id=$2", [context.userId, data.listingId]);
      return { favorite: false };
    }
    const owner = await sql.query<{ user_id: string; title: string; slug: string }>(
      "select user_id, title, slug from listings where id=$1 and status='ACTIVE' and (expires_at is null or expires_at > now())",
      [data.listingId],
    );
    if (!owner[0]) throw new Error("İlan bulunamadı");
    if (owner[0].user_id === context.userId) throw new Error("Kendi ilanınızı favorilere ekleyemezsiniz.");
    await sql.query("insert into favorites (user_id, listing_id) values ($1,$2) on conflict do nothing", [context.userId, data.listingId]);
    // Toggling on and off must not spam the seller: one notice per user and listing per day.
    if (firstInWindow(`favnotify:${context.userId}:${data.listingId}`, 24 * 60 * 60_000)) {
      await notify(owner[0].user_id, "favorite", "İlanınız favorilendi", owner[0].title, `/ilan/${owner[0].slug}`);
    }
    return { favorite: true };
  });

export const myFavorites = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql.query<Record<string, unknown>>(
      `select ${listingSelect("", true)},
              coalesce((select json_agg(b.kind) from boosts b where b.listing_id = l.id and b.ends_at > now()), '[]'::json) as boosts
       from favorites f
       join listings l on l.id = f.listing_id
       join categories c on c.id = l.category_id
       left join profiles p on p.user_id = l.user_id
       left join stores s on s.id = l.store_id
       -- Sold and expired favorites stay listed with their state, so they do not silently vanish.
       where f.user_id=$1 and l.status in ('ACTIVE','SOLD')
       order by f.created_at desc
       limit 500`,
      [context.userId],
    );
    return rows.map(mapListing);
  });

export const myRecentListings = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(({ context }) => recentListings(context.userId));

/** Remove one listing from "Son baktıklarım", or the whole list without `listingId`. */
export const removeRecentListing = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ listingId: z.string().max(200).nullable() }))
  .handler(async ({ context, data }) => {
    await clearRecent(context.userId, data.listingId);
    return { ok: true };
  });

export const favoriteIds = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql.query<{ listing_id: string }>(
      "select listing_id from favorites where user_id=$1",
      [context.userId],
    );
    return rows.map((r) => r.listing_id);
  });

export const reportListing = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ listingId: z.string(), reason: z.string().min(3).max(80), details: z.string().max(500).optional() }))
  .handler(async ({ context, data }) => {
    rateLimit(`report:${context.userId}`, 10, 60_000);
    const sql = await getSql();
    await ensureProfile(context.userId);
    if (await hasOpenReport(sql, data.listingId, context.userId)) return { ok: true };
    await insertListingReport(sql, data.listingId, context.userId, data.reason, data.details || null);
    return { ok: true };
  });

export const leaveReview = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      sellerId: z.string(),
      listingId: z.string().optional(),
      rating: z.number().int().min(1).max(5),
      comment: z.string().max(400).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    if (data.sellerId === context.userId) throw new Error("Kendinizi puanlayamazsınız");
    const sql = await getSql();
    await ensureProfile(context.userId);
    if (!(await canReviewSeller(sql, context.userId, data.sellerId))) throw new Error(REVIEW_NOT_ELIGIBLE);
    await saveReview(sql, context.userId, data.sellerId, data.listingId ?? null, data.rating, data.comment ?? null);
    return { ok: true };
  });

export const checkReviewEligibility = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ sellerId: z.string(), listingId: z.string().optional() }))
  .handler(async ({ context, data }) => {
    if (data.sellerId === context.userId) return { eligible: false, reason: "self", existing: null };
    const sql = await getSql();
    if (!(await canReviewSeller(sql, context.userId, data.sellerId))) {
      return { eligible: false, reason: "not_contacted", existing: null };
    }
    const existing = await sql.query<{ rating: number; comment: string | null }>(
      `select rating, comment from reviews
       where seller_id=$1 and reviewer_id=$2
       order by created_at desc
       limit 1`,
      [data.sellerId, context.userId],
    );
    return {
      eligible: true,
      reason: null,
      existing: existing[0] ? { rating: Number(existing[0].rating), comment: existing[0].comment } : null,
    };
  });

export async function notificationPage(sql: Pick<Awaited<ReturnType<typeof getSql>>, "query">, userId:string, before?: string) {
  return sql.query<Record<string,unknown>>(
    `select id,type,title,body,link,read_at,created_at from notifications
     where user_id=$1 and ($2::text is null or (created_at,id) <
       (select created_at,id from notifications where user_id=$1 and id=$2))
     order by created_at desc,id desc limit 50`, [userId,before ?? null],
  );
}

export const myNotifications = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({before:z.string().max(128).optional()}).optional())
  .handler(async ({ context, data }) => {
    const rows = await notificationPage(await getSql(), context.userId, data?.before);
    return rows.map((n) => ({
      id: String(n.id),
      type: String(n.type),
      title: String(n.title),
      body: n.body ? String(n.body) : "",
      link: n.link ? String(n.link) : "/",
      read: Boolean(n.read_at),
      created_at: asIso(n.created_at),
    }));
  });

export const markNotificationsRead = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({id:z.string().min(1).max(128)}).or(z.object({all:z.literal(true)})))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql.query("update notifications set read_at=now() where user_id=$1 and read_at is null and ($2::text is null or id=$2)",
      [context.userId, "id" in data ? data.id : null]);
    const [row] = await sql.query<{n:number}>("select count(*)::int as n from notifications where user_id=$1 and read_at is null", [context.userId]);
    return { unread:row.n };
  });

export const unreadCount = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    void sweepExpiryReminders().catch(() => undefined);
    void sweepRetention().catch((err) => console.warn("[retention] sweep failed", err));
    void sweepMessageDigests().catch((err) => console.warn("[digest] sweep failed", err));
    const sql = await getSql();
    const [a, messages] = await Promise.all([
      sql.query<{ n: number; role: string | null; banned_at: unknown; deletion_requested_at: unknown; deletion_purge_at: unknown }>(
        `select (select count(*)::int from notifications where user_id=$1 and read_at is null) as n,
                p.role, p.banned_at, p.deletion_requested_at,
                case when p.deletion_requested_at is not null then p.deletion_requested_at + interval '30 days' end as deletion_purge_at
         from profiles p where p.user_id=$1`,
        [context.userId],
      ),
      unreadMessageCount(sql, context.userId),
    ]);
    // `admin` rides along so the header needs no separate profile request.
    return {
      notifications: a[0]?.n ?? 0,
      messages,
      admin: isActiveAdmin(a[0]),
      deletionPurgeAt: a[0]?.deletion_purge_at ? asIso(a[0].deletion_purge_at) : null,
    };
  });

export const blockUser = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ userId: z.string() }))
  .handler(async ({ context, data }) => {
    if (data.userId === context.userId) throw new Error("Kendinizi engelleyemezsiniz");
    const sql = await getSql();
    await sql.transaction(async (tx) => {
      await tx.query(
        "insert into user_blocks (blocker_id, blocked_id) values ($1,$2) on conflict (blocker_id, blocked_id) do nothing",
        [context.userId, data.userId],
      );
      await tx.query(
        "delete from seller_follows where (follower_id=$1 and seller_id=$2) or (follower_id=$2 and seller_id=$1)",
        [context.userId, data.userId],
      );
    });
    return { ok: true };
  });

export const unblockUser = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ userId: z.string() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql.query("delete from user_blocks where blocker_id=$1 and blocked_id=$2", [context.userId, data.userId]);
    return { ok: true };
  });

