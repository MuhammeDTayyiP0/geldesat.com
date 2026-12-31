import { useEffect, useSyncExternalStore } from "react";
export const COMPARE_STORAGE_KEY = "geldesat.compare.v1";
export const MAX_COMPARE_ITEMS = 4;
const COMPARE_EVENT = "geldesat:compare";

export type CompareItem = {
  id: string;
  title: string;
  price: number;
  currency: string;
  image: string | null;
};

const EMPTY_COMPARE: CompareItem[] = [];
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined = undefined;
let cachedItems: CompareItem[] = EMPTY_COMPARE;

function sanitizeItems(raw: unknown): CompareItem[] {
  if (!Array.isArray(raw)) return EMPTY_COMPARE;
  const seen = new Set<string>();
  const out: CompareItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Partial<CompareItem>;
    if (typeof item.id !== "string" || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push({
      id: item.id,
      title: typeof item.title === "string" ? item.title : "İlan",
      price: typeof item.price === "number" && Number.isFinite(item.price) ? item.price : 0,
      currency: typeof item.currency === "string" && item.currency ? item.currency : "TRY",
      image: typeof item.image === "string" && item.image ? item.image : null,
    });
    if (out.length >= MAX_COMPARE_ITEMS) break;
  }
  return out;
}

function readSnapshot(): CompareItem[] {
  if (typeof window === "undefined") return EMPTY_COMPARE;
  try {
    const raw = window.localStorage.getItem(COMPARE_STORAGE_KEY);
    if (raw === cachedRaw) return cachedItems;
    cachedRaw = raw;
    cachedItems = raw ? sanitizeItems(JSON.parse(raw)) : EMPTY_COMPARE;
    return cachedItems;
  } catch {
    return cachedItems;
  }
}

function writeItems(next: CompareItem[]) {
  const sanitized = sanitizeItems(next);
  const serialized = JSON.stringify(sanitized);
  cachedRaw = serialized;
  cachedItems = sanitized;
  if (typeof window !== "undefined") {
    try {
      if (sanitized.length === 0) window.localStorage.removeItem(COMPARE_STORAGE_KEY);
      else window.localStorage.setItem(COMPARE_STORAGE_KEY, serialized);
    } catch {
      // Storage may be full or disabled; in-memory state still updates.
    }
    window.dispatchEvent(new CustomEvent(COMPARE_EVENT));
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") return () => listeners.delete(listener);
  const onExternal = () => {
    cachedRaw = undefined;
    listener();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === COMPARE_STORAGE_KEY || e.key === null) onExternal();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(COMPARE_EVENT, onExternal);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(COMPARE_EVENT, onExternal);
  };
}

/** Reactive list of up to 4 listings queued for side-by-side comparison. */
export function useCompareList(): CompareItem[] {
  useEffect(() => {
    cachedRaw = undefined;
    for (const listener of listeners) listener();
  }, []);
  return useSyncExternalStore(subscribe, readSnapshot, () => EMPTY_COMPARE);
}

/** Adds or removes `item` in the comparison queue (max 4 items). */
export function toggleCompare(item: CompareItem): { added: boolean; full: boolean } {
  const current = readSnapshot();
  if (current.some((x) => x.id === item.id)) {
    writeItems(current.filter((x) => x.id !== item.id));
    return { added: false, full: false };
  }
  if (current.length >= MAX_COMPARE_ITEMS) {
    return { added: false, full: true };
  }
  writeItems([...current, item]);
  return { added: true, full: false };
}

/** Removes one listing by id from the comparison queue. */
export function removeCompare(id: string): void {
  const current = readSnapshot();
  if (!current.some((x) => x.id === id)) return;
  writeItems(current.filter((x) => x.id !== id));
}

/** Empties the comparison queue. */
export function clearCompare(): void {
  if (readSnapshot().length === 0) return;
  writeItems(EMPTY_COMPARE);
}
