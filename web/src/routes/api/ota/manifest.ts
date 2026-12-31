import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { RateLimitError } from "@/lib/server/errors";
import { rateLimit, viewerKey } from "@/lib/server/helpers";
import {
  CHANNEL_PATTERN,
  RUNTIME_PATTERN,
  buildManifest,
  multipartResponse,
  candidateUpdates,
  publicOrigin,
  rollbackDirective,
} from "@/lib/server/ota";

/**
 * Expo Updates manifest endpoint (app.json → updates.url). expo-updates calls
 * it on every launch; see src/lib/server/ota.ts.
 */
export const Route = createFileRoute("/api/ota/manifest")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          rateLimit(`ota-manifest:${viewerKey(request.headers)}`, 120, 60_000);
        } catch (err) {
          if (err instanceof RateLimitError) {
            return Response.json(
              { error: err.message },
              { status: 429, headers: { "Cache-Control": "no-store" } },
            );
          }
          throw err;
        }
        const url = new URL(request.url);
        const header = (name: string) => request.headers.get(name) ?? url.searchParams.get(name);
        const protocolVersion = Number(header("expo-protocol-version") ?? 0) === 1 ? 1 : 0;
        const platform = header("expo-platform");
        const runtimeVersion = header("expo-runtime-version") ?? "";
        const channel = (header("expo-channel-name") ?? "production").toLowerCase();
        // iOS sends UUIDs in upper case; Postgres returns them in lower case.
        const currentId = header("expo-current-update-id")?.toLowerCase() ?? null;
        const embeddedId = header("expo-embedded-update-id")?.toLowerCase() ?? null;
        const clientId = header("eas-client-id")?.slice(0, 80) || null;

        if (platform !== "ios" && platform !== "android") return Response.json({ error: "expo-platform ios ya da android olmalı" }, { status: 400, headers: { "Cache-Control": "no-store" } });
        if (!RUNTIME_PATTERN.test(runtimeVersion)) return Response.json({ error: "Geçersiz expo-runtime-version" }, { status: 400, headers: { "Cache-Control": "no-store" } });
        if (!CHANNEL_PATTERN.test(channel)) return Response.json({ error: "Geçersiz expo-channel-name" }, { status: 400, headers: { "Cache-Control": "no-store" } });

        try {
          const picked = await candidateUpdates(await getSql(), runtimeVersion, platform, channel, clientId, currentId);
          // Protocol 0 clients cannot receive directives: "nothing new" is a 404 for them.
          const nothing = () => (protocolVersion === 1 ? multipartResponse([{ name: "directive", body: { type: "noUpdateAvailable" } }], 1) : new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } }));

          if (!picked) return nothing();

          if (picked.kind === "rollback") {
            if (protocolVersion !== 1) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
            // Already on the built-in code.
            if (!currentId || (embeddedId && currentId === embeddedId)) return nothing();
            return multipartResponse([{ name: "directive", body: rollbackDirective(picked) }], 1);
          }

          if (protocolVersion === 1 && currentId === picked.id) return nothing();

          return multipartResponse(
            [
              { name: "manifest", body: buildManifest(picked, publicOrigin(request)) },
              { name: "extensions", body: { assetRequestHeaders: {} } },
            ],
            protocolVersion,
          );
        } catch (err) {
          console.error("[ota] manifest failed:", err);
          return Response.json({ error: "Güncelleme bilgisi alınamadı" }, { status: 500, headers: { "Cache-Control": "no-store" } });
        }
      },
    },
  },
});
