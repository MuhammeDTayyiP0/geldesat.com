import {ReviewQueue} from "@/components/admin/v2/ReviewQueue";
import {useWorkspace} from "@/components/admin/workspace";
import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, FolderInput, Keyboard, ListChecks, PanelRightOpen, ShieldAlert, X, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { photoSrc } from "@/lib/images";
import { cn } from "@/lib/utils";
import { adminListingDetail, adminListingsAction, adminListListings } from "@/lib/server/admin/listings";
import { REJECT_REASONS, useListingActions, useRunner, useSheets } from "@/components/admin/hooks";
import { age, dateTime, money, n, relative } from "@/components/admin/format";
import { Avatar, Card, EmptyState, ErrorState, Kbd, MiniStat, Modal, PageHeader, Pill, Spinner, Thumb } from "@/components/admin/ui";

export const Route = createFileRoute("/admin/moderasyon")({
  component: ModerationPage,
});

function ModerationPage() {
  const {v2}=useWorkspace();
  const [page,setPage]=useState(1);
  const queue = useQuery({
    queryKey: ["admin", "moderation-queue",page],
    queryFn: () => adminListListings({ data: { status: "PENDING", sort: "oldest", page, pageSize: 100, flag: "none" } }),
    refetchInterval: 60_000,
  });
  const pages=queue.data?.pages;
  useEffect(()=>{if(pages!=null && page>Math.max(1,pages))setPage(Math.max(1,pages))},[page,pages]);
  const rows = useMemo(() => queue.data?.rows ?? [], [queue.data]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [handled, setHandled] = useState(0);
  const pendingNextIdRef = useRef<string | null>(null);

  // Keep a valid selection as the queue changes without flickering back to item #1.
  useEffect(() => {
    if (!rows.length) {
      pendingNextIdRef.current = null;
      setSelectedId(null);
      return;
    }
    if (!selectedId || !rows.some((r) => r.id === selectedId)) {
      const preferred = pendingNextIdRef.current;
      pendingNextIdRef.current = null;
      setSelectedId(preferred && rows.some((r) => r.id === preferred) ? preferred : rows[0].id);
    }
  }, [rows, selectedId]);

  const position = rows.findIndex((r) => r.id === selectedId);

  function step(dir: 1 | -1) {
    if (!rows.length) return;
    const next = rows[Math.min(rows.length - 1, Math.max(0, position + dir))];
    if (next) setSelectedId(next.id);
  }

  /** Pre-computes the next listing ID before query invalidation removes `id`. */
  function prepareAdvanceFrom(id: string) {
    const i = rows.findIndex((r) => r.id === id);
    const next = rows[i + 1] ?? rows[i - 1];
    pendingNextIdRef.current = next && next.id !== id ? next.id : null;
  }

  function cancelAdvance() {
    void queue.refetch();
    pendingNextIdRef.current = null;
  }

  /** After a decision the next listing in line opens. */
  function advanceFrom(id: string) {
    const preferred = pendingNextIdRef.current;
    pendingNextIdRef.current = null;
    if (preferred && rows.some((r) => r.id === preferred)) {
      setSelectedId(preferred);
    } else {
      const i = rows.findIndex((r) => r.id === id);
      const next = rows[i + 1] ?? rows[i - 1];
      setSelectedId(next && next.id !== id ? next.id : null);
    }
    setHandled((h) => h + 1);
  }

  return (
    <div className="mx-auto max-w-[1500px]">
      <PageHeader
        icon={ListChecks}
        title="Onay kuyruğu"
        description={
          queue.data
            ? `${n(queue.data.total)} ilan onay bekliyor${page===1 && rows[0] ? ` · en eskisi ${age(rows[0].created_at)} süredir bekliyor` : ""}${handled ? ` · bu oturumda ${handled} karar` : ""}`
            : "Bekleyen ilanlar yükleniyor…"
        }
        actions={<>{pages&&pages>1?<div className="flex items-center gap-2 text-sm"><Button variant="outline" size="sm" disabled={page===1} onClick={()=>setPage(page-1)}>Önceki</Button>{page} / {pages}<Button variant="outline" size="sm" disabled={page>=pages} onClick={()=>setPage(page+1)}>Sonraki</Button></div>:null}<ShortcutHelp /></>}
      />

      {queue.error && !queue.data ? (
        <Card>
          <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />
        </Card>
      ) : queue.isLoading ? (
        <Card className="flex items-center justify-center gap-2 py-24 text-sm text-muted">
          <Spinner /> Kuyruk yükleniyor…
        </Card>
      ) : !rows.length ? (
        <Card>
          <EmptyState icon={Check} title="Tebrikler, kuyruk boş!" description="Onay bekleyen ilan kalmadı. Yeni ilanlar geldikçe burada görünecek." />
        </Card>
      ) : (
        <div className="ws-review grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          {v2?<ReviewQueue rows={rows} current={selectedId} select={setSelectedId}/>:<Card className="max-h-[42dvh] overflow-x-hidden overflow-y-auto lg:sticky lg:top-20 lg:max-h-[calc(100dvh-7rem)]">
            <ul className="divide-y divide-border">
              {rows.map((r, i) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left", r.id === selectedId ? "bg-primary/8 ring-1 ring-inset ring-primary/30" : "hover:bg-elevated/60")}
                  >
                    <span className="w-5 shrink-0 text-right text-[11px] tabular-nums text-subtle">{(page-1)*100+i + 1}</span>
                    <Thumb src={r.cover ? photoSrc(r.cover, 240) : null} className="size-10" />
                    <div className="min-w-0 flex-1">
                      <p className={cn("truncate text-sm", r.id === selectedId ? "font-semibold text-primary" : "font-medium")}>{r.title}</p>
                      <p className="truncate text-[11px] text-muted">
                        {r.seller_name} · <span className={cn(Date.now() - new Date(r.created_at).getTime() > 86_400_000 ? "font-semibold text-danger" : "text-warn")}>{age(r.created_at)}</span>
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            {queue.data && queue.data.total > rows.length ? <p className="border-t border-border px-3 py-2 text-center text-[11px] text-muted">{(page-1)*100+1}–{(page-1)*100+rows.length} arası gösteriliyor</p> : null}
          </Card>}

          {selectedId ? (
            <Reviewer
              key={selectedId}
              id={selectedId}
              position={(page-1)*100 + position + 1}
              total={queue.data?.total ?? rows.length}
              onStep={step}
              onPrepareAdvance={prepareAdvanceFrom}
              onCancelAdvance={cancelAdvance}
              onDecided={advanceFrom}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

function Reviewer({
  id,
  position,
  total,
  onStep,
  onPrepareAdvance,
  onCancelAdvance,
  onDecided,
}: {
  id: string;
  position: number;
  total: number;
  onStep: (d: 1 | -1) => void;
  onPrepareAdvance: (id: string) => void;
  onCancelAdvance: () => void;
  onDecided: (id: string) => void;
}) {
  const q = useQuery({ queryKey: ["admin", "listing", id], queryFn: () => adminListingDetail({ data: { id } }) });
  const { run, busy } = useRunner();
  const { act } = useListingActions();
  const { openListing, openUser } = useSheets();
  const {v2}=useWorkspace();
  const [gallery,setGallery]=useState(false);
  const [photo, setPhoto] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const reasonRef = useRef<HTMLInputElement>(null);

  function openReject() {
    setRejecting(true);
    setTimeout(() => reasonRef.current?.focus(), 0);
  }

  async function decide(action: "approve" | "reject", why?: string) {
    if(busy || !q.data)return;
    onPrepareAdvance(id);
    const r = await run(
      () => adminListingsAction({ data: { ids: [id], action, reason: why, pendingOnly: true, reviewedAt:q.data?.listing.updated_at, notify: true } }),
      action === "approve" ? "İlan onaylandı ve yayına alındı." : "İlan reddedildi; satıcıya bildirildi.",
    );
    if (r) onDecided(id);
    else {onCancelAdvance(); await q.refetch();}
  }

  // Keyboard shortcuts while no text field has focus.
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  onKeyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (e.key === "Escape") {
      setRejecting(false);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || busy || e.repeat || !q.data) return;
    if (document.querySelector("[role=dialog]")) return;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) {
      return;
    }
    const key = e.key.toLowerCase();
    if (key === "a") {
      if (rejecting || q.data.seller?.banned) return;
      e.preventDefault();
      void decide("approve");
    } else if (key === "r") {
      e.preventDefault();
      openReject();
    } else if (key === "j" || e.key === "ArrowDown") {
      e.preventDefault();
      onStep(1);
    } else if (key === "k" || e.key === "ArrowUp") {
      e.preventDefault();
      onStep(-1);
    } else if (e.key === "ArrowRight") {
      setPhoto((p) => Math.min(p + 1, Math.max(0, (q.data?.listing.images.length ?? 1) - 1)));
    } else if (e.key === "ArrowLeft") {
      setPhoto((p) => Math.max(0, p - 1));
    } else if (rejecting && /^[1-7]$/.test(e.key)) {
      const preset = REJECT_REASONS[Number(e.key) - 1];
      if (preset) { setReason(preset); reasonRef.current?.focus(); }
    } else if (key === "c") {
      void act([id], "move");
    } else if (key === "e") {
      openListing(id);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (q.isLoading) {
    return (
      <Card className="flex items-center justify-center gap-2 py-24 text-sm text-muted">
        <Spinner /> İlan yükleniyor…
      </Card>
    );
  }
  if (q.error && !q.data) {
    return (
      <Card>
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </Card>
    );
  }
  if (!q.data) return null;

  const d = q.data;
  const l = d.listing;
  const images = l.images;
  const current = images.length ? images[Math.min(photo, images.length - 1)] : null;
  const s = d.seller;
  const firstTime = s && s.listings_total <= 1;

  return (
    <div className="min-w-0 space-y-4 pb-24">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 text-xs text-muted">
          <span className="font-semibold text-fg">
            {position} / {n(total)}
          </span>
          <span>·</span>
          <span className="font-mono">#{l.listing_no}</span>
          <span>·</span>
          <span>{dateTime(l.created_at)} ({relative(l.created_at)})</span>
          <div className="ml-auto flex items-center gap-1">
            <Button size="sm" variant="ghost" className="h-8 px-2" onClick={() => onStep(-1)} aria-label="Önceki ilan">
              <ChevronUp className="size-4" />
            </Button>
            <Button size="sm" variant="ghost" className="h-8 px-2" onClick={() => onStep(1)} aria-label="Sonraki ilan">
              <ChevronDown className="size-4" />
            </Button>
            <Button size="sm" variant="ghost" className="h-8 px-2" onClick={() => openListing(id)}>
              <PanelRightOpen className="size-4" /> Ayrıntı
            </Button>
            <a href={`/ilan/${l.slug}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm font-medium text-muted hover:bg-elevated hover:text-fg">
              <ExternalLink className="size-4" />
            </a>
          </div>
        </div>

        <div className="grid gap-0 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="border-b border-border bg-elevated/40 p-4 xl:border-b-0 xl:border-r">
            {v2&&images.length>1&&<div className="mb-3 flex justify-between gap-2 text-xs"><div className="ws-segments"><button aria-pressed={!gallery} onClick={()=>setGallery(false)}>Tekli</button><button aria-pressed={gallery} onClick={()=>setGallery(true)}>Tüm fotoğraflar</button></div><span className="self-center text-muted">{images.length} fotoğraf</span></div>}
            {v2&&gallery&&images.length>1?<div className="grid grid-cols-2 gap-2">{images.map((url,i)=><button key={url+i} aria-label={(i+1)+". fotoğrafı büyüt"} onClick={()=>{setPhoto(i);setLightboxOpen(true)}}><img className="aspect-square w-full rounded-xl object-cover" src={photoSrc(url,480)} alt=""/></button>)}</div>:current ? (
              <>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  className="group relative block w-full overflow-hidden rounded-xl border border-border bg-elevated/40"
                  aria-label="Fotoğrafı büyüt"
                >
                  <img src={photoSrc(current, 800)} alt="" className="mx-auto aspect-[4/3] w-full object-contain" />
                  <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-1 text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                    <ZoomIn className="size-3.5" /> Büyüt
                  </span>
                </button>
                {images.length > 1 ? (
                  <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
                    {images.map((img, i) => (
                      <button
                        key={img + i}
                        type="button"
                        onClick={() => setPhoto(i)}
                        className={cn("shrink-0 overflow-hidden rounded-lg border-2", i === Math.min(photo, images.length - 1) ? "border-primary" : "border-transparent opacity-70 hover:opacity-100")}
                      >
                        <img src={photoSrc(img, 240)} alt="" className="size-14 object-cover" />
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted">Fotoğraf yok</div>
            )}
          </div>

          <div className="space-y-4 p-4">
            <div>
              <p className="text-xs text-muted">{d.path.map((p) => p.name).join(" › ")}</p>
              <h2 className="mt-1 text-xl font-bold leading-snug">{l.title}</h2>
              <p className="mt-1 text-2xl font-bold tabular-nums text-primary">{money(l.price, l.currency)}</p>
              <p className="mt-1 text-sm text-muted">{[l.city, l.district, l.neighborhood].filter(Boolean).join(" / ")}</p>
            </div>

            {l.rejection_reason ? (
              <div className="rounded-xl border border-danger/30 bg-danger/8 px-3 py-2.5 text-xs">
                <span className="font-semibold text-danger">Ret gerekçesi: </span>
                <span className="text-fg">{l.rejection_reason}</span>
              </div>
            ) : null}

            {Object.keys(l.attrs).length ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-elevated/50 p-3 text-xs">
                {Object.entries(l.attrs).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2">
                    <dt className="text-muted">{k}</dt>
                    <dd className="truncate text-right font-medium">{Array.isArray(v) ? v.join(", ") : String(v)}</dd>
                  </div>
                ))}
              </dl>
            ) : null}

            <div className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-border p-3 text-sm leading-relaxed">{l.description}</div>

            {s ? (
              <div className="rounded-xl border border-border p-3">
                <div className="flex items-center gap-2.5">
                  <Avatar name={s.display_name} src={s.avatar_url} size={36} />
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => openUser(s.user_id)} className="truncate text-sm font-semibold hover:text-primary hover:underline">
                      {s.display_name}
                    </button>
                    <p className="truncate text-xs text-muted">
                      {s.email ?? "—"} · üyelik {relative(s.created_at)}
                    </p>
                  </div>
                  {firstTime ? <Pill tone="primary">İlk ilanı</Pill> : null}
                  {s.banned ? <Pill tone="danger">Askıda</Pill> : null}
                </div>
                <div className="mt-3 grid grid-cols-4 gap-1.5">
                  <MiniStat label="İlan" value={n(s.listings_total)} />
                  <MiniStat label="Yayında" value={n(s.listings_active)} />
                  <MiniStat label="Red" value={n(s.listings_rejected)} tone={s.listings_rejected ? "warn" : undefined} />
                  <MiniStat label="Şikayet" value={n(s.reports_against)} tone={s.reports_against ? "danger" : undefined} />
                </div>
                {!s.email_verified || s.listings_rejected >= 2 || s.reports_against > 0 ? (
                  <ul className="mt-2 space-y-1 text-xs">
                    {!s.email_verified ? (
                      <li className="flex items-center gap-1.5 text-warn">
                        <AlertTriangle className="size-3.5" /> E-posta doğrulanmamış
                      </li>
                    ) : null}
                    {s.listings_rejected >= 2 ? (
                      <li className="flex items-center gap-1.5 text-warn">
                        <AlertTriangle className="size-3.5" /> Daha önce {s.listings_rejected} ilanı reddedilmiş
                      </li>
                    ) : null}
                    {s.reports_against > 0 ? (
                      <li className="flex items-center gap-1.5 text-danger">
                        <ShieldAlert className="size-3.5" /> İlanları hakkında {s.reports_against} şikayet var
                      </li>
                    ) : null}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </Card>

      <div className="sticky bottom-4 z-20 rounded-2xl border border-border bg-surface/95 p-3 shadow-xl backdrop-blur">
        {rejecting ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {REJECT_REASONS.map((r, i) => (
                <button
                  key={r}
                  type="button"
                  disabled={busy}
                  onClick={() => {setReason(r); reasonRef.current?.focus();}}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-left text-xs hover:border-danger/40 hover:bg-danger-solid/5 hover:text-danger"
                >
                  <Kbd>{i + 1}</Kbd> {r}
                </button>
              ))}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!busy && reason.trim()) void decide("reject", reason.trim());
              }}
            >
              <input ref={reasonRef} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Gerekçe yazın veya yukarıdan seçin…" className="h-9 min-w-0 flex-1 rounded-lg border border-border px-3 text-sm outline-none focus:border-danger focus:ring-2 focus:ring-danger/15" />
              <Button type="submit" size="sm" variant="danger" disabled={busy || !reason.trim()}>
                Reddet
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setRejecting(false)}>
                Vazgeç
              </Button>
            </form>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="bg-ok-solid text-white hover:bg-ok-solid/90"
              disabled={busy || Boolean(s?.banned)}
              title={s?.banned ? "Satıcı askıda olduğu için onaylanamaz" : undefined}
              onClick={() => void decide("approve")}
            >
              {busy ? <Spinner /> : <Check className="size-4" />} Onayla <Kbd>A</Kbd>
            </Button>
            <Button variant="outline" className="text-danger" disabled={busy} onClick={openReject}>
              <X className="size-4" /> Reddet <Kbd>R</Kbd>
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void act([id], "move")}>
              <FolderInput className="size-4" /> Kategori düzelt <Kbd>C</Kbd>
            </Button>
            <Button variant="ghost" className="ml-auto" onClick={() => onStep(1)}>
              Atla <Kbd>J</Kbd>
            </Button>
          </div>
        )}
      </div>

      {current ? (
        <Modal
          open={lightboxOpen}
          onOpenChange={setLightboxOpen}
          title={`${l.title} (${Math.min(photo, images.length - 1) + 1} / ${images.length})`}
          size="xl"
          footer={
            <div className="flex w-full items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" disabled={photo <= 0} onClick={() => setPhoto((p) => Math.max(0, p - 1))}>
                  <ChevronLeft className="size-4" /> Önceki
                </Button>
                <Button size="sm" variant="outline" disabled={photo >= images.length - 1} onClick={() => setPhoto((p) => Math.min(images.length - 1, p + 1))}>
                  Sonraki <ChevronRight className="size-4" />
                </Button>
              </div>
              <a href={photoSrc(current, 800)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                Yeni sekmede aç <ExternalLink className="size-3.5" />
              </a>
            </div>
          }
        >
          <img src={photoSrc(current, 800)} alt="" className="mx-auto max-h-[70dvh] w-full object-contain" />
        </Modal>
      ) : null}
    </div>
  );
}

function ShortcutHelp() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <Button size="sm" variant="outline" onClick={() => setOpen((o) => !o)}>
        <Keyboard className="size-4" /> Kısayollar
      </Button>
      {open ? (
        <div className="absolute right-0 z-30 mt-2 w-64 rounded-xl border border-border bg-surface p-3 text-xs shadow-xl">
          {[
            ["A", "Onayla"],
            ["R", "Ret gerekçesi seç"],
            ["J / ↓", "Sonraki ilan"],
            ["K / ↑", "Önceki ilan"],
            ["← →", "Fotoğraflar arasında gez"],
            ["C", "Kategoriyi düzelt"],
            ["E", "Ayrıntı panelini aç"],
            ["Esc", "Ret formunu kapat"],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between py-1">
              <span className="text-muted">{v}</span>
              <Kbd>{k}</Kbd>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
