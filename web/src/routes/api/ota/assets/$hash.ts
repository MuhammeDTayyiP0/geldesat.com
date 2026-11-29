import { createFileRoute } from "@tanstack/react-router";
import { promisify } from "node:util";
import { gzip } from "node:zlib";

const gzipAsync = promisify(gzip);
import { getSql } from "@/lib/db";
import { HASH_PATTERN } from "@/lib/server/ota";
import { resolveStoredMedia } from "@/lib/server/r2.server";

/**
 * Update files by content hash. They never change under a hash, so they are
 * cached forever (here, in the app and in any proxy). JS bundles go out gzipped.
 */

type Cached = { type: string; raw: Buffer; gz: Buffer | null };
const cache = new Map<string, Cached>();
const inFlight = new Map<string, Promise<Cached | null>>();
const CACHE_LIMIT_BYTES = 96 * 1024 * 1024;
let cacheBytes = 0;

function entryBytes(entry: Cached): number {
  return entry.raw.byteLength + (entry.gz?.byteLength ?? 0);
}

function remember(hash: string, entry: Cached) {
  const prev = cache.get(hash);
  if (prev) {
    cache.delete(hash);
    cacheBytes -= entryBytes(prev);
  }
  cache.set(hash, entry);
  cacheBytes += entryBytes(entry);
  for (const [k, v] of cache) {
    if (cacheBytes <= CACHE_LIMIT_BYTES) break;
    cache.delete(k);
    cacheBytes -= entryBytes(v);
  }
}

const COMPRESSIBLE = /javascript|json|text|svg|xml/i;

export const Route = createFileRoute("/api/ota/assets/$hash")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        if (!HASH_PATTERN.test(params.hash)) return new Response(null, { status: 404 });
        let entry = cache.get(params.hash);
        if (!entry) {
          try {
            let pending = inFlight.get(params.hash);
            if (!pending) {
              pending = (async () => {
                const sql = await getSql();
                const rows = await sql.query<{ content_type: string; data: Uint8Array | null; r2_key: string | null }>(
                  "select content_type, data, r2_key from ota_assets where hash = $1",
                  [params.hash],
                );
                if (!rows[0]) return null;
                const raw = await resolveStoredMedia(rows[0]);
                if (!raw) return null;
                const type = rows[0].content_type;
                const next: Cached = {
                  type,
                  raw,
                  gz: COMPRESSIBLE.test(type) && raw.byteLength > 1024 ? await gzipAsync(raw, { level: 9 }) : null,
                };
                remember(params.hash, next);
                return next;
              })().finally(() => {
                inFlight.delete(params.hash);
              });
              inFlight.set(params.hash, pending);
            }
            entry = (await pending) ?? undefined;
            if (!entry) return new Response(null, { status: 404 });
          } catch (err) {
            console.error("[ota] asset failed:", err);
            return new Response(null, { status: 500 });
          }
        }
        const gzip = entry.gz && /\bgzip\b/i.test(request.headers.get("accept-encoding") ?? "");
        const body = gzip ? entry.gz! : entry.raw;
        return new Response(new Uint8Array(body), {
          status: 200,
          headers: {
            "content-type": entry.type,
            "cache-control": "public, max-age=31536000, immutable",
            "x-content-type-options": "nosniff",
            "content-security-policy": "sandbox; default-src 'none'",
            "content-disposition": "attachment",
            vary: "accept-encoding",
            ...(gzip ? { "content-encoding": "gzip" } : {}),
          },
        });
      },
    },
  },
});
