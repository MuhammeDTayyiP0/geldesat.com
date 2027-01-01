import { Link } from "@tanstack/react-router";
import { Eye, Heart, MapPin, MessageSquareWarning, ChevronRight } from "lucide-react";
import { photoSrc } from "@/lib/images";
import { scopeNames } from "@/lib/admin-access";
import type { AdminListingRow } from "@/lib/server/admin/listings";
import type { AdminUserRow } from "@/lib/server/admin/users";
import type { AuditEntry } from "@/lib/server/admin/dashboard";
import { actionTone, dateTime, dateOnly, listingStatus, money, n, relative, TARGET_LABEL } from "../format";
import { useSheets } from "../hooks";
import { Avatar, Checkbox, Pill, Thumb } from "../ui";

export function Gallery({
  rows,
  selected,
  select,
  seller,
}: {
  rows: AdminListingRow[];
  selected: Set<string>;
  select: (ids: Set<string>) => void;
  seller: (id: string) => void;
}) {
  const { openListing } = useSheets();
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3 text-xs">
        <Checkbox
          label="Sayfadaki tüm ilanlar"
          checked={selected.size === rows.length}
          indeterminate={selected.size > 0 && selected.size < rows.length}
          onChange={(checked) => select(new Set(checked ? rows.map((r) => r.id) : []))}
        />
        Sayfadaki {rows.length} ilanı seç
        {selected.size > 0 && (
          <span className="ml-auto font-semibold">
            {[...new Set(rows.map((r) => r.currency))]
              .map((c) => {
                const chosen = rows.filter((r) => r.currency === c && selected.has(r.id));
                return chosen.length
                  ? money(
                      chosen.reduce((a, r) => a + r.price, 0),
                      c,
                    )
                  : null;
              })
              .filter(Boolean)
              .join(" + ")}
          </span>
        )}
      </div>
      <div className="ws-gallery">
        {rows.map((r) => {
          const status = listingStatus(r.status, r.expires_at);
          return (
            <article key={r.id} data-picked={selected.has(r.id)}>
              <div className="relative">
                <button className="block w-full" onClick={() => openListing(r.id)} aria-label={r.title}>
                  <Thumb
                    src={r.cover ? photoSrc(r.cover, 480) : null}
                    className="aspect-[1.8] w-full rounded-none border-none object-cover"
                  />
                </button>
                <div className="absolute top-3 left-3 grid size-8 place-items-center rounded-lg bg-surface shadow-sm">
                  <Checkbox
                    label={r.title + " seç"}
                    checked={selected.has(r.id)}
                    onChange={(checked) => {
                      const next = new Set(selected);
                      if (checked) next.add(r.id);
                      else next.delete(r.id);
                      select(next);
                    }}
                  />
                </div>
                <span className="absolute right-3 bottom-3 rounded-full bg-surface px-1 py-0.5">
                  <Pill tone={status.tone} dot>
                    {status.label}
                  </Pill>
                </span>
              </div>
              <div className="p-4">
                <div className="flex justify-between gap-3 text-xs text-muted">
                  <span className="truncate">{r.category_name}</span>
                  <span>#{r.listing_no}</span>
                </div>
                <button
                  className="mt-2 block w-full truncate text-left font-semibold hover:text-primary"
                  title={r.title}
                  onClick={() => openListing(r.id)}
                >
                  {r.title}
                </button>
                <p className="mt-1 text-lg font-semibold tracking-tight text-primary">{money(r.price, r.currency)}</p>
                <div className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                  <MapPin size={13} />
                  {[r.city, r.district].filter(Boolean).join(" / ") || "Konum yok"}
                  <span className="ml-auto">{dateOnly(r.created_at)}</span>
                </div>
                <div className="mt-4 flex items-center gap-1.5 border-t border-border pt-3 text-xs text-muted">
                  <button
                    className="mr-auto min-w-0 truncate font-medium text-fg hover:text-primary"
                    title="Satıcıya göre filtrele"
                    onClick={() => seller(r.user_id)}
                  >
                    {r.seller_name}
                  </button>
                  {r.open_reports > 0 && (
                    <span className="flex items-center gap-1 text-danger">
                      <MessageSquareWarning size={14} />
                      {r.open_reports}
                    </span>
                  )}
                  <Eye size={14} />
                  {n(r.view_count)}
                  <Heart size={14} />
                  {n(r.fav_count)}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

export function Directory({ rows }: { rows: AdminUserRow[] }) {
  const { openUser } = useSheets();
  return (
    <div className="ws-gallery">
      {rows.map((u) => (
        <article key={u.user_id}>
          <button className="block w-full p-5 text-left" onClick={() => openUser(u.user_id)}>
            <div className="flex items-center gap-3">
              <Avatar name={u.display_name} src={u.avatar_url} size={44} />
              <div className="min-w-0 flex-1">
                <strong className="block truncate">{u.display_name}</strong>
                <small className="block truncate text-muted">{u.email ?? u.phone ?? "—"}</small>
              </div>
              <ChevronRight size={16} />
            </div>
            <div className="my-4 flex flex-wrap gap-2">
              <Pill tone={u.banned_at ? "danger" : u.deletion_requested_at ? "warn" : "ok"} dot>
                {u.banned_at ? "Askıda" : u.deletion_requested_at ? "Kapanıyor" : "Aktif"}
              </Pill>
              {u.role === "ADMIN" && <Pill tone="primary">{scopeNames[u.scope]}</Pill>}
              {u.store_name && <Pill>{u.store_name}</Pill>}
            </div>
            <dl className="grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs">
              <div>
                <dt className="text-muted">Yayında / Toplam</dt>
                <dd className="mt-1 font-semibold">
                  {u.active_count} / {u.listing_count}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Son görülme</dt>
                <dd className="mt-1 font-semibold">{relative(u.last_seen_at)}</dd>
              </div>
            </dl>
          </button>
        </article>
      ))}
    </div>
  );
}

export function Timeline({ rows }: { rows: AuditEntry[] }) {
  const { openUser, openListing } = useSheets();
  return (
    <ol className="px-5 py-4 md:px-8">
      {rows.map((e, i) => (
        <li key={e.id}>
          {(!i || dateOnly(rows[i - 1].created_at) !== dateOnly(e.created_at)) && (
            <h2 className="py-4">{dateOnly(e.created_at)}</h2>
          )}
          <div className="relative ml-4 border-l border-border pb-6 pl-8">
            <Avatar className="absolute top-0 -left-4 ring-4 ring-surface" name={e.admin_name} />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button className="font-semibold hover:text-primary" onClick={() => e.admin_id && openUser(e.admin_id)}>
                {e.admin_name}
              </button>
              <Pill tone={actionTone(e.action)}>{TARGET_LABEL[e.target_type] ?? e.target_type}</Pill>
              <time className="text-xs text-muted md:ml-auto">{dateTime(e.created_at)}</time>
            </div>
            <p className="my-1.5 break-words text-sm">{e.summary}</p>
            <div className="flex flex-wrap gap-3 text-xs text-primary">
              <code className="text-muted">{e.action}</code>
              {e.target_id &&
                !e.action.endsWith(".delete") &&
                (e.target_type === "listing" ? (
                  <button onClick={() => openListing(e.target_id!)}>İlanı aç</button>
                ) : e.target_type === "user" ? (
                  <button onClick={() => openUser(e.target_id!)}>Üyeyi aç</button>
                ) : e.target_type === "category" ? (
                  <Link to="/admin/kategoriler" search={{ id: e.target_id }}>
                    Kategoriye git
                  </Link>
                ) : null)}
            </div>
            {e.meta && (
              <details className="mt-3 rounded-lg bg-bg p-3 text-xs">
                <summary className="cursor-pointer">İşlem ayrıntıları</summary>
                <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all">{e.meta}</pre>
              </details>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
