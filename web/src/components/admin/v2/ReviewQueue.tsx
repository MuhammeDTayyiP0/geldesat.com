import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { photoSrc } from "@/lib/images";
import type { AdminListingRow } from "@/lib/server/admin/listings";
import { Thumb } from "../ui";
import { age, money } from "../format";

export function ReviewQueue({
  rows,
  current,
  select,
}: {
  rows: AdminListingRow[];
  current: string | null;
  select: (id: string) => void;
}) {
  const [term, setTerm] = useState("");
  const active = useRef<HTMLButtonElement>(null);
  const needle = term.toLocaleLowerCase("tr").trim();
  const results = rows.filter((r) =>
    [r.title, r.seller_name, r.listing_no].join(" ").toLocaleLowerCase("tr").includes(needle),
  );
  useEffect(() => {
    const el = active.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    parent.scrollTo({
      top: el.offsetTop - parent.clientHeight / 2 + el.clientHeight / 2,
      left: el.offsetLeft - parent.clientWidth / 2 + el.clientWidth / 2,
    });
  }, [current]);
  return (
    <aside className="ws-panel min-w-0 self-start lg:sticky lg:top-20 lg:col-start-2 lg:row-start-1">
      <div className="flex items-center justify-between p-4 text-sm font-semibold">
        İnceleme sırası<span className="ws-count">{results.length}</span>
      </div>
      <label className="mx-3 mb-3 flex items-center gap-2 rounded-lg bg-bg px-3 text-muted">
        <Search size={15} />
        <input
          type="search"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Bu sayfada ara"
          aria-label="Bu sayfada ilan ara"
          className="h-9 min-w-0 flex-1 text-sm"
        />
      </label>
      <div className="relative flex overflow-auto lg:max-h-[calc(100dvh-220px)] lg:flex-col">
        {results.map((r) => (
          <button
            ref={r.id === current ? active : null}
            key={r.id}
            aria-pressed={current === r.id}
            onClick={() => select(r.id)}
            className="flex w-56 shrink-0 items-center gap-3 border-t border-border p-3 text-left hover:bg-elevated aria-pressed:bg-primary/10 lg:w-full"
          >
            <Thumb src={r.cover ? photoSrc(r.cover, 240) : null} className="size-12" />
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-sm font-semibold">{r.title}</strong>
              <span className="block truncate text-xs text-muted">{r.seller_name}</span>
              <span className="mt-1 flex flex-wrap justify-between gap-1 text-xs">
                <b className="text-primary">{money(r.price, r.currency)}</b>
                {age(r.created_at)}
              </span>
            </span>
          </button>
        ))}
        {!results.length && <p className="p-4 text-sm text-muted">Bu sayfada eşleşme yok.</p>}
      </div>
    </aside>
  );
}
