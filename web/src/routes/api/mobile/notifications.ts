import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { assertMobileJsonWrite, getMobileUserId } from "@/lib/server/mobile-auth";
import { errorStatus, publicErrorMessage } from "@/lib/server/errors";
import { notificationPage } from "@/lib/server/social";
import { rateLimit } from "@/lib/server/helpers";
import { readLimited } from "@/lib/server/request-body";

export const Route = createFileRoute("/api/mobile/notifications")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const userId = await getMobileUserId(request);
          if (!userId) return Response.json({ success: false, error: "Giriş yapmanız gerekiyor." }, { status: 401 });
          const sql = await getSql();
          const [rows, count] = await Promise.all([
            notificationPage(sql, userId, new URL(request.url).searchParams.get("before") || undefined),
            sql.query<{ n: number }>("select count(*)::int as n from notifications where user_id=$1 and read_at is null", [userId]),
          ]);
          const notifications = rows.map((n) => ({ id: String(n.id), type: String(n.type), title: String(n.title), body: String(n.body ?? ""), link: String(n.link ?? "/"), read: Boolean(n.read_at), created_at: new Date(String(n.created_at)).toISOString() }));
          return Response.json({ success: true, notifications, unread: count[0]?.n ?? 0 }, { headers: { "Cache-Control": "private, no-store" } });
        } catch (error) {
          const message = publicErrorMessage(error, "Bildirimler yüklenemedi.");
          return Response.json({ success: false, error: message }, { status: errorStatus(error, 500) });
        }
      },
      POST: async ({ request }) => {
        try {
          const csrfError = assertMobileJsonWrite(request);
          if (csrfError) return csrfError;
          const session = await auth.api.getSession({ headers: request.headers });
          const userId = session?.user?.id ?? null;
          if (!userId) return Response.json({ success: false, error: "Giriş yapmanız gerekiyor." }, { status: 401 });
          rateLimit(`mobile-notif:${userId}`, 60, 60_000);
          const sql = await getSql();
          const rawText = new TextDecoder().decode(await readLimited(request, 32 * 1024));
          let body: { id?:unknown; action?: unknown; token?: unknown; platform?: unknown } = {};
          if (rawText.trim()) {
            try {
              const parsed = JSON.parse(rawText);
              if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed;
            } catch {
              return Response.json({ success: false, error: "İstek okunamadı." }, { status: 400 });
            }
          }
          if (body.action === "register-push") {
            if (typeof body.token !== "string" || body.token.length > 512 || !/^Expo(nent)?PushToken\[[^\]]+\]$/.test(body.token)) {
              return Response.json({ success: false, error: "Push token geçersiz." }, { status: 400 });
            }
            if (body.platform !== "ios" && body.platform !== "android") {
              return Response.json({ success: false, error: "Cihaz türü geçersiz." }, { status: 400 });
            }
            await sql.query(
              `insert into mobile_push_tokens (token,user_id,platform,session_id) values ($1,$2,$3,$4)
               on conflict (token) do update set user_id=excluded.user_id, platform=excluded.platform, session_id=excluded.session_id, updated_at=now()`,
              [body.token, userId, body.platform, session?.session.id ?? null],
            );
            await sql.query(
              `delete from mobile_push_tokens where user_id=$1 and token not in (
                 select token from mobile_push_tokens where user_id=$1 order by updated_at desc limit 20
               )`,
              [userId],
            );
            return Response.json({ success: true });
          }
          if (body.action === "unregister-push") {
            if (typeof body.token !== "string") return Response.json({ success: false, error: "Push token geçersiz." }, { status: 400 });
            await sql.query("delete from mobile_push_tokens where token=$1 and user_id=$2", [body.token, userId]);
            return Response.json({ success: true });
          }
          // An action this server does not know must not silently read everything.
          // Legacy builds send {} automatically when opening the screen.
          // Acknowledge it without changing unread notifications.
          if (body.action === undefined) return Response.json({ success: true });
          if (body.action !== "mark-read") {
            return Response.json({ success: false, error: "İşlem tanınmadı." }, { status: 400 });
          }
          if (body.id !== undefined && (typeof body.id !== "string" || !body.id)) {
            return Response.json({success:false,error:"Bildirim kimliği geçersiz."},{status:400});
          }
          await sql.query("update notifications set read_at=now() where user_id=$1 and read_at is null and ($2::text is null or id=$2)", [userId,body.id ?? null]);
          return Response.json({ success: true });
        } catch (error) {
          const message = publicErrorMessage(error, "Bildirimler güncellenemedi.");
          return Response.json({ success: false, error: message }, { status: errorStatus(error, 500) });
        }
      },
    },
  },
});
