import { getSql, type Sql } from "@/lib/db";
import { asIso, asJson, listingNoFromSlug, newId, num } from "@/lib/utils";
import { resolveNotifyPrefs, type NotifyChannelPrefs, type PhoneVisibility } from "@/lib/notification-prefs";
import { isInQuietHours, resolveUserPrefs } from "@/lib/user-prefs";
import { findCategory, getCategoryTree, subtreeOf } from "./category-cache";
import { RateLimitError } from "./errors";
import { broadcastUserInbox } from "./chat-bus";

export type CategoryRow = {
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  icon: string | null;
  sort_order: number;
  has_children?: boolean;
};

export type ListingCard = {
  /** Set by the owner lists: whether moderation has approved it. */
  approved?: boolean;
  id: string;
  /** Public listing number ("İlan No"), also the tail of the URL slug. */
  listing_no: number;
  slug: string;
  user_id: string;
  store_id: string | null;
  category_id: string;
  title: string;
  description: string;
  price: number;
  currency: string;
  status: string;
  city: string | null;
  district: string | null;
  neighborhood: string | null;
  lat: number | null;
  lng: number | null;
  images: string[];
  attrs: Record<string, string | number>;
  view_count: number;
  featured_until: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  category_name?: string;
  category_slug?: string;
  seller_name?: string;
  store_name?: string;
  store_slug?: string;
  boosts?: string[];
  rejection_reason?: string | null;
  previous_price?: number | null;
  distance_km?: number | null;
};

export type AttrDef = {
  id: string;
  name: string;
  type: string;
  options: string[] | null;
  unit: string | null;
  required: boolean;
};

const MAX_BUCKETS = 50_000;
const buckets = new Map<string, { n: number; t: number; w: number }>();
const securityBuckets = new Map<string, { n: number; t: number; w: number }>();
let lastPrune = 0;

const MAX_DEDUP_BUCKETS = 50_000;
const dedupBuckets = new Map<string, number>();
let lastDedupPrune = 0;

const SECURITY_PREFIXES = ["ota-publish-", "account-delete:", "phone-day:", "mobile-oauth-", "admin-"];

function bucketFor(key: string) {
  return SECURITY_PREFIXES.some((p) => key.startsWith(p)) ? securityBuckets : buckets;
}

/** Drop expired windows so the map does not grow with every visitor ever seen. */
function pruneBuckets(now: number, force = false) {
  if (!force && now - lastPrune < 60_000) return;
  lastPrune = now;
  for (const [key, hit] of buckets) if (now - hit.t > hit.w) buckets.delete(key);
  for (const [key, hit] of securityBuckets) if (now - hit.t > hit.w) securityBuckets.delete(key);
}

/** Drop expired dedup entries separately so view/error floods never evict security rate-limit buckets. */
function pruneDedupBuckets(now: number, force = false) {
  if (!force && now - lastDedupPrune < 60_000) return;
  lastDedupPrune = now;
  for (const [key, expiresAt] of dedupBuckets) if (now >= expiresAt) dedupBuckets.delete(key);
}

/** Check whether a rate-limit bucket is currently exhausted without incrementing it. */
export function isRateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const map = bucketFor(key);
  const hit = map.get(key);
  if (!hit || now - hit.t > windowMs) return false;
  return hit.n >= max;
}

/**
 * Fixed-window, in-process limiter. Correct for the single Node process this
 * app runs as on Coolify; several replicas would each keep their own counts.
 */
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  pruneBuckets(now);
  const map = bucketFor(key);
  const hit = map.get(key);
  if (!hit || now - hit.t > windowMs) {
    if (!hit && map.size >= MAX_BUCKETS) {
      pruneBuckets(now, true);
      if (map.size >= MAX_BUCKETS) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
    }
    map.set(key, { n: 1, t: now, w: windowMs });
    return;
  }
  if (hit.n >= max) {
    throw new RateLimitError();
  }
  hit.n += 1;
}

export function mapListing(row: Record<string, unknown>): ListingCard {
  const status = String(row.status);
  return {
    id: String(row.id),
    listing_no: num(row.listing_no),
    slug: String(row.slug),
    user_id: String(row.user_id),
    store_id: row.store_id ? String(row.store_id) : null,
    category_id: String(row.category_id),
    title: String(row.title),
    description: String(row.description ?? ""),
    price: num(row.price),
    currency: String(row.currency ?? "TRY"),
    status,
    city: row.city ? String(row.city) : null,
    district: row.district ? String(row.district) : null,
    neighborhood: row.neighborhood ? String(row.neighborhood) : null,
    lat: row.lat == null ? null : num(row.lat),
    lng: row.lng == null ? null : num(row.lng),
    images: asJson<string[]>(row.images, []),
    attrs: asJson<Record<string, string | number>>(row.attrs, {}),
    view_count: num(row.view_count),
    featured_until: row.featured_until ? asIso(row.featured_until) : null,
    expires_at: row.expires_at ? asIso(row.expires_at) : null,
    created_at: asIso(row.created_at),
    updated_at: asIso(row.updated_at),
    category_name: row.category_name ? String(row.category_name) : undefined,
    category_slug: row.category_slug ? String(row.category_slug) : undefined,
    seller_name: row.seller_name ? String(row.seller_name) : undefined,
    store_name: row.store_name ? String(row.store_name) : undefined,
    store_slug: row.store_slug ? String(row.store_slug) : undefined,
    boosts: asJson<string[]>(row.boosts, []),
    rejection_reason: status === "REJECTED" && row.rejection_reason ? String(row.rejection_reason) : null,
    previous_price: row.previous_price != null && num(row.previous_price) > num(row.price) ? num(row.previous_price) : null,
    distance_km: row.distance_km != null && Number.isFinite(Number(row.distance_km)) ? Math.round(Number(row.distance_km) * 10) / 10 : null,
  };
}

export async function subtreeIds(slugOrId: string): Promise<string[]> {
  const tree = await getCategoryTree();
  const cat = findCategory(tree, slugOrId);
  return cat ? subtreeOf(tree, cat.id) : [];
}

export async function inheritedAttributes(categoryId: string): Promise<AttrDef[]> {
  const sql = await getSql();
  const rows = await sql.query<Record<string, unknown>>(
    `with recursive chain as (
       select id, parent_id from categories where id = $1
       union all
       select c.id, c.parent_id from categories c join chain ch on ch.parent_id = c.id
     )
     select distinct on (a.id) a.id, a.name, a.type, a.options, a.unit, ca.required
     from chain ch
     join category_attributes ca on ca.category_id = ch.id
     join attribute_defs a on a.id = ca.attribute_id
     order by a.id, ca.required desc`,
    [categoryId],
  );
  return rows
    .map((r) => ({
      id: String(r.id),
      name: String(r.name),
      type: String(r.type),
      options: asJson<string[] | null>(r.options, null),
      unit: r.unit ? String(r.unit) : null,
      required: Boolean(r.required),
    }))
    .sort((a, b) => Number(b.required) - Number(a.required) || a.name.localeCompare(b.name, "tr"));
}

/**
 * Admins are granted explicitly, never by sign-up order: either by SQL
 * (`update profiles set role='ADMIN' where user_id=…`) or by listing the
 * account's email in `ADMIN_EMAILS` (comma-separated). The env route only
 * applies once Better Auth marks the email verified (e.g. Google sign-in), so a
 * password sign-up cannot claim an admin address it does not own.
 */
export function bootstrapAdminEmails(): Set<string> {
  const raw = typeof process !== "undefined" ? process.env.ADMIN_EMAILS : undefined;
  return new Set(
    (raw ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export async function isBootstrapAdmin(sql: Awaited<ReturnType<typeof getSql>>, userId: string): Promise<boolean> {
  const emails = bootstrapAdminEmails();
  if (!emails.size) return false;
  try {
    const rows = await sql.query<{ email: string | null; emailVerified: boolean | null }>(
      'select email, "emailVerified" from "user" where id = $1 limit 1',
      [userId],
    );
    const email = rows[0]?.email?.trim().toLowerCase();
    return Boolean(rows[0]?.emailVerified && email && emails.has(email));
  } catch {
    return false;
  }
}

export async function ensureProfile(
  userId: string,
  seed?: { name?: string | null; email?: string | null; image?: string | null },
) {
  const sql = await getSql();

  const existing = await sql.query<{
    user_id: string;
    role: string;
    display_name?: string | null;
    banned_at: unknown;
    deletion_requested_at: unknown;
  }>(
    "select user_id, role, display_name, banned_at, deletion_requested_at from profiles where user_id = $1",
    [userId],
  );

  const seedName = seed?.name?.trim();
  const seedEmail = seed?.email?.trim();
  const seedImage = seed?.image ?? null;
  const adminEmails = bootstrapAdminEmails();

  if (existing[0]) {
    const needsDisplayName =
      (!existing[0].display_name || existing[0].display_name === "Üye") &&
      (!seedName || seedName === "Üye");
    const mightPromoteAdmin =
      existing[0].role !== "ADMIN" &&
      !existing[0].banned_at &&
      !existing[0].deletion_requested_at &&
      adminEmails.size > 0;

    let resolvedName = seedName;
    let isBootAdmin = false;

    if (needsDisplayName || mightPromoteAdmin) {
      try {
        const uRows = await sql.query<{
          name?: string | null;
          email?: string | null;
          emailVerified?: boolean | null;
        }>('select name, email, "emailVerified" from "user" where id = $1 limit 1', [userId]);
        if (uRows[0]) {
          if (!resolvedName && uRows[0].name) resolvedName = uRows[0].name.trim();
          const email = uRows[0].email?.trim().toLowerCase();
          isBootAdmin = Boolean(uRows[0].emailVerified && email && adminEmails.has(email));
        }
      } catch {
        // "user" table might not exist in un-migrated dev environments
      }
    }

    const updateName =
      (!existing[0].display_name || existing[0].display_name === "Üye") &&
      resolvedName &&
      resolvedName !== "Üye"
        ? resolvedName
        : null;
    const promote = mightPromoteAdmin && isBootAdmin;

    if (updateName && promote) {
      await sql.query("update profiles set display_name = $1, role = 'ADMIN' where user_id = $2", [updateName, userId]);
      existing[0].display_name = updateName;
      existing[0].role = "ADMIN";
    } else if (updateName) {
      await sql.query("update profiles set display_name = $1 where user_id = $2", [updateName, userId]);
      existing[0].display_name = updateName;
    } else if (promote) {
      await sql.query("update profiles set role = 'ADMIN' where user_id = $1", [userId]);
      existing[0].role = "ADMIN";
    }
    return existing[0];
  }

  let resolvedName = seedName;
  let resolvedEmail = seedEmail;
  let resolvedImage = seedImage;
  let isBootAdmin = false;

  if (!resolvedName || !resolvedEmail || adminEmails.size > 0) {
    try {
      const uRows = await sql.query<{
        name?: string | null;
        email?: string | null;
        image?: string | null;
        emailVerified?: boolean | null;
      }>('select name, email, image, "emailVerified" from "user" where id = $1 limit 1', [userId]);
      if (uRows[0]) {
        if (!resolvedName && uRows[0].name) resolvedName = uRows[0].name.trim();
        if (!resolvedEmail && uRows[0].email) resolvedEmail = uRows[0].email.trim();
        if (!resolvedImage && uRows[0].image) resolvedImage = uRows[0].image;
        const email = uRows[0].email?.trim().toLowerCase();
        isBootAdmin = Boolean(uRows[0].emailVerified && email && adminEmails.has(email));
      }
    } catch {
      // "user" table might not exist in un-migrated dev environments
    }
  }

  const role = isBootAdmin ? "ADMIN" : "USER";
  const name = resolvedName || resolvedEmail?.split("@")[0] || "Üye";
  // The sign-up form accepts any `image` URL; a public profile must not load it
  // (unreviewed picture, visitors' IPs sent elsewhere). Only Google's photos pass.
  const avatar = resolvedImage && /^https:\/\/[a-z0-9-]+\.googleusercontent\.com\//.test(resolvedImage) ? resolvedImage : null;
  const inserted = await sql.query<{
    user_id: string;
    role: string;
    display_name: string;
    banned_at: unknown;
    deletion_requested_at: unknown;
  }>(
    `insert into profiles (user_id, display_name, avatar_url, role, terms_accepted_at, terms_version)
     values ($1, $2, $3, $4, now(), $5)
     on conflict (user_id) do nothing
     returning user_id, role, display_name, banned_at, deletion_requested_at`,
    [userId, name, avatar, role, TERMS_VERSION],
  );
  if (inserted[0]) return inserted[0];

  const row = await sql.query<{
    user_id: string;
    role: string;
    display_name: string;
    banned_at: unknown;
    deletion_requested_at: unknown;
  }>(
    "select user_id, role, display_name, banned_at, deletion_requested_at from profiles where user_id = $1",
    [userId],
  );
  return row[0] ?? { user_id: userId, role, display_name: name, banned_at: null, deletion_requested_at: null };
}

export function isActiveAdmin(
  profile: { role?: unknown; banned_at?: unknown; deletion_requested_at?: unknown } | null | undefined,
): boolean {
  return Boolean(profile && profile.role === "ADMIN" && profile.banned_at == null && profile.deletion_requested_at == null);
}

export async function requireAdmin(userId: string) {
  const profile = await ensureProfile(userId);
  if (!isActiveAdmin(profile)) {
    throw new Error("Yetkisiz işlem");
  }
  return profile;
}

export async function creditBalance(userId: string) {
  const sql = await getSql();
  const rows = await sql.query<{ bal: number }>(
    "select coalesce(sum(amount),0)::int as bal from credit_ledger where user_id = $1",
    [userId],
  );
  return rows[0]?.bal ?? 0;
}

/**
 * A device gets push only while its session lives, so a lost phone stops
 * receiving message previews once its sessions are revoked. Rows from before
 * session_id existed count as live while the member has any session.
 */
export const LIVE_PUSH_TOKEN = `exists (
  select 1 from "session" s
  where s."userId" = t.user_id and s."expiresAt" > now() and (t.session_id is null or s.id = t.session_id)
)`;

export type NotifyItem = {
  userId: string;
  type: string;
  title: string;
  body: string;
  link: string;
};

export async function notify(userId: string, type: string, title: string, body: string, link: string) {
  await notifyMany([{ userId, type, title, body, link }]);
}

/**
 * Send in-app + push notifications to many recipients in batched SQL & Expo
 * requests, preserving per-user notification preferences, quiet hours, and
 * instant SSE delivery without N+1 queries.
 */
export async function notifyMany(items: readonly NotifyItem[]): Promise<void> {
  if (!items.length) return;
  const sql = await getSql();
  if (items.length <= 250) {
    const deliver = await writeNotifications(sql,items);
    deliver(sql);
    return;
  }
  const batch = crypto.randomUUID();
  await sql.query(
    `insert into pending_notifications(batch_id,user_id,kind,title,body,link)
     select $1,p.user_id,x.kind,x.title,x.body,x.link
     from unnest($2::text[],$3::text[],$4::text[],$5::text[],$6::text[]) x(uid,kind,title,body,link)
     join profiles p on p.user_id=x.uid`,
    [batch,items.map(i=>i.userId),items.map(i=>i.type),items.map(i=>i.title),items.map(i=>i.body),items.map(i=>i.link)],
  );
  await drainNotifications(sql,batch);
}

export async function drainNotifications(sql:Sql,batch?:string) {
  let count=0;
  // Limit the background sweep. A freshly queued batch is normally processed immediately.
  while (batch || count<2500) {
    const page = await sql.transaction(async tx=>{
      const items=await tx.query<NotifyItem>(
        `delete from pending_notifications where id in (
          select id from pending_notifications where ($1::text is null or batch_id=$1)
          order by id limit 250 for update skip locked
        ) returning user_id as "userId",kind as type,title,body,link`,[batch ?? null],
      );
      if (!items.length) return null;
      return {n:items.length,deliver:await writeNotifications(tx,items)};
    });
    if (!page) break;
    count+=page.n;
    page.deliver(sql);
  }
  return count;
}

async function writeNotifications(sql:Sql,items:readonly NotifyItem[]) {
  const userIds = [...new Set(items.map((item) => item.userId))];
  const prefRows = await sql.query<{ user_id: string; notify_prefs: unknown; user_prefs: unknown }>(
    "select user_id, notify_prefs, user_prefs from profiles where user_id = any($1::text[])",
    [userIds],
  );
  const prefByUser = new Map(prefRows.map((row) => [row.user_id, row]));

  const inappIds: string[] = [];
  const inappUsers: string[] = [];
  const inappTypes: string[] = [];
  const inappTitles: string[] = [];
  const inappBodies: string[] = [];
  const inappLinks: string[] = [];
  const pushItems: NotifyItem[] = [];

  for (const item of items) {
    const row = prefByUser.get(item.userId);
    const prefs = resolveNotifyPrefs(asJson(row?.notify_prefs, {}));
    const channel = (prefs as Record<string, NotifyChannelPrefs | undefined>)[item.type] ?? { inapp: true, push: true };

    if (channel.inapp) {
      inappIds.push(`ntf_${crypto.randomUUID().slice(0, 12)}`);
      inappUsers.push(item.userId);
      inappTypes.push(item.type);
      inappTitles.push(item.title);
      inappBodies.push(item.body);
      inappLinks.push(item.link);
    }
    if (channel.push) {
      const userPrefs = resolveUserPrefs(asJson(row?.user_prefs, {}));
      if (!isInQuietHours(userPrefs.quiet_hours)) {
        pushItems.push(item);
      }
    }
  }

  if (inappIds.length) {
    await sql.query(
      `insert into notifications (id, user_id, type, title, body, link)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[])`,
      [inappIds, inappUsers, inappTypes, inappTitles, inappBodies, inappLinks],
    );
  }
  return (db:Sql) => {
    for (const uid of new Set(inappUsers)) broadcastUserInbox(uid, { type: "notification" });
    if (pushItems.length) void sendPushMany(db,pushItems).catch(err=>console.warn("[push] delivery failed",err));
  };
}

const ALLOWED_UPLOAD_PATH = /^\/uploads\/[-a-zA-Z0-9_.]+\.(webp|jpg|jpeg|png)$/i;
const ALLOWED_MOBILE_IMAGE_PATH = /^\/api\/mobile\/images\/[0-9a-f-]{36}$/i;

/**
 * Sign-up on the site and in the app happens under this version of the terms;
 * change it when their text changes. Both sign-up screens say so before the
 * account exists, so creating the profile is the moment of acceptance.
 */
export const TERMS_VERSION = "2026-09-16";

/** Deliberately vague: saying "registered on another account" would let anyone test numbers. */
export const PHONE_UNAVAILABLE = "Bu telefon numarası kullanılamıyor. Sorun olduğunu düşünüyorsanız destek ekibine yazın.";

/** Normalize a TR mobile number to 05XXXXXXXXX. */
export function normalizeTrPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  let n = digits;
  if (n.startsWith("90") && n.length === 12) n = n.slice(2);
  if (n.length === 10 && n.startsWith("5")) n = `0${n}`;
  if (!/^05\d{9}$/.test(n)) {
    throw new Error("Geçerli bir cep telefonu girin (5xx xxx xx xx).");
  }
  return n;
}

/**
 * Listing photos must be files uploaded to this site. `existing` (the photos a
 * listing already has) is accepted unchanged so older listings that still carry
 * external or inline images can be edited without re-uploading.
 */
export function assertImages(images: string[], existing: string[] = []) {
  if (images.length > 10) throw new Error("En fazla 10 fotoğraf yükleyebilirsiniz.");
  for (const img of images) {
    if (ALLOWED_UPLOAD_PATH.test(img) || ALLOWED_MOBILE_IMAGE_PATH.test(img)) continue;
    if (existing.includes(img)) continue;
    throw new Error("Geçersiz görsel. Lütfen fotoğrafı yeniden yükleyin.");
  }
}

export function listingSelect(extra = "", onlyCover = false) {
  const imagesExpr = onlyCover
    ? "case when jsonb_array_length(l.images) > 0 then jsonb_build_array(l.images->0) else '[]'::jsonb end as images"
    : "l.images";
  // Cards only show a teaser, so lists don't carry every listing's full text.
  const descriptionExpr = onlyCover ? "left(l.description, 160) as description" : "l.description";
  return `
    l.id, l.listing_no, l.slug, l.user_id, l.store_id, l.category_id, l.title, ${descriptionExpr},
    l.price, l.currency, l.status, l.city, l.district, l.neighborhood, l.lat, l.lng,
    ${imagesExpr}, l.attrs, l.view_count, l.featured_until, l.expires_at, l.created_at, l.updated_at,
    c.name as category_name, c.slug as category_slug,
    coalesce(p.display_name, 'Satıcı') as seller_name,
    s.name as store_name, s.slug as store_slug,
    (select ph.price from current_price_history ph where ph.listing_id = l.id and ph.price > l.price order by ph.recorded_at desc limit 1) as previous_price
    ${extra}
  `;
}

/** True the first time `key` is seen within `windowMs` (in-process, isolated from `rateLimit`). */
export function firstInWindow(key: string, windowMs: number): boolean {
  const now = Date.now();
  pruneDedupBuckets(now);
  const expiresAt = dedupBuckets.get(key);
  if (expiresAt !== undefined && now < expiresAt) return false;
  if (expiresAt === undefined && dedupBuckets.size >= MAX_DEDUP_BUCKETS) {
    pruneDedupBuckets(now, true);
    if (dedupBuckets.size >= MAX_DEDUP_BUCKETS) {
      const oldest = dedupBuckets.keys().next().value;
      if (oldest !== undefined) dedupBuckets.delete(oldest);
    }
  }
  dedupBuckets.set(key, now + windowMs);
  return true;
}

export function releaseWindow(key: string): void {
  dedupBuckets.delete(key);
}

/** Start the window over, so the next `firstInWindow(key)` is true again. */
export function resetWindow(key: string): void {
  dedupBuckets.delete(key);
}

type QuerySql = { query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]> };

/**
 * A buyer may review a seller only after a real exchange: both of them have
 * written in a conversation, so one unanswered message is not enough.
 */
export async function canReviewSeller(sql: QuerySql, reviewerId: string, sellerId: string): Promise<boolean> {
  const rows = await sql.query<{ ok: number }>(
    `select 1 as ok from conversations c
     where ((c.buyer_id=$1 and c.seller_id=$2) or (c.buyer_id=$2 and c.seller_id=$1))
       and exists (select 1 from messages m where m.conversation_id=c.id and m.sender_id=$1)
       and exists (select 1 from messages m where m.conversation_id=c.id and m.sender_id=$2)
     limit 1`,
    [reviewerId, sellerId],
  );
  return Boolean(rows[0]);
}

/**
 * A reviewer has one rating per seller; rating again replaces it. The listing is
 * only context, so it is kept only if it really is that seller's.
 */
export async function saveReview(sql: QuerySql, reviewerId: string, sellerId: string, listingId: string | null, rating: number, comment: string | null) {
  rateLimit(`review:${reviewerId}`, 10, 60_000);
  await sql.query(
    `insert into reviews (id, seller_id, reviewer_id, listing_id, rating, comment)
     values ($1, $2, $3, (select id from listings where id = $4 and user_id = $2), $5, $6)
     on conflict (seller_id, reviewer_id) do update
       set listing_id = excluded.listing_id, rating = excluded.rating, comment = excluded.comment, created_at = now()`,
    [newId("rev"), sellerId, reviewerId, listingId, rating, comment || null],
  );
}

export const REVIEW_NOT_ELIGIBLE = "Yalnızca karşılıklı mesajlaştığınız satıcıları puanlayabilirsiniz.";

/** A user's still-open report on a listing; repeats are dropped instead of queued again. */
export async function hasOpenReport(sql: QuerySql, listingId: string, reporterId: string): Promise<boolean> {
  const rows = await sql.query<{ id: string }>(
    "select id from reports where listing_id=$1 and reporter_id=$2 and conversation_id is null and status='OPEN' limit 1",
    [listingId, reporterId],
  );
  return Boolean(rows[0]);
}

/** File a listing report with a copy of the listing, so it survives edits and deletion. */
export async function insertListingReport(sql: QuerySql, listingId: string, reporterId: string, reason: string, details: string | null) {
  try {
    await sql.query(
      `insert into reports (id, listing_id, reporter_id, reason, details, listing_snapshot)
       select $1, l.id, $3, $4, $5,
              jsonb_build_object('title', l.title, 'slug', l.slug, 'listing_no', l.listing_no, 'user_id', l.user_id, 'cover', l.images->>0)
       from listings l where l.id = $2`,
      [newId("rep"), listingId, reporterId, reason, details || null],
    );
  } catch (err) {
    if (typeof err === "object" && err !== null && (err as { code?: string }).code === "23505") return;
    throw err;
  }
}

/** Best-effort visitor identity for de-duplicating counters and rate limiting (behind Coolify's proxy). */
export function viewerKey(headers: Headers, userId?: string | null): string {
  if (userId) return `u:${userId}`;
  // TRUSTED_IP_HEADER names the header the edge overwrites itself (Cloudflare:
  // cf-connecting-ip, or x-real-ip when configured). Otherwise prefer the rightmost
  // entry of X-Forwarded-For (appended by our own reverse proxy), falling back to
  // x-real-ip only when XFF is absent.
  const trusted = process.env.TRUSTED_IP_HEADER?.trim();
  const fromEdge = trusted ? headers.get(trusted)?.split(",")[0]?.trim() : undefined;
  const xffParts = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);
  const forwarded = xffParts.length ? xffParts[Math.max(0, xffParts.length - hops)] : undefined;
  const realIp = headers.get("x-real-ip")?.trim();
  return `ip:${fromEdge || forwarded || realIp || "unknown"}`;
}

/**
 * The phone a viewer may see for a live listing, honouring the seller's
 * visibility setting, and records the reveal. Throws a user-facing error.
 */
export async function revealListingPhone(listingRef: string, viewerId: string | null): Promise<string> {
  // Enough for any real buyer, too little to harvest sellers' numbers.
  if (viewerId) rateLimit(`phone-day:${viewerId}`, 300, 24 * 60 * 60_000);
  const sql = await getSql();
  const listingNo = listingNoFromSlug(listingRef);
  const rows = await sql.query<{
    id: string;
    user_id: string;
    phone_override: string | null;
    phone: string | null;
    phone_visibility: PhoneVisibility | null;
    banned_at: unknown;
    deletion_requested_at: unknown;
  }>(
    `select l.id, l.user_id, l.phone_override, p.phone, p.phone_visibility, p.banned_at, p.deletion_requested_at
     from listings l left join profiles p on p.user_id = l.user_id
     where (${listingNo ? "l.listing_no = $1::bigint" : "l.id=$1 or lower(l.slug)=lower($1) or lower(l.legacy_slug)=lower($1)"})
       and l.status='ACTIVE'
       and (l.expires_at is null or l.expires_at > now())
     limit 1`,
    [listingNo ? String(listingNo) : listingRef],
  );
  const row = rows[0];
  if (!row || row.banned_at != null || row.deletion_requested_at != null) throw new Error("İlan bulunamadı.");
  if (viewerId && viewerId !== row.user_id) {
    const blocked = await sql.query<{ blocker_id: string }>(
      "select blocker_id from user_blocks where (blocker_id=$1 and blocked_id=$2) or (blocker_id=$2 and blocked_id=$1) limit 1",
      [viewerId, row.user_id],
    );
    if (blocked[0]) throw new Error("Bu kullanıcıya erişilemiyor.");
  }
  const visibility = row.phone_visibility ?? "members";
  if (visibility === "hidden") throw new Error("Satıcı telefonunu paylaşmıyor; mesajla ulaşabilirsiniz.");
  if (visibility === "members" && !viewerId) throw new Error("Telefonu görmek için giriş yapın.");
  const phone = row.phone_override || row.phone;
  if (!phone) throw new Error("Satıcı telefon numarası paylaşmamış.");
  await sql.query("insert into phone_reveals (listing_id, viewer_id) values ($1,$2)", [row.id, viewerId ?? "anon"]);
  return phone;
}

/**
 * The number on the app icon: unread messages the way the Messages tab counts
 * them, plus bell notifications about anything else, so a message is not counted
 * twice and hidden or archived chats do not count at all.
 */
export async function appBadgeCount(sql: QuerySql, userId: string): Promise<number> {
  const rows = await sql.query<{ n: number }>(
    `select (select count(*)::int from notifications where user_id=$1 and read_at is null and type <> 'message')
          + (select count(*)::int from messages m join conversations cv on cv.id = m.conversation_id
             where m.read_at is null and m.sender_id <> $1 and (cv.buyer_id = $1 or cv.seller_id = $1)
               and (case when cv.buyer_id = $1 then cv.buyer_hidden_at else cv.seller_hidden_at end) is null
               and (case when cv.buyer_id = $1 then cv.buyer_archived_at else cv.seller_archived_at end) is null) as n`,
    [userId],
  );
  return rows[0]?.n ?? 0;
}

async function appBadgeCountsForUsers(sql: QuerySql, userIds: string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (!userIds.length) return result;
  if (userIds.length === 1) {
    result.set(userIds[0], await appBadgeCount(sql, userIds[0]));
    return result;
  }
  const [notifRows, msgRows] = await Promise.all([
    sql.query<{ user_id: string; n: number }>(
      `select user_id, count(*)::int as n
       from notifications
       where user_id = any($1::text[]) and read_at is null and type <> 'message'
       group by user_id`,
      [userIds],
    ),
    sql.query<{ user_id: string; n: number }>(
      `select u.user_id, count(*)::int as n
       from unnest($1::text[]) as u(user_id)
       join conversations cv on cv.buyer_id = u.user_id or cv.seller_id = u.user_id
       join messages m on m.conversation_id = cv.id
       where m.read_at is null
         and m.sender_id <> u.user_id
         and (case when cv.buyer_id = u.user_id then cv.buyer_hidden_at else cv.seller_hidden_at end) is null
         and (case when cv.buyer_id = u.user_id then cv.buyer_archived_at else cv.seller_archived_at end) is null
       group by u.user_id`,
      [userIds],
    ),
  ]);
  for (const r of notifRows) result.set(r.user_id, (result.get(r.user_id) ?? 0) + r.n);
  for (const r of msgRows) result.set(r.user_id, (result.get(r.user_id) ?? 0) + r.n);
  return result;
}

async function sendPushMany(sql: QuerySql, items: readonly NotifyItem[]): Promise<void> {
  try {
    const pushUserIds = [...new Set(items.map((i) => i.userId))];
    const devices = await sql.query<{ user_id: string; token: string }>(
      `select t.user_id, t.token
       from mobile_push_tokens t
       where t.user_id = any($1::text[]) and ${LIVE_PUSH_TOKEN}`,
      [pushUserIds],
    );
    if (!devices.length) return;

    const tokensByUser = new Map<string, string[]>();
    for (const d of devices) {
      const arr = tokensByUser.get(d.user_id);
      if (arr) {
        if (arr.length < 20) arr.push(d.token);
      } else {
        tokensByUser.set(d.user_id, [d.token]);
      }
    }

    const activeUserIds = [...tokensByUser.keys()];
    const badges = await appBadgeCountsForUsers(sql, activeUserIds);
    const messages: Array<{
      to: string;
      title: string;
      body: string;
      sound: string;
      badge: number;
      data: { link: string };
      channelId: string;
    }> = [];

    for (const item of items) {
      const tokens = tokensByUser.get(item.userId);
      if (!tokens?.length) continue;
      const badge = badges.get(item.userId) ?? 0;
      for (const token of tokens) {
        messages.push({
          to: token,
          title: item.title,
          body: item.body,
          sound: "default",
          badge,
          data: { link: item.link },
          channelId: "default",
        });
      }
    }

    const staleTokens: string[] = [];
    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const response = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(chunk),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        console.warn(`[push] Expo returned ${response.status}`);
        continue;
      }
      const tickets = (await response.json().catch(() => null)) as {
        data?: Array<{ status?: string; details?: { error?: string } }>;
      } | null;
      chunk.forEach((msg, index) => {
        if (tickets?.data?.[index]?.status === "error" && tickets.data[index]?.details?.error === "DeviceNotRegistered") {
          staleTokens.push(msg.to);
        }
      });
    }

    if (staleTokens.length) {
      await sql.query("delete from mobile_push_tokens where token = any($1::text[])", [
        [...new Set(staleTokens)],
      ]);
    }
  } catch (error) {
    console.warn("[push] Notification delivery failed", error instanceof Error ? error.message : "unknown error");
  }
}
