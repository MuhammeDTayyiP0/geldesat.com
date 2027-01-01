import { createContext, useContext, useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Scope } from "@/lib/admin-access";
import { rootKey, type Page } from "./core";
export type Notice = { text: string; bad?: boolean };
export type Workspace = {
  scope: Scope;
  open: (id: Page, term?: string) => void;
  confirm: (question: string) => Promise<boolean>;
  notify: (msg: Notice) => void;
  night: boolean;
};
export const Context = createContext<Workspace | null>(null);
export function useSpace() {
  const value = useContext(Context);
  if (!value) throw Error("Panel başlatılamadı.");
  return value;
}
export function useTask() {
  const { notify, confirm } = useSpace();
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function run(
    job: () => Promise<unknown>,
    question?: string,
    success = "Değişiklik kaydedildi.",
    after?: () => void,
  ) {
    if (lock.current) return;
    lock.current = true;
    try {
      if (question && !(await confirm(question))) return;
      setBusy(true);
      await job();
      await cache.invalidateQueries({ queryKey: [rootKey] });
      after?.();
      notify({ text: success });
    } catch (err) {
      notify({ text: err instanceof Error ? err.message : "İşlem tamamlanamadı.", bad: true });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, run };
}
