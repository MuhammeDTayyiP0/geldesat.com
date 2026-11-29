/** Same-origin Better Auth for GeldeSat accounts. */
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { bearer } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { getCookie } from "@tanstack/react-start/server";
import { randomBytes } from "node:crypto";
import { Pool, types as pgTypes } from "pg";
import { ensureDbReady, getPglite, getSql } from "../db";
import { mailConfigured, sendEmailChangeMail, sendPasswordResetMail, sendVerificationMail } from "../server/mail";
import { disconnectUserStreams } from "../server/chat-bus";
import { pgliteDialect } from "./pglite-dialect";

void ensureDbReady();

const env = (key: string): string | undefined => {
  const value = process.env[key]?.trim();
  return value || undefined;
};

const globalAuthRef = globalThis as typeof globalThis & {
  __geldesatAuthSecret__?: string;
};
function authSecret(): string {
  const configured = env("BETTER_AUTH_SECRET") ?? env("AUTH_SECRET");
  if (configured) return configured;
  // A per-process random secret invalidates every session on each restart and
  // breaks sessions across replicas, so production must configure one.
  if (process.env.NODE_ENV === "production") {
    throw new Error("[auth] BETTER_AUTH_SECRET is not set; refusing to start with a random signing secret.");
  }
  globalAuthRef.__geldesatAuthSecret__ ??= randomBytes(32).toString("hex");
  return globalAuthRef.__geldesatAuthSecret__;
}

const localOrigins = ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"];
const siteOrigins = ["https://geldesat.com", "https://www.geldesat.com"];
const explicitBaseURL = env("BETTER_AUTH_URL");
const baseURL = explicitBaseURL ?? {
  allowedHosts: ["localhost", "127.0.0.1", "[::1]", "geldesat.com", "www.geldesat.com"],
  protocol: "auto" as const,
  fallback: "http://localhost:3000",
};
// Local origins only count on a developer's machine.
const devOrigins = process.env.NODE_ENV === "production" ? [] : localOrigins;
const trustedOrigins = explicitBaseURL
  ? [...new Set([explicitBaseURL, ...devOrigins, ...siteOrigins])]
  : [...devOrigins, ...siteOrigins];

const databaseUrl = env("DATABASE_URL");
const googleClientId = env("GOOGLE_CLIENT_ID");
const googleClientSecret = env("GOOGLE_CLIENT_SECRET");
export const googleAuthConfigured = Boolean(googleClientId && googleClientSecret);
const authGlobal = globalThis as typeof globalThis & { __pgPool__?: Pool };
const authPool = databaseUrl
  ? (authGlobal.__pgPool__ ??= (() => {
      // Ensure pg type parsers match db.ts regardless of which module initializes first.
      pgTypes.setTypeParser(20, Number);
      pgTypes.setTypeParser(1082, (v: string) => v);
      pgTypes.setTypeParser(1186, (v: string) => v);
      const max = Number(process.env.DB_POOL_MAX) || 20;
      const p = new Pool({
        connectionString: databaseUrl,
        max,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        statement_timeout: 30_000,
      });
      p.on("error", (err) => {
        console.error("[db] idle client error", err.message);
      });
      return p;
    })())
  : null;
const database = authPool ?? { dialect: pgliteDialect(() => getPglite()), type: "postgres" as const };

export const SESSION_TOKEN_COOKIE = "__Host-geldesat-auth.session_token";

export const auth = betterAuth({
  baseURL,
  secret: authSecret(),
  database,
  trustedOrigins,
  // People open a classifieds app every few weeks; the 7-day default signs them out.
  session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
  // Google failures come back to the login page, which explains them.
  onAPIError: { errorURL: "/login" },
  emailAndPassword: {
    enabled: true,
    revokeSessionsOnPasswordReset: true,
    // Without SMTP the reset endpoint reports that it is unavailable.
    ...(mailConfigured
      ? {
          sendResetPassword: async ({ user, url }: { user: { email: string; name?: string | null }; url: string }) => {
            await sendPasswordResetMail({ to: user.email, name: user.name, url });
          },
        }
      : {}),
  },
  // Verified addresses are what lets a Google sign-in join an existing password
  // account (see accountLinking) and what ADMIN_EMAILS trusts.
  ...(mailConfigured
    ? {
        user: {
          changeEmail: {
            enabled: true,
            sendChangeEmailConfirmation: async ({ user, newEmail, url }: { user: { email: string; name?: string | null }; newEmail: string; url: string }) => {
              await sendEmailChangeMail({ to: user.email, name: user.name, newEmail, url });
            },
          },
        },
        emailVerification: {
          sendOnSignUp: true,
          autoSignInAfterVerification: true,
          sendVerificationEmail: async ({ user, url }: { user: { email: string; name?: string | null }; url: string }) => {
            await sendVerificationMail({ to: user.email, name: user.name, url });
          },
        },
      }
    : {}),
  ...(googleAuthConfigured
    ? {
        socialProviders: {
          google: {
            clientId: googleClientId as string,
            clientSecret: googleClientSecret as string,
          },
        },
        account: {
          accountLinking: {
            enabled: true,
            trustedProviders: ["google"],
            // Only link Google into an existing row whose email was verified.
            // Password sign-ups are unverified, so linking them would let
            // whoever pre-registered an address keep access to the victim's
            // account after the real owner signs in with Google.
            requireLocalEmailVerified: true,
          },
        },
      }
    : {}),
  advanced: {
    // E-mail goes out after the answer: otherwise response time would reveal
    // whether an address has an account, and a slow mail server would hold requests.
    backgroundTasks: {
      handler: (task: Promise<unknown>) => {
        void task.catch((err) => console.error("[auth] background task failed", err));
      },
    },
    useSecureCookies: false,
    defaultCookieAttributes: { secure: true, sameSite: "lax", path: "/" },
    cookies: {
      session_token: { name: SESSION_TOKEN_COOKIE },
      session_data: { name: "__Host-geldesat-auth.session_data" },
      account_data: { name: "__Host-geldesat-auth.account_data" },
      dont_remember: { name: "__Host-geldesat-auth.dont_remember" },
    },
  },
  // Suspended members (admin console) cannot start a session.
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const sql = await getSql();
          const rows = await sql.query<{ banned: boolean }>(
            "select banned_at is not null as banned from profiles where user_id = $1",
            [session.userId],
          );
          if (rows[0]?.banned) {
            throw new APIError("FORBIDDEN", { message: "Hesabınız askıya alındı. Destek için destek@geldesat.com adresine yazın." });
          }
        },
      },
      delete: {
        after: async (session) => {
          if (session?.userId) disconnectUserStreams(session.userId);
        },
      },
    },
  },
  // bearer: the native app sends its session token as `Authorization: Bearer …`.
  plugins: [bearer(), tanstackStartCookies()],
});

export function readSessionToken(): string | null {
  return getCookie(SESSION_TOKEN_COOKIE) ?? null;
}
