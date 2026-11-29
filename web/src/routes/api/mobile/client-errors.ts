import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getSql } from "@/lib/db";
import { errorStatus, publicErrorMessage } from "@/lib/server/errors";
import { firstInWindow, rateLimit, viewerKey } from "@/lib/server/helpers";
import { readJson } from "@/lib/server/request-body";

const text = (max: number) => z.string().transform((value) => value.slice(0, max));

const Report = z.object({
  platform: z.enum(["ios", "android"]),
  appVersion: text(20).optional(),
  updateId: text(64).nullish(),
  deviceId: text(80).optional(),
  fatal: z.boolean().optional(),
  message: text(500).pipe(z.string().min(1)),
  stack: text(4000).optional(),
  screen: text(120).optional(),
});

/**
 * Errors the app caught (screen crashes, unhandled errors). The app saves fatal
 * ones and sends them on the next launch, a few at a time.
 */
export const Route = createFileRoute("/api/mobile/client-errors")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const ipKey = viewerKey(request.headers);
          rateLimit(`client-errors:${ipKey}`, 30, 60 * 60_000);
          const parsed = z.object({ errors: z.array(Report).min(1).max(10) }).safeParse(await readJson(request, 64 * 1024));
          if (!parsed.success) return Response.json({ success: false, error: "Rapor okunamadı." }, { status: 400 });
          const sql = await getSql();
          const platforms: string[] = [];
          const appVersions: (string | null)[] = [];
          const updateIds: (string | null)[] = [];
          const deviceIds: (string | null)[] = [];
          const fatals: boolean[] = [];
          const messages: string[] = [];
          const stacks: (string | null)[] = [];
          const screens: (string | null)[] = [];

          for (const e of parsed.data.errors) {
            rateLimit("client-errors:global", 3000, 60 * 60_000);
            const updateId = e.updateId?.trim().toLowerCase() || null;
            const deviceScope = e.deviceId?.trim() || ipKey;
            const dedupKey = `client-err:${deviceScope}:${updateId ?? ""}:${e.platform}:${e.screen ?? ""}:${e.message.slice(0, 160)}`;
            if (!firstInWindow(dedupKey, 10 * 60_000)) continue;
            platforms.push(e.platform);
            appVersions.push(e.appVersion ?? null);
            updateIds.push(updateId);
            deviceIds.push(e.deviceId ?? null);
            fatals.push(e.fatal ?? false);
            messages.push(e.message);
            stacks.push(e.stack ?? null);
            screens.push(e.screen ?? null);
          }

          if (platforms.length) {
            await sql.query(
              `insert into client_errors (platform, app_version, update_id, device_id, fatal, message, stack, screen)
               select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::boolean[], $6::text[], $7::text[], $8::text[])`,
              [platforms, appVersions, updateIds, deviceIds, fatals, messages, stacks, screens],
            );
          }
          return Response.json({ success: true });
        } catch (error) {
          const message = publicErrorMessage(error, "Rapor kaydedilemedi.");
          return Response.json({ success: false, error: message }, { status: errorStatus(error, 500) });
        }
      },
    },
  },
});
