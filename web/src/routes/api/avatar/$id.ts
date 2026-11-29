import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { resolveStoredMedia } from "@/lib/server/r2.server";

export const Route = createFileRoute("/api/avatar/$id")({
  server: {
    handlers: {
      /** Public profile photo. Versioned URLs (?v=...) are immutable; unversioned ones revalidate hourly. */
      GET: async ({ params, request }) => {
        try {
          const sql = await getSql();
          const metaRows = await sql.query<{ mime_type: string; updated_at: string; avatar_url: string | null }>(
            `select a.mime_type, a.updated_at, p.avatar_url
             from user_avatars a
             join profiles p on p.user_id = a.user_id
             where a.user_id=$1 and p.banned_at is null and p.deletion_requested_at is null`,
            [params.id],
          );
          if (!metaRows[0]) return new Response(null, { status: 404 });
          const reqV = new URL(request.url).searchParams.get("v");
          const storedV = metaRows[0].avatar_url?.match(/[?&]v=([^&]+)/)?.[1] ?? null;
          const versionMatched = Boolean(reqV && storedV && reqV === storedV);
          const cacheControl = versionMatched
            ? "public, max-age=31536000, immutable"
            : "public, max-age=300, stale-while-revalidate=86400";
          const etag = `"av-${params.id}-${new Date(metaRows[0].updated_at).getTime()}"`;
          if (request.headers.get("if-none-match") === etag) {
            return new Response(null, {
              status: 304,
              headers: {
                "Cache-Control": cacheControl,
                "X-Content-Type-Options": "nosniff",
                ETag: etag,
              },
            });
          }
          const dataRows = await sql.query<{ data: Buffer | null; r2_key: string | null }>(
            "select data, r2_key from user_avatars where user_id=$1",
            [params.id],
          );
          const resolved = dataRows[0] ? await resolveStoredMedia(dataRows[0]) : null;
          if (!resolved) return new Response(null, { status: 404 });
          const bytes = new Uint8Array(resolved.byteLength);
          bytes.set(resolved);
          return new Response(bytes, {
            headers: {
              "Content-Type": metaRows[0].mime_type,
              "Content-Length": String(bytes.byteLength),
              "Cache-Control": cacheControl,
              "X-Content-Type-Options": "nosniff",
              ETag: etag,
            },
          });
        } catch {
          return new Response(null, { status: 500 });
        }
      },
    },
  },
});
