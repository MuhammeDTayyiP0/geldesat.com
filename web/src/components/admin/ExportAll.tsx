import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { collectPages } from "./export-pages";
import { n, errorMessage } from "./format";
export function ExportAll<T>({
  load,
  id,
  save,
  disabled,
}: {
  load: (page: number) => Promise<{ rows: T[]; total: number }>;
  id: (row: T) => string;
  save: (rows: T[]) => void;
  disabled: boolean;
}) {
  const [progress, setProgress] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function start() {
    if (active.current) {
      active.current.abort();
      return;
    }
    const task = new AbortController();
    active.current = task;
    setProgress("Hazırlanıyor");
    try {
      const rows = await collectPages(
        load,
        id,
        (a, b) => setProgress(n(a) + " / " + n(b)),
        () => task.signal.aborted,
      );
      if (rows && !task.signal.aborted) save(rows);
    } catch (e) {
      if (!task.signal.aborted) toast.error(errorMessage(e));
    } finally {
      active.current = null;
      setProgress("");
    }
  }
  return (
    <Button size="sm" variant="outline" disabled={disabled && !progress} onClick={() => void start()}>
      <Download size={15} />
      {progress ? progress + " · İptal" : "CSV (tüm sonuçlar)"}
    </Button>
  );
}
