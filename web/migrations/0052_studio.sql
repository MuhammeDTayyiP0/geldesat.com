create table if not exists studio_records (
 id text primary key, kind text not null, label text not null, fields jsonb not null default '{}',
 enabled boolean not null default false, revision integer not null default 1, actor text not null, updated_at timestamptz not null default now()
);
create index if not exists studio_type on studio_records(kind,enabled,updated_at desc);
create table if not exists studio_versions(
 record_id text not null, revision integer not null, snapshot jsonb not null, archived_at timestamptz not null default now(),primary key(record_id,revision)
);
create table if not exists studio_cases(
 id text primary key, user_id text not null, subject text not null, category text not null, status text not null default 'Yeni',
 assigned text, thread jsonb not null default '[]', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists studio_cases_user on studio_cases(user_id,updated_at desc);
create table if not exists studio_archive(
 listing_id text primary key references listings(id) on delete cascade, actor text not null, reason text not null, created_at timestamptz not null default now()
);
create or replace function studio_archive_guard() returns trigger language plpgsql as $$
begin
 if new.status <> 'INACTIVE' and exists(select 1 from studio_archive where listing_id=new.id) then
 raise exception 'İlan çöp kutusunda. Önce geri yükleyin.';
 end if;
 return new;
end $$;
drop trigger if exists studio_archive_guard_trigger on listings;
create trigger studio_archive_guard_trigger before update of status on listings for each row execute function studio_archive_guard();
create table if not exists studio_counts (
 day date not null default ((now() at time zone 'Europe/Istanbul')::date), event text not null, label text not null, city text not null default '',hits bigint not null default 1,primary key(day,event,label,city)
);
create table if not exists studio_runs (
 id text primary key, rule_id text not null, subject text not null, detail text not null, created_at timestamptz not null default now()
);
create table if not exists studio_purchase(
 id text primary key, user_id text not null, code text, product text not null, created_at timestamptz not null default now(),unique(user_id,code)
);
alter table profiles add column if not exists studio_ban_until timestamptz;
create index if not exists studio_expiring_bans on profiles(studio_ban_until) where studio_ban_until is not null;
create unique index if not exists studio_coupons on studio_records(label) where kind='coupon' and enabled;
alter table studio_purchase add column if not exists referrer text;
alter table studio_purchase add column if not exists reward integer not null default 0;
create or replace function studio_order_updates() returns trigger language plpgsql as $$
declare ref text; gift int;
begin
 if old.status='PENDING' and new.status in ('REJECTED','CANCELLED') then
 update studio_purchase set code=null where id=new.id;
 elsif old.status='PENDING' and new.status='PAID' then
 select referrer,reward into ref,gift from studio_purchase where id=new.id;
 if gift>0 and ref<>new.user_id and exists(select 1 from profiles where user_id=ref and banned_at is null and deletion_requested_at is null) then
 insert into credit_ledger(id,user_id,amount,reason) values('ref_'||new.id,ref,gift,'Davet ödülü') on conflict(id) do nothing;
 end if;
 end if;
 return new;
end $$;
drop trigger if exists studio_order_updates_trigger on credit_orders;
create trigger studio_order_updates_trigger after update of status on credit_orders for each row execute function studio_order_updates();
alter table studio_purchase add column if not exists store_id text;
alter table studio_purchase add column if not exists tier text;
alter table studio_purchase add column if not exists months int;
alter table credit_orders add column if not exists studio_invoice text;
create unique index if not exists studio_invoice_number on credit_orders(studio_invoice) where studio_invoice is not null;
create table if not exists studio_terms(
 order_id text primary key references credit_orders(id) on delete cascade,
 store_id text not null references stores(id) on delete cascade,
 tier text not null, previous text not null, ends_at timestamptz not null, closed_at timestamptz
);
create unique index if not exists studio_store_term on studio_terms(store_id) where closed_at is null;
create or replace function studio_start_term() returns trigger language plpgsql as $$
declare item studio_purchase%rowtype; old_plan text;
begin
 select * into item from studio_purchase where id=new.id and user_id=new.user_id;
 if item.store_id is not null then
   select plan into old_plan from stores where id=item.store_id and user_id=new.user_id for update;
   if old_plan is null or item.tier not in ('PRO','PREMIUM') or item.months not in (1,12) then
     raise exception 'Mağaza veya satış planı geçersiz.';
   end if;
   if exists(select 1 from studio_terms where store_id=item.store_id and closed_at is null) then
     raise exception 'Mağaza için etkin bir abonelik var.';
   end if;
   insert into studio_terms(order_id,store_id,tier,previous,ends_at)
   values(new.id,item.store_id,item.tier,old_plan,now()+make_interval(months=>item.months));
   update stores set plan=item.tier where id=item.store_id;
 end if;
 return new;
end $$;
drop trigger if exists studio_start_term_trigger on credit_orders;
create trigger studio_start_term_trigger after update of status on credit_orders for each row
when (old.status='PENDING' and new.status='PAID' and new.credits=0) execute function studio_start_term();
