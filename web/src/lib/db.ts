import { pendingMigrations } from "../../scripts/migration-plan.mjs";

/** Which database backend is active. */
export type DbSource = "postgres" | "pglite";

// An empty/whitespace DATABASE_URL (an easy misconfig in deploy UIs) must mean
// "unset" — otherwise production would silently run on the PGLite fallback.
const rawDatabaseUrl =
  import.meta.env?.SSR !== false && typeof process !== "undefined" ? process.env.DATABASE_URL : undefined;
const databaseUrl =
  rawDatabaseUrl && rawDatabaseUrl.trim() ? rawDatabaseUrl : undefined;

/**
 * Active backend: Postgres when `DATABASE_URL` is set (production), otherwise a
 * local in-memory **PGLite** (Postgres compiled to WASM) for development only.
 * Production refuses to start without `DATABASE_URL`: PGLite keeps everything
 * in memory and would lose all data on restart.
 */
export const dbSource: DbSource = databaseUrl ? "postgres" : "pglite";

function assertDatabaseConfigured(): void {
  // GELDESAT_ALLOW_MEMORY_DB=1 is for smoke-testing a local build only.
  if (dbSource === "pglite" && process.env.NODE_ENV === "production" && process.env.GELDESAT_ALLOW_MEMORY_DB !== "1") {
    throw new Error("[db] DATABASE_URL is not set; refusing to run production on the in-memory PGLite fallback.");
  }
}

/**
 * Minimal shared SQL surface, satisfied by both Postgres and PGLite. Both the
 * tagged-template and `.query()` forms resolve to an array of row objects:
 *
 *   const sql = await getSql();
 *   const rows = await sql`select * from todos where id = ${id}`; // parameterized
 *   const rows2 = await sql.query("select * from todos where id = $1", [id]);
 */
export interface Sql {
  <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]>;
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<T[]>;
  /** Run `fn` in one transaction; it commits when `fn` resolves and rolls back when it throws. */
  transaction<T>(fn: (tx: Sql) => Promise<T>): Promise<T>;
}

/**
 * Init state lives on globalThis as promises: dev HMR creates new instances of
 * this module, and two instances racing module-level state would open a second
 * pool or run two concurrent PGLite migration passes (whose duplicate
 * `_migrations` insert rejects — and would get memoized, poisoning every later
 * `getSql()`). A failed init clears its slot so the next call retries.
 */
const globalRef = globalThis as typeof globalThis & {
  __pgSqlPromise__?: Promise<Sql>;
  __pgPool__?: import("pg").Pool;
  __pgliteInstance__?: Promise<import("@electric-sql/pglite").PGlite>;
  __pgliteMigrateChain__?: Promise<void>;
};

/**
 * Result-type parity: Postgres sends every value as text plus a type OID — the
 * JS value is the DRIVER's parsing choice, and pg and PGLite disagree (pg:
 * int8 -> string, date -> local-midnight Date; PGLite: int8 -> BigInt, which
 * JSON.stringify rejects, date -> UTC Date). Normalize both so local dev and
 * production return identical, JSON-safe shapes:
 *   int8/bigint (incl. count(*)) -> number (past 2^53 loses precision — cast
 *                                   `::text` if you ever need huge integers)
 *   date                         -> 'YYYY-MM-DD' string
 *   interval                     -> Postgres interval text
 * numeric already comes back as a string on both (arbitrary precision).
 */
const OID_INT8 = 20;
const OID_DATE = 1082;
const OID_INTERVAL = 1186;
const identity = (v: string) => v;

type Run = <T>(text: string, params: unknown[]) => Promise<T[]>;
type Transact = <T>(fn: (tx: Sql) => Promise<T>) => Promise<T>;

const noNestedTransaction: Transact = () => {
  throw new Error("[db] nested transactions are not supported");
};

/** Wrap a query runner in the tagged-template + `.query()` `Sql` surface. */
function toSql(run: Run, transaction: Transact = noNestedTransaction): Sql {
  const sql = (async <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]> => {
    // Rebuild with $1, $2, … placeholders so values stay parameterized.
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return run<T>(text, values);
  }) as unknown as Sql;
  sql.query = <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
    run<T>(text, params);
  sql.transaction = transaction;
  return sql;
}

function createPostgresSql(): Promise<Sql> {
  globalRef.__pgSqlPromise__ ??= (async () => {
    // Regular Postgres driver: node-postgres (`pg`), one shared pool per process.
    const { Pool, types } = await import("pg");
    types.setTypeParser(OID_INT8, Number);
    types.setTypeParser(OID_DATE, identity);
    types.setTypeParser(OID_INTERVAL, identity);
    // Reuse an existing pool if auth/server.ts initialized it first so the
    // process keeps a single connection budget.
    const max = Number(process.env.DB_POOL_MAX) || 20;
    const pool = (globalRef.__pgPool__ ??= (() => {
      const p = new Pool({
        connectionString: databaseUrl,
        max,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        statement_timeout: 30_000,
      });
      p.on("error", (err) => console.error("[db] idle client error", err));
      return p;
    })());
    if (process.env.CHAT_CLUSTER === "1" && databaseUrl) {
      const { startChatRelay } = await import("./server/chat-cluster.server");
      startChatRelay(pool, databaseUrl);
    }
    return toSql(
      async <T>(text: string, params: unknown[]) => {
        const res = await pool.query(text, params);
        return res.rows as T[];
      },
      async (fn) => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await fn(
            toSql(async <T>(text: string, params: unknown[]) => (await client.query(text, params)).rows as T[]),
          );
          await client.query("COMMIT");
          return result;
        } catch (err) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw err;
        } finally {
          client.release();
        }
      },
    );
  })().catch((err) => {
    globalRef.__pgSqlPromise__ = undefined;
    throw err;
  });
  return globalRef.__pgSqlPromise__;
}

async function createPgliteSql(): Promise<Sql> {
  // Embedded Postgres, imported on demand so it never loads on the Postgres path.
  // One in-memory instance per process, shared across HMR module instances, so
  // data survives source edits (it resets on dev-server restart).
  globalRef.__pgliteInstance__ ??= (async () => {
    const { PGlite } = await import("@electric-sql/pglite");
    const pg = new PGlite({
      parsers: {
        [OID_INT8]: Number,
        [OID_DATE]: identity,
        [OID_INTERVAL]: identity,
      },
    });
    await pg.waitReady;
    await pg.exec(
      "create table if not exists _migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    return pg;
  })().catch((err) => {
    globalRef.__pgliteInstance__ = undefined;
    throw err;
  });
  const pg = await globalRef.__pgliteInstance__;

  // Apply migrations/ (the single schema source) so local dev matches production.
  // SQL is inlined by the bundler via import.meta.glob (no runtime fs); applied
  // files are tracked in _migrations. The glob does not descend, so the opt-in
  // auth schema under migrations/auth/ stays out. Runs once per module instance
  // — so an HMR reload after adding a migration file applies it live — with
  // passes serialized on a global chain so concurrent callers never
  // double-apply.
  const migrate = async (): Promise<void> => {
    const { readdir, readFile, stat } = await import("node:fs/promises");
    const { dirname, join } = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const cwdMigrations = join(process.cwd(), "migrations");
    const fallbackMigrations = join(dirname(fileURLToPath(import.meta.url)), "../../migrations");
    const migrationsDir = await stat(cwdMigrations)
      .then((s) => (s.isDirectory() ? cwdMigrations : fallbackMigrations))
      .catch(() => fallbackMigrations);
    const entries = await readdir(migrationsDir).catch(() => [] as string[]);
    const doneRows = await pg.query<{ name: string }>(
      "select name from _migrations",
    );
    const done = doneRows.rows.map((r) => r.name);
    for (const { name } of pendingMigrations(entries, done)) {
      const text = await readFile(join(migrationsDir, name), "utf8");
      // Apply + record atomically (parity with scripts/migrate.mjs) so a failed
      // statement can't leave a file half-applied but untracked.
      await pg.transaction(async (tx) => {
        await tx.exec(text);
        await tx.query("insert into _migrations (name) values ($1)", [name]);
      });
    }
  };
  const pass = (globalRef.__pgliteMigrateChain__ ?? Promise.resolve())
    .catch(() => undefined) // an earlier failed pass must not wedge the chain
    .then(migrate);
  globalRef.__pgliteMigrateChain__ = pass;
  await pass;

  return pgliteSql(pg);
}

export function pgliteSql(pg: import("@electric-sql/pglite").PGlite): Sql {
  return toSql(
    async <T>(text: string, params: unknown[]) => {
      const result = await pg.query<T>(text, params);
      return result.rows;
    },
    (fn) =>
      pg.transaction((tx) =>
        fn(toSql(async <T>(text: string, params: unknown[]) => (await tx.query<T>(text, params)).rows)),
      ),
  );
}

let sqlPromise: Promise<Sql> | null = null;

/** Tests run outside Vite, where the migration glob does not exist: they bring a migrated PGLite. */
export function useTestDatabase(pg: import("@electric-sql/pglite").PGlite): void {
  sqlPromise = Promise.resolve(pgliteSql(pg));
}

async function createSql(): Promise<Sql> {
  if (import.meta.env?.SSR === false || typeof window !== "undefined") {
    throw new Error(
      "@/lib/db is server-only — call getSql() from a createServerFn handler " +
        "or a server route loader, never from client code.",
    );
  }
  assertDatabaseConfigured();
  return dbSource === "postgres" ? createPostgresSql() : createPgliteSql();
}

/**
 * Get the shared, **server-only** SQL client. Postgres when `DATABASE_URL` is set,
 * otherwise the local PGLite fallback. Memoized — safe to call per request.
 *
 * Schema comes from `migrations/*.sql`, auto-applied before the first query on
 * both backends — define tables there, never inline in server functions.
 */
export function getSql(): Promise<Sql> {
  sqlPromise ??= createSql().catch((err) => {
    sqlPromise = null; // don't memoize failures — let the next call retry
    throw err;
  });
  return sqlPromise;
}

/**
 * Acquire a session-level Postgres advisory lock on a single dedicated pool
 * client, run `fn`, and release the lock on that exact same client.
 * Returns `false` if another worker already holds the lock.
 */
export async function withAdvisoryLock(key: string, fn: (sql: Sql) => Promise<void>): Promise<boolean> {
  const sql = await getSql();
  if (dbSource !== "postgres" || !globalRef.__pgPool__) {
    await fn(sql);
    return true;
  }
  const client = await globalRef.__pgPool__.connect();
  let locked = false;
  try {
    const res = await client.query<{ ok: boolean }>("select pg_try_advisory_lock(hashtext($1)) as ok", [key]);
    locked = Boolean(res.rows[0]?.ok);
    if (!locked) return false;
    await fn(sql);
    return true;
  } finally {
    if (locked) {
      await client.query("select pg_advisory_unlock(hashtext($1))", [key]).catch(() => undefined);
    }
    client.release();
  }
}

/**
 * The shared PGLite instance (local dev only), with `migrations/*.sql` applied.
 * Lets Better Auth persist to the SAME embedded DB as app data in local dev (via a
 * Kysely dialect). Throws when `DATABASE_URL` is set (that path uses Postgres).
 */
export async function getPglite(): Promise<import("@electric-sql/pglite").PGlite> {
  if (dbSource !== "pglite") {
    throw new Error("getPglite() is only available on the PGLite fallback (no DATABASE_URL)");
  }
  await getSql();
  const pg = await globalRef.__pgliteInstance__;
  if (!pg) throw new Error("PGLite instance failed to initialize");
  return pg;
}

/**
 * Finish DB bootstrap before the server handles traffic.
 *
 * - **PGLite** (local dev, no `DATABASE_URL`): open the in-memory DB and apply
 *   `migrations/*.sql`. Idempotent — concurrent callers share one promise.
 * - **Postgres**: no-op (pool is created lazily on first query).
 *
 * Vite `configureServer` awaits this at dev startup; production imports of this
 * module kick it off immediately (see bottom of file).
 */
export function ensureDbReady(): Promise<void> {
  // `node --test` runs bring their own database (useTestDatabase).
  if (dbSource !== "pglite" || process.env.NODE_TEST_CONTEXT) return Promise.resolve();
  return getSql().then(() => undefined);
}

// Server-only eager start: kick PGLite bootstrap as soon as this module loads in
// Node. Client bundles never hit this path (`getSql` throws in the browser).
const globalBoot = globalThis as typeof globalThis & {
  __pgBootstrapPromise__?: Promise<void>;
};
if (import.meta.env?.SSR !== false && typeof window === "undefined" && dbSource === "pglite") {
  globalBoot.__pgBootstrapPromise__ ??= ensureDbReady().catch((err) => {
    globalBoot.__pgBootstrapPromise__ = undefined;
    console.error("[db] PGLite bootstrap failed:", err);
    throw err;
  });
}
