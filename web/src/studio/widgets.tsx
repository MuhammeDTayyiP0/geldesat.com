import { useEffect, useRef, type ReactNode } from "react";
import {
  X,
  SearchX,
  RefreshCw,
  LoaderCircle,
  ChevronDown,
  ChevronRight,
  Inbox,
  ImageOff,
} from "lucide-react";
import { badgeNames, initials } from "./core";
export function Modal({
  name,
  close,
  children,
  side = false,
  compact = false,
}: {
  name: string;
  close: () => void;
  children: ReactNode;
  side?: boolean;
  compact?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      el.close();
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <dialog
      aria-label={name}
      className={side ? "sky-drawer" : compact ? "sky-confirm" : "sky-search"}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close();
        }
      }}
    >
      <div className="sky-modal-head">
        <h2>{name}</h2>
        <button aria-label="Kapat" className="sky-icon" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Wait({ query }: { query: { error: Error | null; refetch: () => unknown } }) {
  return (
    <div className="sky-blank" role="status">
      {query.error ? (
        <>
          <SearchX />
          <b>Veriler alınamadı</b>
          <p>{query.error.message}</p>
          <button onClick={() => query.refetch()}>
            <RefreshCw />
            Tekrar dene
          </button>
        </>
      ) : (
        <>
          <LoaderCircle className="sky-spin" />
          Yükleniyor…
        </>
      )}
    </div>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="sky-blank">
      <Inbox />
      {children}
    </div>
  );
}
export function Tag({ value }: { value: string }) {
  const mood = ["PAID", "ACTIVE", "APPROVED", "Etkin", "Yanıtlandı", "Hazır"].includes(value)
    ? "green"
    : ["REJECTED", "CANCELLED", "Engelli", "Başarısız", "Sorun"].includes(value)
      ? "rose"
      : ["PENDING", "OPEN", "Yeni", "Bekliyor"].includes(value)
        ? "orange"
        : "";
  return <span className={"sky-tag " + mood}>{badgeNames[value] || value}</span>;
}
export function Face({
  name,
  src,
  photo = false,
}: {
  name: string;
  src?: string | null;
  photo?: boolean;
}) {
  return (
    <span className={"sky-face" + (photo ? " photo" : "")}>
      {photo ? <ImageOff /> : initials(name)}
      {src && (
        <img src={src} alt="" loading="lazy" onError={(e) => (e.currentTarget.hidden = true)} />
      )}
    </span>
  );
}
export function PanelLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className="sky-link" onClick={onClick}>
      {children}
      <ChevronRight />
    </button>
  );
}
export function Select({
  label,
  value,
  choices,
  change,
}: {
  label: string;
  value: string;
  choices: Record<string, string>;
  change: (v: string) => void;
}) {
  return (
    <div className="sky-select">
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {Object.entries(choices).map(([k, v]) => (
          <option value={k} key={k}>
            {v}
          </option>
        ))}
      </select>
      <ChevronDown />
    </div>
  );
}
export function Table({ rows }: { rows: Record<string, unknown>[] }) {
  if (!rows.length) return <Empty>Henüz veri yok.</Empty>;
  const keys = Object.keys(rows[0]);
  return (
    <div className="sky-over">
      <table>
        <thead>
          <tr>
            {keys.map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {keys.map((k) => (
                <td key={k}>{String(r[k] ?? "—")}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
