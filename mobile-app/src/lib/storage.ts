import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

/** Small per-device lists (recent searches). Failures fall back to empty. */
async function readList<T>(key: string): Promise<T[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

async function writeList<T>(key: string, items: T[]) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Storage full or unavailable: the list is only a convenience.
  }
}

const listeners = new Map<string, Set<() => void>>();
function notify(key: string) {
  for (const fn of listeners.get(key) ?? []) fn();
}

function useStoredList<T>(key: string): [T[], () => void] {
  const [items, setItems] = useState<T[]>([]);
  const reload = useCallback(() => {
    void readList<T>(key).then(setItems);
  }, [key]);
  useEffect(() => {
    reload();
    const set = listeners.get(key) ?? new Set();
    set.add(reload);
    listeners.set(key, set);
    return () => {
      set.delete(reload);
    };
  }, [key, reload]);
  return [items, reload];
}

// ─── Recent searches ────────────────────────────────────────────────────────

const SEARCH_KEY = 'geldesat.recentSearches.v1';

export async function rememberSearch(q: string) {
  const term = q.trim();
  if (term.length < 2) return;
  const list = (await readList<string>(SEARCH_KEY)).filter((x) => x.toLocaleLowerCase('tr') !== term.toLocaleLowerCase('tr'));
  await writeList(SEARCH_KEY, [term, ...list].slice(0, 10));
  notify(SEARCH_KEY);
}

export async function forgetSearch(q: string) {
  await writeList(SEARCH_KEY, (await readList<string>(SEARCH_KEY)).filter((x) => x !== q));
  notify(SEARCH_KEY);
}

export async function clearSearches() {
  await writeList(SEARCH_KEY, []);
  notify(SEARCH_KEY);
}

export function useRecentSearches() {
  return useStoredList<string>(SEARCH_KEY)[0];
}

// ─── View layout preference (grid / list) ────────────────────────────────────

export type ViewLayout = 'grid' | 'list';
const VIEW_LAYOUT_KEY = 'geldesat.viewLayout.v1';
let cachedLayout: ViewLayout = 'grid';

export function useViewLayout(): [ViewLayout, (next: ViewLayout | ((prev: ViewLayout) => ViewLayout)) => void] {
  const [layout, setLayoutState] = useState<ViewLayout>(cachedLayout);
  useEffect(() => {
    let alive = true;
    const sync = () => {
      if (alive) setLayoutState(cachedLayout);
    };
    const set = listeners.get(VIEW_LAYOUT_KEY) ?? new Set();
    set.add(sync);
    listeners.set(VIEW_LAYOUT_KEY, set);
    void AsyncStorage.getItem(VIEW_LAYOUT_KEY)
      .then((raw) => {
        if (raw === 'list' || raw === 'grid') {
          cachedLayout = raw;
          if (alive) setLayoutState(raw);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      set.delete(sync);
    };
  }, []);
  const setLayout = useCallback((next: ViewLayout | ((prev: ViewLayout) => ViewLayout)) => {
    const resolved = typeof next === 'function' ? next(cachedLayout) : next;
    cachedLayout = resolved;
    setLayoutState(resolved);
    notify(VIEW_LAYOUT_KEY);
    void AsyncStorage.setItem(VIEW_LAYOUT_KEY, resolved).catch(() => undefined);
  }, []);
  return [layout, setLayout];
}

// ─── Listing draft (post wizard) ────────────────────────────────────────────

const DRAFT_KEY = 'geldesat.listingDraft.v2';
export const draftKey = (owner: string) => DRAFT_KEY + '.' + encodeURIComponent(owner);

/** A saved draft and when it was saved; only the account that wrote it gets it back. */
export type StoredDraft<T> = { owner: string; savedAt: number; draft: T };

export async function saveDraft<T>(draft: T, owner: string) {
  try {
    const stored: StoredDraft<T> = { owner, savedAt: Date.now(), draft };
    await AsyncStorage.setItem(draftKey(owner), JSON.stringify(stored));
  } catch {
    // ignore
  }
}

export async function loadDraft<T>(owner: string): Promise<StoredDraft<T> | null> {
  try {
    const raw = (await AsyncStorage.getItem(draftKey(owner))) ?? (await AsyncStorage.getItem(DRAFT_KEY));
    const stored = raw ? (JSON.parse(raw) as StoredDraft<T>) : null;
    return stored?.owner === owner ? stored : null;
  } catch {
    return null;
  }
}

export async function clearDraft(owner:string) {
  try {
    // v1 drafts had no owner: dropped with the current one.
    await AsyncStorage.multiRemove([draftKey(owner), 'geldesat.listingDraft.v1']);
    const legacy = await AsyncStorage.getItem(DRAFT_KEY);
    if (legacy && JSON.parse(legacy)?.owner === owner) await AsyncStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

// ─── Misc flags ─────────────────────────────────────────────────────────────

const DEVICE_KEY = 'geldesat.deviceId.v1';

/** Stable random id for A/B buckets before sign-in. */
export async function deviceId(): Promise<string> {
  try {
    const existing = await AsyncStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const id = `dev_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    await AsyncStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return 'guest';
  }
}
