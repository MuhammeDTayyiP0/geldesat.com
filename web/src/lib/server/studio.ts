import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSql } from "@/lib/db";
import { recordInput, type StudioRecord, kinds } from "@/lib/studio-schema";
import {
  adminMiddleware,
  financeMiddleware,
  supportMiddleware,
  moderationMiddleware,
  dashboardMiddleware,
  audit,
} from "./admin/common";
import { saveRecord, riskList, insights, alerts } from "./studio-data";
import { clearCatalogCache } from "./catalog";
import { notify } from "./helpers";
import { rules } from "./studio-rules";
import { newId } from "@/lib/utils";
import { authMiddleware } from "@/lib/auth/middleware";
import { resolveFlags } from "./config";

export const records = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .validator(z.object({ kind: z.enum(kinds) }))
  .handler(async ({ data }) => {
    const sql = await getSql();
    return sql.query<StudioRecord & { history: StudioRecord[] }>(
      `select id,kind,label,fields,enabled,revision,updated_at::text as updated,
 coalesce((select jsonb_agg(snapshot order by revision desc) from (select snapshot,revision from studio_versions where record_id=r.id order by revision desc limit 15) v),'[]') history from studio_records r where kind=$1 order by updated_at desc`,
      [data.kind],
    );
  });
export const storeRecord = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .validator(recordInput)
  .handler(async ({ data, context }) => saveRecord(await getSql(), context.adminId, data));
export const sendTest = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .validator(z.object({ title: z.string().max(140), body: z.string().max(4000) }))
  .handler(async ({ data, context }) => {
    const { rateLimit } = await import("./helpers");
    rateLimit("studio-test:" + context.adminId, 5, 60000);
    const sql = await getSql();
    const [u] = await sql.query<{ email: string }>('select email from "user" where id=$1', [
      context.adminId,
    ]);
    const { sendStudioTest } = await import("./mail");
    await sendStudioTest(u.email, data.title, data.body);
    await audit(
      sql,
      context.adminId,
      "studio.test",
      "settings",
      null,
      "Şablon testi · " + data.title,
    );
    return true;
  });
export const risks = createServerFn({ method: "GET" })
  .middleware([moderationMiddleware])
  .handler(async () => riskList(await getSql()));
export const measures = createServerFn({ method: "GET" })
  .middleware([dashboardMiddleware])
  .handler(async () => JSON.stringify(await insights(await getSql())));
export const getTrash = createServerFn({ method: "GET" })
  .middleware([moderationMiddleware])
  .handler(async () => {
    const sql = await getSql();
    return sql.query<{ id: string; title: string; reason: string; date: string }>(
      "select l.id,title,reason,a.created_at::text as date from studio_archive a join listings l on l.id=a.listing_id order by a.created_at desc",
    );
  });
export const archive = createServerFn({ method: "POST" })
  .middleware([moderationMiddleware])
  .validator(
    z.object({ id: z.string(), restore: z.boolean(), reason: z.string().trim().min(2).max(400) }),
  )
  .handler(async ({ data, context }) => {
    const sql = await getSql();
    await sql.transaction(async (tx) => {
      const [l] = await tx.query<{ title: string }>(
        "select title from listings where id=$1 for update",
        [data.id],
      );
      if (!l) throw new Error("İlan bulunamadı.");
      if (data.restore) {
        if (
          !(
            await tx.query("delete from studio_archive where listing_id=$1 returning listing_id", [
              data.id,
            ])
          ).length
        )
          throw new Error("Kayıt geri yüklendi.");
      } else {
        await tx.query(
          "update listings set status='INACTIVE',status_before_ban=null,status_before_deletion=null,updated_at=now() where id=$1",
          [data.id],
        );
        await tx.query("insert into studio_archive(listing_id,actor,reason) values ($1,$2,$3)", [
          data.id,
          context.adminId,
          data.reason,
        ]);
      }
      await audit(
        tx,
        context.adminId,
        data.restore ? "listing.restore" : "listing.trash",
        "listing",
        data.id,
        l.title + " · " + data.reason,
      );
    });
    clearCatalogCache();
    return true;
  });
export const runs = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .validator(z.boolean())
  .handler(async ({ data }) => {
    const sql = await getSql();
    if (data) await alerts(sql);
    return sql.query<{ subject: string; detail: string; date: string }>(
      "select subject,detail,created_at::text date from studio_runs order by created_at desc limit 100",
    );
  });
type Ticket = {
  id: string;
  subject: string;
  status: string;
  category: string;
  assigned: string | null;
  thread: { who: string; text: string; time: string }[];
};
const message = (who: string, text: string) =>
  JSON.stringify([{ who, text, time: new Date().toISOString() }]);
export const inbox = createServerFn({ method: "GET" })
  .middleware([supportMiddleware])
  .handler(async () => {
    const sql = await getSql();
    const tickets = await sql.query<Ticket & { user_id: string }>(
      `select id,subject,status,category,assigned,thread,user_id from studio_cases order by (status='Kapalı'),updated_at desc limit 500`,
    );
    const staff = await sql.query<{ id: string; name: string }>(
      `select user_id id,display_name as name from profiles where role='ADMIN' and admin_scope in ('owner','support') and banned_at is null`,
    );
    const replies = (await rules(sql, ["reply"])).map((r) => r.fields.body);
    return { tickets, staff, replies };
  });
export const reply = createServerFn({ method: "POST" })
  .middleware([supportMiddleware])
  .validator(
    z.object({
      id: z.string(),
      assigned: z.string(),
      text: z.string().trim().max(3000),
      status: z.enum(["Yeni", "İşlemde", "Yanıtlandı", "Kapalı"]),
    }),
  )
  .handler(async ({ data, context }) => {
    const sql = await getSql();
    const [item] = await sql.query<{ user_id: string }>(
      `update studio_cases set assigned=nullif($2,''),status=$3,thread=thread||$4::jsonb,updated_at=now() where id=$1 returning user_id`,
      [data.id, data.assigned, data.status, data.text ? message("Destek", data.text) : "[]"],
    );
    if (!item) throw new Error("Talep bulunamadı.");
    await audit(
      sql,
      context.adminId,
      "studio.support",
      "user",
      item.user_id,
      "Destek · " + data.status,
    );
    if (data.text)
      await notify(
        item.user_id,
        "system",
        "Destek talebiniz yanıtlandı",
        "Destek bölümünden okuyabilirsiniz.",
        "/",
      );
    return true;
  });
export const tickets = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z
      .object({
        id: z.string().optional(),
        subject: z.string().trim().min(3).max(120),
        category: z.string().max(40),
        text: z.string().trim().min(2).max(3000),
      })
      .nullable(),
  )
  .handler(async ({ data, context: { userId } }) => {
    if (!(await resolveFlags({ userId, anonId: null, platform: "web" })).studio_destek)
      throw new Error("Destek kapalı.");
    const sql = await getSql();
    if (data)
      await sql.transaction(async (tx) => {
        await tx.query("select user_id from profiles where user_id=$1 for update", [userId]);
        if (
          (
            await tx.query(
              "select 1 from studio_cases where user_id=$1 and updated_at>now()-interval '10 seconds'",
              [userId],
            )
          ).length
        )
          throw new Error("Lütfen 10 saniye bekleyin.");
        const line = message("Üye", data.text);
        if (data.id) {
          if (
            !(
              await tx.query(
                `update studio_cases set thread=thread||$3::jsonb,status='Yeni',updated_at=now() where id=$1 and user_id=$2 and status!='Kapalı' returning id`,
                [data.id, userId, line],
              )
            ).length
          )
            throw new Error("Talep kapalı.");
        } else
          await tx.query(
            "insert into studio_cases(id,user_id,subject,category,thread) values($1,$2,$3,$4,$5::jsonb)",
            [newId("case"), userId, data.subject, data.category, line],
          );
      });
    return sql.query<Omit<Ticket, "assigned">>(
      "select id,subject,category,status,thread from studio_cases where user_id=$1 order by updated_at desc limit 50",
      [userId],
    );
  });

export const backupInfo = createServerFn({ method: "GET" })
  .middleware([adminMiddleware])
  .handler(async () => {
    const { backupState } = await import("./studio-backup.server");
    return backupState();
  });
export const takeBackup = createServerFn({ method: "POST" })
  .middleware([adminMiddleware])
  .handler(async ({ context }) => {
    const { createBackup } = await import("./studio-backup.server");
    return createBackup(context.adminId);
  });

export const invoiceNumber = createServerFn({ method: "POST" })
  .middleware([financeMiddleware])
  .validator(z.object({ id: z.string().max(200), number: z.string().trim().min(2).max(100) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql.query(
      "update credit_orders set studio_invoice=$2 where id=$1 and status='PAID' and studio_invoice is null and user_id<>$3 returning id",
      [data.id, data.number, context.adminId],
    );
    if (!rows.length) throw new Error("Sipariş uygun değil veya fatura kaydı zaten var.");
    await audit(
      sql,
      context.adminId,
      "order.invoice",
      "order",
      data.id,
      "Fatura numarası kaydedildi.",
    );
    return true;
  });
