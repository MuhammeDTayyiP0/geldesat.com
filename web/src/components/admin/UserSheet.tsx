import { scopes, scopeNames, type Scope } from "@/lib/admin-access";
import {useWorkspace} from "./workspace";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Bell,
  BadgeCheck,
  Ban,
  Coins,
  ExternalLink,
  KeyRound,
  LogOut,
  Pencil,
  ShieldCheck,
  ShieldOff,
  Star,
  Trash2,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { TURKEY_CITIES } from "@/lib/data/locations";
import { photoSrc } from "@/lib/images";
import {
  adminBanUser,
  adminDeleteUser,
  adminGrantCredits,
  adminNotifyUser,
  adminRevokeSessions,
  adminSetUserRole,
  adminSellerSummary,
  adminUnbanUser,
  adminCancelUserDeletion,
  adminSetUserNote,
  adminUpdateUser,
  adminUserDetail,
  adminVerifyEmail,
  type AdminUserDetail,
} from "@/lib/server/admin/users";
import { useRunner, useSheets } from "./hooks";
import { BAN_REASONS, dateTime, listingStatus, money, n, relative } from "./format";
import { AuditList } from "./AuditList";
import { Avatar, ErrorState, Field, inputClass, KeyValue, Menu, MenuItem, MenuSeparator, MiniStat, Modal, Pill, SheetHeader, Spinner, TabBar, textareaClass, Thumb, useConfirm } from "./ui";

export function UserSheetBody({ id, canGoBack }: { id: string; canGoBack: boolean }) {
  const {scope}=useWorkspace();
  if(scope==="moderator")return <SellerSummary id={id} canGoBack={canGoBack}/>;
  return <AccountDetails id={id} canGoBack={canGoBack}/>;
}

function SellerSummary({id,canGoBack}:{id:string;canGoBack:boolean}){
 const {back,close}=useSheets()
 const q=useQuery({queryKey:["admin","seller-summary",id],queryFn:()=>adminSellerSummary({data:{userId:id}})})
 const u=q.data
 return <><SheetHeader onClose={close}>{canGoBack&&<button onClick={back} aria-label="Geri"><ArrowLeft size={18}/></button>} Üye özeti</SheetHeader>
 <div className="space-y-4 p-6">{q.error?<ErrorState error={q.error} onRetry={()=>void q.refetch()}/>:u?<><h2 className="text-xl font-semibold">{u.name}</h2><p>{u.banned?"Askıda":"Üyelik tarihi "+dateTime(u.created)}</p><p>{u.total} ilan · {u.rejected} reddedilen</p><Link className="text-primary" onClick={close} to="/admin/ilanlar" search={{userId:id}}>İlanları incele</Link></>:<Spinner/>}</div></>
}

function AccountDetails({id,canGoBack}:{id:string;canGoBack:boolean}){
  const {scope}=useWorkspace()
  const { back, close, openListing, openUser } = useSheets();
  const { confirm } = useConfirm();
  const query = useQuery({ queryKey: ["admin", "user", id, scope], queryFn: () => adminUserDetail({ data: { userId: id } }) });
  const [tab, setTab] = useState<"overview" | "listings" | "sessions" | "reviews" | "history">("overview");
  const [modal, setModal] = useState<null | "edit" | "credits" | "notify">(null);
  const [noteDirty, setNoteDirty] = useState(false);

  async function confirmDiscard(): Promise<boolean> {
    if (!noteDirty) return true;
    return confirm({
      title: "Kaydedilmemiş yönetici notu var",
      body: "Kaydetmediğiniz yönetici notu kaybolacak. Yine de çıkılsın mı?",
      confirmLabel: "Kaydetmeden çık",
      danger: true,
    });
  }

  async function handleClose() {
    if (!(await confirmDiscard())) return;
    setNoteDirty(false);
    close();
  }

  async function handleBack() {
    if (!(await confirmDiscard())) return;
    setNoteDirty(false);
    back();
  }

  if (query.isLoading) {
    return (
      <>
        <SheetHeader onClose={handleClose}>
          <div className="h-5 w-48 animate-pulse rounded bg-elevated" />
        </SheetHeader>
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted">
          <Spinner /> Üye yükleniyor…
        </div>
      </>
    );
  }
  if (query.error && !query.data) {
    return (
      <>
        <SheetHeader onClose={handleClose}>
          <span className="font-semibold">Üye</span>
        </SheetHeader>
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  }
  if (!query.data) return null;

  const d = query.data;
  const u = d.user;
  const s = d.stats;

  return (
    <>
      <SheetHeader onClose={handleClose}>
        <div className="flex items-start gap-3">
          {canGoBack ? (
            <button type="button" onClick={handleBack} className="mt-0.5 rounded-lg p-1 text-muted hover:bg-elevated hover:text-fg" aria-label="Geri">
              <ArrowLeft className="size-4" />
            </button>
          ) : null}
          <Avatar name={u.display_name} src={u.avatar_url} size={52} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="text-lg font-bold">{u.display_name || "İsimsiz üye"}</h2>
              {u.role === "ADMIN" ? <Pill tone="ink">{scopeNames[u.scope]}</Pill> : null}
              {u.banned_at ? <Pill tone="danger">Askıda</Pill> : null}
              {u.deletion_requested_at ? <Pill tone="warn">Silinme sürecinde</Pill> : null}
              {scope==="owner" && d.store ? (
                <Link to="/admin/magazalar" search={{ q: d.store.name }} onClick={close} className="inline-flex">
                  <Pill tone="violet" className="hover:opacity-80">
                    Mağaza: {d.store.name}
                  </Pill>
                </Link>
              ) : null}
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted">
              <span>{u.email ?? "E-posta yok"}</span>
              {u.email ? u.email_verified ? <BadgeCheck className="size-4 text-ok" aria-label="Doğrulanmış" /> : <span className="text-xs text-warn">(doğrulanmamış)</span> : null}
              <span>· {u.phone ?? "Telefon yok"}</span>
            </p>
            <p className="mt-0.5 text-xs text-muted">
              Üyelik {dateTime(u.created_at)} · Son görülme {relative(u.last_seen_at)} · Giriş: {u.providers.length ? u.providers.map((p) => (p === "credential" ? "e-posta" : p)).join(", ") : "—"}
            </p>
          </div>
        </div>
        {u.banned_at ? (
          <div className="mt-3 rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-sm text-danger">
            <strong>Askıya alındı</strong> ({dateTime(u.banned_at)}): {u.ban_reason}
          </div>
        ) : null}
      </SheetHeader>

      <UserActionBar detail={d} onModal={setModal} />

      <TabBar
        value={tab}
        onChange={(next) => {
          void confirmDiscard().then((ok) => {
            if (!ok) return;
            setNoteDirty(false);
            setTab(next);
          });
        }}
        items={[
          { value: "overview", label: "Genel" },
          ...(scope!=="finance"?[{ value: "listings" as const, label: "İlanlar", count: u.listing_count }]:[]),
          ...(scope==="owner"?[{ value: "sessions" as const, label: "Oturumlar", count: d.sessions.length }]:[]),
          ...(scope!=="finance"?[{ value: "reviews" as const, label: "Yorum & şikayet", count: d.reviews.length + d.reportsAgainst.length }]:[]),
          ...(scope==="owner"?[{ value: "history" as const, label: "Geçmiş", count: d.log.length }]:[]),
        ]}
      />

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {tab === "overview" ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <MiniStat label="Yayındaki ilan" value={n(u.active_count)} tone="ok" />
              <MiniStat label="Bekleyen" value={n(s.pending)} tone={s.pending ? "warn" : undefined} />
              <MiniStat label="Reddedilen" value={n(s.rejected)} tone={s.rejected ? "danger" : undefined} />
              <MiniStat label="Toplam görüntülenme" value={n(s.views)} />
              <MiniStat label="Sohbet" value={n(s.conversations)} />
              <MiniStat label="Gönderilen mesaj" value={n(s.messages_sent)} />
              <MiniStat label="Puan" value={s.reviews_received ? `${s.rating_avg.toFixed(1)} ★` : "—"} />
              <MiniStat label="Doping kredisi" value={n(d.credits)} />
            </div>
            <section className="rounded-xl border border-border bg-surface p-4">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Profil</h3>
              <KeyValue
                items={[
                  { label: "Konum", value: [u.city, u.district].filter(Boolean).join(" / ") || "—" },
                  { label: "Telefon görünürlüğü", value: { everyone: "Herkes", members: "Üyeler", hidden: "Gizli" }[u.phone_visibility] ?? u.phone_visibility },
                  { label: "Favori", value: n(s.favorites) },
                  { label: "Yaptığı şikayet", value: n(s.reports_filed) },
                  { label: "Engelleyen üye", value: n(s.blocked_by) },
                  { label: "Mesaj e-postası", value: u.message_email ? "Açık" : "Kapalı" },
                  { label: "Kimlik", value: <span className="font-mono text-xs">{u.user_id}</span> },
                  { label: "Silinme talebi", value: u.deletion_requested_at ? dateTime(u.deletion_requested_at) : "—" },
                ]}
              />
              {u.bio ? <p className="mt-3 whitespace-pre-wrap border-t border-border pt-3 text-sm text-muted">{u.bio}</p> : null}
            </section>
            {scope!=="finance"&&<AdminNote user={u} onDirtyChange={setNoteDirty} />}
            {d.creditLedger.length ? (
              <section className="rounded-xl border border-border bg-surface p-4">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Son kredi hareketleri</h3>
                <ul className="divide-y divide-border text-sm">
                  {d.creditLedger.map((entry) => (
                    <li key={entry.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-fg">{entry.reason}</p>
                        <p className="text-[11px] text-muted">{dateTime(entry.created_at)}</p>
                      </div>
                      <span className={entry.amount > 0 ? "shrink-0 font-semibold tabular-nums text-ok" : "shrink-0 font-semibold tabular-nums text-danger"}>
                        {entry.amount > 0 ? "+" : ""}
                        {n(entry.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : null}

        {tab === "listings" ? (
          d.listings.length ? (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
              {d.listings.map((l) => {
                const st = listingStatus(l.status, l.expires_at);
                return (
                  <li key={l.id}>
                    <button type="button" onClick={() => openListing(l.id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-elevated">
                      <Thumb src={l.cover ? photoSrc(l.cover, 240) : null} className="size-11" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{l.title}</p>
                        <p className="truncate text-xs text-muted">
                          #{l.listing_no} · {l.category_name} · {money(l.price, l.currency)} · {relative(l.created_at)}
                        </p>
                      </div>
                      <Pill tone={st.tone}>{st.label}</Pill>
                    </button>
                  </li>
                );
              })}
              {u.listing_count > d.listings.length ? (
                <li className="px-3 py-2.5 text-center text-xs text-muted">
                  Son {d.listings.length} ilan gösteriliyor ·{" "}
                  <Link to="/admin/ilanlar" search={{ userId: u.user_id }} onClick={close} className="font-medium text-primary hover:underline">
                    tümünü ilan listesinde aç
                  </Link>
                </li>
              ) : null}
            </ul>
          ) : (
            <p className="text-sm text-muted">Bu üyenin ilanı yok.</p>
          )
        ) : null}

        {tab === "sessions" ? <SessionsTab detail={d} /> : null}

        {tab === "reviews" ? (
          <div className="space-y-5">
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Aldığı değerlendirmeler</h3>
              {d.reviews.length ? (
                <ul className="space-y-2">
                  {d.reviews.map((r) => (
                    <li key={r.id} className="rounded-xl border border-border bg-surface p-3 text-sm">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-0.5 font-semibold text-warn">
                          {r.rating} <Star className="size-3.5 fill-current" />
                        </span>
                        {r.reviewer_id ? (
                          <button type="button" onClick={() => openUser(r.reviewer_id!)} className="text-muted hover:text-primary hover:underline">
                            {r.reviewer_name}
                          </button>
                        ) : (
                          <span className="text-muted">{r.reviewer_name}</span>
                        )}
                        <span className="ml-auto text-xs text-muted">{relative(r.created_at)}</span>
                      </div>
                      {r.comment ? <p className="mt-1">{r.comment}</p> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Değerlendirme yok.</p>
              )}
            </section>
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">İlanları hakkındaki şikayetler</h3>
              {d.reportsAgainst.length ? (
                <ul className="space-y-2">
                  {d.reportsAgainst.map((r) => (
                    <li key={r.id} className="flex items-center gap-2 rounded-xl border border-border bg-surface p-3 text-sm">
                      <Pill tone={r.status === "OPEN" ? "danger" : "muted"}>{r.status === "OPEN" ? "Açık" : "Kapalı"}</Pill>
                      <span className="font-medium">{r.reason}</span>
                      {r.listing_id ? (
                        <button type="button" onClick={() => openListing(r.listing_id!)} className="truncate text-muted hover:text-primary hover:underline">
                          · {r.title}
                        </button>
                      ) : (
                        <span className="truncate text-muted">· {r.title}</span>
                      )}
                      <span className="ml-auto shrink-0 text-xs text-muted">{relative(r.created_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Şikayet yok.</p>
              )}
            </section>
          </div>
        ) : null}

        {tab === "history" ? (
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Yönetici işlemleri</h3>
              <Link to="/admin/kayitlar" search={{ targetId: u.user_id }} onClick={close} className="text-xs font-medium text-primary hover:underline">
                Tüm geçmişi gör
              </Link>
            </div>
            <AuditList entries={d.log} empty="Bu üye üzerinde henüz yönetici işlemi yapılmadı." />
          </div>
        ) : null}
      </div>

      {modal === "edit" ? <EditUserModal detail={d} onClose={() => setModal(null)} /> : null}
      {modal === "credits" ? <CreditsModal detail={d} onClose={() => setModal(null)} /> : null}
      {modal === "notify" ? <NotifyModal detail={d} onClose={() => setModal(null)} /> : null}
    </>
  );
}

function UserActionBar({ detail, onModal }: { detail: AdminUserDetail; onModal: (m: "edit" | "credits" | "notify") => void }) {
  const u = detail.user;
  const { user: currentUser } = useCurrentUserState();
  const isSelf = currentUser?.id === u.user_id;
  const isPeerAdmin = u.role === "ADMIN" && !isSelf;
  const { run, busy } = useRunner();
  const { confirm, prompt } = useConfirm();
  const { close } = useSheets();

  async function ban() {
    const reason = await prompt({
      title: `${u.display_name} askıya alınsın mı?`,
      body: "Üye giriş yapamaz, açık oturumları kapanır ve yayındaki/bekleyen ilanları gizlenir. Askıdan çıkarınca ilanlar geri gelir.",
      label: "Gerekçe (iç kayıt)",
      presets: BAN_REASONS,
      confirmLabel: "Askıya al",
      danger: true,
    });
    if (!reason) return;
    await run(() => adminBanUser({ data: { userId: u.user_id, reason } }), (r) => `Üye askıya alındı; ${r.hiddenListings} ilan gizlendi.`);
  }

  async function unban() {
    const ok = await confirm({ title: "Askı kaldırılsın mı?", body: "Üye tekrar giriş yapabilir; askı sırasında gizlenen ilanları eski durumuna döner.", confirmLabel: "Askıyı kaldır" });
    if (!ok) return;
    await run(() => adminUnbanUser({ data: { userId: u.user_id, restoreListings: true } }), (r) => `Askı kaldırıldı; ${r.restoredListings} ilan geri yüklendi.`);
  }

  const {scope:myScope}=useWorkspace();
  async function setRole(role: "ADMIN" | "USER",scope?:Scope) {
    const password = await prompt({
      title: role === "ADMIN" ? "Yönetici yetkisi verilsin mi?" : "Yönetici yetkisi kaldırılsın mı?",
      body:
        role === "ADMIN"
          ? `${u.display_name} için görev değişecek (${scope ? scopeNames[scope] : ""}). Onaylamak için kendi şifrenizi girin; yalnızca Google ile giriş yapıyorsanız boş bırakın (son 30 dakika içinde giriş yapmış olmalısınız).`
          : `${u.display_name} artık yönetim paneline giremeyecek. Onaylamak için kendi şifrenizi girin; yalnızca Google ile giriş yapıyorsanız boş bırakın (son 30 dakika içinde giriş yapmış olmalısınız).`,
      label: "Şifreniz",
      inputType: "password",
      multiline: false,
      required: false,
      confirmLabel: role === "ADMIN" ? "Yönetici yap" : "Yetkiyi kaldır",
      danger: role === "ADMIN",
    });
    if (password == null) return;
    await run(() => adminSetUserRole({ data: { userId: u.user_id, role, scope, password: password || undefined } }), "Rol güncellendi.");
  }

  async function cancelDeletion() {
    const ok = await confirm({ title: "Silinme talebi iptal edilsin mi?", body: "Hesap ve gizlenen ilanları eski hâline döner.", confirmLabel: "İptal et" });
    if (ok) await run(() => adminCancelUserDeletion({ data: { userId: u.user_id } }), "Silinme talebi iptal edildi.");
  }

  async function revoke() {
    const ok = await confirm({ title: "Tüm oturumlar kapatılsın mı?", body: "Üye tüm cihazlarda çıkış yapmış olur.", confirmLabel: "Oturumları kapat" });
    if (!ok) return;
    await run(() => adminRevokeSessions({ data: { userId: u.user_id } }), (r) => `${r.count} oturum kapatıldı.`);
  }

  async function remove() {
    const keep = await prompt({
      title: `${u.display_name} kalıcı olarak silinsin mi?`,
      body: "Profil, giriş bilgileri, favoriler, bildirimler ve mağaza silinir; sohbetler karşı tarafta kalır. Bu işlem geri alınamaz. Onaylamak için SİL yazın.",
      label: "Onay",
      placeholder: "SİL",
      multiline: false,
      confirmLabel: "Hesabı sil",
      danger: true,
    });
    if (keep == null) return;
    if (keep.toLocaleUpperCase("tr") !== "SİL") {
      toast.error("Onay metni eşleşmedi; hesap silinmedi.");
      return;
    }
    const r = await run(() => adminDeleteUser({ data: { userId: u.user_id, deleteListings: true } }), "Hesap silindi.");
    if (r) close();
  }

  if(myScope!=="owner")return <div className="p-4">{myScope==="finance"? <Button disabled={isSelf} onClick={()=>onModal("credits")}>Kredi tanımla</Button> : <Button onClick={()=>onModal("notify")}>Bildirim gönder</Button>}</div>
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-5 py-2.5">
      {u.banned_at ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void unban()}>
          <Unlock className="size-4" /> Askıyı kaldır
        </Button>
      ) : u.role !== "ADMIN" ? (
        <Button size="sm" variant="outline" className="text-danger" disabled={busy} onClick={() => void ban()}>
          <Ban className="size-4" /> Askıya al
        </Button>
      ) : null}
      <Button size="sm" variant="outline" disabled={busy} onClick={() => onModal("notify")}>
        <Bell className="size-4" /> Bildirim gönder
      </Button>
      <Button size="sm" variant="outline" disabled={busy || isPeerAdmin} title={isPeerAdmin ? "Başka yönetici düzenlenemez" : undefined} onClick={() => onModal("edit")}>
        <Pencil className="size-4" /> Düzenle
      </Button>
      <a href={`/satici/${u.user_id}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted hover:bg-elevated hover:text-fg">
        <ExternalLink className="size-4" /> Profil sayfası
      </a>
      <div className="ml-auto">
        <Menu>
          {myScope==="owner" && !isSelf && <>
            {u.role==="ADMIN" && <MenuItem icon={ShieldOff} onSelect={()=>void setRole("USER")}>Yönetici yetkisini kaldır</MenuItem>}
            {scopes.filter(s=>u.role!=="ADMIN" || u.scope!==s).map(s=><MenuItem key={s} icon={ShieldCheck} onSelect={()=>void setRole("ADMIN",s)} disabled={Boolean(u.banned_at||u.deletion_requested_at)}>{scopeNames[s]} yap</MenuItem>)}
          </>}
          <MenuItem icon={Coins} disabled={isSelf} onSelect={() => onModal("credits")}>
            Kredi tanımla{isSelf ? " (kendi hesabınız)" : ""}
          </MenuItem>
          {!u.email_verified && u.email ? (
            <MenuItem
              icon={BadgeCheck}
              onSelect={() => {
                void confirm({
                  title: "E-posta doğrulansın mı?",
                  body: `${u.email} adresi doğrulanmış olarak işaretlenecek.`,
                  confirmLabel: "Doğrulanmış say",
                }).then((ok) => {
                  if (ok) {
                    void run(() => adminVerifyEmail({ data: { userId: u.user_id } }), "E-posta doğrulandı olarak işaretlendi.", [
                      ["admin", "user", u.user_id],
                      ["admin", "users"],
                    ]);
                  }
                });
              }}
            >
              E-postayı doğrulanmış say
            </MenuItem>
          ) : null}
          {u.deletion_requested_at ? (
            <MenuItem icon={LogOut} onSelect={() => void cancelDeletion()}>
              Silinme talebini iptal et
            </MenuItem>
          ) : null}
          <MenuItem icon={LogOut} disabled={isPeerAdmin} onSelect={() => void revoke()}>
            Tüm oturumları kapat
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon={Trash2} danger disabled={isSelf || u.role === "ADMIN"} onSelect={() => void remove()}>
            Hesabı kalıcı olarak sil
          </MenuItem>
        </Menu>
      </div>
    </div>
  );
}

function SessionsTab({ detail }: { detail: AdminUserDetail }) {
  const { run, busy } = useRunner();
  const current = useCurrentUserState().user;
  const isPeerAdmin = detail.user.role === "ADMIN" && current?.id !== detail.user.user_id;
  if (!detail.sessions.length) return <p className="text-sm text-muted">Açık oturum yok.</p>;
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
      {detail.sessions.map((s) => (
        <li key={s.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
          <KeyRound className="size-4 shrink-0 text-muted" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{s.ua ? summarizeUa(s.ua) : "Bilinmeyen cihaz"}</p>
            <p className="truncate text-xs text-muted">
              {s.ip ?? "IP yok"} · Açılış {relative(s.created_at)} · Bitiş {dateTime(s.expires_at)}
            </p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="text-danger"
            disabled={busy || isPeerAdmin}
            title={isPeerAdmin ? "Başka yöneticinin oturumu kapatılamaz" : undefined}
            onClick={() =>
              void run(() => adminRevokeSessions({ data: { userId: detail.user.user_id, sessionId: s.id } }), "Oturum kapatıldı.", [
                ["admin", "user", detail.user.user_id],
              ])
            }
          >
            Kapat
          </Button>
        </li>
      ))}
    </ul>
  );
}

function summarizeUa(ua: string): string {
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : /okhttp|Expo|CFNetwork/i.test(ua) ? "Mobil uygulama" : "Tarayıcı";
  return [browser, os].filter(Boolean).join(" · ");
}

function AdminNote({ user, onDirtyChange }: { user: AdminUserDetail["user"]; onDirtyChange?: (dirty: boolean) => void }) {
  const { run, busy } = useRunner();
  const [value, setValue] = useState(user.admin_note ?? "");
  useEffect(() => {
    setValue(user.admin_note ?? "");
  }, [user.admin_note]);
  const dirty = value.trim() !== (user.admin_note ?? "").trim();
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  return (
    <section className="rounded-xl border border-warn/30 bg-warn/5 p-4">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-warn">Yönetici notu (yalnızca yöneticiler görür)</h3>
      <textarea value={value} onChange={(e) => setValue(e.target.value)} rows={3} placeholder="Bu üye hakkında iç not…" className={textareaClass} />
      {dirty ? (
        <div className="mt-2 flex justify-end">
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(() => adminSetUserNote({ data: { userId: user.user_id, note: value } }), "Not kaydedildi.", [
                ["admin", "user", user.user_id],
              ])
            }
          >
            Notu kaydet
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function EditUserModal({ detail, onClose }: { detail: AdminUserDetail; onClose: () => void }) {
  const u = detail.user;
  const { run, busy } = useRunner();
  const [form, setForm] = useState({
    display_name: u.display_name,
    phone: u.phone ?? "",
    city: u.city ?? "",
    district: u.district ?? "",
    bio: u.bio ?? "",
  });
  const selectedCity = TURKEY_CITIES.find((c) => c.name === form.city);
  const districts = selectedCity?.districts ?? [];
  const cityHasLegacy = Boolean(form.city && !selectedCity);
  const districtHasLegacy = Boolean(form.district && !districts.includes(form.district));
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="Profil bilgilerini düzenle"
      footer={
        <>
          <Button size="sm" variant="outline" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            size="sm"
            disabled={busy || form.display_name.trim().length < 2}
            onClick={() =>
              void run(() => adminUpdateUser({ data: { userId: u.user_id, ...form } }), "Profil güncellendi.").then((r) => {
                if (r) onClose();
              })
            }
          >
            {busy ? <Spinner /> : null} Kaydet
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Görünen ad">
          <input value={form.display_name} onChange={set("display_name")} className={inputClass} maxLength={60} />
        </Field>
        <Field label="Cep telefonu" hint="Boş bırakırsanız telefon kaldırılır.">
          <input value={form.phone} onChange={set("phone")} className={inputClass} placeholder="05xx xxx xx xx" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="İl">
            <select
              value={form.city}
              onChange={(e) => {
                const nextCity = e.target.value;
                const nextDistricts = TURKEY_CITIES.find((c) => c.name === nextCity)?.districts ?? [];
                setForm((f) => ({
                  ...f,
                  city: nextCity,
                  district: nextDistricts.includes(f.district) ? f.district : "",
                }));
              }}
              className="admin-select h-10 w-full"
            >
              <option value="">Seçilmedi</option>
              {cityHasLegacy ? <option value={form.city}>{form.city}</option> : null}
              {TURKEY_CITIES.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="İlçe">
            <select
              value={form.district}
              onChange={(e) => setForm((f) => ({ ...f, district: e.target.value }))}
              className="admin-select h-10 w-full"
            >
              <option value="">Seçilmedi</option>
              {districtHasLegacy ? <option value={form.district}>{form.district}</option> : null}
              {districts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Hakkında">
          <textarea value={form.bio} onChange={set("bio")} rows={3} maxLength={400} className={textareaClass} />
        </Field>
      </div>
    </Modal>
  );
}

function CreditsModal({ detail, onClose }: { detail: AdminUserDetail; onClose: () => void }) {
  const { run, busy } = useRunner();
  const { confirm } = useConfirm();
  const [amount, setAmount] = useState("10");
  const [reason, setReason] = useState("");
  const trimmedAmount = amount.trim();
  const parsed = /^-?\d+$/.test(trimmedAmount) ? Number(trimmedAmount) : 0;
  const validAmount = Number.isInteger(parsed) && parsed !== 0 && parsed >= -100_000 && parsed <= 100_000;
  const value = validAmount ? parsed : 0;
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="Doping kredisi tanımla"
      description={`Mevcut bakiye: ${n(detail.credits)} kredi. Eksi değer bakiyeden düşer.`}
      size="sm"
      footer={
        <>
          <Button size="sm" variant="outline" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            size="sm"
            disabled={busy || !validAmount || reason.trim().length < 3}
            onClick={() =>
              void confirm({
                title: `${value > 0 ? "+" : ""}${value} kredi işlensin mi?`,
                body: `${detail.user.display_name} için ${value > 0 ? "yükleme" : "düşüm"} yapılacak. Gerekçe: ${reason}`,
                confirmLabel: "Kredi işle",
                danger: Math.abs(value) >= 100,
              }).then((ok) => {
                if (!ok) return;
                void run(() => adminGrantCredits({ data: { userId: detail.user.user_id, amount: value, reason } }), (r) => `Yeni bakiye: ${n(r.balance)} kredi`).then((r) => {
                  if (r) onClose();
                });
              })
            }
          >
            {value < 0 ? "Krediyi düş" : "Krediyi ekle"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Miktar" error={trimmedAmount && trimmedAmount !== "-" && !validAmount ? "±100.000 arasında sıfır dışı tam sayı girin." : null}>
          <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9-]/g, ""))} inputMode="numeric" className={inputClass} />
        </Field>
        <Field label="Gerekçe" hint="İşlem kaydına ve kredi hareketine yazılır.">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className={inputClass} placeholder="Ör. kampanya hediyesi, hatalı yükleme düzeltmesi" />
        </Field>
      </div>
    </Modal>
  );
}

function NotifyModal({ detail, onClose }: { detail: AdminUserDetail; onClose: () => void }) {
  const { run, busy } = useRunner();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${detail.user.display_name} adlı üyeye bildirim`}
      description="Uygulama içi bildirim olarak düşer; mobil cihazına anlık bildirim de gönderilir."
      footer={
        <>
          <Button size="sm" variant="outline" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            size="sm"
            disabled={busy || title.trim().length < 2 || body.trim().length < 2}
            onClick={() =>
              void run(() => adminNotifyUser({ data: { userId: detail.user.user_id, title, body, link: link || undefined } }), "Bildirim gönderildi.").then((r) => {
                if (r) onClose();
              })
            }
          >
            Gönder
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Başlık">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={inputClass} />
        </Field>
        <Field label="Mesaj">
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} rows={4} className={textareaClass} />
        </Field>
        <Field label="Bağlantı (isteğe bağlı)" hint="Site içi yol, ör. /ilanlarim">
          <input value={link} onChange={(e) => setLink(e.target.value)} className={inputClass} placeholder="/ilanlarim" />
        </Field>
      </div>
    </Modal>
  );
}
