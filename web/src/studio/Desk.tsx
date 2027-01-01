import { invoiceNumber } from "@/lib/server/studio";
import { adminDeleteStore } from "@/lib/server/admin/business";
import { adminDeletePage } from "@/lib/server/admin/content";
import { adminDeleteCategory } from "@/lib/server/admin/categories";
import { adminDeleteAttribute } from "@/lib/server/admin/attributes";
import { useContext, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, Plus, ChevronLeft, ChevronRight } from "lucide-react";
import {
  adminListListings,
  adminListingDetail,
  adminListingsAction,
  adminUpdateListing,
} from "@/lib/server/admin/listings";
import {
  adminListUsers,
  adminUserDetail,
  adminUpdateUser,
  adminVerifyEmail,
  adminBanUser,
  adminUnbanUser,
  adminNotifyUser,
  adminSetUserNote,
  adminSetUserRole,
  adminRevokeSessions,
  adminGrantCredits,
  adminCancelUserDeletion,
} from "@/lib/server/admin/users";
import {
  adminListReports,
  adminListReviews,
  adminResolveReports,
  adminDeleteReviews,
} from "@/lib/server/admin/moderation";
import {
  adminListStores,
  adminSaveStore,
  adminListStoreApplications,
  adminResolveStoreApplication,
  adminListCreditOrders,
  adminResolveCreditOrder,
  adminCreditLedger,
} from "@/lib/server/admin/business";
import { adminListPages, adminSavePage, adminListAudit } from "@/lib/server/admin/content";
import { adminListAttributes, adminSaveAttribute } from "@/lib/server/admin/attributes";
import {
  adminCategoryTree,
  adminCreateCategories,
  adminUpdateCategory,
} from "@/lib/server/admin/categories";
import { archive, getTrash, risks, inbox, reply } from "@/lib/server/studio";
import { scopeNames, scopes, permitted, type Scope } from "@/lib/admin-access";
import { useAction, State, Session, Split, go, date, fmt } from "./core";

type Row = Record<string, unknown>;
type Filter = "ALL" | "PENDING" | "INACTIVE" | "SOLD" | "ACTIVE" | "REJECTED" | "EXPIRED";
const statuses: Record<string, string> = {
  ALL: "Tümü",
  PENDING: "Bekliyor",
  ACTIVE: "Yayında",
  INACTIVE: "Pasif",
  SOLD: "Satıldı",
  REJECTED: "Reddedildi",
  EXPIRED: "Süresi doldu",
  OPEN: "Açık",
  CLOSED: "Kapalı",
  PAID: "Ödendi",
  APPROVED: "Onaylandı",
  CANCELLED: "İptal",
};
const text = (r: Row, k: string) => String(r[k] ?? "");
const keyOf = (r: Row) => String(r.id ?? r.user_id ?? r.slug);
const titleOf = (r: Row) =>
  String(
    r.subject ||
      r.title ||
      r.display_name ||
      r.name ||
      r.buyer_name ||
      r.summary ||
      r.user_name ||
      r.reason ||
      r.comment ||
      r.email ||
      keyOf(r),
  );
async function load(
  id: string,
  q: string,
  page: number,
  status: Filter,
): Promise<{ rows: Row[]; total: number; pages: number }> {
  const p = { q, page, pageSize: 30 };
  const local = (list: Row[]) => {
    const rows = list.filter(
      (r) =>
        !q ||
        Object.values(r).join(" ").toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr")),
    );
    return {
      rows: rows.slice((page - 1) * 30, page * 30),
      total: rows.length,
      pages: Math.ceil(rows.length / 30),
    };
  };
  const pending = status === "PENDING" ? "PENDING" : "ALL";
  switch (id) {
    case "pending":
    case "listings":
      return adminListListings({
        data: { ...p, status, sort: id === "pending" ? "oldest" : "newest", flag: "none" },
      });
    case "reports":
      return adminListReports({
        data: { ...p, status: status === "ALL" ? "ALL" : "OPEN", sort: "newest", kind: "all" },
      });
    case "reviews":
      return adminListReviews({ data: { ...p, rating: 0 } });
    case "users":
      return adminListUsers({ data: { ...p, role: "ALL", state: "all", sort: "newest" } });
    case "orders":
      return adminListCreditOrders({ data: { ...p, status: pending } });
    case "ledger":
      return adminCreditLedger({ data: { ...p, kind: "all" } });
    case "applications":
      return adminListStoreApplications({ data: { ...p, status: pending } });
    case "stores":
      return adminListStores({ data: p });
    case "audit":
      return adminListAudit({ data: p });
    case "categories":
      return local((await adminCategoryTree()).categories);
    case "attributes":
      return local(await adminListAttributes());
    case "pages":
      return local(await adminListPages());
    case "trash":
      return local(await getTrash());
    case "risks":
      return local(await risks());
    case "inbox": {
      const { tickets, staff, replies } = await inbox();
      return local(tickets.map((t) => ({ ...t, staff, replies })));
    }
    default:
      throw new Error("Bölüm bulunamadı.");
  }
}
export default function Desk({ id, term }: { id: string; term: string }) {
  const [q, search] = useState(term),
    [page, turn] = useState(1),
    [selected, pick] = useState(""),
    [filter, setFilter] = useState<Filter>(
      ["pending", "reports", "orders", "applications"].includes(id) ? "PENDING" : "ALL",
    );
  const query = useQuery({
    queryKey: ["studio", id, q, page, filter],
    queryFn: () => load(id, q, page, filter),
  });
  const { rows = [], total = 0, pages = 1 } = query.data ?? {};
  const row = selected === "+" ? {} : (rows.find((r) => keyOf(r) === selected) ?? rows[0]);
  function reset() {
    pick("");
    turn(1);
  }
  const create = ["pages", "categories", "attributes", "stores"].includes(id);
  return (
    <>
      <div className="st-line st-tools">
        <form
          className="st-row"
          onSubmit={(e) => {
            e.preventDefault();
            search(String(new FormData(e.currentTarget).get("q")).trim());
            reset();
          }}
        >
          <input
            name="q"
            defaultValue={term}
            maxLength={120}
            placeholder="Kayıtlarda ara…"
            type="search"
          />
          <button aria-label="Ara">
            <Search size={18} />
          </button>
        </form>
        {["listings", "reports", "orders", "applications"].includes(id) && (
          <select
            aria-label="Durum"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as Filter);
              reset();
            }}
          >
            {(id === "listings"
              ? ["ALL", "PENDING", "ACTIVE", "INACTIVE", "SOLD", "EXPIRED", "REJECTED"]
              : ["ALL", "PENDING"]
            ).map((v) => (
              <option value={v} key={v}>
                {id === "reports" && v === "PENDING" ? "Açık" : statuses[v]}
              </option>
            ))}
          </select>
        )}
        {create && (
          <button className="st-primary" onClick={() => pick("+")}>
            <Plus size={16} /> Yeni kayıt
          </button>
        )}
      </div>
      {id === "risks" && (
        <p>
          En yeni 300 eşleşme içinde öncelik puanı gösterilir. Aynı açıklama 15, aynı kapak adresi
          20, düşük fiyat 15, yoğun paylaşım 15, açık şikâyetler 35 puandır. Otomatik yaptırım
          uygulanmaz.
        </p>
      )}
      {!query.data ? (
        <State query={query} />
      ) : (
        <Split
          selected={!!selected}
          back={() => pick("")}
          list={
            <>
              <div className="st-line">
                <strong>{fmt(total)} kayıt</strong>
                <div className="st-row">
                  <button
                    aria-label="Önceki"
                    disabled={page <= 1}
                    onClick={() => {
                      turn(page - 1);
                      pick("");
                    }}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  {page} / {pages || 1}
                  <button
                    aria-label="Sonraki"
                    disabled={page >= pages}
                    onClick={() => {
                      turn(page + 1);
                      pick("");
                    }}
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>
              {rows.map((r) => {
                const tag = text(r, "status");
                const img = text(r, "cover") || text(r, "avatar_url");
                return (
                  <button
                    className="st-entry"
                    key={keyOf(r)}
                    aria-pressed={row === r}
                    onClick={() => pick(keyOf(r))}
                  >
                    {img ? (
                      <img loading="lazy" src={img} alt="" />
                    ) : (
                      <span>
                        {text(r, "score") || titleOf(r).slice(0, 2).toLocaleUpperCase("tr")}
                      </span>
                    )}
                    <div>
                      <strong>{titleOf(r)}</strong>
                      <small>
                        {[
                          text(r, "listing_no") && "#" + r.listing_no,
                          text(r, "email") ||
                            text(r, "city") ||
                            text(r, "category") ||
                            text(r, "reason") ||
                            text(r, "type") ||
                            text(r, "admin_name") ||
                            text(r, "slug"),
                          r.price != null
                            ? fmt(Number(r.price)) + " " + (r.currency || "₺")
                            : text(r, "amount"),
                        ]
                          .filter(Boolean)
                          .join(" · ") || keyOf(r)}
                      </small>
                    </div>
                    {tag && <em>{statuses[tag] || tag}</em>}
                  </button>
                );
              })}
              {!rows.length && <p className="st-empty">Eşleşen kayıt yok.</p>}
            </>
          }
        >
          {row ? (
            <Inspector key={keyOf(row)} id={id} r={row} done={() => pick("")} />
          ) : (
            <div className="st-empty">Gösterilecek kayıt yok.</div>
          )}
        </Split>
      )}
    </>
  );
}
const names: Record<string, string> = {
  ip: "IP adresi",
  ua: "Cihaz",
  who: "Taraf",
  at: "Gönderim",
  reported: "Şikâyet edilen",
  id: "Kimlik",
  listing_no: "İlan no",
  status: "Durum",
  seller_name: "Satıcı",
  listing_title: "İlan",
  reporter_name: "Bildiren",
  reason: "Gerekçe",
  reasons: "Sinyaller",
  details: "Açıklama",
  rating: "Puan",
  comment: "Yorum",
  email: "E-posta",
  phone: "Telefon",
  city: "Şehir",
  user_id: "Üye no",
  created_at: "Tarih",
  date: "Tarih",
  updated_at: "Güncelleme",
  last_seen_at: "Son ziyaret",
  price: "Tutar",
  credits: "Kredi",
  amount: "Miktar",
  sku: "Paket",
  buyer_email: "Alıcı",
  applicant_name: "Başvuran",
  description: "Açıklama",
  note: "Not",
  admin_name: "Yönetici",
  target_id: "Hedef",
  action: "İşlem",
  type: "Tür",
  category: "Konu",
  category_name: "Kategori",
  plan: "Plan",
  owner_name: "Sahibi",
  score: "Risk / 100",
  ban_reason: "Engel nedeni",
  body: "İçerik",
  text: "Mesaj",
  title: "Başlık",
  summary: "Özet",
  ip_address: "IP",
  user_agent: "Cihaz",
  expires_at: "Bitiş",
  sender_name: "Gönderen",
  content: "Metin",
  listing_id: "İlan kimliği",
  reviewer_name: "Yazan",
  seller_id: "Satıcı no",
  district: "İlçe",
  view_count: "Görüntüleme",
  slug: "Adres",
  scope: "Yetki",
  role: "Rol",
  message: "Mesaj",
};
function Facts({ r }: { r: Row }) {
  return (
    <dl>
      {Object.entries(r)
        .filter(([k, v]) => names[k] && v != null && typeof v !== "object" && v !== "")
        .map(([k, v]) => (
          <div key={k}>
            <dt>{names[k]}</dt>
            <dd>
              {k.endsWith("_at") || k === "date"
                ? date(String(v))
                : statuses[String(v)] || String(v)}
            </dd>
          </div>
        ))}
    </dl>
  );
}
function Inspector({ id, r, done }: { id: string; r: Row; done: () => void }) {
  const { scope } = useContext(Session);
  const item = keyOf(r),
    status = text(r, "status"),
    [reason, note] = useState(""),
    [plan, setPlan] = useState<"BASIC" | "PRO" | "PREMIUM">((r.plan as "BASIC") || "BASIC");
  const { act, busy } = useAction();
  const [assigned, assign] = useState(text(r, "assigned")),
    [stage, setStage] = useState<"İşlemde" | "Yanıtlandı" | "Kapalı">("Yanıtlandı");
  if (["listings", "risks", "pending", "trash"].includes(id))
    return <Listing id={item} r={r} trash={id === "trash"} />;
  if (id === "users") return <Person userId={item} />;
  const select = (
    <label>
      Plan
      <select value={plan} onChange={(e) => setPlan(e.target.value as typeof plan)}>
        {["BASIC", "PRO", "PREMIUM"].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </label>
  );
  if (["stores", "pages", "categories", "attributes"].includes(id)) {
    const edit = !!r.id || !!r.slug;
    return (
      <form
        className="st-form"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget),
            v = (k: string) => String(f.get(k) ?? "").trim(),
            name = v("name"),
            slug = v("slug"),
            key = edit ? item : undefined;
          act(async () => {
            if (id === "pages")
              await adminSavePage({
                data: { originalSlug: key, slug, title: name, body: v("body") },
              });
            if (id === "stores")
              await adminSaveStore({
                data: {
                  id: key,
                  owner: v("owner") || undefined,
                  name,
                  slug,
                  plan,
                  description: v("description"),
                  phone: v("phone"),
                  city: v("city"),
                  attachListings: f.has("attach"),
                },
              });
            if (id === "attributes")
              await adminSaveAttribute({
                data: {
                  id: key,
                  name,
                  type: v("type") as "SELECT",
                  unit: v("unit"),
                  options: v("options").split("\n").filter(Boolean),
                  migrateValues: true,
                },
              });
            if (id === "categories") {
              if (edit)
                await adminUpdateCategory({
                  data: { id: item, name, slug, icon: v("icon") || null },
                });
              else
                await adminCreateCategories({
                  data: { names: [name], parentId: v("parent") || null },
                });
            }
            done();
          }, "Değişiklik kaydedilsin mi?");
        }}
      >
        <h2>{edit ? titleOf(r) : "Yeni kayıt"}</h2>
        <label>
          Başlık
          <input required name="name" defaultValue={text(r, "title") || text(r, "name")} />
        </label>
        {(id === "pages" || id === "stores" || (id === "categories" && edit)) && (
          <label>
            Adres kısa adı
            <input name="slug" defaultValue={text(r, "slug")} />
          </label>
        )}
        {id === "categories" && (
          <>
            <label>
              {edit ? "Simge" : "Üst kategori kimliği"}
              <input name={edit ? "icon" : "parent"} defaultValue={text(r, "icon")} />
            </label>
            {edit && <small>Kategori kimliği · {item}</small>}
          </>
        )}
        {id === "attributes" && (
          <>
            <label>
              Tür
              <select name="type" defaultValue={text(r, "type")}>
                {["SELECT", "MULTI", "NUMBER", "TEXT", "BOOLEAN"].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label>
              Birim
              <input name="unit" defaultValue={text(r, "unit")} />
            </label>
            <label>
              Seçenekler · her satıra bir tane
              <textarea name="options" defaultValue={(r.options as string[] | null)?.join("\n")} />
            </label>
          </>
        )}
        {id === "pages" && (
          <label>
            İçerik
            <textarea rows={16} name="body" defaultValue={text(r, "body")} />
          </label>
        )}
        {id === "stores" && (
          <>
            {!edit && (
              <label>
                Sahip e-postası veya kullanıcı kimliği
                <input name="owner" required />
              </label>
            )}
            {select}
            {["description", "phone", "city"].map((k) => (
              <label key={k}>
                {names[k]}
                <input name={k} defaultValue={text(r, k)} />
              </label>
            ))}
            <label>
              <input type="checkbox" name="attach" /> Sahibinin ilanlarını bağla
            </label>
          </>
        )}
        <button disabled={busy} className="st-primary">
          Kaydet
        </button>
        {edit && (
          <button
            className="st-danger"
            type="button"
            disabled={busy}
            onClick={() =>
              act(
                async () => {
                  if (id === "pages") await adminDeletePage({ data: { slug: item } });
                  if (id === "categories") await adminDeleteCategory({ data: { id: item } });
                  if (id === "attributes") await adminDeleteAttribute({ data: { id: item } });
                  if (id === "stores") await adminDeleteStore({ data: { id: item } });
                  done();
                },
                titleOf(r) + " kalıcı olarak silinsin mi?",
              )
            }
          >
            Kaydı sil
          </button>
        )}
      </form>
    );
  }
  return (
    <fieldset disabled={busy} className="st-form">
      <h2>{titleOf(r)}</h2>
      <Facts r={r} />
      {(r.messages as Row[] | undefined)?.map((m, i) => (
        <Facts r={m} key={i} />
      ))}
      {id === "inbox" && (
        <>
          {(r.thread as Row[]).map((m, i) => (
            <blockquote key={i}>
              <small>
                {text(m, "who")} · {date(text(m, "time"))}
              </small>
              <p>{text(m, "text")}</p>
            </blockquote>
          ))}
          <label>
            Sorumlu
            <select value={assigned} onChange={(e) => assign(e.target.value)}>
              <option value="">Atanmamış</option>
              {(r.staff as Row[]).map((s) => (
                <option key={keyOf(s)} value={keyOf(s)}>
                  {text(s, "name")}
                </option>
              ))}
            </select>
          </label>
          <label>
            Sonuç
            <select value={stage} onChange={(e) => setStage(e.target.value as typeof stage)}>
              {["İşlemde", "Yanıtlandı", "Kapalı"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <div className="st-row">
            {(r.replies as string[]).map((s, i) => (
              <button key={i} onClick={() => note(s)}>
                {s.slice(0, 40)}
              </button>
            ))}
          </div>
        </>
      )}
      {["inbox", "orders", "applications", "reviews", "reports"].includes(id) && (
        <label>
          {id === "inbox" ? "Üyeye yanıt" : "Karar notu"}
          <textarea value={reason} onChange={(e) => note(e.target.value)} />
        </label>
      )}
      {id === "inbox" && (
        <button
          className="st-primary"
          disabled={stage === "Yanıtlandı" && !reason.trim()}
          onClick={() =>
            act(
              async () => {
                await reply({ data: { id: item, assigned, status: stage, text: reason } });
                note("");
              },
              reason ? "Yanıt üyeye gönderilsin mi?" : undefined,
            )
          }
        >
          Talebi güncelle
        </button>
      )}
      {id === "reports" && (
        <div className="st-row">
          {[false, true].map((takeDownListing) => (
            <button
              hidden={takeDownListing && (!r.listing_id || status === "CLOSED")}
              key={String(takeDownListing)}
              onClick={() =>
                act(
                  () =>
                    adminResolveReports({
                      data: {
                        ids: [item],
                        note: reason,
                        status: status === "OPEN" ? "CLOSED" : "OPEN",
                        takeDownListing,
                      },
                    }),
                  takeDownListing ? "İlan yayından kaldırılsın mı?" : undefined,
                )
              }
            >
              {takeDownListing
                ? "İlanı kaldır ve kapat"
                : status === "OPEN"
                  ? "Kapat"
                  : "Yeniden aç"}
            </button>
          ))}
        </div>
      )}
      {id === "reviews" && (
        <button
          className="st-danger"
          onClick={() =>
            act(
              () => adminDeleteReviews({ data: { ids: [item], reason } }),
              "Yorum kalıcı olarak silinsin mi?",
            )
          }
        >
          Yorumu sil
        </button>
      )}
      {id === "applications" && status === "PENDING" && (
        <>
          {select}
          <div className="st-row">
            {(["approve", "reject"] as const).map((action) => (
              <button
                key={action}
                onClick={() =>
                  act(
                    () =>
                      adminResolveStoreApplication({
                        data: { id: item, action, plan, note: reason },
                      }),
                    "Başvuru sonuçlandırılsın mı?",
                  )
                }
              >
                {action === "approve" ? "Mağaza aç" : "Reddet"}
              </button>
            ))}
          </div>
        </>
      )}
      {id === "orders" && status === "PAID" && (
        <>
          {r.invoice ? (
            <p>Fatura no · {text(r, "invoice")}</p>
          ) : (
            <form
              className="st-form"
              onSubmit={(e) => {
                e.preventDefault();
                const number = String(new FormData(e.currentTarget).get("number"));
                act(
                  () => invoiceNumber({ data: { id: item, number } }),
                  "Fatura numarası siparişe bağlansın mı?",
                );
              }}
            >
              <label>
                Kesilmiş fatura numarası
                <input name="number" required minLength={2} />
              </label>
              <button>Fatura numarasını kaydet</button>
            </form>
          )}
          {scope === "owner" && <button onClick={() => go("refund", item)}>İade kaydı aç</button>}
        </>
      )}
      {id === "orders" && status === "PENDING" && (
        <div className="st-row">
          {(["PAID", "REJECTED"] as const).map((s) => (
            <button
              key={s}
              onClick={() =>
                act(
                  () => adminResolveCreditOrder({ data: { id: item, status: s, reason } }),
                  s === "PAID"
                    ? r.price +
                        " TL hesaba geçti mi? " +
                        (Number(r.credits)
                          ? r.credits + " kredi yüklenecek."
                          : "Mağaza aboneliği başlayacak.")
                    : "Talep reddedilsin mi?",
                )
              }
            >
              {s === "PAID" ? "Ödemeyi onayla" : "Reddet"}
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}
function Listing({ id, r, trash }: { id: string; r: Row; trash: boolean }) {
  const q = useQuery({
    queryKey: ["studio", "detail", id],
    queryFn: () => adminListingDetail({ data: { id } }),
  });
  const [photo, view] = useState(0),
    [reason, note] = useState(""),
    [days, duration] = useState(7),
    [category, move] = useState("");
  const { act, busy } = useAction();
  const { scope } = useContext(Session);
  if (!q.data) return <State query={q} />;
  const l = q.data.listing;
  const buttons = {
    approve: "Onayla",
    reject: "Reddet",
    activate: "Yayınla",
    deactivate: "Yayından al",
    sold: "Satıldı",
    extend: "Uzat",
    feature: "Vitrine al",
    unfeature: "Vitrinden çıkar",
    move: "Taşı",
    delete: "Kalıcı sil",
  };
  type Action = keyof typeof buttons;
  const run = (action: Action) => (
    <button
      key={action}
      className={
        action === "approve"
          ? "st-primary"
          : action === "delete" || action === "reject"
            ? "st-danger"
            : ""
      }
      onClick={() =>
        act(
          () =>
            adminListingsAction({
              data: {
                ids: [id],
                action,
                reason,
                days,
                categoryId: category || undefined,
                notify: true,
                reviewedAt: l.updated_at,
                pendingOnly: l.status === "PENDING",
                requestId: crypto.randomUUID(),
              },
            }),
          "#" + l.listing_no + " · " + buttons[action] + " işlemi uygulansın mı?",
        )
      }
    >
      {buttons[action]}
    </button>
  );
  return (
    <fieldset className="st-form" disabled={busy}>
      <small>
        #{l.listing_no} · {statuses[l.status]} · {l.category_name}
      </small>
      <h2>{l.title}</h2>
      {r.reasons != null && (
        <blockquote>
          {text(r, "reasons")} · {text(r, "score")}/100
        </blockquote>
      )}
      {l.images.length > 0 && (
        <>
          <a href={l.images[photo]} target="_blank" rel="noreferrer">
            <img alt={l.title} className="st-photo" src={l.images[photo]} />
          </a>
          <div className="st-row">
            {l.images.map((src, i) => (
              <button key={i} aria-pressed={photo === i} onClick={() => view(i)}>
                <img alt={"Fotoğraf " + (i + 1)} width={44} src={src} />
              </button>
            ))}
          </div>
        </>
      )}
      <div className="st-line">
        <h2>
          {fmt(l.price)} {l.currency}
        </h2>
        <span>
          {l.city} · {l.district}
        </span>
      </div>
      <p>{l.description}</p>
      <div className="st-row">
        <em>{l.view_count} görüntüleme</em>
        <em>{l.phone_reveals} telefon gösterimi</em>
        <em>{l.conversations} konuşma</em>
      </div>
      <dl>
        {Object.entries(l.attrs).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{String(v)}</dd>
          </div>
        ))}
      </dl>
      {!trash && (
        <details>
          <summary>İlanı düzenle</summary>
          <form
            className="st-form"
            key={l.updated_at}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget),
                v = (k: string) => String(form.get(k));
              act(
                () =>
                  adminUpdateListing({
                    data: {
                      id,
                      title: v("title"),
                      description: v("description"),
                      city: v("city"),
                      district: v("district"),
                      price: Number(v("price")),
                      currency: v("currency") as "TRY",
                    },
                  }),
                "İlan içeriği değiştirilsin mi?",
              );
            }}
          >
            <label>
              Başlık
              <input name="title" defaultValue={l.title} />
            </label>
            <label>
              Açıklama
              <textarea name="description" defaultValue={l.description} />
            </label>
            <div className="st-fields">
              <label>
                Fiyat
                <input type="number" name="price" step="any" min="1" defaultValue={l.price} />
              </label>
              <label>
                Para birimi
                <select name="currency" defaultValue={l.currency}>
                  {["TRY", "EUR", "USD"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                Şehir
                <input name="city" defaultValue={l.city ?? ""} />
              </label>
              <label>
                İlçe
                <input name="district" defaultValue={l.district ?? ""} />
              </label>
            </div>
            <button>İlanı kaydet</button>
          </form>
        </details>
      )}
      <button disabled={scope !== "owner"} onClick={() => go("users", l.user_id)}>
        {l.seller_name} ↗
      </button>
      <label>
        Gerekçe
        <textarea value={reason} onChange={(e) => note(e.target.value)} />
      </label>
      {trash ? (
        <div className="st-row">
          <button
            onClick={() =>
              act(() => archive({ data: { id, restore: true, reason: "Geri yüklendi" } }))
            }
          >
            Pasif olarak geri yükle
          </button>
          {run("delete")}
        </div>
      ) : (
        <>
          <div className="st-row">
            {l.status === "PENDING" ? (
              <>
                {run("approve")}
                {run("reject")}
              </>
            ) : l.status === "ACTIVE" ? (
              <>
                {run("deactivate")}
                {run("sold")}
              </>
            ) : (
              run("activate")
            )}
            <button
              onClick={() =>
                act(
                  () => archive({ data: { id, restore: false, reason } }),
                  "İlan çöp kutusuna taşınsın mı?",
                )
              }
            >
              Çöpe taşı
            </button>
          </div>
          <details>
            <summary>Yayın süresi, vitrin ve kategori</summary>
            <label>
              Gün
              <input type="number" value={days} onChange={(e) => duration(+e.target.value)} />
            </label>
            <div className="st-row">
              {run("extend")}
              {run("feature")}
              {run("unfeature")}
            </div>
            <label>
              Kategori kimliği
              <input value={category} onChange={(e) => move(e.target.value)} />
            </label>
            {run("move")}
          </details>
        </>
      )}
    </fieldset>
  );
}
function Person({ userId }: { userId: string }) {
  const query = useQuery({
    queryKey: ["studio", "person", userId],
    queryFn: () => adminUserDetail({ data: { userId } }),
  });
  const { scope } = useContext(Session),
    { act, busy } = useAction();
  const [reason, note] = useState(""),
    [amount, num] = useState(1),
    [banDays, setDays] = useState(""),
    [role, setRole] = useState(""),
    [password, setPass] = useState("");
  if (!query.data) return <State query={query} />;
  const d = query.data,
    u = d.user;
  return (
    <fieldset disabled={busy} className="st-form">
      <small>{userId}</small>
      <h2>{u.display_name}</h2>
      {scope !== "support" && <strong>{d.credits} kredi</strong>}
      <Facts r={u} />
      {Object.entries({
        İlanlar: d.listings,
        Şikâyetler: d.reportsAgainst,
        Yorumlar: d.reviews,
        Oturumlar: d.sessions,
        Krediler: d.creditLedger,
        Geçmiş: d.log,
      }).map(
        ([s, rows]) =>
          rows.length > 0 && (
            <details key={s}>
              <summary>
                {s} · {rows.length}
              </summary>
              {rows.map((r, i) => (
                <div key={i}>
                  <Facts r={r} />
                  {s === "Oturumlar" && scope === "owner" && (
                    <button
                      onClick={() =>
                        act(
                          () => adminRevokeSessions({ data: { userId, sessionId: text(r, "id") } }),
                          "Bu oturum kapatılsın mı?",
                        )
                      }
                    >
                      Oturumu kapat
                    </button>
                  )}
                  {s === "İlanlar" && scope === "owner" && (
                    <button onClick={() => go("listings", text(r, "listing_no"))}>
                      İlanı incele ↗
                    </button>
                  )}
                </div>
              ))}
            </details>
          ),
      )}
      {permitted(scope, "support") && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const message = String(new FormData(e.currentTarget).get("note"));
            act(() => adminSetUserNote({ data: { userId, note: message } }));
          }}
        >
          <label>
            İç not
            <textarea name="note" defaultValue={u.admin_note ?? ""} />
          </label>
          <button>Notu kaydet</button>
        </form>
      )}
      <label>
        Gerekçe veya uyarı metni
        <textarea value={reason} onChange={(e) => note(e.target.value)} />
      </label>
      {permitted(scope, "support") && (
        <button
          onClick={() =>
            act(
              () =>
                adminNotifyUser({ data: { userId, title: "Hesabınız hakkında", body: reason } }),
              "Üyeye uyarı gönderilsin mi?",
            )
          }
        >
          Uyarı gönder
        </button>
      )}
      {permitted(scope, "finance") && (
        <div className="st-row">
          <label>
            Kredi değişimi
            <input type="number" value={amount} onChange={(e) => num(+e.target.value)} />
          </label>
          <button
            onClick={() =>
              act(
                () => adminGrantCredits({ data: { userId, amount, reason } }),
                amount + " kredi değişikliği onaylansın mı?",
              )
            }
          >
            Bakiyeyi güncelle
          </button>
        </div>
      )}
      {scope === "owner" && (
        <>
          <div className="st-row">
            {u.email && !u.email_verified && (
              <button
                onClick={() =>
                  act(
                    () => adminVerifyEmail({ data: { userId } }),
                    u.email + " adresinin üyeye ait olduğu bağımsız olarak doğrulandı mı?",
                  )
                }
              >
                E-postayı doğrulanmış işaretle
              </button>
            )}
            <button onClick={() => go("restriction", userId)}>Süreli kısıtla</button>
            <button onClick={() => go("limit", userId)}>Özel kota</button>
            <button
              onClick={() =>
                act(() => adminRevokeSessions({ data: { userId } }), "Tüm oturumlar kapatılsın mı?")
              }
            >
              Oturumları kapat
            </button>
            {!u.banned_at && (
              <label>
                Engel süresi
                <select value={banDays} onChange={(e) => setDays(e.target.value)}>
                  <option value="">Süresiz</option>
                  {[1, 3, 7, 14, 30, 90].map((n) => (
                    <option value={n} key={n}>
                      {n} gün
                    </option>
                  ))}
                </select>
              </label>
            )}
            {u.ban_until && (
              <small>Bitiş · {date(u.ban_until)} · İlk bakım çalışmasında kaldırılır.</small>
            )}
            {u.banned_at ? (
              <button
                onClick={() =>
                  act(
                    () => adminUnbanUser({ data: { userId, restoreListings: false } }),
                    "Engel kaldırılsın mı?",
                  )
                }
              >
                Engeli kaldır
              </button>
            ) : (
              <button
                className="st-danger"
                onClick={() =>
                  act(
                    () =>
                      adminBanUser({
                        data: { userId, reason, days: Number(banDays) || undefined },
                      }),
                    "Üye " +
                      (banDays ? banDays + " gün" : "süresiz") +
                      " engellensin mi? Engel kalktığında ilanlar pasif kalacak.",
                  )
                }
              >
                Engelle
              </button>
            )}
            {u.deletion_requested_at && (
              <button
                onClick={() =>
                  act(
                    () => adminCancelUserDeletion({ data: { userId } }),
                    "Kapanış iptal edilsin mi?",
                  )
                }
              >
                Kapanışı iptal et
              </button>
            )}
          </div>
          <details>
            <summary>Üye bilgilerini düzenle</summary>
            <form
              className="st-form"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget),
                  v = (k: string) => String(f.get(k));
                act(
                  () =>
                    adminUpdateUser({
                      data: {
                        userId,
                        display_name: v("display_name"),
                        city: v("city"),
                        district: v("district"),
                        phone: v("phone"),
                        bio: v("bio"),
                      },
                    }),
                  "Üye bilgileri güncellensin mi?",
                );
              }}
            >
              {(["display_name", "phone", "city", "district", "bio"] as const).map((k) => (
                <label key={k}>
                  {k === "display_name" ? "Görünen ad" : k === "bio" ? "Biyografi" : names[k]}
                  <input name={k} defaultValue={u[k] ?? ""} />
                </label>
              ))}
              <button>Kaydet</button>
            </form>
          </details>
          <details>
            <summary>Yönetim yetkisi</summary>
            <label>
              Yeni rol
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">Seçin</option>
                <option value="USER">Üye</option>
                {scopes.map((s) => (
                  <option key={s} value={s}>
                    {scopeNames[s]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Yönetici parolanız
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPass(e.target.value)}
              />
            </label>
            <button
              disabled={!role}
              onClick={() =>
                act(async () => {
                  await adminSetUserRole({
                    data: {
                      userId,
                      role: role === "USER" ? "USER" : "ADMIN",
                      scope: role === "USER" ? undefined : (role as Scope),
                      password,
                    },
                  });
                  setPass("");
                }, "Hesap yetkisi değişsin mi?")
              }
            >
              Yetkiyi kaydet
            </button>
          </details>
        </>
      )}
    </fieldset>
  );
}
