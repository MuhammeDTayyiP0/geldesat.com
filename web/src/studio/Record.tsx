import { useId, useRef, useState, type ReactNode } from "react";
import {
  LayoutList,
  PencilLine,
  SlidersHorizontal,
  RotateCcw,
  Save,
  LoaderCircle,
  Check,
  ArrowRight,
  ChevronDown,
  type LucideIcon,
} from "lucide-react";
import { useSpace, useTask } from "./session";
import { Modal } from "./widgets";
import { changedFields, fieldError, labels, type Draft } from "./record-fields";
import { DraftFields } from "./DraftFields";
import "./record.css";

type Content = { children: ReactNode };
type Submit = (fields: Draft) => Promise<unknown>;
type Editor = { initial: Draft; submit: Submit; after: () => void };

async function canLeave(root: HTMLElement, confirm: ReturnType<typeof useSpace>["confirm"]) {
  if (root.querySelector("form[aria-busy=true],fieldset:disabled,[data-working=true]"))
    return false;
  if (!root.querySelector("form[data-dirty=true]")) return true;
  return confirm("Kaydetmediğiniz değişiklikler silinecek. Devam edilsin mi?");
}

export function RecordDialog({
  name,
  close,
  children,
}: Content & { name: string; close: () => void }) {
  const { confirm } = useSpace();
  const root = useRef<HTMLDivElement>(null);
  async function dismiss() {
    if (root.current && (await canLeave(root.current, confirm))) close();
  }
  return (
    <Modal name={name} side close={dismiss}>
      <div className="sky-record sky-stack" ref={root}>
        {children}
      </div>
    </Modal>
  );
}

const modes = [
  ["edit", "Düzenle", PencilLine],
  ["view", "Detay", LayoutList],
  ["manage", "Yönetim", SlidersHorizontal],
] as const;
type Mode = (typeof modes)[number][0];
type Props = {
  preview: (values: Draft) => ReactNode;
  view: ReactNode;
  edit: Editor | false;
  manage: ReactNode;
  inspect?: boolean;
  working?: boolean;
};
export function RecordView({ preview, view, edit, manage, inspect, working }: Props) {
  const [mode, setMode] = useState<Mode>(edit && !inspect ? "edit" : "view");
  const [draft, setDraft] = useState<{ initial: Draft; values: Draft } | null>(null);
  const [expanded, expand] = useState(false);
  const { confirm } = useSpace();
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const sections = { view, edit, manage };
  const active = sections[mode] ? mode : "view";
  async function switchTo(next: Mode) {
    const el = panel.current;
    if (
      !el ||
      next === active ||
      working ||
      el.querySelector("form[aria-busy=true],fieldset:disabled")
    )
      return;
    if (next === "manage") {
      if (!(await canLeave(el, confirm))) return;
      setDraft(null);
    }
    setMode(next);
    expand(false);
    el.querySelectorAll(".sr-scroll").forEach((region) => (region.scrollTop = 0));
  }
  const values = edit ? (draft?.values ?? edit.initial) : {};
  const dirty = edit && draft && changedFields(draft.initial, values).length > 0;
  return (
    <div className="sr-workspace" data-working={!!working}>
      <aside className="sr-preview" data-expanded={expanded}>
        <div className="sr-identity">{preview(active === "edit" ? values : {})}</div>
        <button
          className="sr-expand"
          aria-label={expanded ? "Özeti daralt" : "Özeti genişlet"}
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <ChevronDown />
        </button>
      </aside>
      <div role="group" aria-label="Kayıt görünümü" className="sr-switch">
        {modes.map(([key, label, Icon]) =>
          sections[key] ? (
            <button
              type="button"
              key={key}
              aria-pressed={key === active}
              aria-controls={id}
              onClick={() => switchTo(key)}
            >
              <Icon aria-hidden="true" />
              {label}
              {key === "edit" && dirty && (
                <i className="sr-dot" aria-label="Kaydedilmemiş değişiklikler" />
              )}
            </button>
          ) : null,
        )}
      </div>
      <div
        className="sr-content"
        ref={panel}
        id={id}
        role="region"
        aria-label={modes.find(([key]) => key === active)?.[1]}
      >
        {edit && (active === "edit" || draft) && (
          <PrimaryEditor
            hidden={active !== "edit"}
            editor={edit}
            draft={values}
            initial={draft?.initial ?? edit.initial}
            change={(next) => {
              const initial = draft?.initial ?? edit.initial;
              setDraft(
                next && changedFields(initial, next).length ? { initial, values: next } : null,
              );
            }}
          />
        )}
        {active === "view" && <div className="sr-scroll sky-stack">{view}</div>}
        {manage && (
          <div className="sr-scroll" hidden={active !== "manage"}>
            {manage}
          </div>
        )}
      </div>
    </div>
  );
}

function PrimaryEditor({
  hidden,
  initial,
  editor,
  draft,
  change,
}: {
  hidden: boolean;
  initial: Draft;
  editor: Editor;
  draft: Draft;
  change: (d: Draft | null) => void;
}) {
  const { run, busy } = useTask();
  const [review, show] = useState(false);
  const [checked, validate] = useState(false);
  const changes = changedFields(initial, draft);
  const listing = "title" in initial;
  const stale = changedFields(initial, editor.initial).length > 0;
  const dirty = changes.length > 0;
  return (
    <form
      hidden={hidden}
      className="sr-primary"
      data-dirty={dirty}
      aria-busy={busy}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!dirty || busy || stale) return;
        validate(true);
        const invalid = Object.keys(draft).find((k) => fieldError(k, draft[k]));
        if (invalid) {
          const input = e.currentTarget.elements.namedItem(invalid);
          if (input instanceof HTMLElement) input.focus();
          show(false);
          return;
        }
        void run(() => editor.submit(draft), undefined, undefined, editor.after);
      }}
    >
      <div className="sr-scroll">
        <fieldset disabled={busy} className="sky-stack">
          <DraftFields values={draft} initial={initial} checked={checked} change={change} />
        </fieldset>
      </div>
      {stale && (
        <p className="sr-warning" role="alert">
          Bu kayıt siz düzenlerken değişti. Son bilgileri görmek için kapatıp yeniden açın.
        </p>
      )}
      {review && dirty && (
        <div className="sr-diff" aria-label="Değişiklik özeti">
          {changes.map((k) => (
            <div key={k}>
              <strong>{labels[k]}</strong>
              <del>{initial[k] || "Boş"}</del>
              <ArrowRight />
              <ins>{draft[k] || "Boş"}</ins>
            </div>
          ))}
        </div>
      )}
      <footer className="sr-save">
        {dirty ? (
          <button
            type="button"
            className="sr-review"
            aria-expanded={review}
            onClick={() => show(!review)}
          >
            {changes.length} değişiklik <ChevronDown />
          </button>
        ) : (
          <small>
            <Check /> Değişiklik yok
          </small>
        )}
        <button
          type="button"
          className="sky-btn"
          disabled={busy || !dirty}
          aria-label="Tüm değişiklikleri geri al"
          title="Tüm değişiklikleri geri al"
          onClick={() => {
            change(null);
            show(false);
            validate(false);
          }}
        >
          <RotateCcw />
          <span>Sıfırla</span>
        </button>
        <button type="submit" className="sky-btn fill" disabled={busy || !dirty || stale}>
          {busy ? <LoaderCircle className="sky-spin" /> : <Save />}
          {busy ? "Kaydediliyor…" : listing ? "İlanı kaydet" : "Profili kaydet"}
        </button>
      </footer>
    </form>
  );
}

type Task = {
  onSelect?: () => void;
  label: string;
  icon: LucideIcon;
  body: ReactNode;
  danger?: boolean;
};
export function Actions({ items }: { items: (Task | false)[] }) {
  const tasks = items.filter((item): item is Task => !!item);
  const [choice, pick] = useState("");
  const active = tasks.find((t) => t.label === choice) ?? tasks[0];
  return (
    <div className="sr-tasks">
      <div role="group" aria-label="Yönetim işlemleri" className="sr-options">
        {tasks.map(({ label, icon: Icon, danger, onSelect }) => (
          <button
            key={label}
            type="button"
            data-danger={danger}
            aria-pressed={active.label === label}
            onClick={() => {
              onSelect?.();
              pick(label);
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </div>
      {tasks.map((t) => (
        <div key={t.label} hidden={active !== t}>
          <Block title={t.label} danger={t.danger}>
            {t.body}
          </Block>
        </div>
      ))}
    </div>
  );
}
export function Block({ title, children, danger }: Content & { title: string; danger?: boolean }) {
  return (
    <section className={"sr-block sky-stack" + (danger ? " sr-danger" : "")}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}
function snapshot(form: HTMLFormElement) {
  return JSON.stringify(Array.from(new FormData(form)));
}
export function EditForm({
  children,
  submit,
  after,
  title = "Değişiklikleri kaydet",
}: Content & {
  submit: (fields: Record<string, string>) => Promise<unknown>;
  after: () => void;
  title?: string;
}) {
  const { run, busy } = useTask();
  const [dirty, setDirty] = useState(false);
  const initial = useRef<string | null>(null);
  return (
    <form
      className="sr-edit sky-stack"
      data-dirty={dirty}
      aria-busy={busy}
      ref={(form) => {
        if (form && initial.current === null) initial.current = snapshot(form);
      }}
      onChange={(e) => setDirty(snapshot(e.currentTarget) !== initial.current)}
      onReset={() => setDirty(false)}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        for (const input of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
          "input[required], textarea[required]",
        )) {
          if (input.minLength > 0 && input.value.trim().length < input.minLength) {
            input.setCustomValidity("En az " + input.minLength + " karakter girin.");
            input.reportValidity();
            input.setCustomValidity("");
            return;
          }
        }
        const fields = Object.fromEntries(new FormData(form)) as Record<string, string>;
        void run(() => submit(fields), undefined, undefined, after);
      }}
    >
      <fieldset disabled={busy} className="sky-stack">
        {children}
      </fieldset>
      <footer className="sr-save">
        <span role="status">{busy ? "Kaydediliyor…" : dirty ? "Kaydedilmedi" : ""}</span>
        <button type="reset" className="sky-btn" disabled={busy || !dirty}>
          <RotateCcw />
          Sıfırla
        </button>
        <button type="submit" className="sky-btn fill" disabled={busy}>
          {busy ? <LoaderCircle className="sky-spin" /> : <Save />}
          {title}
        </button>
      </footer>
    </form>
  );
}
