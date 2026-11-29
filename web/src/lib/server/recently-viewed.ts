import { asIso } from "@/lib/utils";
import { getSql } from "@/lib/db";
import { firstInWindow, listingSelect, mapListing, resetWindow, type ListingCard } from "./helpers";

/** How many recently viewed listings an account keeps. */
export const RECENT_LIMIT = 50;
const RECENT_VIEW_TTL_MS = 2 * 60_000;
const recentViewKeys = new Set<string>();

export function clearRecentViewThrottle(): void {
  for (const k of recentViewKeys) resetWindow(k);
  recentViewKeys.clear();
}

export type RecentListing = ListingCard & { viewed_at: string; live: boolean };

/** Note that a signed-in user opened a listing (not their own), keeping only the latest 50. */
export async function recordListingView(userId: string, listingId: string): Promise<void> {
  const key = `recview:${userId}:${listingId}`;
  if (!firstInWindow(key, RECENT_VIEW_TTL_MS)) return;
  recentViewKeys.add(key);
  const sql = await getSql();
  await sql.query(
    `with upserted as (
       insert into listing_views (user_id, listing_id, viewed_at)
       select $1, l.id, now() from listings l where l.id = $2 and l.user_id <> $1 and l.status in ('ACTIVE', 'SOLD')
       on conflict (user_id, listing_id) do update set viewed_at = now()
       returning listing_id
     )
     delete from listing_views
     where user_id = $1
       and exists (select 1 from upserted)
       and listing_id not in (
         select listing_id from listing_views where user_id = $1 order by viewed_at desc limit $3
       )`,
    [userId, listingId, RECENT_LIMIT],
  );
}

/** The user's recently viewed listings, newest first. `live` is false once a listing is off the air. */
export async function recentListings(userId: string, limit = RECENT_LIMIT): Promise<RecentListing[]> {
  const sql = await getSql();
  const rows = await sql.query<Record<string, unknown>>(
    `select ${listingSelect("", true)}, v.viewed_at,
            (l.status = 'ACTIVE' and (l.expires_at is null or l.expires_at > now())) as live,
            coalesce((select json_agg(b.kind) from boosts b where b.listing_id = l.id and b.ends_at > now()), '[]'::json) as boosts
     from listing_views v
     join listings l on l.id = v.listing_id
     join categories c on c.id = l.category_id
     left join profiles p on p.user_id = l.user_id
     left join stores s on s.id = l.store_id
     where v.user_id = $1
     order by v.viewed_at desc
     limit $2`,
    [userId, Math.min(Math.max(limit, 1), RECENT_LIMIT)],
  );
  return rows.map((row) => {
    const listing = mapListing(row);
    // A rejected or hidden listing must not keep showing through someone's history.
    const hidden = listing.status === "REJECTED" || listing.status === "INACTIVE" || listing.status === "PENDING";
    return {
      ...(hidden
        ? {
            ...listing,
            slug: "",
            title: "Bu ilan yayında değil",
            images: [],
            price: 0,
            description: "",
            city: null,
            district: null,
            neighborhood: null,
            lat: null,
            lng: null,
            attrs: {},
            category_name: "",
            category_slug: "",
            seller_name: undefined,
            store_name: undefined,
            store_slug: undefined,
            boosts: [],
          }
        : listing),
      viewed_at: asIso(row.viewed_at),
      live: Boolean(row.live),
    };
  });
}

/** Remove one listing from the history, or all of it when `listingId` is null. */
export async function clearRecent(userId: string, listingId: string | null): Promise<void> {
  const sql = await getSql();
  if (listingId) {
    resetWindow(`recview:${userId}:${listingId}`);
    await sql.query("delete from listing_views where user_id = $1 and listing_id = $2", [userId, listingId]);
  } else {
    const prefix = `recview:${userId}:`;
    for (const k of recentViewKeys) {
      if (k.startsWith(prefix)) {
        resetWindow(k);
        recentViewKeys.delete(k);
      }
    }
    await sql.query("delete from listing_views where user_id = $1", [userId]);
  }
}
