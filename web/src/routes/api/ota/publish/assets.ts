import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { errorStatus } from "@/lib/server/errors";
import { HASH_PATTERN, publishAuth, publishDenied, sha256Base64Url } from "@/lib/server/ota";
import { deleteR2Objects, isR2Configured, putR2Object } from "@/lib/server/r2.server";
import { BodyTooLargeError, limitedFormData, readJson } from "@/lib/server/request-body";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_FORM_BYTES = 120 * 1024 * 1024;
const MAX_HASH_CHECK = 2000;
const SAFE_ASSET_MIME =
  /^(?:application\/(?:javascript|x-javascript|json|octet-stream)|text\/javascript|image\/(?:png|jpeg|webp|gif)|font\/(?:ttf|otf|woff|woff2)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+)$/i;

function safeAssetContentType(raw: string | undefined): string {
  const mime = (raw ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  return SAFE_ASSET_MIME.test(mime) ? mime.slice(0, 100) : "application/octet-stream";
}

/**
 * Upload step of `mobile-app/scripts/ota-publish.mjs`.
 * - JSON `{ hashes }` → `{ missing }`: which files the server does not have yet.
 * - multipart, one file per field named by its hash → stores them (hash checked).
 */
export const Route = createFileRoute("/api/ota/publish/assets")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = publishAuth(request);
        if (auth !== "ok") return publishDenied(auth);
        const sql = await getSql();

        if ((request.headers.get("content-type") ?? "").includes("application/json")) {
          let body: { hashes?: unknown } | null = null;
          try {
            body = (await readJson(request, 512 * 1024)) as { hashes?: unknown };
          } catch (err) {
            return Response.json({ success: false, error: err instanceof BodyTooLargeError ? err.message : "İstek okunamadı." }, { status: errorStatus(err, 400) });
          }
          if (Array.isArray(body?.hashes) && body.hashes.length > MAX_HASH_CHECK) {
            return Response.json({ success: false, error: `Tek seferde en fazla ${MAX_HASH_CHECK} hash kontrol edilebilir.` }, { status: 400 });
          }
          const hashes = Array.isArray(body?.hashes) ? body.hashes.filter((h): h is string => typeof h === "string" && HASH_PATTERN.test(h)) : [];
          if (!hashes.length) return Response.json({ success: true, missing: [] });
          const rows = await sql.query<{ hash: string }>("select hash from ota_assets where hash = any($1::text[])", [hashes]);
          const have = new Set(rows.map((r) => r.hash));
          return Response.json({ success: true, missing: hashes.filter((h) => !have.has(h)) });
        }

        let form: FormData;
        try {
          form = await limitedFormData(request, MAX_FORM_BYTES, "OTA yükleme paketi çok büyük.");
        } catch (err) {
          return Response.json(
            { success: false, error: err instanceof BodyTooLargeError ? err.message : "Dosyalar okunamadı." },
            { status: errorStatus(err, 400) },
          );
        }
        let stored = 0;
        for (const [hash, value] of form.entries()) {
          if (typeof value === "string") continue;
          if (!HASH_PATTERN.test(hash)) return Response.json({ success: false, error: `Geçersiz dosya adı: ${hash}` }, { status: 400 });
          if (value.size < 1 || value.size > MAX_FILE_BYTES) return Response.json({ success: false, error: `Dosya boyutu uygun değil: ${hash}` }, { status: 413 });
          const data = new Uint8Array(await value.arrayBuffer());
          if (sha256Base64Url(data) !== hash) return Response.json({ success: false, error: `Dosya içeriği hash ile uyuşmuyor: ${hash}` }, { status: 400 });
          const contentType = safeAssetContentType(value.type);
          const r2Key = isR2Configured() ? `ota/${hash}` : null;
          if (r2Key) {
            await putR2Object(r2Key, data, contentType, { timeoutMs: 60_000 });
          }
          try {
            await sql.query(
              "insert into ota_assets (hash, content_type, data, r2_key, byte_size) values ($1, $2, $3, $4, $5) on conflict (hash) do nothing",
              [hash, contentType, r2Key ? null : Buffer.from(data), r2Key, data.byteLength],
            );
          } catch (err) {
            if (r2Key) void deleteR2Objects([r2Key]);
            throw err;
          }
          stored += 1;
        }
        return Response.json({ success: true, stored });
      },
    },
  },
});
