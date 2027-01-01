import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Plus,
  ArrowUp,
  ArrowDown,
  GripVertical,
  History,
  ArrowUpRight,
  DatabaseBackup,
  Eye,
  Search,
  Save,
} from "lucide-react";
import {
  type Kind,
  type Fields,
  type StudioRecord,
  sections,
  single,
  labels,
  validateRecord,
  safeUrl,
  current,
} from "@/lib/studio-schema";
import { records, storeRecord, sendTest, backupInfo, takeBackup } from "@/lib/server/studio";
import { useFlag } from "@/lib/use-flag";
import { rootKey, date, fold } from "./core";
import { useSpace, useTask } from "./session";
import { Tag, Empty, Wait } from "./widgets";
import { Details } from "./forms";
type Version = StudioRecord & { history: StudioRecord[] };
type Spec = [string, string, (string | string[])?];
const dates: Spec[] = [
  ["start", "Başlangıç", "date"],
  ["end", "Bitiş", "date"],
];
const body: Spec = ["body", "Metin", "area"],
  url: Spec = ["url", "Hedef adres"],
  user: Spec = ["user", "Üye kodu"],
  category: Spec = ["category", "Kategori kodu"],
  max: Spec = ["max", "İlan kotası", "number"],
  daily: Spec = ["daily", "Günlük ilan sayısı", "number"];
const cover: Spec[] = [
  ["image", "Görsel adresi"],
  body,
  url,
  ["priority", "Öncelik", "number"],
  ...dates,
];
const groups: Record<Kind, Spec[]> = {
  banner: cover,
  ad: cover,
  campaign: [["mode", "Gösterim", ["Şerit", "Açılır pencere"]], ...cover],
  package: [
    ["type", "Paket türü", ["VITRIN", "ACIL"]],
    ["price", "Fiyat (₺)", "number"],
    ["credits", "Kredi", "number"],
    ["days", "Gün", "number"],
    category,
    ...dates,
  ],
  coupon: [
    ["percent", "İndirim (%)", "number"],
    ["city", "Şehir"],
    ["audience", "Hedef kitle", ["Herkes", "İlk sipariş"]],
    ["referrer", "Davet eden üye kodu"],
    ["reward", "Davet ödülü", "number"],
    ...dates,
  ],
  plan: [
    ["tier", "Plan", ["PRO", "PREMIUM"]],
    ["monthly", "Aylık ücret (₺)", "number"],
    ["annual", "Yıllık ücret (₺)", "number"],
    body,
    url,
    ...dates,
  ],
  restriction: [
    user,
    ["type", "Kısıtlama", ["İlan", "Mesaj", "İkisi"]],
    ["reason", "Gerekçe", "area"],
    ...dates,
  ],
  limit: [user, max, ...dates],
  word: [category, ...dates],
  reply: [body],
  mail: [body],
  automatic: [
    ["type", "Takip edilecek konu", ["İlan", "Şikâyet", "Havale", "Destek", "Süresi dolacak ilan"]],
    ["threshold", "Uyarı eşiği", "number"],
  ],
  refund: [
    ["order", "Sipariş kodu"],
    ["amount", "Tutar (₺)", "number"],
    ["status", "Durum", ["Bekliyor", "Onaylandı", "Ödendi", "Reddedildi"]],
    ["reason", "Gerekçe", "area"],
  ],
  backup: [["status", "Durum", ["Oluşturuldu", "Doğrulandı", "Bekliyor", "Başarısız"]], body],
  brand: [
    ["logo", "Logo adresi"],
    ["favicon", "Sekme simgesi adresi"],
    ["color", "Marka rengi", "color"],
    ["social", "Sosyal medya adresi"],
    ["whatsapp", "WhatsApp bağlantısı"],
  ],
  policy: [
    max,
    daily,
    ["days", "Yayın süresi (gün)", "number"],
    ["photos", "Fotoğraf sınırı", "number"],
  ],
  maintenance: [
    ["web", "Web", ["Kapalı", "Açık"]],
    ["ios", "iOS", ["Kapalı", "Açık"]],
    ["android", "Android", ["Kapalı", "Açık"]],
    body,
    ...dates,
  ],
  layout: [["featured", "Öne çıkan kategori kodları (virgülle ayırın)"]],
  risk: [
    ["reports", "Şikâyet sayısı", "number"],
    daily,
    ["price", "Ortalama fiyatın yüzdesi", "number"],
  ],
  seo: [body, ["share", "Paylaşım görseli adresi"]],
};
const descriptions: Partial<Record<Kind, string>> = {
  refund: "Bu kayıt para transferi yapmaz. Banka işlemini ayrıca doğrulayın.",
  mail: "Test mesajı kendi e-posta adresinize gider.",
  maintenance: "Açık seçilen platformlarda bakım ekranı gösterilir.",
  layout: "Bölümleri sürükleyin veya oklarla taşıyın.",
  word: "Başlık alanına filtrelemek istediğiniz ifadeyi girin.",
  backup: "Elle girilen kayıt yedek dosyası oluşturmaz.",
};
function Backup() {
  const { scope } = useSpace(),
    { busy, run } = useTask();
  const q = useQuery({ queryKey: [rootKey, "backup-info", scope], queryFn: () => backupInfo() });
  if (!q.data) return <Wait query={q} />;
  return (
    <div className="sky-sheet sky-caption">
      <span>{q.data.message}</span>
      <button
        className="sky-btn fill"
        disabled={busy || !q.data.available || q.data.busy}
        onClick={() =>
          run(
            async () => {
              const result = await takeBackup();
              if (!result.ok) throw Error(result.body);
            },
            "Sunucu yedeği oluşturulsun mu?",
            "Yedek oluşturuldu.",
          )
        }
      >
        <DatabaseBackup />
        Yedekle
      </button>
    </div>
  );
}
function previewImage(f: Fields) {
  const path = f.image || f.logo || f.share;
  return path && safeUrl(path) ? path : null;
}
export default function Composer({ kind, term }: { kind: Kind; term: string }) {
  const { scope, open } = useSpace();
  const site = useFlag("studio_site"),
    support = useFlag("studio_destek"),
    rules = useFlag("studio_kural"),
    pack = useFlag("studio_paket");
  const gate = ["banner", "brand", "ad", "campaign", "seo", "layout", "maintenance"].includes(kind)
    ? site
    : kind === "reply"
      ? support
      : ["policy", "limit", "word", "restriction"].includes(kind)
        ? rules
        : ["package", "coupon"].includes(kind)
          ? pack
          : true;
  const query = useQuery({
    queryKey: [rootKey, "records", scope, kind],
    queryFn: () => records({ data: { kind } }),
  });
  const [selected, edit] = useState<Version | null | undefined>(term ? null : undefined),
    [q, search] = useState("");
  if (!query.data) return <Wait query={query} />;
  const list = query.data.filter((r) =>
    fold(r.label + " " + Object.values(r.fields).join(" ")).includes(fold(q)),
  );
  const solo = single.includes(kind);
  const record = solo ? (query.data[0] ?? null) : selected;
  return (
    <div className="sky-stack">
      {!gate && (
        <div className="sky-note sky-caption">
          <span>İlgili özellik bu web oturumunda kapalı.</span>
          <button className="sky-link" onClick={() => open("flags")}>
            Anahtarlara git
            <ArrowUpRight />
          </button>
        </div>
      )}
      {kind === "backup" && <Backup />}
      {record !== undefined ? (
        <Draft
          key={record?.id + "-" + record?.revision}
          kind={kind}
          initial={record}
          term={term}
          close={solo ? undefined : () => edit(undefined)}
        />
      ) : (
        <>
          <div className="sky-toolbar">
            <label className="sky-filter">
              <Search />
              <input
                type="search"
                aria-label="Kayıt ara"
                placeholder="İçerikte ara"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <button className="sky-btn fill" onClick={() => edit(null)}>
              <Plus />
              Yeni kayıt
            </button>
          </div>
          {list.length ? (
            <div className="sky-gallery">
              {list.map((r) => {
                const img = previewImage(r.fields);
                return (
                  <button className="sky-sheet sky-card" key={r.id} onClick={() => edit(r)}>
                    {img && <img loading="lazy" alt="" src={img} />}
                    <div className="sky-caption">
                      <Tag
                        value={
                          r.enabled
                            ? current(r.fields)
                              ? "Etkin"
                              : r.fields.start && new Date(r.fields.start) > new Date()
                                ? "Planlandı"
                                : "Süresi doldu"
                            : "Kapalı"
                        }
                      />
                      <ArrowUpRight />
                    </div>
                    <h2>{r.label}</h2>
                    <p>
                      {r.fields.body ||
                        r.fields.reason ||
                        groups[kind]
                          .filter(([k]) => r.fields[k])
                          .slice(0, 3)
                          .map(([k, n]) => n + " · " + r.fields[k])
                          .join(" / ")}
                    </p>
                    <small>
                      {date(r.updated)} · Sürüm {r.revision}
                    </small>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="sky-sheet">
              <Empty>{q ? "Sonuç bulunamadı." : "Henüz kayıt eklenmedi."}</Empty>
            </div>
          )}
        </>
      )}
    </div>
  );
}
function Draft({
  kind,
  initial,
  term,
  close,
}: {
  kind: Kind;
  initial: Version | null;
  term: string;
  close?: () => void;
}) {
  const { busy, run } = useTask();
  const specs = groups[kind];
  const [label, title] = useState(initial?.label ?? (single.includes(kind) ? labels[kind] : "")),
    [enabled, toggle] = useState(initial?.enabled ?? false);
  const [fields, update] = useState<Fields>(() => {
    const f: Fields = kind === "layout" ? { order: sections.join("|") } : {};
    for (const [key, , type] of specs) if (Array.isArray(type)) f[key] = type[0];
    if (term) f[kind === "refund" ? "order" : "user"] = term;
    return { ...f, ...initial?.fields };
  });
  const set = (k: string, v: string) => update((prev) => ({ ...prev, [k]: v }));
  const img = previewImage(fields),
    order = fields.order?.split("|") || [];
  function move(from: number, to: number) {
    if (from < 0 || to < 0 || to >= order.length || from >= order.length) return;
    const copy = [...order];
    copy.splice(to, 0, ...copy.splice(from, 1));
    set("order", copy.join("|"));
  }
  return (
    <div className="sky-split">
      <section className="sky-sheet sky-stack">
        <div className="sky-caption">
          <h2>{initial ? "Kaydı düzenle" : "Yeni kayıt"}</h2>
          {close && (
            <button className="sky-link" onClick={close}>
              Listeye dön
            </button>
          )}
        </div>
        {descriptions[kind] && <p className="sky-note">{descriptions[kind]}</p>}
        <form
          className="sky-stack"
          onSubmit={(e) => {
            e.preventDefault();
            const data = {
              kind,
              label,
              fields,
              enabled,
              id: initial?.id,
              revision: initial?.revision,
            };
            void run(
              async () => {
                validateRecord(data);
                await storeRecord({ data });
              },
              enabled || initial?.enabled ? "Etkin ayarlar değişecek. Kaydedilsin mi?" : undefined,
              undefined,
              close,
            );
          }}
        >
          <label className="sky-field">
            {kind === "coupon" ? "Kupon kodu" : kind === "word" ? "Yasaklı ifade" : "Başlık"}
            <input value={label} required maxLength={140} onChange={(e) => title(e.target.value)} />
          </label>
          {kind === "layout" && (
            <div className="sky-sort">
              {order.map((item, i) => (
                <div
                  key={item}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/plain", item)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    move(order.indexOf(e.dataTransfer.getData("text/plain")), i);
                  }}
                >
                  <GripVertical />
                  {item}
                  <button
                    type="button"
                    className="sky-icon"
                    disabled={i === 0}
                    aria-label={item + " yukarı"}
                    onClick={() => move(i, i - 1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    type="button"
                    className="sky-icon"
                    aria-label={item + " aşağı"}
                    disabled={i === order.length - 1}
                    onClick={() => move(i, i + 1)}
                  >
                    <ArrowDown />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="sky-fields">
            {specs.map(([key, name, type]) => {
              const common = {
                value: fields[key] ?? "",
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
                ) => set(key, e.target.value),
              };
              return (
                <label
                  key={key}
                  className={"sky-field " + (!type || type === "area" ? "wide" : "")}
                >
                  {name}
                  {Array.isArray(type) ? (
                    <select {...common}>
                      {type.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  ) : type === "area" ? (
                    <textarea rows={5} maxLength={4000} {...common} />
                  ) : (
                    <input
                      type={type || "text"}
                      {...common}
                      value={type === "color" ? fields[key] || "#6944ea" : common.value}
                    />
                  )}
                </label>
              );
            })}
          </div>
          <div className="sky-actions">
            <label className="sky-tick">
              <input type="checkbox" checked={enabled} onChange={(e) => toggle(e.target.checked)} />
              Etkin
            </label>
            <button disabled={busy} className="sky-btn fill">
              <Save />
              Kaydet
            </button>
            {kind === "mail" && (
              <button
                type="button"
                className="sky-btn"
                disabled={busy || !fields.body || !label}
                onClick={() =>
                  run(
                    () => sendTest({ data: { title: label, body: fields.body } }),
                    "Test e-postası gönderilsin mi?",
                    "Test gönderildi.",
                  )
                }
              >
                Test gönder
              </button>
            )}
          </div>
        </form>
      </section>
      <aside className="sky-stack sky-sticky">
        <div className="sky-sheet sky-stack">
          <h3 className="sky-actions">
            <Eye />
            Önizleme
          </h3>
          {kind === "layout" ? (
            <div className="sky-wire">
              <div className="sky-dots">
                <i />
                <i />
                <i />
              </div>
              {order.map((s) => (
                <div className="sky-layer" key={s}>
                  {s === "Arama" ? (
                    <div className="sky-mock-input">
                      <Search />
                      İlan ara
                    </div>
                  ) : (
                    <>
                      <strong>{s}</strong>
                      <div className={s === "Kategoriler" ? "sky-rounds" : "sky-blocks"}>
                        {Array.from({ length: s === "Kategoriler" ? 6 : 4 }, (_, i) => (
                          <span key={i} />
                        ))}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          ) : ["banner", "ad", "campaign"].includes(kind) ? (
            <div className="sky-poster">
              {img && <img src={img} alt="" />}
              <div>
                <small>{fields.mode || labels[kind]}</small>
                <h2>{label || "Başlık"}</h2>
                <p>{fields.body}</p>
                {fields.url && <ArrowUpRight />}
              </div>
            </div>
          ) : (
            <div className="sky-sample" style={{ borderTopColor: fields.color || undefined }}>
              {img && <img src={img} alt="" />}
              <small>{labels[kind]}</small>
              <h2>{label || "Başlık"}</h2>
              {fields.body && <p className="sky-body">{fields.body}</p>}
              {specs
                .filter(([k]) => k !== "body" && k !== "image" && fields[k])
                .map(([k, n]) => (
                  <p key={k}>
                    <small>{n}</small> {fields[k]}
                  </p>
                ))}
            </div>
          )}
        </div>
        {!!initial?.history?.length && (
          <div className="sky-sheet">
            <Details title="Önceki sürümler">
              {initial.history.map((v, i) => (
                <button
                  key={i}
                  className="sky-btn"
                  onClick={() => {
                    title(v.label);
                    update(v.fields);
                    toggle(v.enabled);
                  }}
                >
                  <History />
                  Sürüm {v.revision} · Taslağa al
                </button>
              ))}
            </Details>
          </div>
        )}
      </aside>
    </div>
  );
}
