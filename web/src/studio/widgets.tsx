import type { ReactNode } from "react";
export function State({
  query,
}: {
  query: { isError: boolean; error: Error | null; refetch: () => unknown };
}) {
  return (
    <div className="st-box st-empty" role="status">
      {query.isError ? (
        <>
          <p>{query.error?.message || "Veriler alınamadı."}</p>
          <button onClick={() => query.refetch()}>Tekrar dene</button>
        </>
      ) : (
        <span className="st-pulse">Veriler yükleniyor…</span>
      )}
    </div>
  );
}
export function Split({
  list,
  children,
  selected,
  back,
}: {
  list: ReactNode;
  children: ReactNode;
  selected: boolean;
  back: () => void;
}) {
  return (
    <div className={"st-split " + (selected ? "selected" : "")}>
      <div className="st-list st-box">{list}</div>
      <section className="st-box st-inspect">
        <button className="st-back" onClick={back}>
          ← Listeye dön
        </button>
        {children}
      </section>
    </div>
  );
}
export function Grid({ items }: { items: Record<string, unknown>[] }) {
  if (!items.length) return <p className="st-empty">Henüz kayıt yok.</p>;
  const keys = Object.keys(items[0]);
  return (
    <div className="st-scroll">
      <table>
        <thead>
          <tr>
            {keys.map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((r, i) => (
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
