import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Sql } from "@/lib/db";
import { isActiveAdmin } from "@/lib/server/helpers";
import { audit } from "@/lib/server/admin/common";
import { createMigratedTestDb } from "@/lib/server/test-db";

let sql: Sql;
let close: () => Promise<void>;

before(async () => {
  const ctx = await createMigratedTestDb();
  sql = ctx.sql;
  close = ctx.close;
});

after(async () => {
  await close();
});

test("isActiveAdmin requires ADMIN role with no ban and no pending account deletion", () => {
  assert.equal(isActiveAdmin({ role: "ADMIN", banned_at: null, deletion_requested_at: null }), true);
  assert.equal(isActiveAdmin({ role: "USER", banned_at: null, deletion_requested_at: null }), false);
  assert.equal(isActiveAdmin({ role: "ADMIN", banned_at: "2026-01-01", deletion_requested_at: null }), false);
  assert.equal(isActiveAdmin({ role: "ADMIN", banned_at: null, deletion_requested_at: "2026-01-01" }), false);
  assert.equal(isActiveAdmin(null), false);
});

test("audit writes structured records to admin_audit_log without throwing on long summaries", async () => {
  await sql.query("insert into profiles (user_id, display_name, role) values ('adm-1', 'Yönetici', 'ADMIN')");
  await audit(sql, "adm-1", "listing.approve", "listing", "lst-1", "A".repeat(700), { source: "test" });

  const rows = await sql.query<{ admin_id: string; action: string; summary: string }>(
    "select admin_id, action, summary from admin_audit_log where admin_id='adm-1'",
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].action, "listing.approve");
  assert.equal(rows[0].summary.length, 500);
});

import { loadDashboard } from "./dashboard";
import { loadReceipts } from "./business";
import { permitted, canVisit, scopes } from "@/lib/admin-access";

test("scopes separate moderation, money, support and administrative access", () => {
  for (const scope of scopes) {
    assert.equal(permitted(scope, "owner"), scope === "owner");
    assert.equal(canVisit(scope, "/admin/ayarlar"), scope === "owner");
    assert.equal(canVisit(scope, "/admin/finans"), ["owner", "finance"].includes(scope));
    assert.equal(canVisit(scope, "/admin/moderasyon"), ["owner", "moderator"].includes(scope));
    assert.equal(permitted(scope, "userRead"), ["owner", "finance", "support"].includes(scope));
  }
});
test("migrated profiles retain full admin scope and duplicate action IDs are ignored", async () => {
  const [row] = await sql.query<{ admin_scope: string }>(
    "insert into profiles (user_id,display_name,role) values ('adm-2','Deneme','ADMIN') returning admin_scope",
  );
  assert.equal(row.admin_scope, "owner");
  const statement =
    "insert into admin_action_requests (admin_id,request_id) values ('adm-2','00000000-0000-4000-8000-000000000001') on conflict do nothing returning request_id";
  assert.equal((await sql.query(statement)).length, 1);
  assert.equal((await sql.query(statement)).length, 0);
});
test("receipt totals agree with dashboard and exclude pending payments, analyst gets aggregates only", async () => {
  await sql.query(
    "insert into credit_orders (id,user_id,sku,credits,price,status,resolved_at) values ('test-paid','adm-1','test',10,125,'PAID',now()),('test-wait','adm-1','test',10,75,'PENDING',null)",
  );
  const d = await loadDashboard(sql, 7, false);
  assert.equal(d.series.length, 7);
  assert.equal(d.kpi.paid_today, 125);
  assert.equal(d.kpi.pending_amount, 75);
  assert.equal(d.series.at(-1)?.revenue, 125);
  assert.deepEqual([d.pending, d.recentUsers, d.recentAudit], [[], [], []]);
  const receipts = await loadReceipts(sql);
  assert.equal(receipts.length, 30);
  assert.equal(receipts.at(-1)?.amount, 125);
  assert.equal(receipts.at(-1)?.orders, 1);
});
