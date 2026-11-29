import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { storedImageResponse } from "@/lib/server/image-serve.server";
import { resolveStoredMedia } from "@/lib/server/r2.server";

export const Route = createFileRoute("/api/mobile/images/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        if (!/^[0-9a-f-]{36}$/i.test(params.id)) return new Response(null, { status: 404 });
        try {
          const response = await storedImageResponse(request, params.id, async () => {
            const sql = await getSql();
            const rows = await sql.query<{ mime_type: string; data: Buffer | null; r2_key: string | null }>(
              "select mime_type,data,r2_key from mobile_listing_images where id=$1",
              [params.id],
            );
            if (!rows[0]) return null;
            const data = await resolveStoredMedia(rows[0]);
            return data ? { mimeType: rows[0].mime_type, data } : null;
          });
          return response ?? new Response(null, { status: 404 });
        } catch {
          return new Response(null, { status: 500 });
        }
      },
    },
  },
});
