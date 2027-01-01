export const scopes = ["owner", "moderator", "finance", "support", "editor", "technical", "analyst"] as const;
export type Scope = (typeof scopes)[number];
export const scopeNames: Record<Scope, string> = {
  owner: "Süper yönetici",
  moderator: "Moderatör",
  finance: "Finans",
  support: "Destek",
  editor: "İçerik",
  technical: "Teknik",
  analyst: "Analist",
};
const grants = {
  dashboard: ["analyst"],
  moderation: ["moderator"],
  catalog: ["editor"],
  categoryRead: ["editor", "moderator"],
  userRead: ["finance", "support"],
  support: ["support"],
  finance: ["finance"],
  technical: ["technical"],
  listingRead: ["moderator", "support"],
  owner: [],
} satisfies Record<string, Scope[]>;
export type Grant = keyof typeof grants;
export function permitted(scope: Scope, grant: Grant) {
  return scope === "owner" || (grants[grant] as Scope[]).includes(scope);
}
const pages: Record<string, Grant> = {
  moderasyon: "moderation",
  ilanlar: "moderation",
  sikayetler: "moderation",
  yorumlar: "moderation",
  kategoriler: "catalog",
  ozellikler: "catalog",
  sayfalar: "catalog",
  kullanicilar: "support",
  finans: "finance",
  sistem: "technical",
  guncellemeler: "technical",
};
export function canVisit(scope: Scope, path: string) {
  return path === "/admin" || permitted(scope, pages[path.split("/")[2]] ?? "owner");
}
