import assert from "node:assert/strict";
import { test } from "node:test";
import { fullRule } from "@/lib/flags";
import { createMigratedTestDb } from "./test-db";
import { checkPost } from "./studio-rules";
import { expireSuspensions, saveRecord, alerts, riskList, insights, purchase } from "./studio-data";
import { validateRecord } from "@/lib/studio-schema";
test("Studio rejects invalid links, prices, time ranges and malformed coupons", () => {
  assert.throws(() =>
    validateRecord({ kind: "coupon", label: "!", fields: { percent: "10" }, enabled: true }),
  );
  for (const fields of <Record<string, string>[]>[
    { price: "0" },
    { url: "javascript:void(0)" },
    { url: "//other.site" },
    { start: "2026-04-09", end: "2026-04-01" },
  ])
    assert.throws(() =>
      validateRecord({
        kind: "package",
        label: "Test",
        fields: { credits: "1", days: "2", price: "1", type: "ACIL", ...fields },
        enabled: true,
      }),
    );
});
test("Studio rules are versioned, staged, and enforced on the server", async () => {
  const { sql, close } = await createMigratedTestDb();
  try {
    await sql.query("insert into profiles(user_id,display_name) values ('studio1','Test')");
    const word = { kind: "word", enabled: true, fields: {}, label: "yasak" } as const;
    const id = await saveRecord(sql, "a", word);
    await checkPost(sql, "studio1", "Mesaj", "yasak");
    await sql.query(
      "insert into app_config(key,value) values('features',$1::jsonb) on conflict(key) do update set value=excluded.value",
      [JSON.stringify({ studio_kural: fullRule(true) })],
    );
    await assert.rejects(checkPost(sql, "studio1", "Mesaj", "YASAK"), /kurallarına/);
    await saveRecord(sql, "a", { ...word, id, revision: 1, enabled: false });
    await assert.rejects(saveRecord(sql, "a", { ...word, id, revision: 1 }), /değişti/);
    assert.equal(
      (await sql.query("select * from studio_versions where record_id=$1", [id])).length,
      1,
    );
    await checkPost(sql, "studio1", "Mesaj", "yasak");
    await saveRecord(sql, "a", {
      kind: "policy",
      label: "İlanlar",
      enabled: true,
      fields: { days: "12", photos: "2", daily: "1", max: "2" },
    });
    assert.equal(await checkPost(sql, "studio1", "İlan"), 12);
    await assert.rejects(checkPost(sql, "studio1", "İlan", "", "", 3), /fotoğraf/);
    await assert.rejects(checkPost(sql, "studio1", "İlan", "", "", 0, 2), /Günlük/);
  } finally {
    await close();
  }
});
test("Studio payments, risk signals, alerts and archive respect account and listing state", async () => {
  const { sql, close } = await createMigratedTestDb();
  try {
    await sql.query(
      "insert into profiles(user_id,display_name) values ('studio1','Test'),('studio2','Test2')",
    );
    await sql.query("insert into categories(id,name,slug) values('s-cat','Test','s-cat')");
    await sql.query(
      `insert into listings(id,title,listing_no,slug,user_id,category_id,price,description,images) values('s-l','Test',8912312,'s-l','studio1','s-cat',90,'test','["/s"]'),('s-m','Test2',8912313,'s-m','studio2','s-cat',1,'test','["/s"]')`,
    );
    const product = await saveRecord(sql, "a", {
      kind: "package",
      enabled: true,
      label: "Acil",
      fields: { price: "100", credits: "4", days: "5", type: "ACIL" },
    });
    await saveRecord(sql, "a", {
      kind: "coupon",
      enabled: true,
      label: "DENEME",
      fields: { percent: "20", referrer: "studio2", reward: "3", audience: "İlk sipariş" },
    });
    const request = { product, revision: 1, coupon: "deneme" };
    assert.equal((await purchase(sql, "studio1", request, true)).price, 80);
    await assert.rejects(purchase(sql, "studio1", { ...request, quote: 1 }, true), /Fiyat/);
    await purchase(sql, "studio1", { ...request, quote: 80 }, true);
    await assert.rejects(
      purchase(sql, "studio1", { ...request, quote: 80 }, true),
      /ilk siparişte|kullanılmış/,
    );
    await sql.query("update credit_orders set status='REJECTED' where user_id='studio1'");
    assert.equal((await purchase(sql, "studio1", request, true)).price, 80);
    await purchase(sql, "studio1", { ...request, quote: 80 }, true);
    await sql.query(
      "update credit_orders set status='CANCELLED' where user_id='studio1' and status='PENDING'",
    );
    await purchase(sql, "studio1", { ...request, quote: 80 }, true);
    const boost = { product, revision: 1, listing: "s-l" };
    await assert.rejects(purchase(sql, "studio1", boost, true), /yetersiz/);
    await sql.query(
      "insert into credit_ledger(id,user_id,amount,reason) values('s-credit','studio1',10,'test')",
    );
    await assert.rejects(purchase(sql, "studio2", boost, true), /uygun/);
    await purchase(sql, "studio1", boost, true);
    await assert.rejects(purchase(sql, "studio1", boost, true), /zaten/);
    assert.equal(
      Number(
        (
          await sql.query<{ n: number }>(
            "select sum(amount) n from credit_ledger where user_id='studio1'",
          )
        )[0].n,
      ),
      6,
    );
    const results = await riskList(sql);
    assert.equal(results.find((r) => r.id === "s-m")?.score, 35);
    await insights(sql);
    const rule = await saveRecord(sql, "a", {
      kind: "automatic",
      label: "Havale kontrolü",
      enabled: true,
      fields: { threshold: "1", type: "Havale" },
    });
    await alerts(sql);
    await alerts(sql);
    assert.equal((await sql.query("select * from studio_runs where rule_id=$1", [rule])).length, 1);
    await sql.query("update listings set status='INACTIVE' where id='s-l'");
    await sql.query("insert into studio_archive(listing_id,actor,reason) values('s-l','a','Test')");
    await assert.rejects(sql.query("update listings set status='ACTIVE' where id='s-l'"), /çöp/);
    await sql.query(
      "update credit_orders set status='PAID' where user_id='studio1' and status='PENDING'",
    );
    assert.equal(
      (await sql.query("select 1 from credit_ledger where user_id='studio2' and amount=3")).length,
      1,
    );
    await sql.query(
      "update profiles set banned_at=now(),studio_ban_until=now()-interval '1 day' where user_id='studio2'",
    );
    assert.equal(await expireSuspensions(sql), 1);
    assert.equal(await expireSuspensions(sql), 0);
    await sql.query("delete from studio_archive where listing_id='s-l'");
    await sql.query("update listings set status='ACTIVE' where id='s-l'");
  } finally {
    await close();
  }
});
test("subscription terms start on payment and end once, partial refunds cannot exceed payment", async () => {
  const { sql, close } = await createMigratedTestDb();
  try {
    await sql.query("insert into profiles(user_id,display_name) values ('studioStore','Test')");
    await sql.query(
      "insert into stores(id,user_id,name,slug) values('club','studioStore','Test','studio-test')",
    );
    const product = await saveRecord(sql, "a", {
      kind: "plan",
      enabled: true,
      label: "Plus",
      fields: { tier: "PRO", monthly: "120", annual: "800" },
    });
    const request = { product, revision: 1, period: "annual" as const, quote: 800 };
    await purchase(sql, "studioStore", request, true);
    const [o] = await sql.query<{ id: string }>(
      "update credit_orders set status='PAID' where user_id='studioStore' returning id",
    );
    assert.equal(
      (await sql.query("select * from stores where id='club' and plan='PRO'")).length,
      1,
    );
    await assert.rejects(purchase(sql, "studioStore", request, true), /temel mağazalara/);
    const claim = {
      kind: "refund" as const,
      enabled: true,
      label: "Havale",
      fields: { order: o.id, amount: "500", status: "Ödendi" },
    };
    await saveRecord(sql, "a", claim);
    await assert.rejects(saveRecord(sql, "a", claim), /aşıyor/);
    const { closeTerms } = await import("./studio-data");
    assert.equal(await closeTerms(sql), 0);
    await sql.query("update studio_terms set ends_at=now()-interval '1 day'");
    assert.equal(await closeTerms(sql), 1);
    assert.equal(
      (await sql.query("select * from stores where id='club' and plan='BASIC'")).length,
      1,
    );
  } finally {
    await close();
  }
});
