import type { Sql } from "@/lib/db";
import { createHash, createHmac } from "node:crypto";

type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
};

function getR2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim() ?? "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() ?? "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() ?? "";
  const bucket = process.env.R2_BUCKET?.trim() ?? "";
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  const endpointOverride = process.env.R2_ENDPOINT?.trim().replace(/\/+$/, "");
  const endpoint = endpointOverride || `https://${accountId}.r2.cloudflarestorage.com`;
  return { accountId, accessKeyId, secretAccessKey, bucket, endpoint };
}

/** True when all required Cloudflare R2 environment variables are set. */
export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

function sha256Hex(data: Uint8Array | Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(segment: string): string {
  return encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function formatAmzDate(now: Date): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function buildObjectUrl(cfg: R2Config, key: string): URL {
  const cleanKey = key.replace(/^\/+/, "");
  const encodedKey = cleanKey.split("/").map(encodeRfc3986).join("/");
  return new URL(`${cfg.endpoint}/${encodeRfc3986(cfg.bucket)}/${encodedKey}`);
}

function signRequest(
  cfg: R2Config,
  method: "GET" | "PUT" | "DELETE" | "HEAD",
  key: string,
  payloadHash: string,
): { url: string; headers: Record<string, string> } {
  const urlObj = buildObjectUrl(cfg, key);
  const { amzDate, dateStamp } = formatAmzDate(new Date());
  const region = "auto";
  const service = "s3";

  const signedHeadersMap: Record<string, string> = {
    host: urlObj.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  const headerNames = Object.keys(signedHeadersMap).sort();
  const canonicalHeaders = headerNames.map((h) => `${h}:${signedHeadersMap[h]}\n`).join("");
  const signedHeaders = headerNames.join(";");

  const canonicalRequest = [
    method,
    urlObj.pathname,
    urlObj.search ? urlObj.search.slice(1) : "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: urlObj.toString(),
    headers: {
      Authorization: authorization,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    },
  };
}

const EMPTY_SHA256 = sha256Hex("");
const recentReads: boolean[] = [];

async function readObject(url: string, init: RequestInit) {
  let success = false;
  try {
    const response = await fetch(url, init);
    success = response.ok;
    return response;
  } finally {
    recentReads.push(success);
    if (recentReads.length > 100) recentReads.shift();
  }
}

/** Upload an object to Cloudflare R2 using SigV4. Throws on configuration or HTTP failure. */
export async function putR2Object(key: string, body: Uint8Array | Buffer, contentType: string, options?: { timeoutMs?: number }): Promise<void> {
  const cfg = getR2Config();
  if (!cfg) throw new Error("Cloudflare R2 yapılandırılmamış.");
  const payloadHash = sha256Hex(body);
  const { url, headers } = signRequest(cfg, "PUT", key, payloadHash);
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const res = await fetch(url, {
    method: "PUT",
    headers: {
      ...headers,
      "Content-Type": contentType,
      "Content-Length": String(body.byteLength),
    },
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`R2 PUT failed (${res.status}) for ${key}: ${detail.slice(0, 200)}`);
  }
}

/** Fetch an object from Cloudflare R2. Returns null if not found (404). */
export async function getR2Object(key: string, options?: { timeoutMs?: number }): Promise<Buffer | null> {
  const cfg = getR2Config();
  if (!cfg) return null;
  const { url, headers } = signRequest(cfg, "GET", key, EMPTY_SHA256);
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const res = await readObject(url, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`R2 GET failed (${res.status}) for ${key}: ${detail.slice(0, 200)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

/** A new, unique object key is reserved before uploading. The attach trigger cancels cleanup. */
export async function uploadMedia(sql: Sql, key: string, body: Uint8Array, contentType: string, options?: { timeoutMs?: number }) {
  await sql.query("insert into media_cleanup(object_key,due_at) values ($1,now()+interval '24 hours')", [key]);
  await putR2Object(key, body, contentType, options);
}

async function removeObject(key: string) {
  const cfg = getR2Config();
  if (!cfg) throw new Error("R2 ayarları eksik.");
  const { url, headers } = signRequest(cfg, "DELETE", key, EMPTY_SHA256);
  const res = await fetch(url, { method: "DELETE", headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok && res.status !== 404) throw new Error(`R2 DELETE failed (${res.status})`);
}

export async function deleteR2Objects(keys: readonly (string | null | undefined)[]) {
  for (const key of new Set(keys)) if (key) await removeObject(key);
}

/** Claim a bounded batch; retries survive process exits. New uploads never reuse old keys. */
export async function drainMediaCleanup(sql: Sql, stats?: { processed: number; skipped: number }) {
  const rows = await sql.query<{ object_key: string }>(
    `update media_cleanup set attempts=attempts+1, due_at=now()+interval '15 minutes'
     where object_key in (select object_key from media_cleanup where due_at<=now()
       order by due_at limit 60 for update skip locked) returning object_key`,
  );
  if (!rows.length) return 0;
  const keys = rows.map((r) => r.object_key);
  const referenced = await sql.query<{ r2_key: string }>(
    ["ota_assets", "user_avatars", "mobile_listing_images", "chat_images"]
      .map((table) => `select r2_key from ${table} where r2_key=any($1::text[])`)
      .join(" union all "),
    [keys],
  );
  const keep = new Set(referenced.map((r) => r.r2_key));
  const done: string[] = [];
  for (let i = 0; i < keys.length; i += 6) {
    await Promise.all(
      keys.slice(i, i + 6).map(async (key) => {
        try {
          if (!keep.has(key)) await removeObject(key);
          done.push(key);
        } catch (err) {
          console.warn("[r2] retry scheduled", err);
        }
      }),
    );
  }
  if (done.length) await sql.query("delete from media_cleanup where object_key=any($1::text[]) and attempts>0", [done]);
  if (stats) {
    stats.processed += done.length - keep.size;
    stats.skipped += keep.size;
  }
  return rows.length - done.length;
}

export async function mediaStorageCheck(sql: Sql) {
  const cfg = getR2Config();
  const [sample] = await sql.query<{ r2_key: string }>(
    ["mobile_listing_images", "user_avatars", "chat_images", "ota_assets"]
      .map((table) => `(select r2_key from ${table} where r2_key is not null limit 1)`)
      .join(" union all ") + " limit 1",
  );
  if (!cfg) return { ok: !sample, label: sample ? "R2 ayarları eksik" : "Yerel depolama" };
  const failed = recentReads.filter((ok) => !ok).length;
  const stats = recentReads.length ? " · Son " + recentReads.length + " okumada " + failed + " hata" : "";
  const degraded = recentReads.length >= 10 && failed / recentReads.length >= 0.05;
  const started = Date.now();
  try {
    const { url, headers } = signRequest(cfg, "HEAD", sample?.r2_key ?? "healthcheck", EMPTY_SHA256);
    const res = await fetch(url, { method: "HEAD", headers, signal: AbortSignal.timeout(3000) });
    const ok = res.ok || (!sample && res.status === 404);
    const elapsed = Date.now() - started;
    const status = sample && res.status === 404 ? "Dosya bulunamadı" : ok ? "Bağlantı kuruldu" : "Erişim başarısız";
    return { ok: ok && !degraded && elapsed < 1500, label: `R2 · ${status} · HTTP ${res.status} · ${elapsed} ms${stats}` };
  } catch {
    return { ok: false, label: "R2 erişim hatası" };
  }
}

/** Resolve stored media bytes from R2 (if `r2_key` is set) or fallback to Postgres `data`. */
export async function resolveStoredMedia(row: { data?: Uint8Array | Buffer | null; r2_key?: string | null }): Promise<Buffer | null> {
  if (row.r2_key) {
    try {
      if (!isR2Configured()) throw new Error("R2 ayarları eksik.");
      const fromR2 = await getR2Object(row.r2_key);
      if (fromR2) return fromR2;
    } catch (err) {
      if (!row.data) throw err;
      console.warn("[r2] reading local copy", err);
    }
  }
  if (row.data) return Buffer.from(row.data);
  return null;
}
