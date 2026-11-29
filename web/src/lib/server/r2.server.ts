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
  method: "GET" | "PUT" | "DELETE",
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

/** Upload an object to Cloudflare R2 using SigV4. Throws on configuration or HTTP failure. */
export async function putR2Object(
  key: string,
  body: Uint8Array | Buffer,
  contentType: string,
  options?: { timeoutMs?: number },
): Promise<void> {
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
  const res = await fetch(url, {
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

/** Best-effort concurrent deletion of R2 objects; logs warnings on failures without throwing. */
export async function deleteR2Objects(keys: readonly (string | null | undefined)[]): Promise<void> {
  const cfg = getR2Config();
  if (!cfg) return;
  const unique = [...new Set(keys.filter((k): k is string => Boolean(k && k.trim())))];
  if (!unique.length) return;

  const CONCURRENCY = 6;
  for (let i = 0; i < unique.length; i += CONCURRENCY) {
    const chunk = unique.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (key) => {
        try {
          const { url, headers } = signRequest(cfg, "DELETE", key, EMPTY_SHA256);
          const res = await fetch(url, {
            method: "DELETE",
            headers,
            signal: AbortSignal.timeout(10_000),
          });
          if (!res.ok && res.status !== 404) {
            console.warn(`[r2] DELETE failed (${res.status}) for ${key}`);
          }
        } catch (err) {
          console.warn(`[r2] DELETE error for ${key}`, err);
        }
      }),
    );
  }
}

/** Resolve stored media bytes from R2 (if `r2_key` is set) or fallback to Postgres `data`. */
export async function resolveStoredMedia(row: {
  data?: Uint8Array | Buffer | null;
  r2_key?: string | null;
}): Promise<Buffer | null> {
  if (row.r2_key) {
    const fromR2 = await getR2Object(row.r2_key);
    if (fromR2) return fromR2;
  }
  if (row.data) return Buffer.from(row.data);
  return null;
}
