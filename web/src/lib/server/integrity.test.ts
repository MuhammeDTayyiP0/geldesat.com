import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { useTestDatabase, type Sql } from "@/lib/db";
import { createMigratedTestDb } from "./test-db";
import { saveListingRecord, renewOwnerListing } from "./listing-write";
import { bulkImportListingsRecord, queryOwnerListings } from "./account";
import { searchListings } from "./catalog";
import { notifyMatchingSavedSearches } from "./saved-searches";
import { purgeUserData } from "./account-purge";
import { restoreAccount, reopenConversation, sweepRetention } from "./retention";
import { notifySellerFollowers } from "./follows";
import { candidateUpdates } from "./ota";
import { notificationPage } from "./social";
import { conversationPage, readChatChanges } from "./chat";
import { drainMediaCleanup } from "./r2.server";

let sql: Sql;
let close: () => Promise<void>;
before(async () => {
  const ctx = await createMigratedTestDb();
  useTestDatabase(ctx.db);
  sql = ctx.sql;
  close = ctx.close;
  await sql.query("insert into categories (id,name,slug) values ('cat-s','Test','test-s')");
  await sql.query("insert into profiles(user_id,display_name,phone) select 'usr'||i,'Test '||i,'0532000000'||i from generate_series(1,6) i");
});
after(async () => close());

const row = {
  title: "Geçerli Mağaza İlanı",
  description: "Sorunsuz ve çok temiz bisiklet.",
  price: 1500,
  categoryId: "cat-s",
  categorySlug: "test-s",
  city: "İstanbul",
  district: "Kadıköy",
  images: [],
  attrs: {},
};
const add = (n: number, user = "usr1") => saveListingRecord(user, { ...row, clientKey: "deneme-anahtari-" + n });

test("the last slot cannot be consumed twice and a retry returns the same listing", async () => {
  for (let i = 0; i < 4; i++) await add(i);
  const results = await Promise.allSettled([add(4), add(5)]);
  const winner = results.findIndex((r) => r.status === "fulfilled");
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const accepted = results[winner];
  assert.ok(accepted.status === "fulfilled");
  assert.equal((await add(4 + winner)).id, accepted.value.id);
  const [count] = await sql.query("select count(*)::int as n from listings where user_id='usr1'");
  assert.equal(count.n, 5);
  await sql.query("update listings set status='ACTIVE',expires_at=now()-interval '1 day' where user_id='usr1'");
  const { id } = await add(0);
  await sql.query("update listings set expires_at=now()+interval '1 day' where user_id='usr1' and id<>$1", [id]);
  await add(7);
  await assert.rejects(renewOwnerListing(sql, "usr1", id), /limitiniz/);
});

test("over-capacity store import is rejected atomically", async () => {
  await sql.query("insert into stores (id,user_id,name,slug,plan) values ('st-1','usr2','Test Mağaza','test-magaza','FREE')");
  await assert.rejects(
    bulkImportListingsRecord(
      sql,
      "usr2",
      Array.from({ length: 31 }, (_, i) => ({ ...row, title: row.title + " " + i })),
    ),
    /limitiniz/,
  );
  assert.equal((await sql.query("select id from listings where user_id='usr2'")).length, 0);
});

test("currency changes start a new price series and retain the old records", async () => {
  const { id } = await add(1, "usr5");
  await saveListingRecord("usr5", { ...row, id, currency: "USD", price: 55 });
  assert.deepEqual(await sql.query("select distinct currency from current_price_history where listing_id=$1", [id]), [{ currency: "USD" }]);
  assert.ok((await sql.query("select 1 from price_history where listing_id=$1 and currency='TRY'", [id])).length);
  assert.equal((await searchListings({ userId: "usr5", priceDropped: true })).total, 0);
});

test("geo count bindings, deep pages and count-free pagination", async () => {
  await sql.query(
    "insert into listings (id,slug,user_id,category_id,title,description,price,status,lat,lng) select 'it'||i,'it'||i,'usr4','cat-s','İlan no '||i,'Açıklama metni',100,'ACTIVE',37,35 from generate_series(1,501) i",
  );
  for (const maxDistanceKm of [undefined, 30]) {
    const page = await searchListings({ userId: "usr4", nearLat: 37, nearLng: 35, sort: "distance", maxDistanceKm });
    assert.equal(page.total, 501);
  }
  assert.equal((await queryOwnerListings(sql, "usr4", true)).length, 501);
  const last = await searchListings({ userId: "usr4", limit: 1, page: 501 });
  assert.equal(last.page, 501);
  assert.equal(last.hasMore, false);
  const partial = await searchListings({ skipCount: true, limit: 10 });
  assert.equal(partial.listings.length, 10);
  assert.equal(partial.countExact, false);
  assert.equal(partial.hasMore, true);
  assert.ok(partial.total >= 10);
});

test("saved filters reject inappropriate photos, seller, year and transmission", async () => {
  await sql.query("insert into saved_searches (id,user_id,name,filters,notify) values ('ss','usr1','Araç', $1::jsonb,true)", [
    JSON.stringify({ sellerType: "owner", withPhotos: "1", minYear: "2024", attrs: JSON.stringify({ Vites: ["Otomatik"] }) }),
  ]);
  const match = {
    id: "it1",
    title: "Araba",
    slug: "it1",
    userId: "usr4",
    categorySlug: "test-s",
    city: "İstanbul",
    district: "Kadıköy",
    price: 100,
    hasImages: true,
    isStore: false,
    attrs: { Yıl: 2025, Vites: "Otomatik" },
  };
  for (const override of [
    { hasImages: false },
    { isStore: true },
    { attrs: { ...match.attrs, Yıl: 2012 } },
    { attrs: { ...match.attrs, Vites: "Manuel" } },
  ]) {
    assert.equal(await notifyMatchingSavedSearches(sql, { ...match, ...override }), 0);
  }
  assert.equal(await notifyMatchingSavedSearches(sql, match), 1);
});

test("a previously selected account and a reopened chat survive cleanup", async () => {
  await sql.query("update profiles set deletion_requested_at=now()-interval '32 days' where user_id='usr3'");
  await restoreAccount("usr3");
  await purgeUserData(sql, "usr3", { onlyIfDue: true, includeAuth: false });
  assert.equal((await sql.query("select 1 from profiles where user_id='usr3'")).length, 1);
  await sql.query(
    "insert into conversations (id,listing_id,buyer_id,seller_id,buyer_hidden_at,seller_hidden_at,purge_after) values ('cv','it1','usr1','usr4',now(),now(),now()-interval '1 day'),('expired','it2','usr1','usr4',now(),now(),now()-interval '1 day')",
  );
  await reopenConversation(sql, "cv");
  assert.equal(await sweepRetention(true), true);
  assert.deepEqual(await sql.query("select id from conversations"), [{ id: "cv" }]);
});

test("equal-time chat changes paginate without gaps or duplicates", async () => {
  await sql.query(
    "insert into messages(id,conversation_id,sender_id,content,created_at,updated_at) select 'msg'||i,'cv','usr1','Mesaj',now(),now() from generate_series(1,251) i",
  );
  const ids: unknown[] = [];
  let cursor: { at: string; id: string } | undefined;
  do {
    const page = await readChatChanges(sql, "cv", "2020-01-01", true, cursor);
    ids.push(...page.rows.map((r) => r.id));
    cursor = page.cursor ?? undefined;
  } while (cursor);
  assert.equal(ids.length, 251);
  assert.equal(new Set(ids).size, 251);
});

test("media cleanup is transactional and ignores shared live objects", async () => {
  await sql.query("insert into media_cleanup(object_key) values ('ota/shared')");
  await sql.query("insert into ota_assets(hash,content_type,r2_key,byte_size) values ('asset1','image/png','ota/shared',30)");
  const queue = () => sql.query("select object_key from media_cleanup where object_key='ota/shared'");
  assert.equal((await queue()).length, 0);
  await assert.rejects(
    sql.transaction(async (tx) => {
      await tx.query("delete from ota_assets where hash='asset1'");
      throw new Error("rollback");
    }),
    /rollback/,
  );
  assert.equal((await queue()).length, 0);
  await sql.query("insert into media_cleanup(object_key) values ('ota/shared')");
  assert.equal(await drainMediaCleanup(sql), 0);
  assert.equal((await queue()).length, 0);
  await sql.query("delete from ota_assets where hash='asset1'");
  assert.equal((await queue()).length, 1);
});

test("presence survives one peer disconnect and expires after a silent failure", async () => {
  const { RemotePresence, receiveRelay, chatBus } = await import("./chat-bus");
  const status = new RemotePresence();
  const open = { type: "presence" as const, userId: "usr1", threads: ["cv"] };
  status.update("a", open, 0);
  status.update("b", { ...open, threads: [] }, 100);
  assert.equal(status.has("usr1", "cv", 500), true);
  status.update("a", { ...open, threads: null }, 600);
  assert.equal(status.has("usr1", "cv", 700), false);
  assert.equal(status.has("usr1", undefined, 700), true);
  assert.equal(status.has("usr1", undefined, 70_000), false);
  const events: unknown[] = [];
  chatBus?.once("chat:cv", (event) => events.push(event));
  receiveRelay("other", { type: "sync", conversationId: "cv" });
  assert.deepEqual(events, [{ type: "sync", conversationId: "cv" }]);
});

test("listing and inbox cursors preserve tied dates, filters and archive boundaries", async () => {
  const collect = async (fetch: (before?: string) => Promise<Record<string, unknown>[]>) => {
    const ids = new Set();
    let before: string | undefined;
    do {
      const page = await fetch(before);
      assert.ok(page.length <= 100);
      for (const row of page) {
        assert.equal(ids.has(row.id), false);
        ids.add(row.id);
      }
      before = page.at(-1)?.nextPage as string | undefined;
    } while (before);
    return ids;
  };
  const listings = await collect((before) => queryOwnerListings(sql, "usr4", true, { paged: true, before, status: "ACTIVE" }));
  assert.equal(listings.size, 501);
  await sql.query(
    "insert into conversations(id,listing_id,buyer_id,seller_id,buyer_pinned_at,buyer_archived_at) select 'old'||i,'it'||i,'usr6','usr4',case when i<=7 then now() end,case when i=301 then now() end from generate_series(1,301) i",
  );
  const all = await collect((before) => conversationPage(sql, "usr6", { paged: true, before }));
  assert.equal(all.size, 301);
  const archived = await conversationPage(sql, "usr6", { paged: true, archived: true });
  assert.deepEqual(
    archived.map((r) => r.id),
    ["old301"],
  );
});

test("all 501 followers and 51 search owners get one notification per audience", async () => {
  await sql.query("insert into profiles(user_id,display_name) select 'sub'||i,'Üye '||i from generate_series(1,501) i");
  await sql.query("insert into seller_follows(follower_id,seller_id) select 'sub'||i,'usr6' from generate_series(1,501) i");
  const listing = { id: "it3", title: "Telefon", userId: "usr6", slug: "it3", sellerName: "Satıcı" };
  assert.equal(await notifySellerFollowers(sql, listing), 501);
  await sql.query(
    "insert into saved_searches(id,user_id,name,filters,notify) select 's'||i,'sub'||i,'İlanlar','{}'::jsonb,true from generate_series(1,51) i",
  );
  await notifyMatchingSavedSearches(sql, {
    ...listing,
    categorySlug: "test-s",
    city: "Adana",
    district: "Kozan",
    price: 100,
    hasImages: false,
    isStore: false,
  });
  const counts = await sql.query(
    "select n,count(*)::int as users from (select user_id,count(*)::int as n from notifications where user_id like 'sub%' group by user_id) t group by n order by n",
  );
  assert.deepEqual(counts, [
    { n: 1, users: 450 },
    { n: 2, users: 51 },
  ]);
});

test("paging through notifications does not mark unseen records as read", async () => {
  await sql.query(
    "insert into notifications(id,user_id,type,title,body,link) select 'note'||i,'usr3','listing','İlan','Test','/' from generate_series(1,51) i",
  );
  const first = await notificationPage(sql, "usr3");
  const second = await notificationPage(sql, "usr3", String(first.at(-1)?.id));
  assert.equal(first.length, 50);
  assert.equal(second.length, 1);
  assert.equal(new Set([...first, ...second].map((n) => n.id)).size, 51);
  assert.ok([...first, ...second].every((n) => !n.read_at));
});

test("OTA continues past paused and partial rollouts without downgrading a paused client", async () => {
  await sql.query(`insert into ota_updates(id,group_id,runtime_version,platform,kind,rollout,created_at)
    select gen_random_uuid(),'g'||i,'test','ios','rollback',
      case when i<=30 then 0 when i<=90 then 1 else 100 end,now()-make_interval(mins=>i)
    from generate_series(1,91) i`);
  const update = await candidateUpdates(sql, "test", "ios", "production", null, null);
  assert.equal(update?.group_id, "g91");
  const [paused] = await sql.query<{ id: string }>("select id from ota_updates where group_id='g1'");
  assert.equal(await candidateUpdates(sql, "test", "ios", "production", null, paused.id), null);
});

test("a second moderation pass remembers the original publication", async () => {
  await sql.query("update listings set status='PENDING',approved_at=null where id='it1'");
  const [row] = await sql.query("select previously_live from listings where id='it1'");
  assert.equal(row.previously_live, true);
});
