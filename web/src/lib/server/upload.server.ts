import { randomUUID } from "node:crypto";
import { getSql, type Sql } from "@/lib/db";
import { rateLimit } from "./helpers";
import { evictImageVariants } from "./image-serve.server";
import { deleteR2Objects, isR2Configured, putR2Object } from "./r2.server";

/** Photos uploaded but not yet attached to any listing, per user, per day. */
const PENDING_IMAGE_CAP = 60;
const ORPHAN_SQL = `not exists (
  select 1 from listings l
  where l.images @> jsonb_build_array('/api/mobile/images/' || i.id)
     or l.images @> jsonb_build_array('/uploads/' || i.storage_key)
) and not exists (
  select 1 from stores s where s.logo_url = '/uploads/' || i.storage_key
)`;

let lastOrphanSweep = 0;

/** Delete photos that were uploaded more than a day ago and never attached to a listing. */
async function sweepOrphanImages(sql: Sql): Promise<void> {
  if (Date.now() - lastOrphanSweep < 60 * 60_000) return;
  lastOrphanSweep = Date.now();
  const removed = await sql.query<{ id: string; storage_key: string; r2_key: string | null }>(
    `delete from mobile_listing_images i where i.created_at < now() - interval '24 hours' and ${ORPHAN_SQL} returning i.id, i.storage_key, i.r2_key`,
  );
  if (removed.length) {
    evictImageVariants(removed.flatMap((r) => [r.id, r.storage_key]));
    void deleteR2Objects(removed.map((r) => r.r2_key));
  }
}

/** Throttle uploads and cap unattached photos so the database cannot be filled with junk. */
export async function assertUploadAllowed(sql: Sql, userId: string): Promise<void> {
  rateLimit(`upload:${userId}`, 40, 10 * 60_000);
  const pending = await sql.query<{ n: number }>(
    `select count(*)::int as n from mobile_listing_images i
     where i.user_id=$1 and i.created_at > now() - interval '24 hours' and ${ORPHAN_SQL}`,
    [userId],
  );
  if ((pending[0]?.n ?? 0) >= PENDING_IMAGE_CAP) {
    throw new Error("Çok fazla bekleyen fotoğraf yüklediniz. Önce ilanınızı kaydedin.");
  }
  void sweepOrphanImages(sql).catch((err) => console.warn("[upload] orphan sweep failed", err));
}

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** Raw web uploads may be larger; the pipeline shrinks them before storage. */
export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export type ImageMime = "image/jpeg" | "image/png" | "image/webp";

/** Real image type from the file's leading bytes; the client-declared type is not trusted. */
export function sniffImageMime(bytes: Uint8Array): ImageMime | null {
  const at = (i: number, ...sig: number[]) => sig.every((b, j) => bytes[i + j] === b);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp"; // RIFF....WEBP
  return null;
}

/** Validate size and content of an uploaded photo, returning its sniffed type. */
export function assertImageBytes(bytes: Uint8Array, maxBytes = MAX_IMAGE_BYTES): ImageMime {
  assertSize(bytes, maxBytes);
  const mime = sniffImageMime(bytes);
  if (!mime) throw new Error("Geçersiz görsel. Lütfen bir fotoğraf dosyası yükleyin.");
  return mime;
}

function assertSize(bytes: Uint8Array, maxBytes: number) {
  if (bytes.byteLength < 1) throw new Error("Fotoğraf boş.");
  if (bytes.byteLength > maxBytes) throw new Error(`Fotoğraf en fazla ${Math.round(maxBytes / 1024 / 1024)} MB olabilir.`);
}

/**
 * Process a web upload (orient, resize, watermark, strip metadata) and store the
 * WebP master in Postgres so URLs survive redeploys. The public path stays
 * `/uploads/<filename>` for existing web clients.
 */
export async function saveListingImage(bytes: Uint8Array, userId: string): Promise<string> {
  const { isHeif, processListingPhoto } = await import("./image-pipeline.server");
  // Web uploads may also be HEIC; the pipeline converts everything to WebP.
  if (isHeif(bytes)) assertSize(bytes, MAX_UPLOAD_BYTES);
  else assertImageBytes(bytes, MAX_UPLOAD_BYTES);
  const sql = await getSql();
  await assertUploadAllowed(sql, userId);
  let master: Buffer;
  try {
    master = await processListingPhoto(bytes);
  } catch (err) {
    // sharp's own errors carry decoder detail; give the user something actionable.
    if (err instanceof Error && /^Fotoğraf/.test(err.message)) throw err;
    console.error("[upload] processing failed", err);
    throw new Error("Fotoğraf işlenemedi. Farklı bir fotoğraf deneyin.");
  }
  const filename = `${Date.now()}_${randomUUID().replace(/-/g, "").slice(0, 10)}.webp`;
  const useR2 = isR2Configured();
  const r2Key = useR2 ? `listings/${filename}` : null;
  if (r2Key) {
    await putR2Object(r2Key, master, "image/webp");
  }
  try {
    await sql.query(
      "insert into mobile_listing_images (id,user_id,storage_key,mime_type,data,r2_key,byte_size) values ($1,$2,$3,'image/webp',$4,$5,$6)",
      [randomUUID(), userId, filename, r2Key ? null : master, r2Key, master.byteLength],
    );
  } catch (err) {
    if (r2Key) void deleteR2Objects([r2Key]);
    throw err;
  }
  return `/uploads/${filename}`;
}

/** Remove stored image objects detached from a listing, preserving shared references. */
export async function deleteUnusedListingImages(sql: Sql, userId: string, urls: string[]): Promise<void> {
  const keys = [
    ...new Set(
      urls
        .map((url) => {
          const match = url.match(/^\/(?:uploads\/([^/]+)|api\/mobile\/images\/([0-9a-f-]{36}))$/i);
          return match?.[1] || match?.[2] || null;
        })
        .filter((k): k is string => Boolean(k)),
    ),
  ];
  if (!keys.length) return;
  const removed = await sql.query<{ id: string; storage_key: string; r2_key: string | null }>(
    `delete from mobile_listing_images i
     where i.user_id = $1
       and (i.storage_key = any($2::text[]) or i.id = any($2::text[]))
       and not exists (
         select 1 from listings l
         where l.images @> jsonb_build_array('/uploads/' || i.storage_key)
            or l.images @> jsonb_build_array('/api/mobile/images/' || i.id)
       )
       and not exists (
         select 1 from stores s where s.logo_url = '/uploads/' || i.storage_key
       )
     returning i.id, i.storage_key, i.r2_key`,
    [userId, keys],
  );
  if (removed.length) {
    evictImageVariants(removed.flatMap((r) => [r.id, r.storage_key]));
    void deleteR2Objects(removed.map((r) => r.r2_key));
  }
}
