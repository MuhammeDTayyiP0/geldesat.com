import { randomUUID } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { errorStatus, publicErrorMessage } from "@/lib/server/errors";
import { ensureProfile, rateLimit } from "@/lib/server/helpers";
import { deleteR2Objects, isR2Configured, putR2Object } from "@/lib/server/r2.server";
import { limitedFormData } from "@/lib/server/request-body";
import { assertImageBytes, MAX_UPLOAD_BYTES } from "@/lib/server/upload.server";
import { authorizeUpload, json } from "@/lib/server/upload-auth.server";

export const Route = createFileRoute("/api/avatar")({
  server: {
    handlers: {
      /** Replace the signed-in user's profile photo (`file` field); returns its versioned URL. */
      POST: async ({ request }) => {
        const auth = await authorizeUpload(request);
        if (auth instanceof Response) return auth;
        try {
          rateLimit(`avatar:${auth.userId}`, 10, 10 * 60_000);
          const file = (await limitedFormData(request, MAX_UPLOAD_BYTES + 64 * 1024, "Fotoğraf en fazla 12 MB olabilir.")).get("file");
          if (!(file instanceof File)) return json({ error: "Fotoğraf bulunamadı." }, 400);
          const bytes = new Uint8Array(await file.arrayBuffer());
          const { isHeif, processAvatar } = await import("@/lib/server/image-pipeline.server");
          if (!isHeif(bytes)) assertImageBytes(bytes, MAX_UPLOAD_BYTES);
          let data: Buffer;
          try {
            data = await processAvatar(bytes);
          } catch (err) {
            console.error("[avatar] processing failed", err);
            throw new Error("Fotoğraf işlenemedi. Farklı bir fotoğraf deneyin.");
          }
          const sql = await getSql();
          await ensureProfile(auth.userId);
          const url = `/api/avatar/${encodeURIComponent(auth.userId)}?v=${Date.now().toString(36)}`;
          const r2Key = isR2Configured()
            ? `avatars/${auth.userId}/${Date.now().toString(36)}_${randomUUID().slice(0, 8)}.webp`
            : null;
          if (r2Key) {
            await putR2Object(r2Key, data, "image/webp");
          }
          let oldR2Key: string | null = null;
          try {
            oldR2Key = await sql.transaction(async (tx) => {
              const prev = await tx.query<{ r2_key: string | null }>(
                "select r2_key from user_avatars where user_id=$1 for update",
                [auth.userId],
              );
              await tx.query(
                `insert into user_avatars (user_id, mime_type, data, r2_key, byte_size, updated_at) values ($1,'image/webp',$2,$3,$4,now())
                 on conflict (user_id) do update set data=excluded.data, r2_key=excluded.r2_key, byte_size=excluded.byte_size, updated_at=now()`,
                [auth.userId, r2Key ? null : data, r2Key, data.byteLength],
              );
              await tx.query("update profiles set avatar_url=$2 where user_id=$1", [auth.userId, url]);
              // Keep store logo and sign-in image in step with the single profile photo.
              await tx.query("update stores set logo_url=$2 where user_id=$1", [auth.userId, url]);
              await tx.query('update "user" set image=$2 where id=$1', [auth.userId, url]);
              return prev[0]?.r2_key ?? null;
            });
          } catch (err) {
            if (r2Key) void deleteR2Objects([r2Key]);
            throw err;
          }
          if (oldR2Key && oldR2Key !== r2Key) void deleteR2Objects([oldR2Key]);
          return json({ url });
        } catch (err) {
          return json({ error: publicErrorMessage(err, "Fotoğraf yüklenemedi") }, errorStatus(err, 400));
        }
      },
      /** Remove the profile photo. */
      DELETE: async ({ request }) => {
        const auth = await authorizeUpload(request);
        if (auth instanceof Response) return auth;
        try {
          rateLimit(`avatar-del:${auth.userId}`, 20, 10 * 60_000);
          const sql = await getSql();
          const deletedR2Key = await sql.transaction(async (tx) => {
            const deleted = await tx.query<{ r2_key: string | null }>(
              "delete from user_avatars where user_id=$1 returning r2_key",
              [auth.userId],
            );
            await tx.query("update profiles set avatar_url=null where user_id=$1", [auth.userId]);
            await tx.query("update stores set logo_url=null where user_id=$1", [auth.userId]);
            await tx.query('update "user" set image=null where id=$1', [auth.userId]);
            return deleted[0]?.r2_key ?? null;
          });
          if (deletedR2Key) void deleteR2Objects([deletedR2Key]);
          return json({ ok: true });
        } catch (err) {
          return json({ error: publicErrorMessage(err, "Fotoğraf kaldırılamadı") }, errorStatus(err, 400));
        }
      },
    },
  },
});
