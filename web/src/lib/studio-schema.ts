import { z } from "zod";
export const kinds = [
  "banner",
  "ad",
  "campaign",
  "package",
  "coupon",
  "plan",
  "restriction",
  "limit",
  "word",
  "reply",
  "mail",
  "automatic",
  "refund",
  "backup",
  "brand",
  "policy",
  "maintenance",
  "layout",
  "risk",
  "seo",
] as const;
export type Kind = (typeof kinds)[number];
export type Fields = Record<string, string>;
export const labels: Record<Kind, string> = {
  banner: "Manşetler",
  ad: "Reklam alanları",
  campaign: "Kampanyalar",
  package: "Doping paketleri",
  coupon: "Kuponlar",
  plan: "Mağaza teklifleri",
  restriction: "Kısıtlamalar",
  limit: "Üye kotası",
  word: "Yasaklı içerik",
  reply: "Hazır cevaplar",
  mail: "E-posta şablonları",
  automatic: "Otomasyon",
  refund: "İade takibi",
  backup: "Yedek kayıtları",
  brand: "Marka ve bağlantılar",
  policy: "İlan kuralları",
  maintenance: "Bakım modu",
  layout: "Ana sayfa sırası",
  risk: "Risk eşikleri",
  seo: "Arama görünümü",
};
export const single: Kind[] = ["brand", "policy", "maintenance", "layout", "risk", "seo"];
export const sections = [
  "Arama",
  "Kategoriler",
  "Vitrin",
  "Yakınımda",
  "Acil",
  "Fiyatı düşenler",
  "Son baktıklarım",
  "En yeni",
];
export const recordInput = z.object({
  id: z.string().max(100).optional(),
  revision: z.number().int().positive().optional(),
  kind: z.enum(kinds),
  label: z.string().trim().min(1).max(140),
  fields: z
    .record(z.string().max(50), z.string().max(4000))
    .refine((f) => Object.keys(f).length <= 30),
  enabled: z.boolean(),
});
export type StudioRecord = z.infer<typeof recordInput> & {
  id: string;
  revision: number;
  updated: string;
};
export function safeUrl(url: string) {
  return (
    !url ||
    (/^https:\/\/[^\s\\]+$/i.test(url) && URL.canParse(url)) ||
    /^\/(?!\/)[^\s\\]*$/.test(url)
  );
}
export function validateRecord({ kind, fields: f, label }: z.infer<typeof recordInput>) {
  const required = (...keys: string[]) => {
    if (keys.some((k) => !f[k]?.trim())) throw new Error("Zorunlu alanları doldurun.");
  };
  const integer = (key: string, max: number, min = 1) => {
    if (!/^\d+$/.test(f[key]) || Number(f[key]) < min || Number(f[key]) > max)
      throw new Error(min + " ile " + max + " arasında tam sayı girin.");
  };
  for (const key of ["url", "image", "logo", "favicon", "whatsapp", "social", "share"])
    if (f[key] && !safeUrl(f[key])) throw new Error("Bağlantılar HTTPS veya / ile başlamalı.");
  for (const key of ["start", "end"])
    if (
      f[key] &&
      (!/^\d{4}-\d\d-\d\d$/.test(f[key]) ||
        !Number.isFinite(Date.parse(f[key])) ||
        new Date(f[key]).toISOString().slice(0, 10) !== f[key])
    )
      throw new Error("Tarihi kontrol edin.");
  if (f.start && f.end && f.start > f.end)
    throw new Error("Bitiş tarihi başlangıçtan önce olamaz.");
  if (kind === "brand" && f.color && !/^#[0-9a-f]{6}$/i.test(f.color))
    throw new Error("Geçersiz renk.");
  if (kind === "layout") {
    const order = f.order?.split("|") ?? [];
    if (
      order.length !== sections.length ||
      new Set(order).size !== order.length ||
      order.some((k) => !sections.includes(k))
    )
      throw new Error("Bölüm sırasını kontrol edin.");
  }
  if (kind === "package") {
    integer("price", 1000000);
    integer("credits", 100000);
    integer("days", 365);
    if (!["ACIL", "VITRIN"].includes(f.type)) throw new Error("Paket türünü seçin.");
  }
  if (kind === "coupon") {
    integer("percent", 99);
    if (f.referrer || f.reward) {
      required("referrer");
      integer("reward", 10000);
      if (f.audience !== "İlk sipariş") throw new Error("Davet indirimi ilk siparişe özel olmalı.");
    }
    if (!/^[A-Z0-9_-]{2,30}$/.test(label))
      throw new Error("Kod için büyük Latin harfleri ve rakam kullanın.");
  }
  if (kind === "word" && label.length < 2) throw new Error("En az iki karakter girin.");
  if (kind === "policy") {
    integer("max", 10000);
    integer("daily", 1000);
    integer("days", 365);
    integer("photos", 10);
  }
  if (kind === "limit") {
    required("user");
    integer("max", 10000);
  }
  if (kind === "restriction") {
    required("user", "end", "reason");
    if (!["İlan", "Mesaj", "İkisi"].includes(f.type)) throw new Error("Kısıtlama seçin.");
  }
  if (kind === "automatic") {
    integer("threshold", 10000);
    required("type");
  }
  if (kind === "risk") {
    integer("reports", 100);
    integer("daily", 100);
    integer("price", 100);
  }
  if (kind === "plan") {
    if (!["PRO", "PREMIUM"].includes(f.tier)) throw new Error("Mağaza planını seçin.");
    integer("monthly", 1000000);
    integer("annual", 10000000);
  }
  if (kind === "refund") {
    required("order", "status");
    integer("amount", 1000000);
  }
  if (kind === "mail" || kind === "reply") required("body");
}
export const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" }).format(new Date());
export function current(f: Fields, date = today()) {
  return (!f.start || f.start <= date) && (!f.end || f.end >= date);
}
