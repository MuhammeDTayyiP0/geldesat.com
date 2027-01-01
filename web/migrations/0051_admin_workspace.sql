alter table profiles add column if not exists admin_scope text not null default 'owner'
  check (admin_scope in ('owner','moderator','finance','support','editor','technical','analyst'));
create table if not exists admin_action_requests (
  admin_id text not null,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (admin_id, request_id)
);
