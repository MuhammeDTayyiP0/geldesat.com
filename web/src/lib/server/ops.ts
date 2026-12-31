import { getSql } from "@/lib/db";
import { notifyMany } from "./helpers";

let lastSweep = 0;
let running = false;

export async function sweepExpiryReminders(force = false, stats = { processed: 0, skipped: 0, failed: 0 }): Promise<number | false> {
  if (running) return false;
  if (!force && Date.now() - lastSweep < 60_000) return 0;
  running = true;
  try {
    const sql = await getSql();
    // Claim due listings atomically under row locks so concurrent cron + traffic sweeps never duplicate notifications.
    const rows = await sql.transaction(async (tx) => {
      const picked = await tx.query<{ id: string; user_id: string; title: string; slug: string }>(
        `select l.id, l.user_id, l.title, l.slug
         from listings l
         where l.status = 'ACTIVE'
           and l.expires_at is not null
           and l.expires_at > now()
           and l.expires_at < now() + interval '3 days'
           and (l.expiry_notified_at is null or l.expiry_notified_at < now() - interval '25 days')
         limit 30
         for update skip locked`,
      );
      if (picked.length) {
        await tx.query("update listings set expiry_notified_at = now() where id = any($1::text[])", [picked.map((r) => r.id)]);
      }
      return picked;
    });
    lastSweep = Date.now();
    if (!rows.length) return 0;
    try {
      await notifyMany(
        rows.map((r) => ({
          userId: r.user_id,
          type: "expiry",
          title: "İlanınızın süresi dolmak üzere",
          body: `${r.title} — İlanlarım’dan 30 gün uzatabilirsiniz.`,
          link: `/ilan/${r.slug}`,
        })),
      );
      stats.processed = rows.length;
      return rows.length;
    } catch (err) {
      stats.failed = rows.length;
      await sql
        .query("update listings set expiry_notified_at = null where id = any($1::text[])", [rows.map((r) => r.id)])
        .catch(() => undefined);
      throw err;
    }
  } finally {
    running = false;
  }
}
