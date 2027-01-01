import {
  LayoutDashboard,
  ChartSpline,
  ClipboardCheck,
  Tags,
  ShieldAlert,
  MessagesSquare,
  UsersRound,
  Store,
  WalletCards,
  GalleryHorizontal,
  SlidersHorizontal,
  Mail,
  Laptop,
  Settings2,
  type LucideIcon,
} from "lucide-react";
import { labels, type Kind } from "@/lib/studio-schema";
import { permitted, type Grant, type Scope } from "@/lib/admin-access";
export const pages = {
  home: "Genel bakış",
  insights: "İstatistikler",
  pending: "Onay kuyruğu",
  listings: "Tüm ilanlar",
  trash: "Çöp kutusu",
  reports: "Şikâyetler",
  reviews: "Değerlendirmeler",
  risks: "Risk analizi",
  users: "Üye rehberi",
  inbox: "Destek talepleri",
  applications: "Mağaza başvuruları",
  stores: "Mağazalar",
  orders: "Havale onayları",
  ledger: "Kredi hareketleri",
  pages: "İçerik sayfaları",
  categories: "Kategoriler",
  attributes: "İlan özellikleri",
  broadcast: "Toplu bildirim",
  site: "Şirket ve banka",
  mobile: "Mobil uygulama",
  ota: "Uygulama sürümleri",
  moderation: "Onay politikası",
  system: "Sistem sağlığı",
  flags: "Özellik anahtarları",
  runs: "Otomasyon günlüğü",
  audit: "İşlem geçmişi",
  ...labels,
};
export type Page = keyof typeof pages;
export type Board = Exclude<
  Page,
  | Kind
  | "home"
  | "insights"
  | "broadcast"
  | "site"
  | "mobile"
  | "ota"
  | "moderation"
  | "system"
  | "flags"
  | "runs"
>;
export interface Section {
  title: string;
  icon: LucideIcon;
  items: Page[];
  heading?: string;
}
export const sections: Section[] = [
  { title: "Genel bakış", icon: LayoutDashboard, items: ["home"] },
  { title: "İstatistikler", icon: ChartSpline, items: ["insights"] },
  { heading: "Operasyon", title: "Onay kuyruğu", icon: ClipboardCheck, items: ["pending"] },
  {
    title: "İlanlar",
    icon: Tags,
    items: ["listings", "trash", "categories", "attributes", "moderation", "policy", "word"],
  },
  { title: "Üyeler", icon: UsersRound, items: ["users", "restriction", "limit"] },
  { title: "Denetim", icon: ShieldAlert, items: ["reports", "risks", "reviews", "risk"] },
  { title: "Destek", icon: MessagesSquare, items: ["inbox", "reply"] },
  {
    heading: "Ticaret",
    title: "Mağazalar",
    icon: Store,
    items: ["stores", "applications", "plan"],
  },
  {
    title: "Finans",
    icon: WalletCards,
    items: ["orders", "ledger", "refund", "package", "coupon"],
  },
  {
    heading: "Yayın",
    title: "Site tasarımı",
    icon: GalleryHorizontal,
    items: ["layout", "banner", "ad", "brand", "campaign", "seo", "pages"],
  },
  { title: "İletişim", icon: Mail, items: ["broadcast", "mail"] },
  { title: "Otomasyon", icon: SlidersHorizontal, items: ["automatic", "runs"] },
  { title: "Teknik izleme", icon: Laptop, items: ["system", "ota", "backup", "audit"] },
  { title: "Ayarlar", icon: Settings2, items: ["site", "mobile", "flags", "maintenance"] },
];
const roles: Partial<Record<Page, Grant>> = {
  insights: "dashboard",
  pending: "moderation",
  listings: "moderation",
  trash: "moderation",
  reports: "moderation",
  reviews: "moderation",
  risks: "moderation",
  users: "userRead",
  inbox: "support",
  orders: "finance",
  ledger: "finance",
  system: "technical",
  ota: "technical",
  categories: "catalog",
  attributes: "catalog",
  pages: "catalog",
};
export function allowed(scope: Scope, id: Page) {
  return id === "home" || permitted(scope, roles[id] ?? "owner");
}
export function chapters(scope: Scope) {
  return sections
    .map((s) => ({ ...s, items: s.items.filter((id) => allowed(scope, id)) }))
    .filter((s) => s.items.length);
}
export function readPlace(scope: Scope, hash: string) {
  const [, key, raw] = /^#v2\/([a-z]+)(?:\/(.*))?$/.exec(hash) ?? [];
  const page =
    key && Object.hasOwn(pages, key) && allowed(scope, key as Page) ? (key as Page) : "home";
  let term = "";
  try {
    term = decodeURIComponent(raw || "").slice(0, 150);
  } catch {
    /* malformed deep link */
  }
  return { page, term };
}
export const number = (n: number) =>
  new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(n);
export const money = (n: number, currency = "TRY") =>
  new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: ["TRY", "USD", "EUR"].includes(currency) ? currency : "TRY",
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(n);
export function date(input: string, short = false) {
  const d = new Date(input);
  return Number.isNaN(+d)
    ? "—"
    : d.toLocaleString("tr-TR", {
        timeZone: "Europe/Istanbul",
        day: "numeric",
        month: "short",
        ...(short ? {} : { year: "numeric", hour: "2-digit", minute: "2-digit" }),
      });
}
export const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("ı", "i");
export const initials = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toLocaleUpperCase("tr-TR") || "G";
export const badgeNames: Record<string, string> = {
  OPEN: "Açık",
  CLOSED: "Kapalı",
  ACTIVE: "Yayında",
  PENDING: "Bekliyor",
  PAID: "Ödendi",
  REJECTED: "Reddedildi",
  APPROVED: "Onaylandı",
  SOLD: "Satıldı",
  EXPIRED: "Süresi doldu",
  INACTIVE: "Pasif",
  CANCELLED: "İptal",
  USER: "Üye",
  ADMIN: "Yönetici",
  ALL: "Tümü",
};
export const rootKey = "gsv";
