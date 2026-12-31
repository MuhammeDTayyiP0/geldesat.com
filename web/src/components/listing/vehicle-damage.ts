export type DamagePartState = "orijinal" | "lokal" | "boyali" | "degisen";

export type DamagePartId =
  | "on_tampon"
  | "kaput"
  | "tavan"
  | "bagaj"
  | "arka_tampon"
  | "sol_on_camurluk"
  | "sol_on_kapi"
  | "sol_arka_kapi"
  | "sol_arka_camurluk"
  | "sag_on_camurluk"
  | "sag_on_kapi"
  | "sag_arka_kapi"
  | "sag_arka_camurluk";

export type VehicleDamageData = {
  parts: Record<DamagePartId, DamagePartState>;
  tramer: number | null;
};

export const DAMAGE_PARTS: ReadonlyArray<{ id: DamagePartId; label: string; shortLabel: string }> = [
  { id: "on_tampon", label: "Ön Tampon", shortLabel: "Ön Tampon" },
  { id: "kaput", label: "Kaput", shortLabel: "Kaput" },
  { id: "tavan", label: "Tavan", shortLabel: "Tavan" },
  { id: "bagaj", label: "Bagaj", shortLabel: "Bagaj" },
  { id: "arka_tampon", label: "Arka Tampon", shortLabel: "Arka Tampon" },
  { id: "sol_on_camurluk", label: "Sol Ön Çamurluk", shortLabel: "Sol Ön Çam." },
  { id: "sol_on_kapi", label: "Sol Ön Kapı", shortLabel: "Sol Ön Kapı" },
  { id: "sol_arka_kapi", label: "Sol Arka Kapı", shortLabel: "Sol Arka Kapı" },
  { id: "sol_arka_camurluk", label: "Sol Arka Çamurluk", shortLabel: "Sol Arka Çam." },
  { id: "sag_on_camurluk", label: "Sağ Ön Çamurluk", shortLabel: "Sağ Ön Çam." },
  { id: "sag_on_kapi", label: "Sağ Ön Kapı", shortLabel: "Sağ Ön Kapı" },
  { id: "sag_arka_kapi", label: "Sağ Arka Kapı", shortLabel: "Sağ Arka Kapı" },
  { id: "sag_arka_camurluk", label: "Sağ Arka Çamurluk", shortLabel: "Sağ Arka Çam." },
];

export const DAMAGE_STATES: ReadonlyArray<{
  key: DamagePartState;
  code: string;
  label: string;
  badgeClass: string;
  dotClass: string;
  svgFill: string;
  svgStroke: string;
}> = [
  {
    key: "orijinal",
    code: "0",
    label: "Orijinal",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dotClass: "bg-emerald-500",
    svgFill: "fill-emerald-500/15 hover:fill-emerald-500/25",
    svgStroke: "stroke-emerald-600/55 dark:stroke-emerald-400/60",
  },
  {
    key: "lokal",
    code: "1",
    label: "Lokal Boyalı",
    badgeClass: "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300",
    dotClass: "bg-amber-500",
    svgFill: "fill-amber-500/35 hover:fill-amber-500/45",
    svgStroke: "stroke-amber-600 dark:stroke-amber-400",
  },
  {
    key: "boyali",
    code: "2",
    label: "Boyalı",
    badgeClass: "border-blue-500/35 bg-blue-500/15 text-blue-700 dark:text-blue-300",
    dotClass: "bg-blue-500",
    svgFill: "fill-blue-500/35 hover:fill-blue-500/45",
    svgStroke: "stroke-blue-600 dark:stroke-blue-400",
  },
  {
    key: "degisen",
    code: "3",
    label: "Değişen",
    badgeClass: "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-300",
    dotClass: "bg-rose-500",
    svgFill: "fill-rose-500/35 hover:fill-rose-500/45",
    svgStroke: "stroke-rose-600 dark:stroke-rose-400",
  },
];

export const STATE_BY_KEY = new Map(DAMAGE_STATES.map((s) => [s.key, s]));
const STATE_BY_CODE = new Map(DAMAGE_STATES.map((s) => [s.code, s.key]));
export const NEXT_STATE: Record<DamagePartState, DamagePartState> = {
  orijinal: "lokal",
  lokal: "boyali",
  boyali: "degisen",
  degisen: "orijinal",
};

export function createEmptyDamageData(): VehicleDamageData {
  const parts = {} as Record<DamagePartId, DamagePartState>;
  for (const part of DAMAGE_PARTS) parts[part.id] = "orijinal";
  return { parts, tramer: null };
}

/** Parses either the compact `{ p, t }` format or verbose `{ parts, tramer }` JSON. */
export function parseDamageValue(raw: unknown): VehicleDamageData {
  const empty = createEmptyDamageData();
  if (typeof raw !== "string" || !raw.trim()) return empty;
  try {
    const parsed = JSON.parse(raw) as {
      p?: unknown;
      t?: unknown;
      parts?: Record<string, unknown>;
      tramer?: unknown;
    };
    if (!parsed || typeof parsed !== "object") return empty;

    if (typeof parsed.p === "string") {
      DAMAGE_PARTS.forEach((part, idx) => {
        const mapped = STATE_BY_CODE.get(parsed.p?.toString().charAt(idx) ?? "0");
        if (mapped) empty.parts[part.id] = mapped;
      });
    } else if (parsed.parts && typeof parsed.parts === "object") {
      for (const part of DAMAGE_PARTS) {
        const val = parsed.parts[part.id];
        if (typeof val === "string" && STATE_BY_KEY.has(val as DamagePartState)) {
          empty.parts[part.id] = val as DamagePartState;
        }
      }
    }

    const rawTramer = parsed.t !== undefined ? parsed.t : parsed.tramer;
    if (typeof rawTramer === "number" && Number.isFinite(rawTramer) && rawTramer >= 0) {
      empty.tramer = Math.round(rawTramer);
    }
    return empty;
  } catch {
    return empty;
  }
}

/**
 * Serializes into a compact JSON string (`<= 50` chars) so it fits strict
 * attribute value limits while encoding all 13 parts and optional tramer.
 * Returns `""` when every part is original and no tramer value was entered.
 */
export function serializeDamageValue(data: VehicleDamageData): string {
  const hasNonOriginal = DAMAGE_PARTS.some((p) => data.parts[p.id] && data.parts[p.id] !== "orijinal");
  const hasTramer = typeof data.tramer === "number" && Number.isFinite(data.tramer) && data.tramer >= 0;
  if (!hasNonOriginal && !hasTramer) return "";

  const codes = DAMAGE_PARTS.map((p) => STATE_BY_KEY.get(data.parts[p.id] ?? "orijinal")?.code ?? "0").join("");
  const payload: { p: string; t?: number } = { p: codes };
  if (hasTramer) payload.t = Math.round(data.tramer as number);
  return JSON.stringify(payload);
}

/** True when serialized damage or tramer information is present. */
export function hasDamageData(raw: unknown): boolean {
  if (typeof raw !== "string" || !raw.trim()) return false;
  const parsed = parseDamageValue(raw);
  return DAMAGE_PARTS.some((p) => parsed.parts[p.id] !== "orijinal") || parsed.tramer !== null;
}

/** Derives summary counts per state across the 13 body panels. */
export function summarizeDamage(data: VehicleDamageData): Record<DamagePartState, number> {
  const counts: Record<DamagePartState, number> = { orijinal: 0, lokal: 0, boyali: 0, degisen: 0 };
  for (const part of DAMAGE_PARTS) {
    counts[data.parts[part.id] ?? "orijinal"] += 1;
  }
  return counts;
}
