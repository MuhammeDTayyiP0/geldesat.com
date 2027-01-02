import { type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useTask } from "./session";
export type Row = Record<string, unknown>;
export function Field({
  name,
  label,
  value,
  options,
  type = "text",
  required,
  hint,
  minLength,
  maxLength,
  min,
  max,
}: {
  name: string;
  label: string;
  value?: unknown;
  options?: Record<string, string> | readonly string[];
  type?: string;
  required?: boolean;
  hint?: string;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
}) {
  const common = { name, required, defaultValue: String(value ?? ""), placeholder: hint };
  return (
    <label className="sky-field">
      <span>{label}</span>
      {options ? (
        <select {...common}>
          {Object.entries(options).map(([k, v]) => (
            <option key={k} value={Array.isArray(options) ? v : k}>
              {v}
            </option>
          ))}
        </select>
      ) : type === "area" ? (
        <textarea rows={4} minLength={minLength} maxLength={maxLength} {...common} />
      ) : (
        <input
          type={type}
          min={min}
          max={max}
          minLength={minLength}
          maxLength={maxLength}
          step={type === "number" ? "any" : undefined}
          {...common}
        />
      )}
    </label>
  );
}
export function Tick({ name, label, on }: { name: string; label: string; on?: boolean }) {
  return (
    <label className="sky-tick">
      <input type="checkbox" name={name} defaultChecked={on} />
      {label}
    </label>
  );
}
export function Details({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="sky-detail">
      <summary>
        {title}
        <ChevronDown />
      </summary>
      <div className="sky-stack">{children}</div>
    </details>
  );
}
export function Facts({ data }: { data: Row }) {
  return (
    <dl className="sky-facts">
      {Object.entries(data)
        .filter(([, v]) => v != null && v !== "")
        .map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>
              {typeof v === "boolean"
                ? v
                  ? "Evet"
                  : "Hayır"
                : typeof v === "object"
                  ? JSON.stringify(v)
                  : String(v)}
            </dd>
          </div>
        ))}
    </dl>
  );
}
export function Save({
  children,
  title = "Kaydet",
  submit,
  after,
  question,
  danger = false,
}: {
  children?: ReactNode;
  title?: string;
  submit: (fields: Record<string, string>) => Promise<unknown>;
  after?: () => void;
  question?: string;
  danger?: boolean;
}) {
  const { run, busy } = useTask();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fields = Object.fromEntries(new FormData(form)) as Record<string, string>;
        void run(() => submit(fields), question, undefined, after ?? (() => form.reset()));
      }}
    >
      <fieldset className="sky-stack" disabled={busy}>
        {children}
        <button type="submit" className={"sky-btn " + (danger ? "danger" : "fill")}>
          {busy ? "İşleniyor…" : title}
        </button>
      </fieldset>
    </form>
  );
}
