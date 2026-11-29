import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { useTestDatabase } from "@/lib/db";
import { createMigratedTestDb } from "./test-db";
import { ensureProfile, notifyMany } from "./helpers";
import { bulkImportListingsRecord, queryOwnerListings } from "./account";
import { clearRecent, recentListings, recordListingView } from "./recently-viewed";
import { searchListings } from "./catalog";
import { getAppConfig, setAppConfig } from "./config";

let dbHandle: Awaited<ReturnType<typeof createMigratedTestDb>>;

beforeEach(async () => {
  dbHandle = await createMigratedTestDb();
  useTestDatabase(dbHandle.db);
});

afterEach(async () => {
  await dbHandle.close();
});

test("ensureProfile fast-path handles existing profiles, new inserts, and bootstrap admin", async () => {
  const { sql } = dbHandle;
  await sql.query("insert into categories (id, name, slug) values ('c1', 'Elektronik', 'elektronik')");
  await sql.query(
    `insert into "user" (id, name, email, "emailVerified") values
       ('u1', 'Ahmet Yılmaz', 'ahmet@example.com', true),
       ('u2', 'Ayşe Demir', 'ayse@example.com', true)`,
  );

  // New profile creation via RETURNING
  const created = await ensureProfile("u1");
  assert.equal(created.user_id, "u1");
  assert.equal(created.display_name, "Ahmet Yılmaz");
  assert.equal(created.role, "USER");

  // Existing profile fast-path returns the exact same record
  const again = await ensureProfile("u1");
  assert.equal(again.user_id, "u1");
  assert.equal(again.display_name, "Ahmet Yılmaz");

  // Bootstrap admin promotion still works on existing profile
  process.env.ADMIN_EMAILS = "ayse@example.com";
  try {
    await sql.query("insert into profiles (user_id, display_name, role) values ('u2', 'Ayşe Demir', 'USER')");
    const promoted = await ensureProfile("u2");
    assert.equal(promoted.role, "ADMIN");
  } finally {
    delete process.env.ADMIN_EMAILS;
  }
});

test("notifyMany batches inserts and respects per-user notify_prefs", async () => {
  const { sql } = dbHandle;
  await sql.query(
    `insert into profiles (user_id, display_name, notify_prefs) values
       ('u1', 'Ali', '{}'::jsonb),
       ('u2', 'Veli', '{"favorite":{"inapp":false,"push":false}}'::jsonb)`,
  );

  await notifyMany([
    { userId: "u1", type: "listing", title: "Yeni ilan", body: "Test 1", link: "/ilan/1" },
    { userId: "u2", type: "favorite", title: "Fiyat düştü 2", body: "Test 2", link: "/ilan/2" },
    { userId: "u1", type: "favorite", title: "Fiyat düştü 3", body: "Test 3", link: "/ilan/3" },
  ]);

  const rows = await sql.query<{ user_id: string; type: string; title: string }>(
    "select user_id, type, title from notifications order by title",
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.user_id), ["u1", "u1"]);
});

test("bulkImportListingsRecord inserts listings and price_history in bulk", async () => {
  const { sql } = dbHandle;
  await sql.query("insert into categories (id, name, slug) values ('elektronik', 'Elektronik', 'elektronik')");
  await sql.query("insert into profiles (user_id, display_name, phone) values ('seller1', 'Mağaza Sahibi', '05551112233')");
  await sql.query("insert into stores (id, user_id, name, slug, city) values ('st1', 'seller1', 'Test Mağaza', 'test-magaza', 'İstanbul')");

  const res = await bulkImportListingsRecord(sql, "seller1", [
    {
      title: "Toplu Yüklenen Telefon 1",
      description: "Temiz kullanılmış kutulu telefon.",
      price: 15000,
      categorySlug: "elektronik",
      city: "İstanbul",
      district: "Kadıköy",
    },
    {
      title: "Toplu Yüklenen Telefon 2",
      description: "Garantisi devam eden ikinci telefon.",
      price: 18500,
      categorySlug: "elektronik",
      city: "Ankara",
      district: "Çankaya",
    },
  ]);

  assert.equal(res.imported, 2);
  assert.equal(res.errors.length, 0);

  const listings = await sql.query<{ listing_no: number; price: string }>(
    "select listing_no, price from listings where user_id = 'seller1' order by listing_no asc",
  );
  assert.equal(listings.length, 2);
  assert.ok(listings[1].listing_no > listings[0].listing_no);

  const ph = await sql.query<{ n: number }>("select count(*)::int as n from price_history");
  assert.equal(ph[0].n, 2);
});

test("queryOwnerListings CTE returns accurate counts, boosts, and previous_price", async () => {
  const { sql } = dbHandle;
  await sql.query("insert into categories (id, name, slug) values ('c1', 'Kategori', 'kategori')");
  await sql.query("insert into profiles (user_id, display_name) values ('owner', 'Sahip'), ('u1', 'Üye 1'), ('u2', 'Üye 2')");
  await sql.query(
    `insert into listings (id, slug, user_id, category_id, title, description, price, status)
     values ('l1', 'ilan-1', 'owner', 'c1', 'Birinci İlan', 'Açıklama metni burada', 900, 'ACTIVE')`,
  );
  await sql.query(
    `insert into price_history (listing_id, price, recorded_at) values
       ('l1', 1200, now() - interval '2 days'),
       ('l1', 900, now() - interval '1 hour')`,
  );
  await sql.query("insert into favorites (user_id, listing_id) values ('u1', 'l1'), ('u2', 'l1')");
  await sql.query("insert into conversations (id, listing_id, buyer_id, seller_id) values ('cv1', 'l1', 'u1', 'owner')");
  await sql.query("insert into phone_reveals (listing_id, viewer_id) values ('l1', 'u1'), ('l1', 'u1'), ('l1', 'u2')");
  await sql.query("insert into boosts (id, listing_id, user_id, kind, ends_at) values ('b1', 'l1', 'owner', 'ACIL', now() + interval '1 day')");

  const nonDistinct = await queryOwnerListings(sql, "owner", false);
  assert.equal(nonDistinct.length, 1);
  assert.equal(Number(nonDistinct[0].fav_count), 2);
  assert.equal(Number(nonDistinct[0].message_count), 1);
  assert.equal(Number(nonDistinct[0].phone_reveal_count), 3);
  assert.equal(Number(nonDistinct[0].previous_price), 1200);
  assert.deepEqual(nonDistinct[0].boosts, ["ACIL"]);

  const distinct = await queryOwnerListings(sql, "owner", true);
  assert.equal(Number(distinct[0].phone_reveal_count), 2);
});

test("recordListingView throttles rapid reloads and clearRecent resets throttle", async () => {
  const { sql } = dbHandle;
  await sql.query("insert into categories (id, name, slug) values ('c1', 'Kategori', 'kategori')");
  await sql.query("insert into profiles (user_id, display_name) values ('seller', 'Satıcı'), ('viewer', 'İzleyici')");
  await sql.query(
    "insert into listings (id, slug, user_id, category_id, title, description, price, status) values ('l1', 'ilan-1', 'seller', 'c1', 'Test İlan', 'Açıklama', 500, 'ACTIVE')",
  );

  await recordListingView("viewer", "l1");
  let recent = await recentListings("viewer");
  assert.equal(recent.length, 1);

  // Clear and verify throttle reset allows immediate re-recording
  await clearRecent("viewer", "l1");
  recent = await recentListings("viewer");
  assert.equal(recent.length, 0);

  await recordListingView("viewer", "l1");
  recent = await recentListings("viewer");
  assert.equal(recent.length, 1);
});

test("searchListings geo bounding-box pre-filter matches Haversine distance accurately", async () => {
  const { sql } = dbHandle;
  await sql.query("insert into categories (id, name, slug) values ('c1', 'Kategori', 'kategori')");
  await sql.query("insert into profiles (user_id, display_name) values ('s1', 'Satıcı')");
  // Istanbul Kadikoy (~40.99, 29.02), Besiktas (~41.04, 29.00, ~6km), Ankara (~39.93, 32.85, ~350km)
  await sql.query(
    `insert into listings (id, slug, user_id, category_id, title, description, price, status, lat, lng) values
       ('l-near', 'near', 's1', 'c1', 'Yakın İlan', 'Açıklama', 100, 'ACTIVE', 41.04, 29.00),
       ('l-far', 'far', 's1', 'c1', 'Uzak İlan', 'Açıklama', 100, 'ACTIVE', 39.93, 32.85)`,
  );

  const res = await searchListings({ nearLat: 40.99, nearLng: 29.02, maxDistanceKm: 20, sort: "distance" });
  assert.deepEqual(res.listings.map((l) => l.id), ["l-near"]);
});

test("getAppConfig caches reads and invalidates immediately on setAppConfig", async () => {
  await setAppConfig("home_sections", ["hero", "featured"]);
  const first = await getAppConfig<string[]>("home_sections", []);
  assert.deepEqual(first, ["hero", "featured"]);

  await setAppConfig("home_sections", ["hero", "categories", "stats"]);
  const updated = await getAppConfig<string[]>("home_sections", []);
  assert.deepEqual(updated, ["hero", "categories", "stats"]);
});
