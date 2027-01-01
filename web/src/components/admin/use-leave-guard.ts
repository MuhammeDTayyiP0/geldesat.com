import { useBlocker } from "@tanstack/react-router";
import { useConfirm } from "./dialog-hooks";

export function useLeaveGuard(dirty: boolean) {
  const { confirm } = useConfirm();
  useBlocker({
    disabled: !dirty,
    enableBeforeUnload: dirty,
    shouldBlockFn: async ({ current, next }) =>
      current.pathname !== next.pathname &&
      !(await confirm({
        title: "Kaydetmeden çıkılsın mı?",
        body: "Bu sayfadaki değişiklikler kaybolacak. Kaydetmek için düzenlemeye dönün.",
        confirmLabel: "Değişiklikleri sil ve çık",
        danger: true,
      })),
  });
}
