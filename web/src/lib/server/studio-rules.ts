import type { Sql } from "@/lib/db";
import { isFlagOn, normalizeFlags } from "@/lib/flags";
import { current, type Fields, type Kind } from "@/lib/studio-schema";
import { asJson } from "@/lib/utils";
export type Rule = { id: string; kind: Kind; fields: Fields; label: string; revision: number };
export async function rules(sql: Pick<Sql, "query">, kinds: Kind[]) {
  const rows = await sql.query<Rule>(
    "select id,kind,fields,label,revision from studio_records where enabled and kind=any($1::text[]) order by updated_at desc",
    [kinds],
  );
  return rows
    .map((r) => ({ ...r, fields: asJson<Fields>(r.fields, {}) }))
    .filter((r) => current(r.fields));
}
export async function activeRules(sql: Pick<Sql, "query">, user: string) {
  const [row] = await sql.query<{ value: unknown; admin: boolean }>(
    `select value,exists(select 1 from profiles where user_id=$1 and role='ADMIN' and banned_at is null and deletion_requested_at is null) as admin from app_config where key='features'`,
    [user],
  );
  if (
    !row ||
    !isFlagOn("studio_kural", normalizeFlags(asJson(row.value, {})).studio_kural, {
      unitId: user,
      platform: "web",
      isAdmin: row.admin,
    })
  )
    return [];
  return rules(sql, ["restriction", "limit", "policy", "word"]);
}
export async function checkPost(
  sql: Pick<Sql, "query">,
  user: string,
  kind: "İlan" | "Mesaj",
  text = "",
  category = "",
  photos = 0,
  extra = 0,
  known?: Rule[],
) {
  const all = known ?? (await activeRules(sql, user));
  for (const r of all) {
    const f = r.fields;
    if (r.kind === "restriction" && f.user === user && (f.type === kind || f.type === "İkisi"))
      throw new Error(kind + " işlemleri " + f.end + " tarihine kadar kısıtlandı.");
    if (
      r.kind === "word" &&
      (!f.category || f.category === category) &&
      text.toLocaleLowerCase("tr").includes(r.label.toLocaleLowerCase("tr"))
    )
      throw new Error("İçerik yayın kurallarına uygun değil.");
  }
  const policy = all.find((r) => r.kind === "policy")?.fields;
  if (kind === "İlan" && policy) {
    if (photos > Number(policy.photos))
      throw new Error("En fazla " + policy.photos + " fotoğraf ekleyebilirsiniz.");
    if (extra) {
      const [row] = await sql.query<{ n: number }>(
        `select count(*)::int n from listings where user_id=$1 and created_at>=date_trunc('day',now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul'`,
        [user],
      );
      if (row.n + extra > Number(policy.daily)) throw new Error("Günlük ilan sınırı aşıldı.");
    }
  }
  return Number(policy?.days ?? 30);
}
