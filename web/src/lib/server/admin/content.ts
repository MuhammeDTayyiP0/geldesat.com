import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSql, dbSource, type Sql } from "@/lib/db";
import { newId, num, slugify } from "@/lib/utils";
import { firstInWindow, LIVE_PUSH_TOKEN, releaseWindow } from "../helpers";
import { broadcastUserInbox } from "../chat-bus";
import { DEFAULT_FLAGS, getAppConfig, setAppConfig } from "../config";
import { FLAG_NAME_PATTERN, FLAG_PLATFORMS, VERSION_PATTERN, normalizeFlags } from "@/lib/flags";
import { clearSiteSettingsCache, loadSiteSettings } from "../catalog";
import { mailConfigured } from "../mail";
import { mediaStorageCheck } from "../r2.server";
import { safeRedirect } from "@/lib/auth/sign-in-gate";
import { adminMiddleware, catalogMiddleware, technicalMiddleware, audit, likeTerm, paged, paging, PageInput, ts, Where } from "./common";
import { mapAudit } from "./dashboard";

/* ───────────────────────────── Pages ───────────────────────────── */

export const adminListPages = createServerFn({ method: "GET" })
  .middleware([catalogMiddleware])
  .handler(async () => {
    const sql = await getSql();
    const rows = await sql.query<{ slug: string; title: string; body: string }>("select slug, title, body from legal_pages order by title");
    return rows.map((r) => ({ slug: r.slug, title: r.title, body: r.body, length: r.body.length }));
  });

export const adminLegalRevisions = createServerFn({ method: "POST" })
  .middleware([catalogMiddleware])
  .validator(z.object({ slug: z.string().trim().min(1).max(80) }))
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql.query<{
      id: string | number;
      slug: string;
      title: string;
      body: string;
      replaced_at: unknown;
      replaced_by_name: string | null;
    }>(
      `select r.id, r.slug, r.title, r.body, r.replaced_at,
              coalesce(p.display_name, r.replaced_by) as replaced_by_name
       from legal_page_revisions r
       left join profiles p on p.user_id = r.replaced_by
       where r.slug = $1
       order by r.replaced_at desc
       limit 20`,
      [data.slug],
    );
    return rows.map((r) => ({
      id: String(r.id),
      slug: r.slug,
      title: r.title,
      body: r.body,
      replacedAt: ts(r.replaced_at),
      replacedBy: r.replaced_by_name,
    }));
  });

const LINKED_PAGES = new Set(["hakkimizda", "iletisim", "kvkk", "gizlilik", "cerez", "kullanim", "uyelik"]);

export const adminSavePage = createServerFn({ method: "POST" })
  .middleware([catalogMiddleware])
  .validator(
    z.object({
      originalSlug: z.string().max(80).optional(),
      slug: z.string().trim().min(1).max(80),
      title: z.string().trim().min(2).max(120),
      body: z.string().trim().min(10).max(100_000),
    }),
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const slug = slugify(data.slug);
    if (!slug) throw new Error("Geçerli bir sayfa adresi girin.");
    // Sign-up forms, the footer and the app link to these addresses.
    if (data.originalSlug && slug !== data.originalSlug && LINKED_PAGES.has(data.originalSlug)) {
      throw new Error("Bu sayfaya site içinden bağlantı veriliyor; adresi değiştirilemez.");
    }
    await sql.transaction(async (tx) => {
      if (slug !== data.originalSlug) {
        const taken = await tx.query("select 1 from legal_pages where slug = $1", [slug]);
        if (taken.length) throw new Error("Bu adreste başka bir sayfa var.");
      }
      if (data.originalSlug) {
        const prev = await tx.query<{ slug: string }>(
          "insert into legal_page_revisions (slug, title, body, replaced_by) select slug, title, body, $2 from legal_pages where slug = $1 returning slug",
          [data.originalSlug, context.adminId],
        );
        if (!prev[0]) throw new Error("Sayfa bulunamadı.");
        if (slug !== data.originalSlug) {
          await tx.query("update legal_page_revisions set slug = $2 where slug = $1", [data.originalSlug, slug]);
        }
        await tx.query("update legal_pages set slug = $2, title = $3, body = $4, updated_at = now() where slug = $1", [
          data.originalSlug,
          slug,
          data.title,
          data.body,
        ]);
      } else {
        await tx.query("insert into legal_pages (slug, title, body, updated_at) values ($1,$2,$3,now())", [slug, data.title, data.body]);
      }
    });
    await audit(sql, context.adminId, data.originalSlug ? "page.edit" : "page.create", "page", slug, `Sayfa "${data.title}" ${data.originalSlug ? "güncellendi" : "oluşturuldu"}`);
    return { ok: true as const, slug };
  });

export const adminDeletePage = createServerFn({ method: "POST" })
  .middleware([catalogMiddleware])
  .validator(z.object({ slug: z.string().max(80) }))
  .handler(async ({ context, data }) => {
    if (LINKED_PAGES.has(data.slug)) {
      throw new Error("Bu sayfaya site içinden bağlantı veriliyor; silinemez.");
    }
    const sql = await getSql();
    const rows = await sql.transaction(async (tx) => {
      const deleted = await tx.query<{ title: string }>("delete from legal_pages where slug = $1 returning title", [data.slug]);
      if (!deleted[0]) return deleted;
      await tx.query("delete from legal_page_revisions where slug = $1", [data.slug]);
      return deleted;
    });
    if (!rows[0]) throw new Error("Sayfa bulunamadı.");
    await audit(sql, context.adminId, "page.delete", "page", data.slug, `Sayfa "${rows[0].title}" silindi`);
    return { ok: true as const };
  });

/* ───────────────────────────── Broadcast ───────────────────────────── */

const AUDIENCES = {
  all: "Tüm üyeler",
  active_30d: "Son 30 günde aktif üyeler",
  sellers: "İlanı olan üyeler",
  stores: "Mağaza sahipleri",
  admins: "Yöneticiler",
} as const;

const AUDIENCE_SQL: Record<keyof typeof AUDIENCES, string> = {
  all: "select user_id, notify_prefs from profiles where banned_at is null and deletion_requested_at is null",
  active_30d: "select user_id, notify_prefs from profiles where banned_at is null and deletion_requested_at is null and last_seen_at > now() - interval '30 days'",
  sellers: "select p.user_id, p.notify_prefs from profiles p where p.banned_at is null and p.deletion_requested_at is null and exists (select 1 from listings l where l.user_id = p.user_id)",
  stores: "select p.user_id, p.notify_prefs from profiles p join stores s on s.user_id = p.user_id where p.banned_at is null and p.deletion_requested_at is null",
  admins: "select user_id, notify_prefs from profiles where role = 'ADMIN' and banned_at is null and deletion_requested_at is null",
};

const wantsSystem = (channel: "inapp" | "push") =>
  `coalesce(a.notify_prefs -> 'system' ->> '${channel}', 'true') <> 'false'`;

export const adminAudienceSizes = createServerFn({ method: "GET" })
  .middleware([adminMiddleware])
  .handler(async () => {
    const sql = await getSql();
    const entries = await Promise.all(
      (Object.entries(AUDIENCES) as Array<[keyof typeof AUDIENCES, string]>).map(async ([key, label]) => {
        const rows = await sql.query<{ n: number; d: number }>(
          `with a as (${AUDIENCE_SQL[key]})
           select
             (select count(*) from a where ${wantsSystem("inapp")}) as n,
             (select count(*) from mobile_push_tokens t join a on a.user_id = t.user_id where ${LIVE_PUSH_TOKEN} and ${wantsSystem("push")}) as d`,
        );
        return [key, { label, count: num(rows[0]?.n), devices: num(rows[0]?.d) }] as const;
      }),
    );
    return Object.fromEntries(entries) as Record<string, { label: string; count: number; devices: number }>;
  });

/** In-app notification to a whole audience, optionally pushed to their phones. */
/** Pushes in batches after the answer: Expo takes up to 100 per request, and a large audience takes a while. */
async function sendBroadcastPush(sql: Sql, tokens: string[], title: string, body: string, link: string): Promise<void> {
  for (let i = 0; i < tokens.length; i += 100) {
    const batch = tokens.slice(i, i + 100);
    try {
      const res = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(batch.map((token) => ({ to: token, title, body, sound: "default", data: { link }, channelId: "default" }))),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) continue;
      const tickets = (await res.json().catch(() => null)) as { data?: Array<{ status?: string; details?: { error?: string } }> } | null;
      const stale = batch.filter((_, index) => tickets?.data?.[index]?.status === "error" && tickets.data[index]?.details?.error === "DeviceNotRegistered");
      if (stale.length) await sql.query("delete from mobile_push_tokens where token = any($1::text[])", [stale]);
    } catch (err) {
      console.warn("[broadcast] push batch failed", err instanceof Error ? err.message : err);
    }
  }
}

export const adminBroadcast = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .validator(
    z.object({
      audience: z.enum(Object.keys(AUDIENCES) as [keyof typeof AUDIENCES, ...Array<keyof typeof AUDIENCES>]),
      title: z.string().trim().min(2).max(120),
      body: z.string().trim().min(2).max(1000),
      link: z.string().trim().max(300).optional(),
      push: z.boolean().default(false),
    }),
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rawLink = data.link?.trim();
    if (rawLink && (!rawLink.startsWith("/") || rawLink.startsWith("//") || safeRedirect(rawLink) !== rawLink)) {
      throw new Error("Bağlantı site içinde bir yol olmalı (/ ile başlar).");
    }
    const link = rawLink || "/bildirimler";
    const dedupKey = `broadcast:${data.audience}:${data.push ? 1 : 0}:${link}:${data.title}:${data.body}`;
    // A second press, or a retry after a timeout, must not notify everyone twice.
    if (!firstInWindow(dedupKey, 10 * 60_000)) {
      throw new Error("Bu duyuru az önce gönderildi.");
    }
    let inserted: Array<{ user_id: string }>;
    try {
      inserted = await sql.query<{ user_id: string }>(
        `insert into notifications (id, user_id, type, title, body, link)
         select 'ntf_' || substr(md5(random()::text || a.user_id), 1, 12), a.user_id, 'system', $1, $2, $3
         from (${AUDIENCE_SQL[data.audience]}) a
         where ${wantsSystem("inapp")}
         returning user_id`,
        [data.title, data.body, link],
      );
    } catch (err) {
      releaseWindow(dedupKey);
      throw err;
    }
    for (const row of inserted) broadcastUserInbox(row.user_id, { type: "notification" });
    let pushed = 0;
    if (data.push) {
      const tokens = await sql.query<{ token: string }>(
        `select t.token from mobile_push_tokens t
         join (${AUDIENCE_SQL[data.audience]}) a on a.user_id = t.user_id
         where ${LIVE_PUSH_TOKEN} and ${wantsSystem("push")}`,
      );
      pushed = tokens.length;
      void sendBroadcastPush(sql, tokens.map((t) => t.token), data.title, data.body, link);
    }
    await audit(sql, context.adminId, "broadcast.send", "broadcast", newId("bc"), `"${data.title}" → ${AUDIENCES[data.audience]} (${inserted.length} üye${data.push ? `, ${pushed} cihaz` : ""})`, {
      audience: data.audience,
      title: data.title,
      body: data.body,
      link,
      recipients: inserted.length,
      pushed,
    });
    return { ok: true as const, recipients: inserted.length, pushed };
  });

/* ───────────────────────────── Settings ───────────────────────────── */

export type ModerationMode = "first_free" | "all" | "none";
export type MobileAppConfig = {
  min_ios_version: string;
  min_android_version: string;
  announcement: string | null;
  ios_store_url?: string | null;
  android_store_url?: string | null;
};

export const adminGetSettings = createServerFn({ method: "GET" })
  .middleware([adminMiddleware])
  .handler(async () => {
    const [site, features, mobileApp, homeSections, moderation] = await Promise.all([
      loadSiteSettings(),
      getAppConfig<unknown>("features", DEFAULT_FLAGS).then(normalizeFlags),
      getAppConfig<MobileAppConfig>("mobile_app", { min_ios_version: "1.0.0", min_android_version: "1.0.0", announcement: null }),
      getAppConfig<string[]>("home_sections", ["hero", "categories", "featured", "recent", "stats"]),
      getAppConfig<{ mode: ModerationMode }>("moderation", { mode: "first_free" }),
    ]);
    return { site, features, mobileApp, homeSections, moderation };
  });

export const adminSaveSiteSettings = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .validator(
    z.object({
      company_name: z.string().trim().max(80),
      support_email: z.string().trim().max(120),
      support_phone: z.string().trim().max(20),
      bank_name: z.string().trim().max(80),
      account_holder: z.string().trim().max(80),
      iban: z.string().trim().max(40),
    }),
  )
  .handler(async ({ context, data }) => {
    const iban = data.iban.replace(/\s+/g, "").toUpperCase();
    if (iban && !/^TR\d{24}$/.test(iban)) throw new Error("IBAN TR ile başlamalı ve 26 karakter olmalı.");
    if (iban && !ibanChecks(iban)) throw new Error("IBAN hatalı görünüyor. Rakamları kontrol edin.");
    if (data.support_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.support_email)) throw new Error("Geçerli bir destek e-postası girin.");
    // A support line is often landline or 0850, unlike a member's mobile number; +90 prefix is also accepted.
    const rawDigits = data.support_phone?.replace(/\D/g, "") ?? "";
    const phoneDigits = rawDigits.startsWith("90") && rawDigits.length === 12 ? rawDigits.slice(2) : rawDigits;
    if (phoneDigits && !/^0?\d{10}$/.test(phoneDigits)) throw new Error("Geçerli bir telefon numarası girin.");
    const phone = phoneDigits ? (phoneDigits.startsWith("0") ? phoneDigits : `0${phoneDigits}`) : "";
    const sql = await getSql();
    const before = await loadSiteSettings();
    const values: Array<[string, string]> = [
      ["company_name", data.company_name || "GeldeSat"],
      ["support_email", data.support_email || "destek@geldesat.com"],
      ["support_phone", phone],
      ["bank_name", data.bank_name],
      ["account_holder", data.account_holder],
      ["iban", iban],
    ];
    await sql.transaction(async (tx) => {
      for (const [key, value] of values) {
        await tx.query("insert into site_settings (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value", [key, value]);
      }
    });
    clearSiteSettingsCache();
    await audit(sql, context.adminId, "settings.site", "settings", "site", "Site ve iletişim bilgileri güncellendi", {
      changed: values.filter(([key, value]) => String(before[key as keyof typeof before] ?? "") !== value).map(([key]) => key),
      iban_end: iban ? iban.slice(-4) : null,
    });
    return { ok: true as const };
  });

/** IBAN check digits (ISO 13616 mod-97): catches a single mistyped digit. */
function ibanChecks(iban: string): boolean {
  const moved = iban.slice(4) + iban.slice(0, 4);
  const digits = moved.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

const ConfigInput = z.discriminatedUnion("key", [
  z.object({
    key: z.literal("features"),
    value: z
      .record(
        z.string().regex(FLAG_NAME_PATTERN, "Anahtar adı küçük harf, rakam ve _ olmalı"),
        z.object({
          enabled: z.boolean(),
          rollout: z.number().int().min(0).max(100),
          platforms: z.array(z.enum(FLAG_PLATFORMS)).max(3),
          minAppVersion: z.string().trim().regex(VERSION_PATTERN, "Sürüm 1.2.3 biçiminde olmalı").nullable(),
          admins: z.boolean(),
          description: z.string().trim().max(200),
        }),
      )
      .refine((v) => Object.keys(v).length <= 100, "En fazla 100 özellik anahtarı olabilir"),
  }),
  z.object({
    key: z.literal("mobile_app"),
    value: z.object({
      min_ios_version: z.string().trim().regex(/^\d+\.\d+\.\d+$/, "Sürüm 1.2.3 biçiminde olmalı"),
      min_android_version: z.string().trim().regex(/^\d+\.\d+\.\d+$/, "Sürüm 1.2.3 biçiminde olmalı"),
      announcement: z.string().trim().max(300).nullable(),
      // Where the "Güncelleme gerekli" screen sends people; empty uses the store search.
      ios_store_url: z.union([z.literal(""), z.string().trim().url().max(300).startsWith("https://apps.apple.com/")]).nullish(),
      android_store_url: z.union([z.literal(""), z.string().trim().url().max(300).startsWith("https://play.google.com/")]).nullish(),
    }),
  }),
  z.object({ key: z.literal("home_sections"), value: z.array(z.enum(["hero", "categories", "featured", "recent", "stats"])).max(10) }),
  z.object({ key: z.literal("moderation"), value: z.object({ mode: z.enum(["first_free", "all", "none"]) }) }),
]);

const CONFIG_LABEL = { features: "Özellik anahtarları", mobile_app: "Mobil uygulama ayarları", home_sections: "Ana sayfa bölümleri", moderation: "İlan onay politikası" };

export const adminSaveAppConfig = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .validator(ConfigInput)
  .handler(async ({ context, data }) => {
    const value =
      data.key === "mobile_app"
        ? {
            ...data.value,
            announcement: data.value.announcement || null,
            ios_store_url: data.value.ios_store_url || null,
            android_store_url: data.value.android_store_url || null,
          }
        : data.value;
    await setAppConfig(data.key, value);
    const sql = await getSql();
    await audit(sql, context.adminId, `settings.${data.key}`, "settings", data.key, `${CONFIG_LABEL[data.key]} güncellendi`, { value });
    return { ok: true as const };
  });

/* ───────────────────────────── Audit log ───────────────────────────── */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export const adminListAudit = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .validator(
    z.object({
      q: z.string().trim().max(120).optional(),
      targetType: z.string().max(40).optional(),
      adminId: z.string().max(200).optional(),
      targetId: z.string().max(200).optional(),
      from: z.union([z.literal(""), z.string().trim().regex(ISO_DATE_RE, "Geçersiz başlangıç tarihi")]).optional(),
      to: z.union([z.literal(""), z.string().trim().regex(ISO_DATE_RE, "Geçersiz bitiş tarihi")]).optional(),
      ...PageInput,
    }),
  )
  .handler(async ({ data }) => {
    const sql = await getSql();
    const w = new Where();
    if (data.targetType) w.add(`a.target_type = ${w.param(data.targetType)}`);
    if (data.adminId) w.add(`a.admin_id = ${w.param(data.adminId)}`);
    if (data.targetId) w.add(`a.target_id = ${w.param(data.targetId)}`);
    if (data.from) {
      const fromTs = /^\d{4}-\d{2}-\d{2}$/.test(data.from) ? `${data.from}T00:00:00+03:00` : data.from;
      w.add(`a.created_at >= ${w.param(fromTs)}::timestamptz`);
    }
    if (data.to) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(data.to)) {
        w.add(`a.created_at < (${w.param(`${data.to}T00:00:00+03:00`)}::timestamptz + interval '1 day')`);
      } else {
        w.add(`a.created_at <= ${w.param(data.to)}::timestamptz`);
      }
    }
    if (data.q) {
      const like = w.param(likeTerm(data.q));
      w.add(`(a.summary ilike ${like} or a.action ilike ${like} or coalesce(a.target_id, '') ilike ${like})`);
    }
    const from = "from admin_audit_log a left join profiles p on p.user_id = a.admin_id";
    const { limit, offset } = paging(data.page, data.pageSize);
    const [rows, count, admins] = await Promise.all([
      sql.query<Record<string, unknown>>(
        `select a.*, coalesce(p.display_name, 'Yönetici') as admin_name ${from} ${w.sql} order by a.created_at desc, a.id limit ${limit} offset ${offset}`,
        w.params,
      ),
      sql.query<{ n: number }>(`select count(*) as n ${from} ${w.sql}`, w.params),
      sql.query<{ user_id: string; display_name: string }>(
        // Everyone who ever acted, including people who are no longer admins.
        `select distinct a.admin_id as user_id, coalesce(p.display_name, 'Yönetici') as display_name
         from admin_audit_log a left join profiles p on p.user_id = a.admin_id order by 2`,
      ),
    ]);
    return { ...paged(rows.map(mapAudit), num(count[0]?.n), data.page, data.pageSize), admins };
  });

/* ───────────────────────────── System ───────────────────────────── */

const TABLES = [
  "listings",
  "categories",
  "attribute_defs",
  "profiles",
  "stores",
  "conversations",
  "messages",
  "notifications",
  "reports",
  "reviews",
  "favorites",
  "mobile_listing_images",
  "chat_images",
  "user_avatars",
  "mobile_push_tokens",
  "ota_assets",
  "admin_audit_log",
] as const;

export const adminSystemInfo = createServerFn({ method: "GET" })
  .middleware([technicalMiddleware])
  .handler(async () => {
    const sql = await getSql();
    const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch {
        return fallback;
      }
    };
    const [countEntries, version, size, migrations, imageBytes, sessions] = await Promise.all([
      dbSource === "postgres"
        ? safe(async () => {
            const statRows = await sql.query<{ relname: string; n: number }>(
              "select relname, n_live_tup::bigint as n from pg_stat_user_tables where relname = any($1::text[])",
              [[...TABLES]],
            );
            const byName = new Map(statRows.map((r) => [r.relname, num(r.n)]));
            return TABLES.map((t) => [t, byName.get(t) ?? 0] as const);
          }, TABLES.map((t) => [t, -1] as const))
        : Promise.all(
            TABLES.map(async (t) => {
              const n = await safe(async () => num((await sql.query<{ n: number }>(`select count(*) as n from ${t}`))[0]?.n), -1);
              return [t, n] as const;
            }),
          ),
      safe(async () => (await sql.query<{ v: string }>("select version() as v"))[0]?.v ?? "", ""),
      safe(async () => num((await sql.query<{ n: number }>("select pg_database_size(current_database()) as n"))[0]?.n), 0),
      safe(async () => {
        const rows = await sql.query<{ name: string; applied_at: unknown }>("select name, applied_at from _migrations order by name desc limit 8");
        return rows.map((r) => ({ name: r.name, applied_at: ts(r.applied_at) }));
      }, [] as Array<{ name: string; applied_at: string }>),
      safe(
        async () =>
          num(
            (
              await sql.query<{ n: number }>(
                "select coalesce(pg_total_relation_size('mobile_listing_images'),0) + coalesce(pg_total_relation_size('chat_images'),0) + coalesce(pg_total_relation_size('user_avatars'),0) as n",
              )
            )[0]?.n,
          ),
        0,
      ),
      safe(async () => num((await sql.query<{ n: number }>('select count(*) as n from "session" where "expiresAt" > now()'))[0]?.n), 0),
    ]);
    const counts = Object.fromEntries(countEntries) as Record<string, number>;
    const env = (key: string) => Boolean(process.env[key]?.trim());
    const mem = process.memoryUsage();
    const {loadavg, availableParallelism} = await import("node:os");
    const {statfs} = await import("node:fs/promises");
    const disk = await statfs(process.cwd()).catch(()=>null);
    const [pending] = await sql.query<{n:number}>("select count(*)::int as n from media_cleanup where attempts>0 or due_at<=now()");
    const storage = await mediaStorageCheck(sql);
    const lastRun = await getAppConfig<{ok:boolean;results:Record<string,string>} | null>("cron_last_result", null);
    const failed = Object.entries(lastRun?.results ?? {}).filter(([,state])=>state==="error").map(([key])=>key);
    return {
      database: { source: dbSource, version: version.split(" on ")[0], size, imageBytes, sessions },
      lastCronRun: await getAppConfig<string | null>("cron_last_run", null),
      counts,
      migrations,
      checks: [
        { key: "db", label: "Kalıcı veritabanı (DATABASE_URL)", ok: dbSource === "postgres" },
        { key: "auth", label: "Oturum anahtarı (BETTER_AUTH_SECRET)", ok: env("BETTER_AUTH_SECRET") || env("AUTH_SECRET") },
        { key: "mail", label: "E-posta gönderimi (SMTP)", ok: mailConfigured },
        { key: "google", label: "Google ile giriş", ok: env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET") },
        { key: "cron", label: "Zamanlanmış görevler (CRON_SECRET)", ok: env("CRON_SECRET") },
        { key: "ota", label: "Uygulama güncellemeleri (OTA_PUBLISH_TOKEN)", ok: (process.env.OTA_PUBLISH_TOKEN?.trim().length ?? 0) >= 24 },
        ...(lastRun ? [{key:"cron_result",label:failed.length ? "Başarısız bakım görevleri · "+failed.join(", ") : "Son bakım çalışması", ok:lastRun.ok}] : []),
        { key: "r2", ...storage },
        { key: "media_cleanup", label: `Silme kuyruğunda bekleyen dosya sayısı ${pending.n}`, ok: pending.n === 0 },
        { key: "admins", label: "Önyükleme yöneticileri (ADMIN_EMAILS)", ok: env("ADMIN_EMAILS") },
      ],
      runtime: {
        node: process.version,
        env: process.env.NODE_ENV ?? "development",
        uptime: Math.round(process.uptime()),
        rss: mem.rss,
        processors:availableParallelism(),
        load:loadavg()[0],
        free:disk?disk.bavail*disk.bsize:null,
        total:disk?disk.blocks*disk.bsize:null,
        heapUsed: mem.heapUsed,
      },
    };
  });

/** Runs a housekeeping sweep now instead of waiting for the scheduler. */
export const adminRunMaintenance = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .validator(z.object({ task: z.enum(["expiry", "retention", "digest"]) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    let detail = "";
    if (data.task === "expiry") {
      const { sweepExpiryReminders } = await import("../ops");
      const sent = await sweepExpiryReminders(true);
      if (sent === false) throw new Error("Görev zaten çalışıyor.");
      detail = `${sent} ilan için süre hatırlatması gönderildi`;
    } else if (data.task === "retention") {
      const { sweepRetention } = await import("../retention");
      if (!await sweepRetention(true)) throw new Error("Temizlik zaten çalışıyor.");
      detail = "Hesap, sohbet ve eski güncelleme dosyası temizliği çalıştırıldı";
    } else {
      const { sweepMessageDigests } = await import("../message-digest");
      if (!mailConfigured) throw new Error("E-posta gönderimi ayarlı değil (SMTP).");
      const sent = await sweepMessageDigests(true);
      if (sent === false) throw new Error("Görev zaten çalışıyor.");
      detail = `${sent} üyeye okunmamış mesaj e-postası gönderildi`;
    }
    await audit(sql, context.adminId, `system.${data.task}`, "system", data.task, detail);
    return { ok: true as const, detail };
  });
