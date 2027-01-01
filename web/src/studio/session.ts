import { createContext, useContext } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Scope } from "@/lib/admin-access";
export const fmt = (n: number) => Number(n ?? 0).toLocaleString("tr-TR");
export const date = (s: string) =>
  new Date(s).toLocaleString("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Istanbul",
  });
export function go(id: string, q = "") {
  location.hash = "v2/" + id + "/" + encodeURIComponent(q);
}
export const Session = createContext<{ scope: Scope; flash: (s: string) => void }>({
  scope: "owner",
  flash: () => {},
});
export function useAction() {
  const client = useQueryClient();
  const { flash } = useContext(Session);
  const m = useMutation({
    mutationFn: (job: () => Promise<unknown>) => job(),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["studio"] });
      flash("İşlem tamamlandı");
    },
    onError: (e) => flash(e.message),
  });
  return {
    busy: m.isPending,
    act: (job: () => Promise<unknown>, prompt?: string) => {
      if (!m.isPending && (!prompt || window.confirm(prompt))) m.mutate(job);
    },
    error: m.error?.message,
  };
}
