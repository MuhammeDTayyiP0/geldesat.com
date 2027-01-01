import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSql } from "@/lib/db";
import { asJson, num } from "@/lib/utils";
import { notifyMany } from "../helpers";
import { moderationMiddleware, auditMany, likeTerm, paged, paging, PageInput, strOrNull, ts, tsOrNull, Where } from "./common";

/* ───────────────────────────── Reports ───────────────────────────── */

const ReportFilter = z.object({
  status: z.enum(["ALL", "OPEN", "CLOSED"]).default("OPEN"),
  kind: z.enum(["all", "listing", "conversation"]).default("all"),
  sort: z.enum(["newest", "oldest"]).default("newest"),
  listingId: z.string().max(200).optional(),
  userId: z.string().max(200).optional(),
  q: z.string().trim().max(120).optional(),
  ...PageInput,
});

export const adminListReports = createServerFn({ method: "POST" })
  .middleware([moderationMiddleware])
  .validator(ReportFilter)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const w = new Where();
    if (data.status !== "ALL") w.add(`r.status = ${w.param(data.status)}`);
    if (data.kind === "listing") w.add("r.conversation_id is null");
    if (data.kind === "conversation") w.add("r.conversation_id is not null");
    if (data.listingId) w.add(`r.listing_id = ${w.param(data.listingId)}`);
    if (data.userId) {
      const uid = w.param(data.userId);
      w.add(`(r.reporter_id = ${uid} or tp.user_id = ${uid})`);
    }
    if (data.q) {
      const rawNo = data.q.replace(/^#/, "");
      const like = w.param(likeTerm(data.q));
      const noLike = w.param(likeTerm(rawNo));
      w.add(
        `(r.reason ilike ${like} or r.details ilike ${like} or l.title ilike ${like} or (r.listing_snapshot->>'title') ilike ${like} or l.listing_no::text ilike ${noLike} or (r.listing_snapshot->>'listing_no') ilike ${noLike} or rp.display_name ilike ${like} or tp.display_name ilike ${like})`,
      );
    }
    const orderExpr = data.sort === "oldest" ? "(r.status = 'OPEN') desc, r.created_at asc" : "(r.status = 'OPEN') desc, r.created_at desc";
    const from = `
      from reports r
      left join listings l on l.id = r.listing_id
      left join profiles rp on rp.user_id = r.reporter_id
      left join conversations cv on cv.id = r.conversation_id
      left join profiles tp on tp.user_id = case
        when r.conversation_id is not null then coalesce(case when cv.buyer_id = r.reporter_id then cv.seller_id else cv.buyer_id end, r.evidence->>'target_id')
        else coalesce(l.user_id, r.listing_snapshot->>'user_id')
      end
      left join profiles rb on rb.user_id = r.resolved_by`;
    const { limit, offset } = paging(data.page, data.pageSize);
    const [rows, count, totals] = await Promise.all([
      sql.query<Record<string, unknown>>(
        `select r.id, r.listing_id, r.reason, r.details, r.status, r.created_at, r.conversation_id, r.message_id, r.reporter_id,
                r.resolved_at, r.resolution_note, coalesce(rb.display_name, null) as resolved_by_name,
                coalesce(l.title, r.listing_snapshot->>'title') as title, l.slug,
                coalesce(l.listing_no::text, r.listing_snapshot->>'listing_no') as listing_no, l.status as listing_status, l.expires_at as listing_expires_at,
                coalesce(case when l.id is not null and jsonb_array_length(l.images) > 0 then l.images->>0 end, r.listing_snapshot->>'cover') as cover,
                coalesce(rp.display_name, 'Üye') as reporter_name, tp.user_id as target_id, tp.display_name as target_name,
                (tp.banned_at is not null) as target_banned, tp.role as target_role, r.evidence,
                (select count(*) from reports r2 where r2.listing_id = r.listing_id and r.listing_id is not null
                   and r2.conversation_id is null and r2.status = 'OPEN') as same_listing_reports
         ${from} ${w.sql} order by ${orderExpr} limit ${limit} offset ${offset}`,
        w.params,
      ),
      sql.query<{ n: number }>(`select count(*) as n ${from} ${w.sql}`, w.params),
      sql.query<Record<string, unknown>>(
        `select count(*) filter (where status='OPEN') as open, count(*) filter (where status='CLOSED') as closed, count(*) as all from reports`,
      ),
    ]);

    // Conversation reports carry the chat as it was when reported, so moderators
    // can judge them even if messages are deleted later; the reporter chose to
    // share that chat. Reports filed before the copy existed read the live chat.
    type Evidence = { id: string; sender_id: string; content: string; kind?: string; image_id?: string | null; created_at: unknown };
    const convRows = rows.filter((x) => x.conversation_id);
    const needLiveIds = [
      ...new Set(
        convRows
          .filter((r) => !asJson<{ messages?: Evidence[] } | null>(r.evidence, null)?.messages)
          .map((r) => String(r.conversation_id)),
      ),
    ];
    const liveMsgsByConv = new Map<string, Evidence[]>();
    if (needLiveIds.length) {
      const msgRows = await sql.query<Evidence & { conversation_id: string; meta: unknown }>(
        `select conversation_id, id, sender_id, content, kind, meta, created_at
         from (
           select conversation_id, id, sender_id, content, kind, meta, created_at,
                  row_number() over (partition by conversation_id order by created_at desc) as rn
           from messages
           where conversation_id = any($1::text[]) and deleted_at is null
         ) m
         where rn <= 12
         order by created_at asc`,
        [needLiveIds],
      );
      for (const m of msgRows) {
        const list = liveMsgsByConv.get(m.conversation_id) ?? [];
        list.push({ ...m, image_id: asJson<{ image_id?: string }>(m.meta, {}).image_id ?? null });
        liveMsgsByConv.set(m.conversation_id, list);
      }
    }

    const excerpts = new Map<string, Array<{ who: string; text: string; at: string; reported: boolean; image_id: string | null }>>();
    for (const r of convRows) {
      const saved = asJson<{ messages?: Evidence[] } | null>(r.evidence, null)?.messages;
      const msgs: Evidence[] = saved ?? liveMsgsByConv.get(String(r.conversation_id)) ?? [];
      excerpts.set(
        String(r.id),
        msgs.map((m) => ({
          who: m.sender_id === r.reporter_id ? "Şikayet eden" : "Karşı taraf",
          text: m.content,
          at: ts(m.created_at),
          reported: m.id === r.message_id,
          image_id: m.kind === "image" ? (m.image_id ?? null) : null,
        })),
      );
    }

    const t = totals[0] ?? {};
    return {
      ...paged(
        rows.map((r) => {
          return {
            id: String(r.id),
            kind: r.conversation_id ? ("conversation" as const) : ("listing" as const),
            reason: String(r.reason),
            details: strOrNull(r.details),
            status: String(r.status),
            created_at: ts(r.created_at),
            resolved_at: tsOrNull(r.resolved_at),
            resolution_note: strOrNull(r.resolution_note),
            resolved_by_name: strOrNull(r.resolved_by_name),
            reporter_id: String(r.reporter_id),
            reporter_name: String(r.reporter_name),
            listing_id: strOrNull(r.listing_id),
            listing_title: strOrNull(r.title),
            listing_slug: strOrNull(r.slug),
            listing_no: num(r.listing_no),
            listing_status: strOrNull(r.listing_status),
            listing_expires_at: tsOrNull(r.listing_expires_at),
            cover: strOrNull(r.cover),
            reported_user_id: strOrNull(r.target_id),
            reported_user_name: strOrNull(r.target_name) ?? (r.conversation_id ? "Silinmiş kullanıcı" : null),
            reported_user_banned: Boolean(r.target_banned),
            reported_user_role: strOrNull(r.target_role),
            same_listing_reports: num(r.same_listing_reports),
            messages: excerpts.get(String(r.id)) ?? [],
          };
        }),
        num(count[0]?.n),
        data.page,
        data.pageSize,
      ),
      totals: { OPEN: num(t.open), CLOSED: num(t.closed), ALL: num(t.all) },
    };
  });

export type AdminReportRow = Awaited<ReturnType<typeof adminListReports>>["rows"][number];

/**
 * Close or reopen reports, optionally acting on what was reported in the same
 * step: take the listing down (rejected, owner notified) or suspend the reported member.
 */
export const adminResolveReports = createServerFn({ method: "POST" })
  .middleware([moderationMiddleware])
  .validator(
    z.object({
      ids: z.array(z.string().max(200)).min(1).max(200),
      status: z.enum(["OPEN", "CLOSED"]),
      note: z.string().trim().max(500).optional(),
      takeDownListing: z.boolean().default(false),
    }),
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const note = data.note?.trim() || null;
    // Only reports that really change state count: closing a closed report would
    // overwrite who closed it and when.
    const { rows, listings } = await sql.transaction(async (tx) => {
      const rows = await tx.query<{ id: string; listing_id: string | null; reason: string; conversation_id: string | null }>(
        "select id, listing_id, reason, conversation_id from reports where id = any($1::text[]) and status <> $2 for update",
        [data.ids, data.status],
      );
      const ids = rows.map((r) => r.id);
      if (ids.length) {
        if (data.status === "CLOSED") {
          await tx.query(
            "update reports set status = 'CLOSED', resolved_at = now(), resolved_by = $2, resolution_note = coalesce($3, resolution_note) where id = any($1::text[])",
            [ids, context.adminId, note],
          );
        } else {
          try {
            await tx.query(
              "update reports set status = 'OPEN', resolved_at = null, resolved_by = null, resolution_note = null where id = any($1::text[])",
              [ids],
            );
          } catch (err) {
            if (typeof err === "object" && err !== null && (err as { code?: string }).code === "23505") {
              throw new Error("Bu hedef için zaten açık bir şikayet var.");
            }
            throw err;
          }
        }
      }
      let listings: Array<{ id: string; user_id: string; title: string; slug: string; listing_no: number }> = [];
      if (data.takeDownListing && data.status === "CLOSED") {
        // A chat report points at the chat's listing, which may be the reporter's
        // own: only a report about the listing itself can take it down.
        const byListing = new Map<string, string>();
        for (const r of rows) {
          if (!r.conversation_id && r.listing_id && !byListing.has(r.listing_id)) {
            byListing.set(r.listing_id, r.reason);
          }
        }
        const listingEntries = [...byListing.entries()];
        if (listingEntries.length) {
          listings = await tx.query<{ id: string; user_id: string; title: string; slug: string; listing_no: number }>(
            `update listings l set status = 'REJECTED', approved_at = null, status_before_ban = null,
                rejection_reason = coalesce(nullif($2, ''), v.rsn, l.rejection_reason), updated_at = now()
             from unnest($1::text[], $3::text[]) as v(lid, rsn)
             where l.id = v.lid and l.status in ('PENDING', 'ACTIVE', 'INACTIVE')
             returning l.id, l.user_id, l.title, l.slug, l.listing_no`,
            [listingEntries.map(([id]) => id), note ?? "", listingEntries.map(([, rsn]) => rsn)],
          );
        }
      }
      return { rows, listings };
    });

    await notifyMany(
      listings.map((l) => {
        const why = note || rows.find((r) => !r.conversation_id && r.listing_id === l.id)?.reason || "Yayın kurallarına aykırılık";
        return {
          userId: l.user_id,
          type: "listing",
          title: "İlanınız yayından kaldırıldı",
          body: `"${l.title}" şikayet incelemesi sonucunda kaldırıldı. Gerekçe: ${why}`,
          link: `/ilan/${l.slug}`,
        };
      }),
    );
    await auditMany(sql, context.adminId, [
      ...listings.map((l) => {
        const why = note || rows.find((r) => !r.conversation_id && r.listing_id === l.id)?.reason || "Yayın kurallarına aykırılık";
        return {
          action: "listing.reject",
          targetType: "listing" as const,
          targetId: l.id,
          summary: `#${l.listing_no} "${l.title}" şikayet üzerine kaldırıldı — ${why}`,
        };
      }),
      ...rows.map((r) => ({
        action: data.status === "CLOSED" ? "report.close" : "report.reopen",
        targetType: "report" as const,
        targetId: r.id,
        summary: `Şikayet (${r.reason}) ${data.status === "CLOSED" ? "kapatıldı" : "yeniden açıldı"}${note ? ` — ${note}` : ""}`,
      })),
    ]);
    return { ok: true as const, count: rows.length, takenDown: listings.length };
  });

/* ───────────────────────────── Reviews ───────────────────────────── */

export const adminListReviews = createServerFn({ method: "POST" })
  .middleware([moderationMiddleware])
  .validator(
    z.object({
      q: z.string().trim().max(120).optional(),
      rating: z.number().int().min(0).max(5).default(0),
      ...PageInput,
    }),
  )
  .handler(async ({ data }) => {
    const sql = await getSql();
    const w = new Where();
    if (data.rating) w.add(`r.rating = ${w.param(data.rating)}`);
    if (data.q) {
      const like = w.param(likeTerm(data.q));
      const noLike = w.param(likeTerm(data.q.replace(/^#/, "")));
      w.add(`(r.comment ilike ${like} or sp.display_name ilike ${like} or rp.display_name ilike ${like} or l.title ilike ${like} or l.listing_no::text ilike ${noLike})`);
    }
    const from = `
      from reviews r
      left join profiles sp on sp.user_id = r.seller_id
      left join profiles rp on rp.user_id = r.reviewer_id
      left join listings l on l.id = r.listing_id`;
    const { limit, offset } = paging(data.page, data.pageSize);
    const [rows, count, dist] = await Promise.all([
      sql.query<Record<string, unknown>>(
        `select r.id, r.rating, r.comment, r.created_at, r.seller_id, r.reviewer_id, r.listing_id,
                coalesce(sp.display_name, 'Silinmiş kullanıcı') as seller_name,
                coalesce(rp.display_name, 'Silinmiş kullanıcı') as reviewer_name,
                (sp.user_id is null) as seller_deleted,
                (rp.user_id is null) as reviewer_deleted,
                l.title as listing_title, l.listing_no
         ${from} ${w.sql} order by r.created_at desc limit ${limit} offset ${offset}`,
        w.params,
      ),
      sql.query<{ n: number }>(`select count(*) as n ${from} ${w.sql}`, w.params),
      sql.query<{ rating: number; n: number }>("select rating, count(*) as n from reviews group by rating"),
    ]);
    return {
      ...paged(
        rows.map((r) => ({
          id: String(r.id),
          rating: num(r.rating),
          comment: strOrNull(r.comment),
          created_at: ts(r.created_at),
          seller_id: String(r.seller_id),
          reviewer_id: String(r.reviewer_id),
          seller_name: String(r.seller_name),
          reviewer_name: String(r.reviewer_name),
          seller_deleted: Boolean(r.seller_deleted),
          reviewer_deleted: Boolean(r.reviewer_deleted),
          listing_id: strOrNull(r.listing_id),
          listing_title: strOrNull(r.listing_title),
          listing_no: r.listing_no != null ? num(r.listing_no) : null,
        })),
        num(count[0]?.n),
        data.page,
        data.pageSize,
      ),
      distribution: Object.fromEntries(dist.map((d) => [num(d.rating), num(d.n)])) as Record<number, number>,
    };
  });

export const adminDeleteReviews = createServerFn({ method: "POST" })
  .middleware([moderationMiddleware])
  .validator(z.object({ ids: z.array(z.string().max(200)).min(1).max(200), reason: z.string().trim().max(300).optional() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql.query<{ id: string; rating: number; comment: string | null }>(
      "delete from reviews where id = any($1::text[]) returning id, rating, comment",
      [data.ids],
    );
    await auditMany(
      sql,
      context.adminId,
      rows.map((r) => ({
        action: "review.delete",
        targetType: "review",
        targetId: r.id,
        summary: `${r.rating}★ yorum silindi${data.reason ? ` — ${data.reason}` : ""}`,
        meta: { comment: r.comment?.slice(0, 200) },
      })),
    );
    return { ok: true as const, count: rows.length };
  });
