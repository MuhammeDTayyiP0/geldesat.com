import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { GripVertical, ArrowDown, ArrowUp, Plus } from "lucide-react";
import { records, storeRecord, sendTest, backupInfo, takeBackup } from "@/lib/server/studio";
import {
  type Fields,
  type Kind,
  type StudioRecord,
  single,
  sections,
  labels,
  safeUrl,
} from "@/lib/studio-schema";
import { useFlag } from "@/lib/use-flag";
import { Split, State, useAction, date, go } from "./core";

const time = { start: "Başlangıç", end: "Son gün" },
  promo = { image: "Görsel adresi", body: "Metin", url: "Hedef adres", priority: "Sıra", ...time };
const schema: Record<Kind, Fields> = {
  banner: promo,
  ad: promo,
  campaign: { ...promo, mode: "Sunum" },
  package: {
    price: "Fiyat (₺)",
    credits: "Kredi",
    days: "Süre (gün)",
    type: "Tür",
    category: "Kategori kimliği (isteğe bağlı)",
    ...time,
  },
  coupon: {
    percent: "İndirim (%)",
    city: "Üye şehri (isteğe bağlı)",
    audience: "Kapsam",
    referrer: "Davet eden üye kimliği",
    reward: "Ödeme sonrası davet kredisi",
    ...time,
  },
  plan: {
    tier: "Mağaza seviyesi",
    monthly: "Aylık (₺)",
    annual: "Yıllık (₺)",
    body: "Avantajlar",
    url: "Başvuru bağlantısı",
    ...time,
  },
  restriction: { user: "Üye kimliği", type: "Kısıtlanan işlem", reason: "Gerekçe", ...time },
  limit: { user: "Üye kimliği", max: "Aktif ilan sayısı", ...time },
  word: { category: "Kategori kimliği (boşsa tümü)", ...time },
  reply: { body: "Yanıt metni" },
  mail: { body: "E-posta içeriği" },
  automatic: { type: "İzlenecek kuyruk", threshold: "En az kayıt sayısı" },
  refund: { order: "Sipariş kimliği", amount: "Tutar (₺)", status: "Durum", reason: "Açıklama" },
  backup: { status: "Sonuç", body: "Konum ve doğrulama notu" },
  brand: {
    logo: "Logo adresi",
    favicon: "Sekme simgesi",
    color: "Marka rengi",
    social: "Sosyal medya",
    whatsapp: "WhatsApp bağlantısı",
  },
  policy: {
    max: "Aktif ilan",
    daily: "Günlük ilan",
    days: "Yayın süresi (gün)",
    photos: "İlan başına fotoğraf (1–10)",
  },
  maintenance: {
    web: "Web",
    ios: "iOS",
    android: "Android",
    body: "Ziyaretçiye gösterilecek metin",
    ...time,
  },
  layout: { featured: "Öncelikli kategori kimlikleri (virgülle)" },
  risk: {
    reports: "Açık şikâyet",
    daily: "24 saatte ilan",
    price: "Kategori ortalamasının yüzdesi",
  },
  seo: { body: "Açıklama", share: "Paylaşım görseli" },
};
const hints: Partial<Record<Kind, string>> = {
  backup: "Özel sunucu diskine PostgreSQL arşivi alır. Harici medya dosyaları dahil değildir.",
  refund: "İade kaydı banka transferi yapmaz. Kredi veya abonelik düzeltmesini ayrıca yapın.",
  automatic:
    "Eşik aşıldığında günlük bir uyarı oluşturur. Zamanlanmış bakımda veya Uyarılar ekranında çalışır.",
  mail: "Metni saklayın ve kendi hesabınızda test edin. Otomatik e-postalar değişmez.",
  maintenance:
    "Web için studio_site, mobil için studio_bakim açık olmalı. Yönetim ve API erişimi sürer.",
  word: "Başlığa engellenecek ifade, bağlantı veya numarayı yazın. Metin içinde aranır.",
  package:
    "Havale onaylandığında paketteki kredi yüklenir. Bir ilanda kullanıldığında aynı miktar düşer.",
  coupon: "Kod büyük Latin harfleri, rakam, _ ve - içerebilir. Üye başına bir defa kullanılır.",
  plan: "Temel mağazalar aylık veya yıllık havale siparişi verebilir. Onayla başlayan süre bakım görevinde sona erer.",
  layout: "Bölümleri sürükleyin veya oklarla taşıyın. İçerik olmayan bölümler görünmez.",
  risk: "Eşleşmeler risk radarında görünür. Puan otomatik karar vermez.",
  seo: "Web ana sayfasının sekme başlığı ve paylaşım bilgileri.",
};
function choices(kind: Kind, k: string) {
  if (["web", "ios", "android"].includes(k)) return ["Kapalı", "Açık"];
  if (k === "tier") return ["PRO", "PREMIUM"];
  if (k === "type")
    return kind === "automatic"
      ? ["İlan", "Şikâyet", "Havale", "Destek", "Süresi dolacak ilan"]
      : kind === "restriction"
        ? ["İlan", "Mesaj", "İkisi"]
        : ["VITRIN", "ACIL"];
  if (k === "status")
    return kind === "backup"
      ? ["Oluşturuldu", "Doğrulandı", "Bekliyor", "Başarısız"]
      : ["Bekliyor", "Onaylandı", "Ödendi", "Reddedildi"];
  if (k === "mode") return ["Şerit", "Açılır pencere"];
  if (k === "audience") return ["Herkes", "İlk sipariş"];
}
function defaults(kind: Kind) {
  const f: Fields =
    kind === "layout"
      ? { order: sections.join("|") }
      : kind === "policy"
        ? { max: "10", daily: "5", days: "30", photos: "10" }
        : kind === "risk"
          ? { reports: "2", daily: "8", price: "20" }
          : {};
  for (const key of Object.keys(schema[kind]))
    if (choices(kind, key)) f[key] = choices(kind, key)![0];
  return f;
}
export default function Editor({ kind, term }: { kind: Kind; term: string }) {
  const query = useQuery({
    queryKey: ["studio", "editor", kind],
    queryFn: () => records({ data: { kind } }),
  });
  const [selected, pick] = useState(term ? "+" : "");
  const active = {
    rules: useFlag("studio_kural"),
    site: useFlag("studio_site"),
    support: useFlag("studio_destek"),
    shop: useFlag("studio_paket"),
  };
  const flag = ["word", "restriction", "limit", "policy"].includes(kind)
    ? "rules"
    : ["layout", "seo", "banner", "brand", "ad", "campaign", "maintenance"].includes(kind)
      ? "site"
      : ["package", "plan", "coupon"].includes(kind)
        ? "shop"
        : kind === "reply"
          ? "support"
          : null;
  if (!query.data) return <State query={query} />;
  const list = query.data;
  const item = selected === "+" ? undefined : (list.find((r) => r.id === selected) ?? list[0]);
  return (
    <>
      <div className="st-line">
        <p>{hints[kind]}</p>
        {flag && (
          <button onClick={() => go("flags")}>
            Bu hesapta {active[flag] ? "açık" : "kapalı"} · Özellik anahtarları ↗
          </button>
        )}
      </div>
      {kind === "backup" && <Backup />}
      <Split
        selected={!!selected || !list.length || single.includes(kind)}
        back={() => pick("")}
        list={
          <>
            {!single.includes(kind) && (
              <button className="st-primary" onClick={() => pick("+")}>
                <Plus size={17} /> Yeni kayıt
              </button>
            )}
            {list.map((r) => (
              <button
                className="st-entry"
                key={r.id}
                aria-pressed={item?.id === r.id}
                onClick={() => pick(r.id)}
              >
                <div>
                  <strong>{r.label}</strong>
                  <small>
                    {date(r.updated)} · v{r.revision}
                  </small>
                </div>
                <em>
                  {kind === "backup" || kind === "refund"
                    ? r.fields.status
                    : r.enabled
                      ? "Etkin"
                      : "Pasif"}
                </em>
              </button>
            ))}
            {!list.length && <p>İlk kaydınızı oluşturun.</p>}
          </>
        }
      >
        <Edit
          key={(item?.id || "+") + item?.revision}
          kind={kind}
          original={item}
          term={term}
          done={pick}
        />
      </Split>
    </>
  );
}
function Backup() {
  const q = useQuery({ queryKey: ["studio", "backup"], queryFn: () => backupInfo() });
  const { act, busy } = useAction();
  const [result, set] = useState("");
  if (!q.data) return <State query={q} />;
  return (
    <div className="st-box st-line">
      <p>{result || q.data.message}</p>
      <button
        className="st-primary"
        disabled={busy || !q.data.available || q.data.busy}
        onClick={() =>
          act(async () => {
            set("Arşiv hazırlanıyor…");
            try {
              const response = await takeBackup();
              if (!response.ok) throw new Error(response.body);
              set(response.body);
            } catch (e) {
              set("");
              throw e;
            }
          }, "Veritabanı arşivi özel sunucu diskine yazılsın mı?")
        }
      >
        Şimdi yedekle
      </button>
    </div>
  );
}
function Edit({
  kind,
  original,
  term,
  done,
}: {
  kind: Kind;
  original?: StudioRecord & { history: StudioRecord[] };
  term: string;
  done: (id: string) => void;
}) {
  const [label, title] = useState(original?.label ?? (single.includes(kind) ? labels[kind] : "")),
    [fields, set] = useState<Fields>(
      original?.fields ?? {
        ...defaults(kind),
        ...(term ? (kind === "refund" ? { order: term } : { user: term }) : {}),
      },
    ),
    [enabled, toggle] = useState(original?.enabled ?? false);
  const { busy, act, error } = useAction();
  const change = (k: string, v: string) => set({ ...fields, [k]: v });
  const order = fields.order?.split("|") ?? [];
  function move(a: number, b: number) {
    if (a < 0 || b < 0 || a >= order.length || b >= order.length) return;
    const next = [...order];
    next.splice(b, 0, ...next.splice(a, 1));
    change("order", next.join("|"));
  }
  const image = fields.image || fields.logo || fields.share;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        act(
          async () => {
            const id = await storeRecord({
              data: {
                kind,
                fields,
                label,
                enabled,
                id: original?.id,
                revision: original?.revision,
              },
            });
            done(id);
          },
          kind === "refund" && fields.status === "Ödendi"
            ? "Ödemenin banka üzerinden yapıldığını onaylıyor musunuz? Kayıt daha sonra değiştirilemez."
            : enabled || original?.enabled
              ? "Bu değişiklik yayına uygulansın mı?"
              : undefined,
        );
      }}
    >
      <fieldset className="st-form" disabled={busy}>
        <div className="st-line">
          <h2>{original ? "Kaydı düzenle" : "Yeni kayıt"}</h2>
          <label hidden={kind === "backup" || kind === "refund"}>
            <input type="checkbox" checked={enabled} onChange={(e) => toggle(e.target.checked)} />{" "}
            Etkin
          </label>
        </div>
        <label>
          {kind === "coupon" ? "Kupon kodu" : kind === "word" ? "Yasaklı ifade" : "Başlık"}
          <input required maxLength={140} value={label} onChange={(e) => title(e.target.value)} />
        </label>
        {kind === "layout" && (
          <div>
            {order.map((s, i) => (
              <div
                className="st-line st-sort"
                key={s}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", String(i))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  move(+e.dataTransfer.getData("text/plain"), i);
                }}
              >
                <GripVertical size={16} />
                {s}
                <button
                  type="button"
                  aria-label="Yukarı"
                  disabled={!i}
                  onClick={() => move(i, i - 1)}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  aria-label="Aşağı"
                  disabled={i === order.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="st-fields">
          {Object.entries(schema[kind]).map(([k, name]) => {
            const props = {
              value: fields[k] ?? "",
              onChange: (e: { target: { value: string } }) => change(k, e.target.value),
            };
            const options = choices(kind, k);
            return (
              <label key={k}>
                {name}
                {options ? (
                  <select {...props}>
                    {options.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                ) : ["body", "reason"].includes(k) ? (
                  <textarea {...props} rows={5} />
                ) : (
                  <input
                    {...props}
                    type={
                      k in time
                        ? "date"
                        : k === "color"
                          ? "color"
                          : [
                                "priority",
                                "price",
                                "credits",
                                "days",
                                "threshold",
                                "daily",
                                "photos",
                                "reports",
                                "percent",
                                "max",
                                "monthly",
                                "annual",
                                "amount",
                              ].includes(k)
                            ? "number"
                            : "text"
                    }
                  />
                )}
              </label>
            );
          })}
        </div>
        {("body" in schema[kind] || image) && (
          <section className="st-preview">
            <small>Önizleme</small>
            {safeUrl(image) && image && <img src={image} alt="" />}
            <h2 style={{ color: fields.color }}>{label}</h2>
            <p>{fields.body}</p>
            {fields.url}
          </section>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="st-row">
          <button className="st-primary">
            {kind === "backup" || kind === "refund"
              ? "Kaydı sakla"
              : enabled
                ? "Etkin kaydet"
                : original?.enabled
                  ? "Devre dışı bırak"
                  : "Taslak kaydet"}
          </button>
          {kind === "mail" && (
            <button
              type="button"
              onClick={() =>
                act(
                  () => sendTest({ data: { title: label, body: fields.body } }),
                  "Kendi e-posta hesabınıza test gönderilsin mi?",
                )
              }
            >
              Kendime test gönder
            </button>
          )}
        </div>
        {!!original?.history.length && (
          <details>
            <summary>Önceki sürümler</summary>
            {original.history.map((v) => (
              <button
                key={v.revision}
                type="button"
                onClick={() => {
                  set(v.fields);
                  title(v.label);
                  toggle(false);
                }}
              >
                v{v.revision} · {v.label} → Taslağa al
              </button>
            ))}
          </details>
        )}
      </fieldset>
    </form>
  );
}
