import { setAppConfig } from "@/lib/server/config";
import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";

/** Constant-time check of `Authorization: Bearer <CRON_SECRET>`. */
function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/**
 * Housekeeping for a scheduler (Coolify Scheduled Task → `node scripts/cron.mjs`):
 * expiry reminders, account/chat retention purges and unread-message digests.
 * The same sweeps also run opportunistically off traffic; this makes them
 * happen on time even when the site is quiet.
 */
export const Route = createFileRoute("/api/cron/sweep")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorized(request)) return new Response("Not found", { status: 404 });
        const [{ sweepExpiryReminders }, { sweepRetention }, { sweepMessageDigests }] =
          await Promise.all([
            import("@/lib/server/ops"),
            import("@/lib/server/retention"),
            import("@/lib/server/message-digest"),
          ]);
        const results: Record<string, string> = {};
        const counts: Record<string, { processed: number; skipped: number; failed: number }> = {};
        for (const [name, run] of [
          ["expiry", sweepExpiryReminders],
          ["retention", sweepRetention],
          ["digest", sweepMessageDigests],
        ] as const) {
          const stats = (counts[name] = { processed: 0, skipped: 0, failed: 0 });
          try {
            const result = await run(true, stats);
            if (result === false) stats.skipped++;
            results[name] = result === false ? "skipped" : "ok";
          } catch (err) {
            console.error(`[cron] ${name} failed`, err);
            if (!stats.failed) stats.failed++;
            results[name] = "error";
          }
        }
        try {
          const { alerts, expireSuspensions, closeTerms } =
            await import("@/lib/server/studio-data");
          const { getSql } = await import("@/lib/db");
          const sql = await getSql();
          await expireSuspensions(sql);
          await closeTerms(sql);
          await alerts(sql);
          await sql.query("delete from studio_counts where day<current_date-90");
          results.studio = "ok";
        } catch {
          results.studio = "error";
        }
        const ok = !Object.values(results).includes("error");
        await setAppConfig("cron_last_result", { ok, results, counts });
        if (Object.values(results).every((r) => r === "ok")) {
          await setAppConfig("cron_last_run", new Date().toISOString());
        }
        return Response.json(
          { ok, results, counts },
          { status: ok ? 200 : 500, headers: { "Cache-Control": "private, no-store" } },
        );
      },
    },
  },
});
