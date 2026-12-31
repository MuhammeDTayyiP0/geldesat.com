import { asIso, listingNoFromSlug } from "@/lib/utils";
import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { auth } from "@/lib/auth/server";
import { isExpired, ownerActions } from "@/lib/listing-status";
import { canReviewSeller, firstInWindow, inheritedAttributes, isActiveAdmin, mapListing, rateLimit, revealListingPhone, viewerKey } from "@/lib/server/helpers";
import { getSellerResponseStats } from "@/lib/server/chat";
import { errorStatus, publicErrorMessage } from "@/lib/server/errors";
import { assertMobileJsonWrite } from "@/lib/server/mobile-auth";
import { recordListingView } from "@/lib/server/recently-viewed";
import { DELETED_USER_NAME } from "@/lib/server/retention";

async function sessionUserId(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user?.id ?? null;
}

export const Route = createFileRoute("/api/mobile/listings/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const sql = await getSql();
          const listingNo = listingNoFromSlug(params.id);
          const [rows, userId] = await Promise.all([
            sql.query<Record<string, unknown>>(
              `select l.*, (l.approved_at is not null) as approved, c.name as category_name, c.slug as category_slug,
                      p.display_name as seller_name, p.avatar_url as seller_avatar, s.name as store_name, s.slug as store_slug,
                      coalesce(p.phone_visibility, 'members') as phone_visibility, coalesce(p.show_whatsapp, true) as show_whatsapp,
                      (coalesce(nullif(trim(l.phone_override), ''), nullif(trim(p.phone), '')) is not null) as has_phone,
                      coalesce((select json_agg(b.kind) from boosts b where b.listing_id=l.id and b.ends_at>now()), '[]'::json) as boosts
               from listings l
               join categories c on c.id=l.category_id
               left join profiles p on p.user_id=l.user_id
               left join stores s on s.id=l.store_id
               where ${listingNo ? "l.listing_no = $1::bigint" : "l.id=$1 or lower(l.slug)=lower($1) or lower(l.legacy_slug)=lower($1)"}
               limit 1`,
              // Same rules as the site: the number at the end of an address identifies the
              // listing, so links stay good after a title edit.
              [listingNo ? String(listingNo) : params.id],
            ),
            sessionUserId(request),
          ]);
          if (!rows[0]) return Response.json({ success: false, error: "İlan bulunamadı." }, { status: 404 });
          const listing = mapListing(rows[0]);
          // Same rule as the site: sold and expired listings stay readable, the rest only for the owner or active admin.
          if (listing.status !== "ACTIVE" && listing.status !== "SOLD" && userId !== listing.user_id) {
            const adminProf = userId
              ? (await sql.query<{ role: string; banned_at: unknown; deletion_requested_at: unknown }>(
                  "select role, banned_at, deletion_requested_at from profiles where user_id=$1",
                  [userId],
                ))[0]
              : null;
            if (!isActiveAdmin(adminProf)) {
              return Response.json({ success: false, error: "İlan yayında değil." }, { status: 404 });
            }
          }
          const fetchSimilar = (narrow: boolean) => {
            const hasPriceBand = narrow && listing.price > 0;
            const queryParams: (string | number)[] = hasPriceBand
              ? [listing.category_id, listing.id, listing.price * 0.7, listing.price * 1.3]
              : [listing.category_id, listing.id];
            return sql.query<Record<string, unknown>>(
              `select l.*,c.name as category_name,c.slug as category_slug,p.display_name as seller_name,
                      s.name as store_name, s.slug as store_slug,
                      coalesce((select json_agg(b.kind) from boosts b where b.listing_id=l.id and b.ends_at>now()),'[]'::json) as boosts
               from listings l join categories c on c.id=l.category_id left join profiles p on p.user_id=l.user_id left join stores s on s.id=l.store_id
               where l.category_id=$1 and l.id<>$2 and l.status='ACTIVE' and (l.expires_at is null or l.expires_at>now())${hasPriceBand ? " and l.price between $3 and $4" : ""}
               order by l.created_at desc limit 4`,
              queryParams,
            );
          };
          const notOwner = Boolean(userId && userId !== listing.user_id);
          const [favoriteRows, history, similarNarrow, reviews, stats, responseStats, catAttrs, sellerReviewEligible, existingReview] = await Promise.all([
            userId
              ? sql.query<{ listing_id: string }>("select listing_id from favorites where user_id=$1 and listing_id=$2", [userId, listing.id])
              : Promise.resolve([]),
            sql.query<{ price: number | string; recorded_at: string }>(
              "select price,recorded_at from current_price_history where listing_id=$1 order by recorded_at asc limit 50",
              [listing.id],
            ),
            fetchSimilar(listing.price > 0),
            sql.query<Record<string, unknown>>(
              `select r.id,r.rating,r.comment,r.created_at,p.display_name as reviewer
               from reviews r left join profiles p on p.user_id=r.reviewer_id where r.seller_id=$1 order by r.created_at desc limit 6`,
              [listing.user_id],
            ),
            sql.query<{ favorite_count: number; phone_reveal_count: number; rating_avg: number; rating_count: number }>(
              `select
                (select count(*)::int from favorites where listing_id=$1) as favorite_count,
                (select count(distinct viewer_id)::int from phone_reveals where listing_id=$1) as phone_reveal_count,
                (select coalesce(avg(rating),0) from reviews where seller_id=$2) as rating_avg,
                (select count(*)::int from reviews where seller_id=$2) as rating_count`,
              [listing.id, listing.user_id],
            ),
            getSellerResponseStats(sql, listing.user_id),
            inheritedAttributes(listing.category_id),
            notOwner && userId ? canReviewSeller(sql, userId, listing.user_id) : Promise.resolve(false),
            notOwner && userId
              ? sql.query<{ rating: number; comment: string | null }>(
                  "select rating,comment from reviews where seller_id=$1 and reviewer_id=$2 limit 1",
                  [listing.user_id, userId],
                )
              : Promise.resolve([]),
            notOwner && userId ? recordListingView(userId, listing.id).catch(() => undefined) : Promise.resolve(),
          ]);
          const similarRows = similarNarrow.length > 0 || listing.price <= 0 ? similarNarrow : await fetchSimilar(false);
          const attrUnits = Object.fromEntries(
            catAttrs.flatMap((a) => (a.unit ? [[a.name, a.unit] as const] : [])),
          ) as Record<string, string>;
          const metric = stats[0];
          // One view per visitor and listing every 30 minutes; owners do not count.
          const countView = userId !== listing.user_id && firstInWindow(`view:${listing.id}:${viewerKey(request.headers, userId)}`, 30 * 60_000);
          const enrichedListing = {
            ...listing,
            seller_avatar: rows[0].seller_avatar ? String(rows[0].seller_avatar) : null,
            view_count: Number(listing.view_count || 0) + (countView ? 1 : 0),
          };
          if (countView) await sql.query("update listings set view_count=view_count+1 where id=$1", [listing.id]);
          const actions = userId === listing.user_id
            ? ownerActions({ status: listing.status, approved: Boolean(rows[0].approved), expired: isExpired(listing.expires_at) })
            : undefined;
          return Response.json(
            {
              success: true,
              listing: enrichedListing,
              isFavorite: favoriteRows.length > 0,
              isOwner: userId === listing.user_id,
              hasPhone: Boolean(rows[0].has_phone) && rows[0].phone_visibility !== "hidden",
              phoneVisibility: String(rows[0].phone_visibility),
              showWhatsapp: Boolean(rows[0].show_whatsapp),
              attrUnits,
              ownerActions: actions,
              history: history.map((row) => ({ price: Number(row.price), at: asIso(row.recorded_at) })),
              similar: similarRows.map(mapListing),
              reviews: reviews.map((row) => ({ id: String(row.id), rating: Number(row.rating), comment: String(row.comment ?? ''), reviewer: String(row.reviewer ?? DELETED_USER_NAME), at: asIso(row.created_at) })),
              sellerStats: { rating_avg: Number(metric?.rating_avg || 0), rating_count: Number(metric?.rating_count || 0), responseStats },
              favoriteCount: Number(metric?.favorite_count || 0),
              phoneRevealCount: Number(metric?.phone_reveal_count || 0),
              reviewEligibility: { eligible: sellerReviewEligible, existing: existingReview[0] ? { rating: Number(existingReview[0].rating), comment: existingReview[0].comment } : null },
            },
            { headers: { "Cache-Control": "private, no-store" } },
          );
        } catch (error) {
          const message = publicErrorMessage(error, "İlan yüklenemedi.");
          return Response.json({ success: false, error: message }, { status: errorStatus(error, 500) });
        }
      },
      POST: async ({ request, params }) => {
        const denied = assertMobileJsonWrite(request);
        if (denied) return denied;
        try {
          const userId = await sessionUserId(request);
          rateLimit(`mobile-phone:${viewerKey(request.headers, userId)}`, 30, 60_000);
          if (!userId) rateLimit(`phone-day:${viewerKey(request.headers)}`, 100, 24 * 60 * 60_000);
          let phone: string;
          try {
            phone = await revealListingPhone(params.id, userId ?? null);
          } catch (err) {
            const message = publicErrorMessage(err, "Telefon numarası alınamadı.");
            const status = errorStatus(err, /giriş yapın/.test(message) ? 401 : 404);
            return Response.json({ success: false, error: message }, { status });
          }
          return Response.json({ success: true, phone }, { headers: { "Cache-Control": "private, no-store" } });
        } catch (error) {
          const message = publicErrorMessage(error, "Telefon numarası alınamadı.");
          return Response.json({ success: false, error: message }, { status: errorStatus(error, 500) });
        }
      },
    },
  },
});
