import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { getWebFlags, resolveFlags } from "./config";
import { rules } from "./studio-rules";
import { purchase } from "./studio-data";
import { clearCatalogCache, loadSiteSettings } from "./catalog";
import { creditBalance, rateLimit } from "./helpers";

export const publicView = createServerFn({ method: "GET" }).handler(async () => {
  if (!(await getWebFlags()).studio_site) return [];
  const rows = await rules(await getSql(), [
    "ad",
    "banner",
    "campaign",
    "layout",
    "brand",
    "seo",
    "maintenance",
  ]);
  const keys = [
    "image",
    "body",
    "url",
    "order",
    "featured",
    "logo",
    "share",
    "social",
    "whatsapp",
    "favicon",
    "color",
    "priority",
    "mode",
  ];
  return rows
    .filter((r) => r.kind !== "maintenance" || r.fields.web === "Açık")
    .map((r) => ({ ...r, fields: Object.fromEntries(keys.map((k) => [k, r.fields[k] || ""])) }))
    .sort((a, b) => Number(a.fields.priority) - Number(b.fields.priority));
});

export const countEvent = createServerFn({ method: "POST" })
  .validator(
    z.object({
      event: z.enum(["Arama", "Sonuçsuz", "Tıklama", "Gösterim", "Filtre"]),
      label: z.string().trim().min(1).max(80),
      city: z.string().max(60).default(""),
    }),
  )
  .handler(async ({ data }) => {
    if (!(await getWebFlags()).studio_site) return false;
    const { getRequest } = await import("@tanstack/react-start/server");
    const req = getRequest();
    rateLimit(
      "metrics:" + (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "site"),
      240,
      60000,
    );
    const sql = await getSql();
    const { event, city } = data;
    let label = data.label;
    if (event === "Tıklama" || event === "Gösterim") {
      const [row] = await sql.query<{ label: string }>(
        "select label from studio_records where id=$1 and kind in ('banner','ad','campaign') and enabled",
        [label],
      );
      if (!row) return false;
      label = row.label;
    } else if (/@|https?:|(?:\D*\d){7}/i.test(label) || !/^[\p{L} .-]*$/u.test(city)) return false;
    await sql.query(
      `insert into studio_counts(event,label,city) values($1,$2,$3) on conflict(day,event,label,city) do update set hits=studio_counts.hits+1`,
      [event, label, city],
    );
    return true;
  });
async function shopAccess(userId: string) {
  if (!(await resolveFlags({ userId, anonId: null, platform: "web" })).studio_paket)
    throw new Error("Paketler kapalı.");
}
export const getShop = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context: { userId } }) => {
    await shopAccess(userId);
    const sql = await getSql();
    const { bank_name, iban, account_holder } = await loadSiteSettings();
    const items = (await rules(sql, ["package", "plan"])).map(
      ({ id, kind, label, revision, fields: f }) => ({
        id,
        kind,
        label,
        revision,
        fields: {
          price: f.price,
          credits: f.credits,
          days: f.days,
          type: f.type,
          category: f.category,
          monthly: f.monthly,
          annual: f.annual,
          body: f.body,
          url: f.url,
        },
      }),
    );
    const listings = await sql.query<{ id: string; title: string; category_id: string }>(
      `select id,title,category_id from listings where user_id=$1 and status='ACTIVE' and (expires_at is null or expires_at>now()) order by created_at desc`,
      [userId],
    );
    const [store] = await sql.query<{ plan: string; ending: string | null }>(
      "select plan,ends_at::text ending from stores s left join studio_terms t on t.store_id=s.id and t.closed_at is null where s.user_id=$1",
      [userId],
    );
    const orders = await sql.query<{
      id: string;
      sku: string;
      price: number;
      status: string;
      invoice: string | null;
    }>(
      "select id,sku,price,status,studio_invoice invoice from credit_orders where user_id=$1 order by created_at desc limit 10",
      [userId],
    );
    return {
      bank_name,
      iban,
      account_holder,
      items,
      listings,
      orders,
      store: store ?? null,
      credits: await creditBalance(userId),
    };
  });
export const buy = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      product: z.string(),
      period: z.enum(["monthly", "annual"]).optional(),
      revision: z.number().int(),
      listing: z.string().optional(),
      coupon: z.string().max(30).optional(),
      quote: z.number().int().positive().optional(),
    }),
  )
  .handler(async ({ context: { userId }, data }) => {
    await shopAccess(userId);
    rateLimit("buy:" + userId, 20, 60000);
    const site = await loadSiteSettings();
    const result = await purchase(
      await getSql(),
      userId,
      data,
      !!site.iban && !!site.account_holder,
    );
    if (data.listing) clearCatalogCache();
    return result;
  });
