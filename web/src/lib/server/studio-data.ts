import type { Sql } from "@/lib/db";
import { newId } from "@/lib/utils";
import { type StudioRecord, validateRecord, single, recordInput, today } from "@/lib/studio-schema";
import { rules } from "./studio-rules";
import { audit } from "./admin/common";
import type { z } from "zod";

export async function saveRecord(sql: Sql, user: string, input: z.infer<typeof recordInput>) {
  const data = recordInput.parse(input);
  validateRecord(data);
  const id = single.includes(data.kind) ? data.kind : (data.id ?? newId("st"));
  await sql.transaction(async (tx) => {
    const [old] = await tx.query<StudioRecord>(
      "select * from studio_records where id=$1 for update",
      [id],
    );
    if (old?.revision !== data.revision || (old && old.kind !== data.kind) || (!old && data.id))
      throw new Error("Kayıt değişti. Yenileyip tekrar deneyin.");
    if (
      ["limit", "restriction"].includes(data.kind) &&
      !(await tx.query("select 1 from profiles where user_id=$1", [data.fields.user])).length
    )
      throw new Error("Üye bulunamadı.");
    if (
      data.kind === "coupon" &&
      data.fields.referrer &&
      !(
        await tx.query(
          "select 1 from profiles where user_id=$1 and banned_at is null and deletion_requested_at is null",
          [data.fields.referrer],
        )
      ).length
    )
      throw new Error("Davet eden üye geçersiz.");
    if (data.kind === "refund") {
      const [o] = await tx.query<{ price: number; user_id: string }>(
        "select price,user_id from credit_orders where id=$1 and status='PAID' for update",
        [data.fields.order],
      );
      if (!o || Number(data.fields.amount) > Number(o.price) || o.user_id === user)
        throw new Error("Ödenmiş bir sipariş ve geçerli bir iade tutarı gerekli.");
      if (old?.fields.status === "Ödendi")
        throw new Error("Tamamlanmış iade kaydı değiştirilemez.");
      if (data.fields.status === "Ödendi") {
        const [sum] = await tx.query<{ n: number }>(
          "select coalesce(sum((fields->>'amount')::numeric),0) n from studio_records where kind='refund' and fields->>'order'=$1 and fields->>'status'='Ödendi' and id<>$2",
          [data.fields.order, id],
        );
        if (Number(sum.n) + Number(data.fields.amount) > Number(o.price))
          throw new Error("Toplam iade sipariş tutarını aşıyor.");
      }
    }
    const args = [id, data.kind, data.label, JSON.stringify(data.fields), data.enabled, user];
    if (old) {
      await tx.query(
        "insert into studio_versions(record_id,revision,snapshot) values($1,$2,$3::jsonb)",
        [id, old.revision, JSON.stringify(old)],
      );
      await tx.query(
        "update studio_records set kind=$2,label=$3,fields=$4::jsonb,enabled=$5,actor=$6,updated_at=now(),revision=revision+1 where id=$1",
        args,
      );
    } else
      await tx.query(
        "insert into studio_records(id,kind,label,fields,enabled,actor) values($1,$2,$3,$4::jsonb,$5,$6)",
        args,
      );
    await audit(
      tx,
      user,
      "studio." + data.kind,
      "settings",
      id,
      data.label + (data.enabled ? " · Etkin" : " · Pasif"),
    );
  });
  return id;
}

export async function riskList(sql: Sql) {
  const f = (await rules(sql, ["risk"]))[0]?.fields;
  const rows = await sql.query<{
    id: string;
    listing_no: number;
    title: string;
    duplicate: boolean;
    copy: boolean;
    cheap: boolean;
    burst: boolean;
    flagged: boolean;
  }>(
    `with candidates as (
 select id,listing_no,title,created_at,
 length(description)>60 and count(*) over(partition by md5(lower(trim(description))))>1 as duplicate,
 nullif(images->>0,'') is not null and count(*) over(partition by md5(images->>0))>1 as copy,
 price>0 and price < avg(price) over(partition by category_id,currency)*$1::numeric/100 as cheap,
 count(*) filter(where created_at>now()-interval '24 hours') over(partition by user_id)>=$2 as burst,
 (select count(*) from reports r where r.listing_id=l.id and status='OPEN')>=$3 as flagged
 from listings l where status in ('ACTIVE','PENDING'))
 select * from candidates where duplicate or copy or cheap or burst or flagged order by flagged desc,created_at desc limit 300`,
    [f?.price ?? 20, f?.daily ?? 8, f?.reports ?? 2],
  );
  return rows
    .map((r) => ({
      ...r,
      score:
        Number(r.duplicate) * 15 +
        Number(r.copy) * 20 +
        Number(r.cheap) * 15 +
        Number(r.burst) * 15 +
        Number(r.flagged) * 35,
      reasons: [
        r.duplicate && "Aynı açıklama",
        r.copy && "Aynı kapak",
        r.cheap && "Düşük fiyat",
        r.burst && "Yoğun paylaşım",
        r.flagged && "Açık şikâyetler",
      ]
        .filter(Boolean)
        .join(" · "),
    }))
    .sort((a, b) => b.score - a.score);
}
export async function insights(sql: Sql) {
  const [people] = await sql.query(
    `select count(*) filter(where last_seen_at>now()-interval '5 minutes') "5 dakika",count(*) filter(where last_seen_at>now()-interval '1 day') "24 saat",count(*) filter(where last_seen_at>now()-interval '7 days') "7 gün",count(*) filter(where last_seen_at>now()-interval '30 days') "30 gün",count(*) filter(where deletion_requested_at is not null) "Kapanış talebi" from profiles`,
  );
  const listings = await sql.query(
    `select listing_no "İlan no",title "Başlık",view_count "Görüntüleme",(select count(*) from favorites f where f.listing_id=l.id) "Favori",status "Durum" from listings l order by view_count desc limit 25`,
  );
  const traffic = await sql.query(
    `select event "Olay",label "Terim",city "Şehir",sum(hits) "Adet",sum(hits) filter(where day>=current_date-6) "Son 7 gün",sum(hits) filter(where day between current_date-13 and current_date-7) "Önceki 7 gün" from studio_counts where day>=current_date-29 group by event,label,city order by sum(hits) desc limit 150`,
  );
  const devices = await sql.query(
    `select platform "Platform",count(*) "Bildirim cihazı",count(distinct user_id) "Üye" from mobile_push_tokens group by platform`,
  );
  const funnel = await sql.query(
    `select count(*) "İlanlar",count(*) filter(where view_count>0) "Görüntülenen",count(*) filter(where exists(select 1 from favorites f where f.listing_id=l.id)) "Favoriye eklenen",count(*) filter(where exists(select 1 from conversations c where c.listing_id=l.id)) "Mesaj başlatılan",count(*) filter(where status='SOLD') "Satıldı" from listings l where created_at>now()-interval '30 days'`,
  );
  const cities = await sql.query(
    `select city "Şehir",count(*) "Üye",count(*) filter(where created_at>now()-interval '7 days') "Yeni üye" from profiles where city is not null group by city order by count(*) desc limit 81`,
  );
  return { people, listings, traffic, cities, devices, funnel };
}
export async function alerts(sql: Sql) {
  const all = await rules(sql, ["automatic"]);
  if (!all.length) return;
  const [stats] = await sql.query<Record<string, number>>(
    `select (select count(*) from listings where status='PENDING') "İlan",(select count(*) from credit_orders where status='PENDING') "Havale",(select count(*) from reports where status='OPEN') "Şikâyet",(select count(*) from listings where status='ACTIVE' and expires_at between now() and now()+interval '2 days') "Süresi dolacak ilan",(select count(*) from studio_cases where status='Yeni') "Destek"`,
  );
  for (const r of all) {
    const n = Number(stats[r.fields.type]);
    if (n >= Number(r.fields.threshold))
      await sql.query(
        "insert into studio_runs(id,rule_id,subject,detail) values ($1,$2,$3,$4) on conflict do nothing",
        [r.id + today(), r.id, r.label, r.fields.type + " · " + n + " kayıt"],
      );
  }
}

export type Purchase = {
  product: string;
  period?: "monthly" | "annual";
  revision: number;
  listing?: string;
  coupon?: string;
  quote?: number;
};
export async function purchase(sql: Sql, user: string, data: Purchase, bankReady: boolean) {
  return sql.transaction(async (tx) => {
    const [profile] = await tx.query<{ city: string }>(
      `select city from profiles where user_id=$1 and banned_at is null and deletion_requested_at is null for update`,
      [user],
    );
    if (!profile) throw new Error("Hesap aktif değil.");
    const catalog = await rules(tx, ["package", "coupon", "plan"]);
    const item = catalog.find(
      (r) =>
        r.kind === (data.period ? "plan" : "package") &&
        r.id === data.product &&
        r.revision === data.revision,
    );
    if (!item) throw new Error("Paket değişti. Sayfayı yenileyin.");
    const f = item.fields,
      credits = data.period ? 0 : Number(f.credits),
      id = newId("ord");
    let store: string | undefined;
    if (data.period) {
      if (data.listing) throw new Error("Mağaza paketi ilanda kullanılamaz.");
      const [s] = await tx.query<{ id: string; plan: string }>(
        `select id,plan from stores where user_id=$1 and not exists(select 1 from studio_terms t where t.store_id=stores.id and t.closed_at is null) for update`,
        [user],
      );
      if (!s || s.plan !== "BASIC")
        throw new Error("Bu teklif aktif aboneliği olmayan temel mağazalara açık.");
      store = s.id;
    }
    if (data.listing) {
      const [l] = await tx.query<{ id: string }>(
        `select id from listings where id=$1 and user_id=$2 and status='ACTIVE' and (expires_at is null or expires_at>=now()+make_interval(days=>$3)) and ($4='' or category_id=$4) and ($5!='VITRIN' or featured_until is null or featured_until<=now()) for update`,
        [data.listing, user, f.days, f.category || "", f.type],
      );
      if (!l) throw new Error("İlan süresi, kategorisi veya mevcut vitrin durumu uygun değil.");
      if (
        (
          await tx.query("select 1 from boosts where listing_id=$1 and kind=$2 and ends_at>now()", [
            l.id,
            f.type,
          ])
        ).length
      )
        throw new Error("Bu ilan zaten öne çıkarılmış.");
      const [b] = await tx.query<{ amount: number }>(
        "select coalesce(sum(amount),0) amount from credit_ledger where user_id=$1",
        [user],
      );
      if (Number(b.amount) < credits) throw new Error("Kredi yetersiz.");
      await tx.query("insert into credit_ledger(id,user_id,amount,reason) values($1,$2,$3,$4)", [
        newId("cr"),
        user,
        -credits,
        item.label + " · " + l.id,
      ]);
      await tx.query(
        "insert into boosts(id,listing_id,user_id,kind,ends_at) values($1,$2,$3,$4,now()+make_interval(days=>$5))",
        [newId("boost"), l.id, user, f.type, f.days],
      );
      if (f.type === "VITRIN")
        await tx.query(
          "update listings set featured_until=now()+make_interval(days=>$2) where id=$1",
          [l.id, f.days],
        );
      return { message: "İlan öne çıkarıldı.", price: 0 };
    }
    if (!bankReady) throw new Error("Havale hesabı henüz tanımlanmadı.");
    const code = data.coupon?.trim().toUpperCase();
    const discount = code ? catalog.find((r) => r.kind === "coupon" && r.label === code) : null;
    if (code) {
      if (discount?.fields.referrer === user)
        throw new Error("Kendi davet kodunuzu kullanamazsınız.");
      if (
        !discount ||
        (discount.fields.city &&
          discount.fields.city.toLocaleLowerCase("tr") !== profile.city?.toLocaleLowerCase("tr"))
      )
        throw new Error("Kupon geçersiz veya bu şehre uygun değil.");
      if (
        discount.fields.audience === "İlk sipariş" &&
        (
          await tx.query(
            "select 1 from credit_orders where user_id=$1 and status in ('PENDING','PAID')",
            [user],
          )
        ).length
      )
        throw new Error("Yalnızca ilk siparişte kullanılabilir.");
      if (
        (await tx.query("select 1 from studio_purchase where user_id=$1 and code=$2", [user, code]))
          .length
      )
        throw new Error("Bu kupon kullanılmış.");
    }
    const price = Math.max(
      1,
      Math.round(
        (Number(data.period ? f[data.period] : f.price) *
          (100 - Number(discount?.fields.percent || 0))) /
          100,
      ),
    );
    if (data.quote === undefined) return { price, message: "" };
    if (data.quote !== price) throw new Error("Fiyat değişti. Tekrar kontrol edin.");
    if (
      (await tx.query("select 1 from credit_orders where user_id=$1 and status='PENDING'", [user]))
        .length
    )
      throw new Error("Zaten bekleyen bir havaleniz var.");
    await tx.query(
      "insert into studio_purchase(id,user_id,code,product,referrer,reward) values($1,$2,$3,$4,$5,$6)",
      [
        id,
        user,
        code || null,
        item.id,
        discount?.fields.referrer || null,
        Number(discount?.fields.reward || 0),
      ],
    );
    if (store)
      await tx.query("update studio_purchase set store_id=$2,tier=$3,months=$4 where id=$1", [
        id,
        store,
        f.tier,
        data.period === "annual" ? 12 : 1,
      ]);
    await tx.query(
      "insert into credit_orders(id,user_id,sku,credits,price) values($1,$2,$3,$4,$5)",
      [
        id,
        user,
        item.label + (data.period === "annual" ? " · 12 ay" : data.period ? " · 1 ay" : ""),
        credits,
        price,
      ],
    );
    return { price, message: "Sipariş alındı. Havale açıklamasına " + id + " yazın." };
  });
}

/** Cron owns timed suspensions. Nothing is re-published without human review. */
export async function expireSuspensions(sql: Sql) {
  return sql.transaction(async (tx) => {
    const rows = await tx.query<{
      user_id: string;
    }>(`update profiles set banned_at=null,ban_reason=null,studio_ban_until=null
 where banned_at is not null and studio_ban_until<=now() returning user_id`);
    for (const { user_id } of rows) {
      await tx.query(
        "update listings set status_before_ban=null where user_id=$1 and status_before_ban is not null",
        [user_id],
      );
      await audit(tx, "system", "user.expired", "user", user_id, "Süreli hesap engeli kaldırıldı");
    }
    return rows.length;
  });
}

export async function closeTerms(sql: Sql) {
  return sql.transaction(async (tx) => {
    const due = await tx.query<{
      store_id: string;
      previous: string;
      tier: string;
      order_id: string;
    }>(
      "select * from studio_terms where closed_at is null and ends_at<=now() for update skip locked",
    );
    for (const row of due) {
      await tx.query("update stores set plan=$2 where id=$1 and plan=$3", [
        row.store_id,
        row.previous,
        row.tier,
      ]);
      await tx.query("update studio_terms set closed_at=now() where order_id=$1", [row.order_id]);
      await audit(
        tx,
        "system",
        "store.expired",
        "store",
        row.store_id,
        "Mağaza aboneliği sona erdi.",
      );
    }
    return due.length;
  });
}
