import {useWorkspace} from "./workspace";
import { toast } from "sonner";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Ban,
  CalendarPlus,
  Check,
  ExternalLink,
  Eye,
  FolderInput,
  Heart,
  Pencil,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { TURKEY_CITIES } from "@/lib/data/locations";
import { photoSrc } from "@/lib/images";
import { cn } from "@/lib/utils";
import { adminCancelBoost, adminListingDetail, adminUpdateListing, type AdminListingDetail } from "@/lib/server/admin/listings";
import { useListingActions, useRunner, useSheets } from "./hooks";
import { dateTime, listingStatus, money, n, relative } from "./format";
import { AuditList } from "./AuditList";
import { Avatar, ErrorState, Field, FieldGroup, inputClass, KeyValue, Menu, MenuItem, MenuSeparator, MiniStat, Pill, SheetHeader, Spinner, TabBar, textareaClass, useConfirm } from "./ui";

function moveItem<T>(arr: T[], from: number, to: number): T[] {
  if (to < 0 || to >= arr.length || from === to) return arr;
  const copy = [...arr];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/** "1250", "1.250" and "1250,50" as a whole number of liras; null when it is not a price. */
function parsePrice(text: string): number | null {
  const clean = text.trim().replace(/\s|TL/gi, "");
  const plain = /^\d{1,3}(\.\d{3})+$/.test(clean) ? clean.replace(/\./g, "") : clean.replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(plain)) return null;
  const value = Math.round(Number(plain));
  return value >= 1 ? value : null;
}

export function ListingSheetBody({ id, canGoBack }: { id: string; canGoBack: boolean }) {
  const {scope}=useWorkspace();
  const { back, close, openUser } = useSheets();
  const { run, busy } = useRunner();
  const { confirm } = useConfirm();
  const query = useQuery({ queryKey: ["admin", "listing", id], queryFn: () => adminListingDetail({ data: { id } }) });
  const [tab, setTab] = useState<"overview" | "seller" | "reports" | "history">("overview");
  const [editing, setEditing] = useState(false);
  const [editDirty, setEditDirty] = useState(false);

  async function confirmDiscard(): Promise<boolean> {
    if (!editing || !editDirty) return true;
    return confirm({
      title: "Kaydedilmemiş değişiklikler",
      body: "İlan düzenlemesindeki değişiklikler kaydedilmedi. Çıkmak istediğinize emin misiniz?",
      confirmLabel: "Vazgeç ve çık",
      danger: true,
    });
  }

  async function handleClose() {
    if (!(await confirmDiscard())) return;
    setEditing(false);
    setEditDirty(false);
    close();
  }

  async function handleBack() {
    if (!(await confirmDiscard())) return;
    setEditing(false);
    setEditDirty(false);
    back();
  }

  if (query.isLoading) {
    return (
      <>
        <SheetHeader onClose={handleClose}>
          <div className="h-5 w-48 animate-pulse rounded bg-elevated" />
        </SheetHeader>
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted">
          <Spinner /> İlan yükleniyor…
        </div>
      </>
    );
  }
  if (query.error && !query.data) {
    return (
      <>
        <SheetHeader onClose={handleClose}>
          <span className="font-semibold">İlan</span>
        </SheetHeader>
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  }
  if (!query.data) return null;

  const d = query.data;
  const l = d.listing;
  const st = listingStatus(l.status, l.expires_at);

  return (
    <>
      <SheetHeader onClose={handleClose}>
        <div className="flex items-start gap-3">
          {canGoBack ? (
            <button type="button" onClick={handleBack} className="mt-0.5 rounded-lg p-1 text-muted hover:bg-elevated hover:text-fg" aria-label="Geri">
              <ArrowLeft className="size-4" />
            </button>
          ) : null}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Pill tone={st.tone} dot>
                {st.label}
              </Pill>
              <span className="font-mono text-xs text-muted">#{l.listing_no}</span>
              {l.featured_until && new Date(l.featured_until) > new Date() ? <Pill tone="violet">Vitrin · {relative(l.featured_until)}</Pill> : null}
              {l.open_reports ? <Pill tone="danger">{l.open_reports} açık şikayet</Pill> : null}
              {l.seller_banned ? <Pill tone="danger">Satıcı askıda</Pill> : null}
            </div>
            <h2 className="mt-1.5 text-lg font-bold leading-snug">{l.title}</h2>
            <p className="mt-0.5 text-sm text-muted">
              <span className="font-semibold text-fg">{money(l.price, l.currency)}</span> · {d.path.map((p) => p.name).join(" › ")}
            </p>
          </div>
        </div>
      </SheetHeader>

      {scope!=="support"&&<ListingActionBar detail={d} onEdit={() => setEditing(true)} />}

      <TabBar
        value={tab}
        onChange={(next) => {
          void confirmDiscard().then((ok) => {
            if (!ok) return;
            setEditing(false);
            setEditDirty(false);
            setTab(next);
          });
        }}
        items={[
          { value: "overview", label: "Genel" },
          { value: "seller", label: "Satıcı" },
          { value: "reports", label: "Şikayetler", count: d.reports.length },
          { value: "history", label: "Geçmiş", count: d.log.length },
        ]}
      />

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {editing ? (
          <EditListingForm
            detail={d}
            onDirtyChange={setEditDirty}
            onCancel={() => {
              void confirmDiscard().then((ok) => {
                if (!ok) return;
                setEditing(false);
                setEditDirty(false);
              });
            }}
            onDone={() => {
              setEditing(false);
              setEditDirty(false);
            }}
          />
        ) : null}

        {tab === "overview" && !editing ? (
          <div className="space-y-5">
            {l.rejection_reason ? (
              <div className="rounded-xl border border-danger/30 bg-danger/8 px-4 py-3 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-danger">Ret gerekçesi</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-fg">{l.rejection_reason}</p>
              </div>
            ) : null}

            {l.images.length ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {l.images.map((img, i) => (
                  <a key={img + i} href={photoSrc(img, 800)} target="_blank" rel="noreferrer" className={cn("group relative overflow-hidden rounded-lg border border-border bg-elevated", i === 0 && "col-span-2 row-span-2")}>
                    <img src={photoSrc(img, i === 0 ? 800 : 480)} alt="" loading="lazy" className="aspect-square size-full object-cover transition-transform group-hover:scale-105" />
                    {i === 0 ? <span className="absolute left-2 top-2 rounded bg-ink/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">Kapak</span> : null}
                  </a>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border bg-surface p-6 text-center text-sm text-muted">Bu ilanda fotoğraf yok.</div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <MiniStat label="Görüntülenme" value={n(l.view_count)} />
              <MiniStat label="Favori" value={n(l.fav_count)} />
              <MiniStat label="Telefon gösterimi" value={n(l.phone_reveals)} />
              <MiniStat label="Mesajlaşma" value={n(l.conversations)} />
            </div>

            {d.boosts?.length ? (
              <section className="rounded-xl border border-border bg-surface p-4">
                <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted">Aktif dopingler</h3>
                <ul className="divide-y divide-border">
                  {d.boosts.map((b) => (
                    <li key={b.id} className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
                      <div>
                        <span className="font-medium text-fg">{b.kind}</span>
                        <span className="ml-2 text-xs text-muted">Bitiş: {dateTime(b.ends_at)}</span>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger"
                        disabled={busy||scope==="support"}
                        onClick={() => {
                          void confirm({
                            title: "Doping iptal edilsin mi?",
                            body: `${b.kind} dopingi hemen sonlandırılacak.`,
                            confirmLabel: "İptal et",
                            danger: true,
                          }).then((ok) => {
                            if (!ok) return;
                            void run(
                              () => adminCancelBoost({ data: { boostId: b.id, listingId: l.id } }),
                              "Doping iptal edildi.",
                              [["admin", "listing", l.id], ["admin", "listings"]],
                            );
                          });
                        }}
                      >
                        İptal et
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="rounded-xl border border-border bg-surface p-4">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">İlan bilgileri</h3>
              <KeyValue
                items={[
                  { label: "Konum", value: [l.city, l.district, l.neighborhood].filter(Boolean).join(" / ") || "—" },
                  { label: "Mağaza", value: l.store_name ?? "—" },
                  { label: "Oluşturulma", value: dateTime(l.created_at) },
                  { label: "Son güncelleme", value: dateTime(l.updated_at) },
                  { label: "Onay", value: l.approved_at ? dateTime(l.approved_at) : "Onaysız" },
                  { label: "Bitiş", value: l.expires_at ? `${dateTime(l.expires_at)} (${relative(l.expires_at)})` : "—" },
                  { label: "İlana özel telefon", value: l.phone_override ?? "Profil telefonu" },
                  { label: "Kimlik", value: <span className="font-mono text-xs">{l.id}</span> },
                ]}
              />
            </section>

            {Object.keys(l.attrs).length ? (
              <section className="rounded-xl border border-border bg-surface p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Özellikler</h3>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                  {Object.entries(l.attrs).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3 border-b border-dashed border-border py-1">
                      <dt className="text-muted">{k}</dt>
                      <dd className="text-right font-medium">{Array.isArray(v) ? v.join(", ") : String(v)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}

            <section className="rounded-xl border border-border bg-surface p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Açıklama</h3>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{l.description}</p>
            </section>
          </div>
        ) : null}

        {tab === "seller" && !editing ? (
          d.seller ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-xl border border-border bg-surface p-4">
                <Avatar name={d.seller.display_name} src={d.seller.avatar_url} size={48} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold">{d.seller.display_name}</span>
                    {d.seller.role === "ADMIN" ? <Pill tone="ink">Yönetici</Pill> : null}
                    {d.seller.banned ? <Pill tone="danger">Askıda</Pill> : null}
                    {d.seller.email_verified ? <Pill tone="ok">E-posta doğrulandı</Pill> : <Pill tone="warn">Doğrulanmamış</Pill>}
                  </div>
                  <p className="truncate text-xs text-muted">
                    {d.seller.email ?? "E-posta yok"} · {d.seller.phone ?? "Telefon yok"} · Üyelik {relative(d.seller.created_at)}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => openUser(d.seller!.user_id)}>
                  Profili aç
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <MiniStat label="Toplam ilan" value={n(d.seller.listings_total)} />
                <MiniStat label="Yayında" value={n(d.seller.listings_active)} tone="ok" />
                <MiniStat label="Reddedilen" value={n(d.seller.listings_rejected)} tone={d.seller.listings_rejected ? "warn" : undefined} />
                <MiniStat label="Hakkında şikayet" value={n(d.seller.reports_against)} tone={d.seller.reports_against ? "danger" : undefined} />
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">Satıcı profili bulunamadı (hesap silinmiş olabilir).</p>
          )
        ) : null}

        {tab === "reports" && !editing ? (
          d.reports.length ? (
            <ul className="space-y-2">
              {d.reports.map((r) => (
                <li key={r.id} className="rounded-xl border border-border bg-surface p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={r.status === "OPEN" ? "danger" : "muted"}>{r.status === "OPEN" ? "Açık" : "Kapalı"}</Pill>
                    <span className="font-semibold">{r.reason}</span>
                    <span className="ml-auto text-xs text-muted">
                      {r.reporter_id ? (
                        <button type="button" onClick={() => openUser(r.reporter_id!)} className="hover:text-primary hover:underline">
                          {r.reporter_name}
                        </button>
                      ) : (
                        r.reporter_name
                      )}{" "}
                      · {relative(r.created_at)}
                    </span>
                  </div>
                  {r.details ? <p className="mt-1.5 text-muted">“{r.details}”</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Bu ilan hakkında şikayet yok.</p>
          )
        ) : null}

        {tab === "history" && !editing ? (
          <div className="space-y-5">
            {d.priceHistory.length > 1 ? (
              <section className="rounded-xl border border-border bg-surface p-4">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Fiyat geçmişi</h3>
                <ul className="space-y-1 text-sm">
                  {d.priceHistory.map((h, i) => (
                    <li key={i} className="flex justify-between">
                      <span className="text-muted">{dateTime(h.at)}</span>
                      <span className="font-semibold tabular-nums">{money(h.price, l.currency)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Yönetici işlemleri</h3>
                <Link to="/admin/kayitlar" search={{ targetId: l.id }} onClick={close} className="text-xs font-medium text-primary hover:underline">
                  Tüm geçmişi gör
                </Link>
              </div>
              <AuditList entries={d.log} empty="Bu ilan üzerinde henüz yönetici işlemi yapılmadı." />
            </section>
          </div>
        ) : null}
      </div>
    </>
  );
}

function ListingActionBar({ detail, onEdit }: { detail: AdminListingDetail; onEdit: () => void }) {
  const { act, busy } = useListingActions();
  const { close } = useSheets();
  const l = detail.listing;
  const ids = [l.id];
  const featured = l.featured_until && new Date(l.featured_until) > new Date();
  const canExtendOrFeature = l.status === "ACTIVE" || l.status === "INACTIVE";
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-5 py-2.5">
      {l.status === "PENDING" || l.status === "REJECTED" || l.status === "INACTIVE" ? (
        <Button
          size="sm"
          className="bg-ok-solid text-white hover:bg-ok-solid/90"
          disabled={busy || l.seller_banned}
          title={l.seller_banned ? "Satıcı askıda olduğu için yayına alınamaz" : undefined}
          onClick={() => void act(ids, l.status === "PENDING" ? "approve" : "activate", l.title)}
        >
          <Check className="size-4" /> {l.status === "PENDING" ? "Onayla" : "Yayına al"}
        </Button>
      ) : null}
      {l.status === "PENDING" || l.status === "ACTIVE" || l.status === "INACTIVE" ? (
        <Button size="sm" variant="outline" className="text-danger" disabled={busy} onClick={() => void act(ids, "reject", l.title)}>
          <X className="size-4" /> Reddet
        </Button>
      ) : null}
      {l.status === "ACTIVE" ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(ids, "deactivate", l.title)}>
          <Ban className="size-4" /> Yayından kaldır
        </Button>
      ) : null}
      {canExtendOrFeature ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(ids, "extend", l.title)}>
          <CalendarPlus className="size-4" /> Süre uzat
        </Button>
      ) : null}
      <a href={`/ilan/${l.slug}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted hover:bg-elevated hover:text-fg">
        <ExternalLink className="size-4" /> Sitede gör
      </a>
      <div className="ml-auto">
        <Menu>
          <MenuItem icon={Pencil} onSelect={onEdit}>
            Bilgileri düzenle
          </MenuItem>
          <MenuItem icon={FolderInput} onSelect={() => void act(ids, "move", l.title)}>
            Kategori değiştir
          </MenuItem>
          {featured ? (
            <MenuItem icon={Undo2} onSelect={() => void act(ids, "unfeature", l.title)}>
              Vitrinden çıkar
            </MenuItem>
          ) : canExtendOrFeature ? (
            <MenuItem icon={Sparkles} onSelect={() => void act(ids, "feature", l.title)}>
              Vitrine al
            </MenuItem>
          ) : null}
          {canExtendOrFeature ? (
            <MenuItem icon={Tag} onSelect={() => void act(ids, "sold", l.title)}>
              Satıldı olarak işaretle
            </MenuItem>
          ) : null}
          <MenuSeparator />
          <MenuItem
            icon={Trash2}
            danger
            onSelect={() =>
              void act(ids, "delete", l.title).then((ok) => {
                if (ok) close();
              })
            }
          >
            Kalıcı olarak sil
          </MenuItem>
        </Menu>
      </div>
    </div>
  );
}

function EditListingForm({
  detail,
  onDirtyChange,
  onDone,
}: {
  detail: AdminListingDetail;
  onDirtyChange: (dirty: boolean) => void;
  onCancel: () => void;
  onDone: () => void;
}) {
  const l = detail.listing;
  const { run, busy } = useRunner();
  const [title, setTitle] = useState(l.title);
  const [description, setDescription] = useState(l.description);
  const [price, setPrice] = useState(String(l.price));
  const [currency, setCurrency] = useState<"TRY" | "USD" | "EUR">(l.currency === "USD" || l.currency === "EUR" ? l.currency : "TRY");
  const [city, setCity] = useState(l.city ?? "");
  const [district, setDistrict] = useState(l.district ?? "");
  const [images, setImages] = useState<string[]>(l.images);
  const [attrs, setAttrs] = useState<Record<string, string | number>>(() => {
    const init: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(l.attrs)) {
      init[k] = Array.isArray(v) ? v.join(", ") : v;
    }
    return init;
  });

  useEffect(() => {
    const dirty =
      title !== l.title ||
      description !== l.description ||
      price !== String(l.price) ||
      currency !== (l.currency === "USD" || l.currency === "EUR" ? l.currency : "TRY") ||
      city !== (l.city ?? "") ||
      district !== (l.district ?? "") ||
      JSON.stringify(images) !== JSON.stringify(l.images);
    onDirtyChange(dirty);
  }, [title, description, price, currency, city, district, images, l, onDirtyChange]);
  const selectedCity = TURKEY_CITIES.find((c) => c.name === city);
  const districts = selectedCity?.districts ?? [];
  const cityHasLegacy = Boolean(city && !selectedCity);
  const districtHasLegacy = Boolean(district && !districts.includes(district));
  return (
    <form
      className="mb-5 space-y-3 rounded-xl border border-primary/30 bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const amount = parsePrice(price);
        if (!amount) {
          toast.error("Geçerli bir fiyat girin.");
          return;
        }
        void run(
          () => adminUpdateListing({ data: { id: l.id, title, description, price: amount, currency, city, district, images, attrs } }),
          "İlan güncellendi.",
        ).then((r) => {
          if (r) onDone();
        });
      }}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">İlan bilgilerini düzenle</h3>
        <span className="text-xs text-muted">Değişiklik işlem kaydına yazılır.</span>
      </div>
      <Field label="Başlık">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} className={inputClass} required minLength={5} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Fiyat">
          <div className="flex gap-1.5">
            <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="numeric" className={cn(inputClass, "min-w-0 flex-1")} />
            <select
              aria-label="Para birimi"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as "TRY" | "USD" | "EUR")}
              className="admin-select h-10 w-24 shrink-0"
            >
              <option value="TRY">TRY</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
          </div>
        </Field>
        <Field label="İl">
          <select
            value={city}
            onChange={(e) => {
              const nextCity = e.target.value;
              setCity(nextCity);
              const nextDistricts = TURKEY_CITIES.find((c) => c.name === nextCity)?.districts ?? [];
              if (!nextDistricts.includes(district)) setDistrict("");
            }}
            required
            className="admin-select h-10 w-full"
          >
            {!city ? <option value="">İl seçin</option> : null}
            {cityHasLegacy ? <option value={city}>{city}</option> : null}
            {TURKEY_CITIES.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="İlçe">
          <select value={district} onChange={(e) => setDistrict(e.target.value)} className="admin-select h-10 w-full">
            <option value="">Seçilmedi</option>
            {districtHasLegacy ? <option value={district}>{district}</option> : null}
            {districts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <FieldGroup label={`Fotoğraflar (${images.length})`}>
        {images.length ? (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {images.map((img, i) => (
              <div key={img + i} className="relative overflow-hidden rounded-lg border border-border bg-elevated">
                <img src={photoSrc(img, 240)} alt="" className="aspect-square size-full object-cover" />
                {i === 0 ? (
                  <span className="absolute left-1.5 top-1.5 rounded bg-ink/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">Kapak</span>
                ) : null}
                <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1 rounded-md bg-ink/70 p-0.5 text-white">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={i === 0}
                      onClick={() => setImages((prev) => moveItem(prev, i, i - 1))}
                      className="rounded p-1 hover:bg-white/20 disabled:opacity-35"
                      aria-label="Yukarı taşı"
                      title="Yukarı taşı"
                    >
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={i === images.length - 1}
                      onClick={() => setImages((prev) => moveItem(prev, i, i + 1))}
                      className="rounded p-1 hover:bg-white/20 disabled:opacity-35"
                      aria-label="Aşağı taşı"
                      title="Aşağı taşı"
                    >
                      <ArrowDown className="size-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                    className="rounded p-1 text-red-300 hover:bg-red-500/30 hover:text-white"
                    aria-label="Fotoğrafı kaldır"
                    title="Kaldır"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted">Fotoğraf yok.</p>
        )}
      </FieldGroup>
      {detail.categoryAttributes.length ? (
        <FieldGroup label="Kategori özellikleri">
          <div className="grid gap-3 sm:grid-cols-2">
            {detail.categoryAttributes.map((a) => {
              const val = String(attrs[a.name] ?? "");
              const label = `${a.name}${a.unit ? ` (${a.unit})` : ""}${a.required ? " *" : ""}`;
              if (a.type === "SELECT" || a.type === "BOOLEAN") {
                const opts = a.options?.length ? a.options : a.type === "BOOLEAN" ? ["Evet", "Hayır"] : [];
                const legacyMissing = Boolean(val && !opts.includes(val));
                return (
                  <Field key={a.id} label={label}>
                    <select
                      value={val}
                      onChange={(e) => setAttrs((prev) => ({ ...prev, [a.name]: e.target.value }))}
                      className="admin-select h-10 w-full"
                    >
                      <option value="">Seçilmedi</option>
                      {legacyMissing ? <option value={val}>{val}</option> : null}
                      {opts.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </Field>
                );
              }
              if (a.type === "MULTI") {
                const selected = val
                  .split(", ")
                  .map((s) => s.trim())
                  .filter(Boolean);
                return (
                  <FieldGroup key={a.id} label={label} className="sm:col-span-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(a.options ?? []).map((o) => {
                        const on = selected.includes(o);
                        return (
                          <button
                            key={o}
                            type="button"
                            aria-pressed={on}
                            onClick={() => {
                              const next = on ? selected.filter((x) => x !== o) : [...selected, o];
                              setAttrs((prev) => ({ ...prev, [a.name]: next.join(", ") }));
                            }}
                            className={cn(
                              "inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors",
                              on ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted hover:border-primary/40 hover:text-fg",
                            )}
                          >
                            {on ? <Check className="size-3" /> : null}
                            {o}
                          </button>
                        );
                      })}
                    </div>
                  </FieldGroup>
                );
              }
              return (
                <Field key={a.id} label={label}>
                  <input
                    type={a.type === "NUMBER" ? "number" : "text"}
                    step={a.type === "NUMBER" ? "any" : undefined}
                    min={a.name === "Yıl" || a.name === "Model Yılı" ? 1950 : a.type === "NUMBER" ? 0 : undefined}
                    max={a.name === "Yıl" || a.name === "Model Yılı" ? new Date().getFullYear() + 1 : undefined}
                    value={val}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setAttrs((prev) => ({
                        ...prev,
                        [a.name]: a.type === "NUMBER" && raw !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : raw,
                      }));
                    }}
                    className={inputClass}
                  />
                </Field>
              );
            })}
          </div>
        </FieldGroup>
      ) : null}
      <Field label="Açıklama">
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={8} className={textareaClass} required minLength={10} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onDone}>
          Vazgeç
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? <Spinner /> : null} Kaydet
        </Button>
      </div>
    </form>
  );
}

/** Small icon row used in list rows. */
export function ListingStats({ views, favs, reports }: { views: number; favs: number; reports?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-[11px] tabular-nums text-muted">
      <span className="inline-flex items-center gap-0.5" title="Görüntülenme">
        <Eye className="size-3" /> {n(views)}
      </span>
      <span className="inline-flex items-center gap-0.5" title="Favori">
        <Heart className="size-3" /> {n(favs)}
      </span>
      {reports ? (
        <span className="inline-flex items-center gap-0.5 font-semibold text-danger" title="Açık şikayet">
          <ShieldAlert className="size-3" /> {n(reports)}
        </span>
      ) : null}
    </span>
  );
}
