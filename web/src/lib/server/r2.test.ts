import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { deleteR2Objects, getR2Object, isR2Configured, putR2Object, resolveStoredMedia } from "./r2.server";

const ENV_KEYS = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_ENDPOINT"] as const;

function withEnv(vars: Partial<Record<(typeof ENV_KEYS)[number], string>>, fn: () => Promise<void> | void) {
  const prev = new Map<string, string | undefined>();
  for (const k of ENV_KEYS) {
    prev.set(k, process.env[k]);
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  const restore = () => {
    for (const k of ENV_KEYS) {
      const old = prev.get(k);
      if (old === undefined) delete process.env[k];
      else process.env[k] = old;
    }
  };
  try {
    const out = fn();
    if (out && typeof (out as Promise<void>).finally === "function") {
      return (out as Promise<void>).finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test("isR2Configured reflects required environment variables", () => {
  withEnv({}, () => {
    assert.equal(isR2Configured(), false);
  });
  withEnv({ R2_ACCOUNT_ID: "acc", R2_ACCESS_KEY_ID: "key", R2_SECRET_ACCESS_KEY: "sec" }, () => {
    assert.equal(isR2Configured(), false);
  });
  withEnv({ R2_ACCOUNT_ID: "acc", R2_ACCESS_KEY_ID: "key", R2_SECRET_ACCESS_KEY: "sec", R2_BUCKET: "geldesat" }, () => {
    assert.equal(isR2Configured(), true);
  });
});

test("putR2Object, getR2Object, deleteR2Objects, and resolveStoredMedia work with SigV4 headers", async () => {
  const store = new Map<string, { body: Buffer; contentType: string }>();
  const seenHeaders: Array<{ method: string; path: string; auth?: string; sha?: string; date?: string }> = [];

  function handle(method: string, urlPath: string, headers: Headers, body: Buffer) {
    seenHeaders.push({
      method,
      path: urlPath,
      auth: headers.get("authorization") ?? undefined,
      sha: headers.get("x-amz-content-sha256") ?? undefined,
      date: headers.get("x-amz-date") ?? undefined,
    });
    if (method === "PUT") {
      store.set(urlPath, { body, contentType: headers.get("content-type") ?? "application/octet-stream" });
      return new Response(null);
    }
    if (method === "GET") {
      const hit = store.get(urlPath);
      return hit
        ? new Response(new Uint8Array(hit.body), { headers: { "content-type": hit.contentType } })
        : new Response(null, { status: 404 });
    }
    if (method === "DELETE") {
      store.delete(urlPath);
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 405 });
  }
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = handle(req.method ?? "", req.url ?? "/", new Headers(req.headers as Record<string, string>), Buffer.concat(chunks));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  const originalFetch = globalThis.fetch;
  let endpoint = "https://r2.test.invalid";
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    endpoint = `http://127.0.0.1:${addr.port}`;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EPERM") throw err;
    // Sandboxed jobs cannot listen. Exercise the same handler and all assertions.
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      const target = new URL(req.url);
      assert.equal(target.origin, endpoint);
      return handle(req.method, target.pathname, req.headers, Buffer.from(await req.arrayBuffer()));
    };
  }

  try {
    await withEnv(
      {
        R2_ACCOUNT_ID: "test-account",
        R2_ACCESS_KEY_ID: "AKIA_TEST",
        R2_SECRET_ACCESS_KEY: "SECRET_TEST",
        R2_BUCKET: "media-bucket",
        R2_ENDPOINT: endpoint,
      },
      async () => {
        const payload = Buffer.from("webp-mock-bytes-123");
        await putR2Object("listings/test_photo.webp", payload, "image/webp");

        const fetched = await getR2Object("listings/test_photo.webp");
        assert.ok(fetched);
        assert.equal(fetched.toString(), "webp-mock-bytes-123");

        const missing = await getR2Object("listings/does_not_exist.webp");
        assert.equal(missing, null);

        // resolveStoredMedia prefers r2_key and falls back to data when r2_key is absent
        const viaR2 = await resolveStoredMedia({ r2_key: "listings/test_photo.webp", data: Buffer.from("fallback") });
        assert.equal(viaR2?.toString(), "webp-mock-bytes-123");

        const viaDb = await resolveStoredMedia({ r2_key: null, data: Buffer.from("db-bytes") });
        assert.equal(viaDb?.toString(), "db-bytes");

        await deleteR2Objects(["listings/test_photo.webp", null, undefined, "listings/test_photo.webp"]);
        assert.equal(await getR2Object("listings/test_photo.webp"), null);

        const putReq = seenHeaders.find((h) => h.method === "PUT");
        assert.ok(putReq);
        assert.equal(putReq.path, "/media-bucket/listings/test_photo.webp");
        assert.match(
          putReq.auth ?? "",
          /^AWS4-HMAC-SHA256 Credential=AKIA_TEST\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
        );
        assert.match(putReq.sha ?? "", /^[0-9a-f]{64}$/);
        assert.match(putReq.date ?? "", /^\d{8}T\d{6}Z$/);
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
