#!/usr/bin/env node
/**
 * Migrates existing `bytea` media rows in Postgres to Cloudflare R2 and clears `data`.
 * Usage:
 *   DATABASE_URL=... R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=... \
 *     node scripts/migrate-media-to-r2.mjs [--dry-run] [--batch=50] [--table=all|listings|chat|avatars|ota]
 */
import { createHash, createHmac, randomUUID } from "node:crypto";
import { Pool } from "pg";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const batchArg = args.find((a) => a.startsWith("--batch="));
const tableArg = args.find((a) => a.startsWith("--table="));
const BATCH = Math.max(1, Math.min(500, Number(batchArg?.split("=")[1] ?? 50) || 50));
const TABLE_FILTER = (tableArg?.split("=")[1] ?? "all").toLowerCase();

const DATABASE_URL = process.env.DATABASE_URL?.trim();
const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID?.trim();
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID?.trim();
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY?.trim();
const R2_BUCKET = process.env.R2_BUCKET?.trim();
const R2_ENDPOINT = (process.env.R2_ENDPOINT?.trim().replace(/\/+$/, "")) || `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;

if (!DATABASE_URL) {
  console.error("Hata: DATABASE_URL tanımlı olmalı.");
  process.exit(1);
}
if (!dryRun && (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET)) {
  console.error("Hata: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY ve R2_BUCKET tanımlı olmalı.");
  process.exit(1);
}

const sha256Hex = (d) => createHash("sha256").update(d).digest("hex");
const hmac = (k, d) => createHmac("sha256", k).update(d).digest();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

async function transfer(key, body, contentType, method) {
  const cleanKey = key.replace(/^\/+/, "");
  const urlObj = new URL(`${R2_ENDPOINT}/${enc(R2_BUCKET)}/${cleanKey.split("/").map(enc).join("/")}`);
  const iso = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = iso.slice(0, 8);
  const payloadHash = sha256Hex(method === "PUT" ? body : "");
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const canonicalHeaders = `host:${urlObj.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${iso}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [method, urlObj.pathname, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", iso, scope, sha256Hex(canonicalRequest)].join("\n");
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${R2_SECRET_ACCESS_KEY}`, dateStamp), "auto"), "s3"), "aws4_request");
  const sig = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  const res = await fetch(urlObj.toString(), {
    method,
    headers: {
      Authorization: `AWS4-HMAC-SHA256 Credential=${R2_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": iso,
      ...(method === "PUT" ? { "Content-Type": contentType } : {}),
    },
    body: method === "PUT" ? new Uint8Array(body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    throw new Error(`R2 ${method} (${res.status}) for ${key}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
  }
  if (method === "GET" && !Buffer.from(await res.arrayBuffer()).equals(body)) {
    throw new Error("R2 doğrulaması başarısız " + key);
  }
}

const TARGETS = [
  {
    name: "listings",
    table: "mobile_listing_images",
    pk: "id",
    selectSql: `SELECT id AS pk, xmin::text AS revision, storage_key, mime_type AS ct, data FROM mobile_listing_images WHERE r2_key IS NULL AND data IS NOT NULL ORDER BY created_at ASC LIMIT $1`,
    keyOf: (r) => `listings/${r.storage_key}`,
  },
  {
    name: "chat",
    table: "chat_images",
    pk: "id",
    selectSql: `SELECT id AS pk, xmin::text AS revision, conversation_id, mime_type AS ct, data FROM chat_images WHERE r2_key IS NULL AND data IS NOT NULL ORDER BY created_at ASC LIMIT $1`,
    keyOf: (r) => `chat/${r.conversation_id}/${r.pk}.webp`,
  },
  {
    name: "avatars",
    table: "user_avatars",
    pk: "user_id",
    selectSql: `SELECT user_id AS pk, xmin::text AS revision, mime_type AS ct, data FROM user_avatars WHERE r2_key IS NULL AND data IS NOT NULL ORDER BY updated_at ASC LIMIT $1`,
    keyOf: (r) => `avatars/${r.pk}/${Date.now().toString(36)}.webp`,
  },
  {
    name: "ota",
    table: "ota_assets",
    pk: "hash",
    selectSql: `SELECT hash AS pk, xmin::text AS revision, content_type AS ct, data FROM ota_assets WHERE r2_key IS NULL AND data IS NOT NULL ORDER BY created_at ASC LIMIT $1`,
    keyOf: (r) => `ota/${r.pk}`,
  },
];

const selected = TABLE_FILTER === "all" ? TARGETS : TARGETS.filter((t) => t.name === TABLE_FILTER);
if (!selected.length) {
  console.error(`Geçersiz --table değeri: ${TABLE_FILTER}`);
  process.exit(1);
}

const pool = new Pool({ connectionString: DATABASE_URL });
let totalRows = 0;
let totalBytes = 0;
let conflicts = 0;

try {
  for (const t of selected) {
    let tableRows = 0;
    let tableBytes = 0;
    if (dryRun) {
      const { rows } = await pool.query(
        `SELECT count(*)::int AS cnt, coalesce(sum(octet_length(data)), 0)::bigint AS bytes FROM ${t.table} WHERE r2_key IS NULL AND data IS NOT NULL`,
      );
      const cnt = Number(rows[0]?.cnt ?? 0);
      const bytes = Number(rows[0]?.bytes ?? 0);
      console.log(`[dry-run] ${t.table}: ${cnt} kayıt, ${(bytes / 1024 / 1024).toFixed(2)} MB taşınmayı bekliyor.`);
      totalRows += cnt;
      totalBytes += bytes;
      continue;
    }

    while (true) {
      const { rows } = await pool.query(t.selectSql, [BATCH]);
      if (!rows.length) break;
      for (const r of rows) {
        const r2Key = t.keyOf(r) + "." + randomUUID();
        const buf = Buffer.from(r.data);
        await pool.query("insert into media_cleanup(object_key,due_at) values ($1,now()+interval '24 hours')", [r2Key]);
        await transfer(r2Key, buf, r.ct || "application/octet-stream", "PUT");
        await transfer(r2Key, buf, r.ct, "GET");
        const moved = await pool.query(
          `UPDATE ${t.table} SET r2_key = $2, byte_size = $3, data = NULL WHERE ${t.pk} = $1 AND r2_key IS NULL AND xmin::text = $4`,
          [r.pk, r2Key, buf.byteLength, r.revision],
        );
        if (!moved.rowCount) {
          conflicts++;
          console.warn("Eşzamanlı değişiklik, kayıt atlandı", t.name, r.pk);
          continue;
        }
        tableRows += 1;
        tableBytes += buf.byteLength;
      }
      console.log(`[${t.table}] ${tableRows} kayıt (${(tableBytes / 1024 / 1024).toFixed(2)} MB) taşındı...`);
    }
    totalRows += tableRows;
    totalBytes += tableBytes;
  }

  console.log(`\nTamamlandı: toplam ${totalRows} kayıt, ${(totalBytes / 1024 / 1024).toFixed(2)} MB.`);
  if (conflicts) console.warn("Eşzamanlı güncelleme nedeniyle atlanan deneme sayısı", conflicts);
  if (!dryRun && totalRows > 0) {
    console.log("Not: Disk alanını Postgres'e iade etmek için bakım penceresinde VACUUM (FULL) çalıştırabilirsiniz.");
  }
} finally {
  await pool.end();
}
