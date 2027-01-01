import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSql, type Sql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { CHANNEL_PATTERN, RUNTIME_PATTERN } from "../ota";
import { technicalMiddleware, audit } from "./common";

/** One published update as the admin panel shows it (its iOS and Android rows together). */
export type AdminOtaUpdate = {
  groupId: string;
  updateIds: string[];
  kind: "update" | "rollback";
  runtimeVersion: string;
  channel: string;
  platforms: Array<"ios" | "android">;
  message: string;
  rollout: number;
  critical: boolean;
  createdAt: string;
  createdBy: string | null;
  republishedFrom: string | null;
  /** Total size of the files this update needs, in bytes. */
  bytes: number;
  /** Errors the app reported while running this update, and on how many devices. */
  errors: number;
  errorDevices: number;
};

/** One error report from the app, newest first. */
export type AdminClientError = {
  id: string;
  createdAt: string;
  platform: "ios" | "android";
  appVersion: string | null;
  updateId: string | null;
  deviceId: string | null;
  fatal: boolean;
  message: string;
  stack: string | null;
  screen: string | null;
};

/** Load OTA updates and recent mobile error reports for the admin updates page. */
export async function listAdminOtaUpdates(sql: Sql, opts?: { updateId?: string }) {
  const rows = await sql.query<{
    group_id: string;
    update_ids: string[];
    kind: "update" | "rollback";
    runtime_version: string;
    channel: string;
    platforms: Array<"ios" | "android">;
    message: string;
    rollout: number;
    critical: boolean;
    created_at: string | Date;
    created_by: string | null;
    creator: string | null;
    republished_from: string | null;
    bytes: number | string | null;
    errors: number;
    error_devices: number;
  }>(
    `with err_agg as (
       select lower(update_id) as uid,
              count(*)::int as errors,
              count(distinct device_id)::int as error_devices
       from client_errors
       where update_id is not null
       group by lower(update_id)
     )
     select u.group_id,
            array_agg(u.id::text order by u.platform) as update_ids,
            min(u.kind) as kind, min(u.runtime_version) as runtime_version, min(u.channel) as channel,
            array_agg(u.platform order by u.platform) as platforms, min(u.message) as message,
            min(u.rollout)::int as rollout, bool_or(u.critical) as critical, min(u.created_at) as created_at,
            min(u.created_by) as created_by, min(p.display_name) as creator, min(u.republished_from) as republished_from,
            (select coalesce(sum(coalesce(a.byte_size, octet_length(a.data))), 0) from ota_assets a
              where a.hash in (
                select x.launch_asset->>'hash' from ota_updates x where x.group_id = u.group_id
                union
                select e->>'hash' from ota_updates x, jsonb_array_elements(x.assets) e where x.group_id = u.group_id
              )) as bytes,
            coalesce(sum(ea.errors), 0)::int as errors,
            coalesce(
              (select count(distinct e.device_id)::int from client_errors e
               where lower(e.update_id) in (select lower(x.id::text) from ota_updates x where x.group_id = u.group_id)),
              0
            )::int as error_devices
       from ota_updates u
       left join profiles p on p.user_id = u.created_by
       left join err_agg ea on ea.uid = lower(u.id::text)
      group by u.group_id
      order by min(u.created_at) desc
      limit 100`,
  );
  const updates: AdminOtaUpdate[] = rows.map((r) => ({
    groupId: r.group_id,
    updateIds: (r.update_ids ?? []).map(String),
    kind: r.kind,
    runtimeVersion: r.runtime_version,
    channel: r.channel,
    platforms: r.platforms,
    message: r.message,
    rollout: Number(r.rollout),
    critical: r.critical,
    createdAt: new Date(r.created_at).toISOString(),
    createdBy: r.created_by === "script" ? "Yayın scripti" : (r.creator ?? r.created_by),
    republishedFrom: r.republished_from,
    bytes: Number(r.bytes ?? 0),
    errors: Number(r.errors ?? 0),
    errorDevices: Number(r.error_devices ?? 0),
  }));
  const filterId = opts?.updateId?.trim();
  const errorRows = await sql.query<{
    id: string | number;
    created_at: string | Date;
    platform: "ios" | "android";
    app_version: string | null;
    update_id: string | null;
    device_id: string | null;
    fatal: boolean;
    message: string;
    stack: string | null;
    screen: string | null;
  }>(
    filterId
      ? "select id, created_at, platform, app_version, update_id, device_id, fatal, message, stack, screen from client_errors where lower(update_id) = lower($1) order by created_at desc limit 100"
      : "select id, created_at, platform, app_version, update_id, device_id, fatal, message, stack, screen from client_errors order by created_at desc limit 100",
    filterId ? [filterId] : [],
  );
  const recentErrors: AdminClientError[] = errorRows.map((r) => ({
    id: String(r.id),
    createdAt: new Date(r.created_at).toISOString(),
    platform: r.platform,
    appVersion: r.app_version,
    updateId: r.update_id,
    deviceId: r.device_id,
    fatal: r.fatal,
    message: r.message,
    stack: r.stack,
    screen: r.screen,
  }));
  return {
    updates,
    recentErrors,
    publishingEnabled: (process.env.OTA_PUBLISH_TOKEN?.trim().length ?? 0) >= 24,
  };
}

export const adminListOtaUpdates = createServerFn({ method: "GET" })
  .middleware([technicalMiddleware])
  .handler(async () => listAdminOtaUpdates(await getSql()));

export const adminOtaUpdateErrors = createServerFn({ method: "POST" })
  .middleware([technicalMiddleware])
  .validator(z.object({ updateIds: z.array(z.string().trim().min(1).max(64)).min(1).max(10) }))
  .handler(async ({ data }): Promise<AdminClientError[]> => {
    const sql = await getSql();
    const lowered = data.updateIds.map((id) => id.toLowerCase());
    const rows = await sql.query<{
      id: string | number;
      created_at: string | Date;
      platform: "ios" | "android";
      app_version: string | null;
      update_id: string | null;
      device_id: string | null;
      fatal: boolean;
      message: string;
      stack: string | null;
      screen: string | null;
    }>(
      `select id, created_at, platform, app_version, update_id, device_id, fatal, message, stack, screen
       from client_errors
       where lower(update_id) = any($1::text[])
       order by created_at desc
       limit 200`,
      [lowered],
    );
    return rows.map((r) => ({
      id: String(r.id),
      createdAt: new Date(r.created_at).toISOString(),
      platform: r.platform,
      appVersion: r.app_version,
      updateId: r.update_id,
      deviceId: r.device_id,
      fatal: r.fatal,
      message: r.message,
      stack: r.stack,
      screen: r.screen,
    }));
  });

export const adminSetOtaRollout = createServerFn({ method: "POST" })
  .middleware([technicalMiddleware])
  .validator(z.object({ groupId: z.string().min(1).max(60), rollout: z.number().int().min(0).max(100) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql.query<{ id: string }>("update ota_updates set rollout = $2 where group_id = $1 and kind = 'update' returning id", [data.groupId, data.rollout]);
    if (!rows.length) throw new Error("Güncelleme bulunamadı.");
    await audit(sql, context.adminId, "ota.rollout", "system", data.groupId, `Uygulama güncellemesi yayılımı %${data.rollout} yapıldı`, { rollout: data.rollout });
    return { ok: true as const };
  });

/**
 * Roll back to an older update. Phones always keep the newest update they have,
 * so "go back" means publishing a fresh copy of the old one (same files, new id).
 */
export const adminRepublishOta = createServerFn({ method: "POST" })
  .middleware([technicalMiddleware])
  .validator(z.object({ groupId: z.string().min(1).max(60) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const groupId = newId("ota");
    const copied = await sql.query<{ id: string; message: string }>(
      `insert into ota_updates (id, group_id, runtime_version, platform, channel, kind, launch_asset, assets, expo_client, message, rollout, critical, republished_from, created_by)
       select gen_random_uuid(), $2, runtime_version, platform, channel, kind, launch_asset, assets, expo_client,
              left('Geri dönüş: ' || message, 300), 100, false, group_id, $3
         from ota_updates where group_id = $1 and kind = 'update'
       returning id, message`,
      [data.groupId, groupId, context.adminId],
    );
    if (!copied.length) throw new Error("Güncelleme bulunamadı.");
    await audit(sql, context.adminId, "ota.republish", "system", groupId, "Eski bir uygulama güncellemesine geri dönüldü", { from: data.groupId });
    return { ok: true as const, groupId };
  });

/** Send every phone on this runtime and channel back to the code built into the store app. */
export const adminRollbackOtaToEmbedded = createServerFn({ method: "POST" })
  .middleware([technicalMiddleware])
  .validator(
    z.object({
      runtimeVersion: z.string().regex(RUNTIME_PATTERN),
      channel: z.string().regex(CHANNEL_PATTERN),
    }),
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const groupId = newId("ota");
    await sql.transaction(async (tx) => {
      // "Every phone" means both platforms, whichever update the button was pressed on.
      for (const platform of ["ios", "android"]) {
        await tx.query(
          `insert into ota_updates (id, group_id, runtime_version, platform, channel, kind, message, rollout, created_by)
           values (gen_random_uuid(), $1, $2, $3, $4, 'rollback', 'Mağaza sürümüne dönüş', 100, $5)`,
          [groupId, data.runtimeVersion, platform, data.channel, context.adminId],
        );
      }
    });
    await audit(sql, context.adminId, "ota.rollback", "system", groupId, `Uygulama ${data.runtimeVersion} (${data.channel}) mağaza sürümüne döndürüldü`, data);
    return { ok: true as const, groupId };
  });
