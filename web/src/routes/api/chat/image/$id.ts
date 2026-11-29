import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/verify.server";
import { resolveStoredMedia } from "@/lib/server/r2.server";

export const Route = createFileRoute("/api/chat/image/$id")({
  server: {
    handlers: {
      /** A chat photo, only for the two people in that chat and admins reviewing a report. */
      GET: async ({ params, request }) => {
        const user = await getSessionUser();
        if (!user) return new Response(null, { status: 401 });
        const etag = `"chat-${params.id}"`;
        const authWhere = `from chat_images i join conversations cv on cv.id = i.conversation_id
           where i.id = $1 and (
             (
               (cv.buyer_id = $2 or cv.seller_id = $2)
               and exists (
                 select 1 from messages m
                 where m.conversation_id = i.conversation_id
                   and m.kind = 'image'
                   and m.deleted_at is null
                   and m.meta->>'image_id' = i.id
               )
             )
             or exists (
               select 1 from profiles p
               where p.user_id = $2
                 and p.role = 'ADMIN'
                 and p.banned_at is null
                 and p.deletion_requested_at is null
             )
           )`;
        const sql = await getSql();
        if (request.headers.get("if-none-match") === etag) {
          const ok = await sql.query(`select 1 ${authWhere}`, [params.id, user.id]);
          if (!ok[0]) return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
          return new Response(null, {
            status: 304,
            headers: {
              "Cache-Control": "private, no-cache, must-revalidate",
              "X-Content-Type-Options": "nosniff",
              ETag: etag,
            },
          });
        }
        const rows = await sql.query<{ mime_type: string; data: Buffer | null; r2_key: string | null }>(
          `select i.mime_type, i.data, i.r2_key ${authWhere}`,
          [params.id, user.id],
        );
        const resolved = rows[0] ? await resolveStoredMedia(rows[0]) : null;
        if (!resolved) return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
        const bytes = new Uint8Array(resolved.byteLength);
        bytes.set(resolved);
        return new Response(bytes, {
          headers: {
            "Content-Type": rows[0].mime_type,
            "Content-Length": String(bytes.byteLength),
            "Cache-Control": "private, no-cache, must-revalidate",
            "X-Content-Type-Options": "nosniff",
            ETag: etag,
          },
        });
      },
    },
  },
});
