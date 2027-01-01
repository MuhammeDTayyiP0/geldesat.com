import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouterState, useNavigate } from "@tanstack/react-router";
import { BookmarkPlus, Columns3, LayoutGrid, List, Rows3, X } from "lucide-react";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { toast } from "sonner";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useConfirm } from "../dialog-hooks";

const modes = [
  ["table", "Tablo", List],
  ["dense", "Sıkı", Rows3],
  ["cards", "Kart", LayoutGrid],
] as const;
type Mode = (typeof modes)[number][0];
export function Records({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const table = useRef<HTMLTableElement>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [hidden, setHidden] = useState<number[]>([]);
  const [view, setView] = useState<Mode>(
    ["/admin/magazalar", "/admin/ozellikler", "/admin/yorumlar"].includes(path) ? "cards" : "table",
  );
  const key = "gs:layout:" + path;
  useEffect(() => {
    const headers = Array.from(table.current?.tHead?.rows[0]?.cells ?? [], (c) => c.textContent?.trim() ?? "");
    setColumns(headers);
    try {
      const pref = localStorage.getItem(key);
      if (pref === "cards" || pref === "table" || pref === "dense") setView(pref);
    } catch {
      /* use default */
    }
  }, [key]);
  useEffect(() => {
    if (!table.current) return;
    for (const row of table.current.rows)
      Array.from(row.cells).forEach((cell, i) => {
        cell.style.display = hidden.includes(i) && cell.colSpan === 1 ? "none" : "";
      });
  }, [hidden, children]);
  return (
    <>
      <div className="ws-tools">
        <div className="ws-segments hidden md:flex">
          {modes.map(([id, label, Icon]) => (
            <button
              key={id}
              className="flex items-center gap-1.5"
              aria-pressed={view === id}
              onClick={() => {
                setView(id);
                try {
                  localStorage.setItem(key, id);
                } catch {
                  /* session only */
                }
              }}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>
        <Dropdown.Root modal={false}>
          <Dropdown.Trigger className="ml-auto flex items-center gap-2 rounded-lg border border-border px-3 py-2 font-medium">
            <Columns3 size={15} /> Sütunlar{hidden.length ? " · " + hidden.length + " gizli" : ""}
          </Dropdown.Trigger>
          <Dropdown.Portal>
            <Dropdown.Content
              align="end"
              className="z-[70] max-h-80 min-w-48 overflow-auto rounded-xl border border-border bg-surface p-2 text-sm text-fg shadow-xl"
            >
              {columns.map((name, i) =>
                name && i > 0 && i !== columns.length - 1 ? (
                  <Dropdown.CheckboxItem
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 outline-none data-highlighted:bg-elevated"
                    key={i}
                    checked={!hidden.includes(i)}
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={(v) => setHidden(v ? hidden.filter((x) => x !== i) : [...hidden, i])}
                  >
                    <span className="w-4">
                      <Dropdown.ItemIndicator>✓</Dropdown.ItemIndicator>
                    </span>
                    {name}
                  </Dropdown.CheckboxItem>
                ) : null,
              )}
              <Dropdown.Item onSelect={() => setHidden([])} className="cursor-pointer p-3 text-primary">
                Tümünü göster
              </Dropdown.Item>
            </Dropdown.Content>
          </Dropdown.Portal>
        </Dropdown.Root>
      </div>
      <div className="ws-table" data-view={view}>
        <table
          ref={table}
          className="admin-records w-full border-separate border-spacing-0 text-left text-sm md:min-w-[720px]"
        >
          {children}
        </table>
      </div>
    </>
  );
}
type Saved = { name: string; filters: Record<string, unknown> };
export function SavedViews() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const filters = useRouterState({ select: (s) => s.location.search });
  const { user } = useCurrentUserState();
  const navigate = useNavigate();
  const { prompt } = useConfirm();
  const [views, setViews] = useState<Saved[]>([]);
  const key = "gs:views:" + user?.id + ":" + path;
  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem(key) ?? "[]");
      setViews(Array.isArray(list) ? list.filter((v) => typeof v?.name === "string" && v.filters) : []);
    } catch {
      setViews([]);
    }
  }, [key]);
  function save(next: Saved[]) {
    setViews(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      toast.error("Bu tarayıcıda filtreler saklanamadı.");
    }
  }
  if (
    !["ilanlar", "kullanicilar", "finans", "magazalar", "sikayetler", "kayitlar", "yorumlar", "ozellikler"].includes(
      path.split("/")[2],
    )
  )
    return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
      {views.map((v) => (
        <div key={v.name} className="flex rounded-lg border border-border bg-surface">
          <button
            onClick={() => void navigate({ to: ".", search: () => v.filters })}
            className="py-2 pl-3 hover:text-primary"
          >
            {v.name}
          </button>
          <button
            className="px-2"
            aria-label={v.name + " filtresini kaldır"}
            onClick={() => save(views.filter((x) => x !== v))}
          >
            <X size={13} />
          </button>
        </div>
      ))}
      <button
        className="flex items-center gap-1.5 py-2 font-semibold text-primary"
        onClick={async () => {
          const name = (
            await prompt({
              title: "Filtreleri kaydet",
              label: "Görünüm adı",
              body: "Bu filtreler yalnızca bu tarayıcıda saklanır.",
              multiline: false,
              required: true,
              confirmLabel: "Kaydet",
            })
          )?.trim();
          if (name) save([...views.filter((v) => v.name !== name), { name, filters: { ...filters, page: undefined } }]);
        }}
      >
        <BookmarkPlus size={15} />
        Filtreleri kaydet
      </button>
    </div>
  );
}
