import { execFile } from "node:child_process";
import { realpath, statfs, access, stat, rename, unlink, constants } from "node:fs/promises";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { getSql } from "@/lib/db";
import { saveRecord } from "./studio-data";
import { rateLimit } from "./helpers";

const root = "/var/backups/geldesat";
const run = promisify(execFile);
let busy = false;
export async function backupState() {
  if (process.env.STUDIO_BACKUP_ENABLED !== "1" || !process.env.DATABASE_URL?.trim())
    return { available: false, busy, message: "Kalıcı yedek diski yapılandırılmamış." };
  try {
    const info = await stat(root);
    if ((await realpath(root)) !== root || !info.isDirectory() || (info.mode & 0o077) !== 0)
      throw new Error();
    await access(root, constants.W_OK);
    await Promise.all(
      ["pg_dump", "pg_restore"].map((tool) => run(tool, ["--version"], { timeout: 5000 })),
    );
    const disk = await statfs(root);
    const mb = Math.floor((disk.bavail * disk.bsize) / 1048576);
    return {
      available: true,
      busy,
      message: mb.toLocaleString("tr-TR") + " MB kullanılabilir alan",
    };
  } catch {
    return {
      available: false,
      busy,
      message: "Özel yedek dizini, yazma izni ve PostgreSQL araçlarını kontrol edin.",
    };
  }
}

export async function createBackup(admin: string) {
  const state = await backupState();
  if (!state.available || busy) throw new Error(busy ? "Yedekleme devam ediyor." : state.message);
  rateLimit("studio-backup", 1, 300000);
  busy = true;
  const file = "geldesat-" + randomUUID() + ".dump";
  const part = root + "/" + file + ".part";
  try {
    const sql = await getSql();
    let ok = false,
      body =
        "Sunucu kaydı oluşturamadı. Disk alanını, veritabanı erişimini ve PostgreSQL sürümünü kontrol edin.";
    try {
      const u = new URL(process.env.DATABASE_URL!.trim());
      if (
        !["postgres:", "postgresql:"].includes(u.protocol) ||
        !u.hostname ||
        u.pathname.length < 2 ||
        !u.username
      )
        throw new Error();
      const disk = await statfs(root);
      const [db] = await sql.query<{ bytes: string }>(
        "select pg_database_size(current_database()) bytes",
      );
      if (disk.bavail * disk.bsize < Number(db.bytes) + 256 * 1048576) throw new Error();
      const env = {
        PATH: process.env.PATH,
        PGCONNECT_TIMEOUT: "10",
        PGHOST: u.hostname.replace(/^\[|\]$/g, ""),
        PGPORT: u.port || "5432",
        PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
        PGUSER: decodeURIComponent(u.username),
        PGPASSWORD: decodeURIComponent(u.password),
        PGSSLMODE: u.searchParams.get("sslmode") || process.env.PGSSLMODE || "prefer",
      };
      await run("pg_dump", ["--no-password", "--format=custom", "--file", part], {
        env,
        timeout: 600000,
      });
      await run("pg_restore", ["--list", part], {
        env: { PATH: process.env.PATH },
        timeout: 30000,
        maxBuffer: 8388608,
      });
      const info = await stat(part);
      if (!info.size) throw new Error();
      await rename(part, root + "/" + file);
      body = "Arşiv dizini okundu · " + info.size.toLocaleString("tr-TR") + " bayt · " + file;
      ok = true;
    } catch {
      await unlink(part).catch(() => {});
    }
    await saveRecord(sql, admin, {
      kind: "backup",
      label: "PostgreSQL · " + new Date().toISOString(),
      fields: { status: ok ? "Oluşturuldu" : "Başarısız", body },
      enabled: false,
    });
    return { ok, body };
  } finally {
    busy = false;
  }
}
