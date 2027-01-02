import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  Plus,
  Check,
  SlidersHorizontal,
  LayoutGrid,
  Rows3,
  ImageOff,
  ClipboardCheck,
  Timer,
  FolderTree,
  Trash2,
  StickyNote,
  Send,
  Wallet,
  ShieldCheck,
  Monitor,
  Ban,
  MailCheck,
  UserRoundX,
} from "lucide-react";
import {
  adminListListings,
  adminListingDetail,
  adminUpdateListing,
  adminListingsAction,
} from "@/lib/server/admin/listings";
import * as members from "@/lib/server/admin/users";
import * as business from "@/lib/server/admin/business";
import * as moderation from "@/lib/server/admin/moderation";
import * as catalog from "@/lib/server/admin/categories";
import * as attributes from "@/lib/server/admin/attributes";
import * as content from "@/lib/server/admin/content";
import { risks, getTrash, archive, inbox, reply, invoiceNumber } from "@/lib/server/studio";
import { permitted, scopeNames, type Scope } from "@/lib/admin-access";
import { rootKey, fold, date, number, money, badgeNames, pages, type Board } from "./core";
import { useSpace, useTask } from "./session";
import { Select, Empty, Face, Tag, Wait, Table } from "./widgets";
import { ListingPreview, MemberPreview } from "./RecordPreview";
import { Actions, Block, EditForm, RecordDialog, RecordView } from "./Record";
import { Field, Details, Save, Facts, Tick, type Row } from "./forms";

const str = (r: Row, k: string) => String(r[k] ?? "");
const options = (...list: string[]) => Object.fromEntries(list.map((k) => [k, badgeNames[k] || k]));
const filters: Partial<Record<Board, Record<string, string>>> = {
  listings: options("ALL", "PENDING", "ACTIVE", "INACTIVE", "SOLD", "REJECTED", "EXPIRED"),
  applications: options("PENDING", "ALL", "APPROVED", "REJECTED"),
  orders: options("PENDING", "ALL", "PAID", "REJECTED", "CANCELLED"),
  reports: options("OPEN", "ALL", "CLOSED"),
  reviews: {
    "0": "Tüm puanlar",
    1: "1 yıldız",
    2: "2 yıldız",
    3: "3 yıldız",
    4: "4 yıldız",
    5: "5 yıldız",
  },
  users: {
    all: "Tüm üyeler",
    active: "Aktif",
    banned: "Engelli",
    closing: "Kapanacak",
    unverified: "Doğrulanmamış",
    store: "Mağaza",
    no_phone: "Telefonsuz",
  },
  inbox: options("ALL", "Yeni", "İşlemde", "Yanıtlandı", "Kapalı"),
};
const extras: Partial<Record<Board, Record<string, string>>> = {
  listings: {
    none: "Tüm ilanlar",
    featured: "Vitrinde",
    reported: "Şikâyetli",
    no_photo: "Fotoğrafsız",
  },
  reports: { all: "Tüm konular", listing: "İlan", conversation: "Mesaj" },
  users: options("ALL", "ADMIN", "USER"),
};
const size = 24;
type Box = Awaited<ReturnType<typeof inbox>>;
type Result = { rows: Row[]; total: number; pages: number; box?: Box; tree?: Row[] };
type Data<T extends (input: never) => unknown> = Parameters<T>[0] extends { data: infer D }
  ? D
  : never;
async function load(
  key: Board,
  q: string,
  page: number,
  status: string,
  extra: string,
  sort: string,
): Promise<Result> {
  const base = { q, page, pageSize: size };
  let rows: Row[] = [],
    box: Box | undefined,
    tree: Row[] | undefined;
  switch (key) {
    case "listings":
    case "pending":
      return adminListListings({
        data: {
          ...base,
          status: key === "pending" ? "PENDING" : status,
          flag: extra || "none",
          sort,
        } as Data<typeof adminListListings>,
      });
    case "users":
      return members.adminListUsers({
        data: { ...base, state: status, role: extra, sort } as Data<typeof members.adminListUsers>,
      });
    case "applications":
      return business.adminListStoreApplications({
        data: { ...base, status } as Data<typeof business.adminListStoreApplications>,
      });
    case "stores":
      return business.adminListStores({ data: base });
    case "orders":
      return business.adminListCreditOrders({
        data: { ...base, status } as Data<typeof business.adminListCreditOrders>,
      });
    case "ledger":
      return business.adminCreditLedger({ data: { ...base, kind: "all" } });
    case "reviews":
      return moderation.adminListReviews({ data: { ...base, rating: +status } });
    case "reports":
      return moderation.adminListReports({
        data: { ...base, status, kind: extra, sort } as Data<typeof moderation.adminListReports>,
      });
    case "audit":
      return content.adminListAudit({ data: base });
    case "trash":
      rows = await getTrash();
      break;
    case "risks":
      rows = await risks();
      break;
    case "inbox":
      box = await inbox();
      rows = box.tickets.filter((r) => status === "ALL" || r.status === status);
      break;
    case "categories":
      tree = (await catalog.adminCategoryTree()).categories;
      rows = tree;
      break;
    case "attributes":
      rows = await attributes.adminListAttributes();
      break;
    case "pages":
      rows = await content.adminListPages();
      break;
  }
  if (q) rows = rows.filter((row) => fold(JSON.stringify(Object.values(row))).includes(fold(q)));
  return {
    rows: rows.slice((page - 1) * size, page * size),
    total: rows.length,
    pages: Math.max(1, Math.ceil(rows.length / size)),
    box,
    tree,
  };
}
const heads: Record<Board, string[]> = {
  listings: ["İlan", "Satıcı", "Fiyat"],
  pending: ["İlan", "Satıcı", "Fiyat"],
  users: ["Üye", "Şehir", "İlan"],
  orders: ["Alıcı", "Paket", "Tutar"],
  ledger: ["Üye", "Açıklama", "Kredi"],
  applications: ["Mağaza", "Başvuran", "Şehir"],
  stores: ["Mağaza", "Sahibi", "İlan"],
  reviews: ["Yorum", "Satıcı", "Puan"],
  reports: ["Bildirim", "Bildiren", "İlan no"],
  inbox: ["Konu", "Sorumlu", "Mesaj"],
  audit: ["İşlem", "Yönetici", "Hedef"],
  trash: ["İlan", "Gerekçe", ""],
  risks: ["İlan", "Sinyaller", "Risk"],
  attributes: ["Özellik", "Birim", "Kategori"],
  categories: ["Kategori", "Yayında", "Toplam"],
  pages: ["Sayfa", "Karakter", ""],
};
function describe(key: Board, r: Row, result: Result) {
  const t = (k: string) => str(r, k);
  const id = t("id") || t("user_id") || t("slug");
  const info: Record<Board, string[]> = {
    listings: [
      t("title"),
      "#" + t("listing_no") + " · " + t("city"),
      t("seller_name"),
      money(+t("price"), t("currency")),
    ],
    pending: [],
    users: [
      t("display_name"),
      t("email"),
      t("city"),
      t("listing_count"),
      r.banned_at ? "Engelli" : t("role"),
    ],
    orders: [t("buyer_name"), t("buyer_email"), t("credits") + " kredi", money(+t("price"))],
    ledger: [t("user_name"), id, t("reason"), t("amount")],
    applications: [t("name"), t("applicant_email"), t("applicant_name"), t("city")],
    stores: [t("name"), t("city"), t("owner_name"), t("listing_count"), t("plan")],
    reviews: [
      t("comment") || t("listing_title"),
      t("reviewer_name"),
      t("seller_name"),
      "★ " + t("rating"),
    ],
    reports: [
      t("reason"),
      t("listing_title") || t("reported_user_name"),
      t("reporter_name"),
      t("listing_no"),
    ],
    inbox: [
      t("subject"),
      t("category"),
      result.box?.staff.find((s) => s.id === r.assigned)?.name || "Atanmadı",
      String((r.thread as unknown[])?.length),
    ],
    audit: [t("summary") || t("action"), t("action"), t("admin_name"), t("target_type")],
    trash: [t("title"), id, t("reason"), ""],
    risks: [t("title"), "#" + t("listing_no"), t("signals") || t("reasons"), t("score")],
    attributes: [t("name"), t("type"), t("unit"), t("categories")],
    categories: [
      t("name"),
      (result.tree?.find((c) => c.id === r.parent_id)?.name as string) || "Ana kategori",
      t("live"),
      t("listings"),
    ],
    pages: [t("title"), "/" + t("slug"), t("length"), ""],
  };
  const [title, sub, mid, end, tag] = info[key === "pending" ? "listings" : key];
  return {
    title: title || "Kayıt",
    sub,
    mid,
    end,
    tag: tag || t("status"),
    id,
    time: t("created_at") || t("date"),
    image: t("cover") || t("avatar_url") || t("applicant_avatar"),
  };
}
export default function Manager({ page, term }: { page: Board; term: string }) {
  const { scope } = useSpace(),
    queue = page === "pending",
    ads = queue || page === "listings";
  const [grid, layout] = useState(queue),
    [pos, go] = useState(1),
    [selection, set] = useState<Row | null>();
  const [input, type] = useState(term),
    [q, search] = useState(term);
  const choices = filters[page],
    other = extras[page];
  const [status, filter] = useState(Object.keys(choices ?? {})[0] ?? ""),
    [extra, refine] = useState(Object.keys(other ?? {})[0] ?? ""),
    [sort, order] = useState(queue ? "oldest" : "newest");
  useEffect(() => {
    const timer = setTimeout(() => {
      search(input.trim());
      go(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [input]);
  const query = useQuery({
    queryKey: [rootKey, page, scope, q, pos, status, extra, sort],
    queryFn: () => load(page, q, pos, status, extra, sort),
  });
  const data = query.data;
  useEffect(() => {
    if (data && pos > data.pages) go(data.pages);
  }, [pos, data]);
  // A dashboard or report link can name an exact listing. Never open a fuzzy title match.
  const focus =
    selection === undefined && ads && term && q === term
      ? data?.rows.find((row) => String(row.listing_no) === term)
      : selection;
  const [first, middle, last] = heads[page],
    close = () => set(null);
  const sortBy: Record<string, string> = { newest: "En yeni", oldest: "En eski" };
  if (ads)
    Object.assign(sortBy, {
      views: "Çok görüntülenen",
      price_desc: "Fiyat azalan",
      price_asc: "Fiyat artan",
      expires: "Süresi dolacak",
    });
  if (page === "users")
    Object.assign(sortBy, { last_seen: "Son görülme", name: "Ada göre", listings: "İlan sayısı" });
  return (
    <div className="sky-stack">
      {page === "orders" && <Receipts />}
      <div className="sky-toolbar">
        <label className="sky-filter">
          <Search />
          <input
            aria-label="Kayıt ara"
            type="search"
            value={input}
            onChange={(e) => type(e.target.value)}
            placeholder={ads ? "Başlık, ilan no veya satıcı" : "Kayıtlarda ara"}
            maxLength={120}
          />
        </label>
        {choices && (
          <Select
            label="Durum"
            value={status}
            choices={choices}
            change={(v) => {
              filter(v);
              go(1);
            }}
          />
        )}
        {other && (
          <Select
            label="Filtre"
            value={extra}
            choices={other}
            change={(v) => {
              refine(v);
              go(1);
            }}
          />
        )}
        {(ads || page === "users" || page === "reports") && (
          <Select
            label="Sırala"
            value={sort}
            choices={sortBy}
            change={(v) => {
              order(v);
              go(1);
            }}
          />
        )}
        {ads && (
          <button
            className="sky-btn"
            onClick={() => layout(!grid)}
            aria-label={grid ? "Liste görünümü" : "Galeri görünümü"}
          >
            {grid ? <Rows3 /> : <LayoutGrid />}
          </button>
        )}
        {["categories", "attributes", "pages", "stores"].includes(page) && (
          <button className="sky-btn fill" onClick={() => set({})}>
            <Plus />
            Yeni ekle
          </button>
        )}
      </div>
      {!data ? (
        <Wait query={query} />
      ) : (
        <>
          <div className="sky-list-summary">
            <span>
              <SlidersHorizontal /> {number(data.total)} kayıt
            </span>
            <small>
              {pos} / {data.pages}
            </small>
          </div>
          {!data.total ? (
            <div className="sky-sheet">
              <Empty>{q ? "Aramanızla eşleşen kayıt yok." : "Bu görünümde kayıt yok."}</Empty>
            </div>
          ) : (
            <div className={grid ? "sky-gallery" : "sky-sheet sky-register"}>
              {!grid && (
                <div className="sky-row sky-labels">
                  <span>{first}</span>
                  <span>{middle}</span>
                  <span>{last}</span>
                  <span>Durum / Tarih</span>
                </div>
              )}
              {data.rows.map((r) => {
                const { title, sub, mid, end, tag, id, time, image } = describe(page, r, data);
                return (
                  <button
                    key={id}
                    className={grid ? "sky-polaroid sky-sheet" : "sky-row"}
                    onClick={() => set(r)}
                  >
                    {grid && (
                      <span className="sky-art">
                        {image ? <img src={image} alt="" loading="lazy" /> : <ImageOff />}
                        <b>{end}</b>
                      </span>
                    )}
                    <span className="sky-subject">
                      {!grid && <Face name={title} src={image} photo={ads} />}
                      <span>
                        <strong>{title}</strong>
                        <small>{sub}</small>
                      </span>
                    </span>
                    <span className="sky-middle">{mid || "—"}</span>
                    {!grid && <b>{end}</b>}
                    <span className="sky-state">
                      {tag && <Tag value={tag} />}
                      {time && <small>{date(time, true)}</small>}
                    </span>
                    {grid ? <ArrowUpRight /> : <ChevronRight />}
                  </button>
                );
              })}
            </div>
          )}
          {data.pages > 1 && (
            <div className="sky-actions">
              <button className="sky-btn" disabled={pos <= 1} onClick={() => go(pos - 1)}>
                <ChevronLeft />
                Önceki
              </button>
              <span>
                {pos} / {data.pages}
              </span>
              <button
                className="sky-btn"
                disabled={pos >= data.pages}
                onClick={() => {
                  go(pos + 1);
                  window.scrollTo(0, 0);
                }}
              >
                Sonraki
                <ChevronRight />
              </button>
            </div>
          )}
          {focus && (
            <RecordDialog
              name={
                page === "users"
                  ? "Üye yönetimi"
                  : ads || page === "risks"
                    ? "İlan yönetimi"
                    : Object.keys(focus).length
                      ? pages[page]
                      : "Yeni kayıt · " + pages[page]
              }
              close={close}
            >
              <Inspector page={page} row={focus} result={data} close={close} />
            </RecordDialog>
          )}
        </>
      )}
    </div>
  );
}
type Plan = "PRO" | "BASIC" | "PREMIUM";
function Inspector({
  page,
  row: r,
  result,
  close,
}: {
  page: Board;
  row: Row;
  result: Result;
  close: () => void;
}) {
  const { id, title, sub, tag, image } = describe(page, r, result),
    { open, scope } = useSpace();
  const t = (k: string) => str(r, k),
    box = result.box,
    reason = <Field type="area" name="reason" label="Gerekçe" required />;
  const plan = (
    <Field name="plan" label="Üyelik" options={["BASIC", "PRO", "PREMIUM"]} value={r.plan} />
  );
  if (page === "users") return <Person userId={id} close={close} />;
  if (["pending", "listings", "risks"].includes(page))
    return (
      <Listing
        id={id}
        close={close}
        inspect={page !== "listings"}
        risk={page === "risks" ? { Risk: r.score, Sinyaller: t("reasons") } : undefined}
      />
    );
  return (
    <>
      {id && (
        <div className="sky-subject big">
          <Face name={title} src={image} />
          <span>
            <h2>{title}</h2>
            <small>{sub}</small>
          </span>
          {tag && <Tag value={tag} />}
        </div>
      )}
      {page === "inbox" && box && (
        <>
          <div className="sky-thread">
            {(r.thread as Box["tickets"][number]["thread"]).map((m, i) => (
              <article key={i} className={m.who === "Destek" ? "sky-outgoing" : undefined}>
                <small>
                  {m.who} · {date(m.time)}
                </small>
                <p>{m.text}</p>
              </article>
            ))}
          </div>
          <Answer ticket={r} box={box} close={close} />
        </>
      )}
      {page === "reports" && (
        <>
          <Facts
            data={{
              Bildiren: r.reporter_name,
              Hedef: r.reported_user_name,
              İlan: r.listing_title,
              Ayrıntı: r.details,
              Sonuç: r.resolution_note,
            }}
          />
          {(r.messages as Row[]).map((m, i) => (
            <div className="sky-note" key={i}>
              <small>
                {str(m, "who")} · {date(str(m, "at"))}
              </small>
              <p>{str(m, "text")}</p>
              {!!m.image_id && (
                <img
                  src={"/api/chat/image/" + encodeURIComponent(str(m, "image_id"))}
                  alt="Bildirilen konuşmadaki fotoğraf"
                  loading="lazy"
                />
              )}
              {!!m.reported && <Tag value="Bildirildi" />}
            </div>
          ))}
          {r.listing_no ? (
            <button className="sky-btn" onClick={() => open("listings", t("listing_no"))}>
              İlanı bul
            </button>
          ) : null}
          <Save
            submit={(f) =>
              moderation.adminResolveReports({
                data: {
                  ids: [id],
                  status: tag === "OPEN" ? "CLOSED" : "OPEN",
                  note: f.note,
                  takeDownListing: !!f.take,
                },
              })
            }
            title={tag === "OPEN" ? "Sonuçlandır" : "Tekrar aç"}
            question="Şikâyete ilişkin karar uygulansın mı?"
            after={close}
          >
            <Field name="note" label="Karar notu" type="area" />
            {tag === "OPEN" && !!r.listing_id && (
              <Tick name="take" label="İlanı da yayından kaldır" />
            )}
          </Save>
        </>
      )}
      {page === "trash" && (
        <>
          <Facts data={{ Gerekçe: r.reason, Tarih: date(t("date")) }} />
          <Save
            submit={(f) => archive({ data: { id, restore: true, reason: f.reason } })}
            after={close}
            title="Geri yükle"
          >
            {reason}
          </Save>
        </>
      )}
      {page === "reviews" && (
        <>
          <Facts
            data={{
              Satıcı: r.seller_name,
              İlan: r.listing_title,
              Puan: r.rating,
              Yorum: r.comment,
            }}
          />
          <Save
            submit={(f) => moderation.adminDeleteReviews({ data: { ids: [id], reason: f.reason } })}
            title="Yorumu sil"
            danger
            question="Bu yorum kalıcı olarak silinsin mi?"
            after={close}
          >
            {reason}
          </Save>
        </>
      )}
      {page === "applications" && (
        <>
          <Facts
            data={{
              Başvuran: r.applicant_name,
              Telefon: r.phone,
              Tür: r.business_type,
              Sektör: r.sector,
              "Vergi dairesi": r.tax_office,
              "Vergi no": r.tax_no,
              Adres: r.address,
              Şehir: r.city,
              Not: r.notes,
              Karar: r.review_note,
            }}
          />
          {tag === "PENDING" && (
            <Save
              title="Kararı uygula"
              question="Mağaza başvurusu seçili kararla sonuçlandırılsın mı?"
              submit={(f) =>
                business.adminResolveStoreApplication({
                  data: {
                    id,
                    action: f.action as "approve" | "reject",
                    plan: f.plan as Plan,
                    note: f.note,
                  },
                })
              }
              after={close}
            >
              <Field
                name="action"
                label="Karar"
                options={{ approve: "Onayla", reject: "Reddet" }}
              />
              {plan}
              <Field name="note" label="Not" type="area" />
            </Save>
          )}
        </>
      )}
      {page === "stores" && (
        <>
          <EditForm
            submit={(f) =>
              business.adminSaveStore({
                data: {
                  id: id || undefined,
                  owner: f.owner,
                  name: f.name,
                  slug: f.slug,
                  description: f.description,
                  city: f.city,
                  phone: f.phone,
                  plan: f.plan as Plan,
                  attachListings: !!f.attach,
                },
              })
            }
            after={close}
          >
            <Block title="Mağaza profili">
              {id ? (
                <Facts data={{ Sahip: r.owner_name, "E-posta": r.owner_email }} />
              ) : (
                <Field name="owner" label="Sahibinin e-postası veya üye kodu" required />
              )}
              <Field name="name" label="Mağaza adı" value={r.name} required />
              <div className="sky-fields">
                {plan}
                <Field name="slug" label="Adres kısa adı" value={r.slug} />
              </div>
              <Field name="description" type="area" label="Açıklama" value={r.description} />
            </Block>
            <Block title="Mağaza iletişim bilgileri">
              <div className="sky-fields">
                <Field name="city" label="Şehir" value={r.city} />
                <Field name="phone" label="Telefon" type="tel" value={r.phone} />
              </div>
              {!id && <Tick name="attach" label="Üyenin ilanlarını mağazaya bağla" on />}
            </Block>
          </EditForm>
          {id && (
            <Save
              title="Mağazayı sil"
              danger
              question={title + " mağazası silinsin mi?"}
              submit={() => business.adminDeleteStore({ data: { id } })}
              after={close}
            />
          )}
        </>
      )}
      {page === "orders" && (
        <>
          <Facts
            data={{
              Sipariş: id,
              Tutar: money(+t("price")),
              Kredi: r.credits,
              Paket: r.sku,
              Tarih: date(t("created_at")),
            }}
          />
          {tag === "PENDING" && (
            <Save
              title="Ödeme kararını uygula"
              question={
                money(+t("price")) +
                " tutarındaki banka hareketini kontrol ettiniz mi? Seçili karar uygulanacak."
              }
              submit={(f) =>
                business.adminResolveCreditOrder({
                  data: { id, status: f.status as "PAID" | "REJECTED", reason: f.reason },
                })
              }
              after={close}
            >
              <Field
                name="status"
                label="Karar"
                options={{ PAID: "Ödeme geldi", REJECTED: "Reddet" }}
              />
              <Field name="reason" label="İşlem notu" />
            </Save>
          )}
          {tag === "PAID" && (
            <>
              <Save submit={(f) => invoiceNumber({ data: { id, number: f.number } })} after={close}>
                <Field name="number" label="Fatura numarası" value={r.invoice} required />
              </Save>
              {scope === "owner" && (
                <button className="sky-btn" onClick={() => open("refund", id)}>
                  İade kaydı oluştur
                </button>
              )}
            </>
          )}
        </>
      )}
      {page === "ledger" && (
        <Facts
          data={{
            Kredi: r.amount,
            Gerekçe: r.reason,
            Tarih: date(t("created_at")),
            Üye: r.user_id,
          }}
        />
      )}
      {page === "audit" && (
        <Facts
          data={{
            İşlem: r.action,
            Açıklama: r.summary,
            Yönetici: r.admin_name,
            Tarih: date(t("created_at")),
            Hedef: r.target_id,
            Detay: r.meta,
          }}
        />
      )}
      {page === "pages" && (
        <>
          <EditForm
            submit={(f) =>
              content.adminSavePage({
                data: {
                  originalSlug: t("slug") || undefined,
                  title: f.title,
                  slug: f.slug,
                  body: f.body,
                },
              })
            }
            after={close}
          >
            <Block title="Sayfa içeriği">
              <div className="sky-fields">
                <Field name="title" label="Başlık" value={r.title} required />
                <Field name="slug" label="Adres kısa adı" value={r.slug} required />
              </div>
              <Field name="body" label="Metin" value={r.body} type="area" required />
            </Block>
          </EditForm>
          {id && (
            <Save
              danger
              submit={() => content.adminDeletePage({ data: { slug: id } })}
              question={title + " silinsin mi?"}
              title="Sayfayı sil"
              after={close}
            />
          )}
        </>
      )}
      {page === "attributes" && (
        <>
          <EditForm
            submit={(f) =>
              attributes.adminSaveAttribute({
                data: {
                  id: id || undefined,
                  name: f.name,
                  type: f.type as "TEXT" | "SELECT" | "BOOLEAN" | "MULTI" | "NUMBER",
                  unit: f.unit,
                  options: f.options
                    .split("\n")
                    .map((s) => s.trim())
                    .filter(Boolean),
                  migrateValues: !!f.migrate,
                },
              })
            }
            after={close}
          >
            <Block title="Özellik tanımı">
              <Field name="name" label="Adı" value={r.name} required />
              <div className="sky-fields">
                <Field
                  name="type"
                  label="Veri türü"
                  options={{
                    TEXT: "Metin",
                    NUMBER: "Sayı",
                    BOOLEAN: "Evet / Hayır",
                    SELECT: "Tek seçim",
                    MULTI: "Çoklu seçim",
                  }}
                  value={r.type}
                />
                <Field name="unit" label="Birim" value={r.unit} />
              </div>
              <Field
                name="options"
                label="Seçenekler · her satırda bir değer"
                type="area"
                value={(r.options as string[] | null)?.join("\n")}
              />
              {id && <Tick name="migrate" label="Mevcut değerleri de taşı" />}
            </Block>
          </EditForm>
          {id && (
            <Save
              danger
              submit={() => attributes.adminDeleteAttribute({ data: { id } })}
              title="Özelliği sil"
              question={title + " silinsin mi?"}
              after={close}
            />
          )}
        </>
      )}
      {page === "categories" && (
        <>
          {id ? (
            <>
              <EditForm
                submit={(f) =>
                  catalog.adminUpdateCategory({
                    data: { id, name: f.name, slug: f.slug, icon: f.icon || null },
                  })
                }
                after={close}
              >
                <Block title="Kategori bilgileri">
                  <Field name="name" label="Adı" value={r.name} required />
                  <div className="sky-fields">
                    <Field name="slug" label="Adres kısa adı" value={r.slug} />
                    <Field name="icon" label="Simge" value={r.icon} />
                  </div>
                </Block>
              </EditForm>
              <Details title="Kategoriyi taşı">
                <Save
                  title="Taşı"
                  submit={(f) =>
                    catalog.adminMoveCategory({ data: { id, parentId: f.parent || null } })
                  }
                  after={close}
                >
                  <Category rows={result.tree!} omit={id} value={t("parent_id")} />
                </Save>
              </Details>
              <Save
                title="Kategoriyi sil"
                danger
                question={title + " ve alt kategorileri silinsin mi?"}
                submit={() => catalog.adminDeleteCategory({ data: { id } })}
                after={close}
              />
            </>
          ) : (
            <EditForm
              title="Oluştur"
              submit={(f) =>
                catalog.adminCreateCategories({
                  data: {
                    parentId: f.parent || null,
                    names: f.names
                      .split("\n")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  },
                })
              }
              after={close}
            >
              <Block title="Yeni kategoriler">
                <Category rows={result.tree!} />
                <Field
                  name="names"
                  label="Kategori adları · her satırda bir ad"
                  type="area"
                  required
                />
              </Block>
            </EditForm>
          )}
        </>
      )}
    </>
  );
}
function Category({ rows, omit, value }: { rows: Row[]; omit?: string; value?: string }) {
  return (
    <Field
      name="parent"
      label="Üst kategori"
      options={{
        "": "Ana düzey",
        ...Object.fromEntries(rows.filter((c) => c.id !== omit).map((c) => [c.id, c.name])),
      }}
      value={value}
    />
  );
}
function Answer({ ticket, box, close }: { ticket: Row; box: Box; close: () => void }) {
  const [text, write] = useState("");
  return (
    <Save
      title="Talebi güncelle"
      after={close}
      submit={(f) =>
        reply({
          data: {
            id: str(ticket, "id"),
            assigned: f.assigned,
            status: f.status as "Yeni" | "İşlemde" | "Yanıtlandı" | "Kapalı",
            text,
          },
        })
      }
    >
      <Field
        label="Sorumlu"
        name="assigned"
        options={{ "": "Atanmadı", ...Object.fromEntries(box.staff.map((a) => [a.id, a.name])) }}
        value={ticket.assigned}
      />
      <Field
        name="status"
        label="Durum"
        options={["Yeni", "İşlemde", "Yanıtlandı", "Kapalı"]}
        value={ticket.status}
      />
      {box.replies.length > 0 && (
        <Select
          label="Hazır yanıtlar"
          choices={{
            "": "Hazır yanıt seç",
            ...Object.fromEntries(box.replies.map((v) => [v, v.slice(0, 65)])),
          }}
          value=""
          change={write}
        />
      )}
      <label className="sky-field">
        Yanıt
        <textarea maxLength={3000} rows={5} value={text} onChange={(e) => write(e.target.value)} />
      </label>
    </Save>
  );
}
function Listing({
  id,
  close,
  risk,
  inspect,
}: {
  inspect: boolean;
  id: string;
  close: () => void;
  risk?: Row;
}) {
  const { scope } = useSpace(),
    { busy, run } = useTask();
  const result = useQuery({
    queryKey: [rootKey, "detail", scope, id],
    queryFn: () => adminListingDetail({ data: { id } }),
  });
  const [reason, note] = useState(""),
    [move, choose] = useState(false),
    [archiveReason, setArchiveReason] = useState("");
  const cats = useQuery({
    queryKey: [rootKey, "tree", scope],
    queryFn: () => catalog.adminCategoryTree(),
    enabled: move,
  });
  const data = result.data;
  if (!data) return <Wait query={result} />;
  const { listing: l } = data,
    pending = l.status === "PENDING";
  type Action = Data<typeof adminListingsAction>["action"];
  function action(name: Action, days?: number, categoryId?: string) {
    return adminListingsAction({
      data: {
        ids: [id],
        action: name,
        reason,
        days,
        categoryId,
        pendingOnly: pending,
        reviewedAt: l.updated_at,
        requestId: crypto.randomUUID(),
        notify: true,
      },
    });
  }
  return (
    <RecordView
      inspect={inspect}
      working={busy}
      preview={(draft) => <ListingPreview data={data} draft={draft} />}
      edit={
        permitted(scope, "moderation") && {
          initial: {
            title: l.title,
            description: l.description,
            price: String(l.price),
            currency: ["USD", "EUR"].includes(l.currency) ? l.currency : "TRY",
            city: l.city ?? "",
            district: l.district ?? "",
          },
          submit: (f) =>
            adminUpdateListing({
              data: {
                id,
                title: f.title,
                description: f.description,
                city: f.city,
                district: f.district,
                price: +f.price,
                currency: f.currency as "TRY" | "USD" | "EUR",
              },
            }),
          after: close,
        }
      }
      view={
        <>
          {risk && (
            <Block title="Risk analizi">
              <Facts data={risk} />
            </Block>
          )}

          <Block title="İlan açıklaması">
            <p className="sky-body">{l.description}</p>
            {Object.keys(l.attrs ?? {}).length > 0 && <Facts data={l.attrs} />}
          </Block>
          <Block title="Yayın bilgileri">
            <Facts
              data={{
                Kategori: data.path.map((c) => c.name).join(" › ") || l.category_name,
                Yayın: date(l.created_at),
                Güncelleme: date(l.updated_at),
                "Bitiş tarihi": l.expires_at && date(l.expires_at),
                "Vitrin bitişi": l.featured_until && date(l.featured_until),
                "Telefon görüntüleme": l.phone_reveals,
                Gerekçe: l.rejection_reason,
              }}
            />
          </Block>
          {!!data.reports.length && (
            <Details title="Şikâyetler">
              {data.reports.map((r) => (
                <Facts key={r.id} data={{ Konu: r.reason, Açıklama: r.details, Durum: r.status }} />
              ))}
            </Details>
          )}
        </>
      }

      manage={
        permitted(scope, "moderation") && (
          <Actions
            items={[
              {
                label: "Yayın kararı",
                icon: ClipboardCheck,
                body: (
                  <>
                    <label className="sky-field">
                      Karar gerekçesi
                      <textarea
                        rows={2}
                        maxLength={400}
                        value={reason}
                        onChange={(e) => note(e.target.value)}
                        placeholder="Kararınızın nedenini yazın"
                      />
                      <small>Ret için en az 3 karakter girin. ({reason.length}/400)</small>
                    </label>
                    <div className="sky-actions">
                      <button
                        className="sky-btn fill"
                        disabled={busy || l.status === "SOLD"}
                        onClick={() =>
                          run(
                            () =>
                              action(
                                pending
                                  ? "approve"
                                  : l.status === "ACTIVE"
                                    ? "deactivate"
                                    : "activate",
                              ),
                            l.status === "ACTIVE" ? "Bu ilan yayından kaldırılsın mı?" : undefined,
                            undefined,
                            close,
                          )
                        }
                      >
                        <Check />
                        {pending ? "Onayla" : l.status === "ACTIVE" ? "Yayından kaldır" : "Yayınla"}
                      </button>
                      {["PENDING", "ACTIVE", "INACTIVE"].includes(l.status) && (
                        <button
                          className="sky-btn danger"
                          disabled={busy || reason.trim().length < 3}
                          onClick={() =>
                            run(() => action("reject"), "Bu ilan reddedilsin mi?", undefined, close)
                          }
                        >
                          Reddet
                        </button>
                      )}
                    </div>
                  </>
                ),
              },
              {
                label: "Vitrin ve süre",
                icon: Timer,
                body: (
                  <>
                    <Save
                      submit={(f) => action(f.action as Action, +f.days)}
                      title="Uygula"
                      after={close}
                    >
                      <Field
                        name="action"
                        label="İşlem"
                        options={{
                          feature: "Vitrine al",
                          unfeature: "Vitrinden çıkar",
                          extend: "Süreyi uzat",
                          sold: "Satıldı olarak işaretle",
                        }}
                      />
                      <Field
                        name="days"
                        label="Süre (gün)"
                        min={1}
                        max={365}
                        value="7"
                        type="number"
                      />
                    </Save>
                  </>
                ),
              },
              {
                label: "Kategori",
                icon: FolderTree,
                onSelect: () => choose(true),
                body: (
                  <>
                    <p>Mevcut kategori · {l.category_name}</p>
                    {cats.data ? (
                      <Save
                        title="Taşı"
                        submit={(f) => action("move", undefined, f.target)}
                        after={close}
                      >
                        <Field
                          name="target"
                          label="Yeni kategori"
                          required
                          options={{
                            "": "Kategori seçin",
                            ...Object.fromEntries(
                              cats.data.categories
                                .filter((c) => c.id !== l.category_id)
                                .map((c) => [c.id, c.name]),
                            ),
                          }}
                        />
                      </Save>
                    ) : (
                      <Wait query={cats} />
                    )}
                  </>
                ),
              },
              {
                label: "Çöp kutusu",
                icon: Trash2,
                danger: true,
                body: (
                  <>
                    <p>İlan yayından kalkar. Çöp kutusundan geri yükleyebilirsiniz.</p>
                    <label className="sky-field">
                      Kaldırma gerekçesi
                      <textarea
                        rows={3}
                        maxLength={400}
                        value={archiveReason}
                        onChange={(e) => setArchiveReason(e.target.value)}
                        placeholder="En az 2 karakter girin"
                      />
                    </label>
                    <button
                      className="sky-btn danger"
                      disabled={busy || archiveReason.trim().length < 2}
                      onClick={() =>
                        run(
                          () => archive({ data: { id, restore: false, reason: archiveReason } }),
                          "İlan çöp kutusuna taşınsın mı?",
                          undefined,
                          close,
                        )
                      }
                    >
                      Çöp kutusuna taşı
                    </button>
                  </>
                ),
              },
            ]}
          />
        )
      }
    />
  );
}
function Person({ userId, close }: { userId: string; close: () => void }) {
  const { scope, open } = useSpace(),
    owner = scope === "owner";
  const query = useQuery({
    queryKey: [rootKey, "person", scope, userId],
    queryFn: () => members.adminUserDetail({ data: { userId } }),
  });
  const d = query.data;
  if (!d) return <Wait query={query} />;
  const u = d.user,
    reason = <Field name="reason" label="Gerekçe" type="area" required />;
  return (
    <RecordView
      preview={(draft) => <MemberPreview user={u} draft={draft} />}
      edit={
        owner && {
          initial: {
            display_name: u.display_name,
            phone: u.phone ?? "",
            bio: u.bio ?? "",
            city: u.city ?? "",
            district: u.district ?? "",
          },
          submit: (f) =>
            members.adminUpdateUser({
              data: {
                userId,
                display_name: f.display_name,
                city: f.city,
                district: f.district,
                phone: f.phone,
                bio: f.bio,
              },
            }),
          after: close,
        }
      }
      view={
        <>
          <Block title="Üye bilgileri">
            <Facts
              data={{
                "Üye kodu": userId,
                Telefon: u.phone,
                Konum: owner ? [u.city, u.district].filter(Boolean).join(" / ") : u.city,
                "E-posta": owner ? (u.email_verified ? "Doğrulandı" : "Doğrulanmadı") : null,
                Kayıt: date(u.created_at),
                "Son görülme": u.last_seen_at && date(u.last_seen_at),
                İlan: u.listing_count,
                Mağaza: u.store_name,
                Engel: u.ban_reason,
                Bitiş: u.ban_until && date(u.ban_until),
                Yetki: u.role === "ADMIN" ? scopeNames[u.scope] : null,
              }}
            />

            {owner && u.bio && <p className="sky-body">{u.bio}</p>}
          </Block>
          {permitted(scope, "support") && (
            <>
              <Details title={"İlanlar · " + d.listings.length}>
                <Table
                  rows={d.listings.map((l) => ({
                    No: l.listing_no,
                    İlan: l.title,
                    Fiyat: money(l.price, l.currency),
                    Durum: badgeNames[l.status],
                  }))}
                />
              </Details>
              <Details title={"Değerlendirmeler · " + d.reviews.length}>
                <Table
                  rows={d.reviews.map((r) => ({
                    Yazan: r.reviewer_name,
                    Yorum: r.comment,
                    Puan: r.rating,
                  }))}
                />
              </Details>
              <Details title={"Şikâyetler · " + d.reportsAgainst.length}>
                <Table rows={d.reportsAgainst.map((r) => ({ Şikâyet: r.reason, İlan: r.title }))} />
              </Details>
            </>
          )}

          {owner && (
            <Details title="Yönetici işlemleri">
              <Table
                rows={d.log.map((r) => ({
                  Tarih: date(r.created_at),
                  İşlem: r.summary,
                  Yönetici: r.admin_name,
                }))}
              />
            </Details>
          )}
        </>
      }

      manage={
        (owner || permitted(scope, "support") || permitted(scope, "finance")) && (
          <Actions
            items={[
              permitted(scope, "support") && {
                label: "Özel not",
                icon: StickyNote,
                body: (
                  <>
                    <p>Bu not üyeye gönderilmez.</p>
                    <Save
                      submit={(f) => members.adminSetUserNote({ data: { userId, note: f.note } })}
                      after={close}
                    >
                      <Field name="note" label="Özel not" type="area" value={u.admin_note} />
                    </Save>
                  </>
                ),
              },
              permitted(scope, "support") && {
                label: "Bildirim",
                icon: Send,
                body: (
                  <>
                    <Save
                      submit={(f) =>
                        members.adminNotifyUser({ data: { userId, title: f.title, body: f.body } })
                      }
                      title="Gönder"
                      question={u.display_name + " adlı üyeye bildirim gönderilsin mi?"}
                    >
                      <Field name="title" label="Başlık" required />
                      <Field name="body" label="Mesaj" type="area" required />
                    </Save>
                  </>
                ),
              },
              permitted(scope, "finance") && {
                label: "Kredi",
                icon: Wallet,
                body: (
                  <>
                    <p>
                      Mevcut bakiye · <strong>{d.credits} kredi</strong>
                    </p>
                    <Save
                      submit={(f) =>
                        members.adminGrantCredits({
                          data: { userId, amount: +f.amount, reason: f.reason },
                        })
                      }
                      title="Bakiyeyi güncelle"
                      after={close}
                      question="Üyenin kredi bakiyesi değiştirilsin mi?"
                    >
                      <Field name="amount" label="Kredi değişimi (+/−)" type="number" required />
                      {reason}
                    </Save>

                    <Table
                      rows={d.creditLedger.map((r) => ({
                        Tarih: date(r.created_at),
                        Kredi: r.amount,
                        Gerekçe: r.reason,
                      }))}
                    />
                  </>
                ),
              },
              owner && {
                label: "Yetkiler",
                icon: ShieldCheck,
                body: (
                  <>
                    <Save
                      submit={(f) =>
                        members.adminSetUserRole({
                          data: {
                            userId,
                            role: f.role === "USER" ? "USER" : "ADMIN",
                            scope: f.role === "USER" ? undefined : (f.role as Scope),
                            password: f.password,
                          },
                        })
                      }
                      after={close}
                      question="Kullanıcının erişim yetkileri değiştirilsin mi?"
                    >
                      <Field
                        label="Rol"
                        name="role"
                        value={u.role === "ADMIN" ? u.scope : "USER"}
                        options={{ USER: "Üye", ...scopeNames }}
                      />
                      <Field type="password" name="password" label="Kendi yönetici parolanız" />
                    </Save>
                  </>
                ),
              },
              owner && {
                label: "Oturumlar",
                icon: Monitor,
                body: (
                  <>
                    <p>{d.sessions.length} açık oturum</p>
                    {d.sessions.map((s) => (
                      <Save
                        key={s.id}
                        submit={() =>
                          members.adminRevokeSessions({ data: { userId, sessionId: s.id } })
                        }
                        title="Oturumu sonlandır"
                        question="Bu oturum kapatılsın mı?"
                      >
                        <small>
                          {s.ip} · {date(s.created_at)} · {s.ua}
                        </small>
                      </Save>
                    ))}
                    <Save
                      title="Tüm oturumları kapat"
                      danger
                      question="Üyenin tüm oturumları kapatılsın mı?"
                      submit={() => members.adminRevokeSessions({ data: { userId } })}
                    />
                  </>
                ),
              },
              owner && {
                label: "E-posta",
                icon: MailCheck,
                body: (
                  <>
                    <p>
                      {u.email} · {u.email_verified ? "Doğrulandı" : "Doğrulanmadı"}
                    </p>
                    {!u.email_verified && (
                      <Save
                        title="E-postayı doğrula"
                        question="Üyenin e-postası doğrulanmış olarak işaretlensin mi?"
                        submit={() => members.adminVerifyEmail({ data: { userId } })}
                        after={close}
                      />
                    )}
                  </>
                ),
              },
              owner && {
                label: "Kısıtlamalar",
                icon: Ban,
                body: (
                  <>
                    <div className="sky-actions">
                      <button className="sky-btn" onClick={() => open("restriction", userId)}>
                        Kısıtla
                      </button>
                      <button className="sky-btn" onClick={() => open("limit", userId)}>
                        Kota tanımla
                      </button>
                    </div>
                    {u.banned_at ? (
                      <Save
                        submit={(f) =>
                          members.adminUnbanUser({ data: { userId, restoreListings: !!f.restore } })
                        }
                        title="Engeli kaldır"
                        after={close}
                      >
                        <Tick name="restore" label="İlanları da geri yükle" />
                      </Save>
                    ) : (
                      <Save
                        after={close}
                        submit={(f) =>
                          members.adminBanUser({
                            data: { userId, reason: f.reason, days: f.days ? +f.days : undefined },
                          })
                        }
                        title="Üyeyi engelle"
                        danger
                        question="Üyenin hesabı askıya alınsın mı?"
                      >
                        {reason}
                        <Field name="days" label="Süre (gün) · süresizse boş bırak" type="number" />
                      </Save>
                    )}
                    {u.deletion_requested_at && (
                      <Save
                        title="Silme talebini iptal et"
                        submit={() => members.adminCancelUserDeletion({ data: { userId } })}
                        after={close}
                        question="Üyenin silme talebi iptal edilsin mi?"
                      />
                    )}
                  </>
                ),
              },
              owner && {
                label: "Hesabı sil",
                icon: UserRoundX,
                danger: true,
                body: (
                  <>
                    <p>
                      Bu işlem geri alınamaz. Silinecek hesap <strong>{u.display_name}</strong> (
                      {u.email}).
                    </p>
                    <Save
                      title="Hesabı kalıcı olarak sil"
                      danger
                      question={
                        u.display_name +
                        " hesabı geri alınamaz şekilde silinecek. Onaylıyor musunuz?"
                      }
                      after={close}
                      submit={(f) =>
                        members.adminDeleteUser({ data: { userId, deleteListings: !!f.remove } })
                      }
                    >
                      <Tick name="remove" label="İlanlarını da sil" />
                    </Save>
                  </>
                ),
              },
            ]}
          />
        )
      }
    />
  );
}
function Receipts() {
  const { scope } = useSpace();
  const q = useQuery({
    queryKey: [rootKey, "receipts", scope],
    queryFn: () => business.adminReceipts(),
  });
  const [at, show] = useState<number | null>(null);
  if (!q.data) return <Wait query={q} />;
  const recent = q.data,
    total = recent.reduce((sum, r) => sum + r.amount, 0),
    peak = Math.max(1, ...recent.map((r) => r.amount));
  const current = at === null ? null : recent[at];
  return (
    <section className="sky-sheet sky-receipts">
      <div>
        <small>
          {current
            ? date(current.day, true) + " · " + current.orders + " havale"
            : "Son 30 gün · Tahsilat"}
        </small>
        <h2>{money(current?.amount ?? total)}</h2>
      </div>
      <div className="sky-bars" onMouseLeave={() => show(null)} onBlur={() => show(null)}>
        {recent.map((r, i) => (
          <button
            key={r.day}
            aria-label={date(r.day, true) + " · " + money(r.amount)}
            onFocus={() => show(i)}
            onMouseEnter={() => show(i)}
            onClick={() => show(i)}
            aria-pressed={at === i}
          >
            <i style={{ height: (r.amount / peak) * 100 + "%" }} />
          </button>
        ))}
      </div>
    </section>
  );
}
