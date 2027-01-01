import {useWorkspace} from "@/components/admin/workspace";
import { useLeaveGuard } from "@/components/admin/use-leave-guard";
import { LegalBlocks } from "@/components/common/LegalBlocks";
import { useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Eye, FileText, History, Pencil, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, slugify } from "@/lib/utils";
import { adminDeletePage, adminLegalRevisions, adminListPages, adminSavePage } from "@/lib/server/admin/content";
import { useRunner } from "@/components/admin/hooks";
import { dateTime, n, relative } from "@/components/admin/format";
import { str } from "@/components/admin/search";
import { Card, CardHead, EmptyState, ErrorState, Field, inputClass, Modal, PageHeader, Pill, Spinner, textareaClass, useConfirm } from "@/components/admin/ui";

/** Pages linked from the footer and sign-up forms; renaming or deleting them breaks those links. */
const LINKED = new Set(["hakkimizda", "iletisim", "kvkk", "gizlilik", "cerez", "kullanim", "uyelik"]);

type Search = { slug?: string };

export const Route = createFileRoute("/admin/sayfalar")({
  validateSearch: (s: Record<string, unknown>): Search => ({ slug: str(s.slug, 80) }),
  component: PagesPage,
});

function PagesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const q = useQuery({ queryKey: ["admin", "pages"], queryFn: () => adminListPages() });
  const pages = q.data ?? [];
  const selected = search.slug === "__new" ? null : (pages.find((p) => p.slug === search.slug) ?? (search.slug ? null : pages[0] ?? null));
  const isNew = search.slug === "__new";
  const dirtyRef = useRef(false);
  const { confirm: confirmLeave } = useConfirm();
  // Switching pages replaces the editor, so unsaved text needs a word first.
  const select = (slug: string | undefined) => {
    void (dirtyRef.current ? confirmLeave({ title: "Kaydedilmemiş değişiklikler silinsin mi?", confirmLabel: "Sil ve geç", danger: true }) : Promise.resolve(true)).then((ok) => {
      if (ok) void navigate({ search: { slug }, replace: true });
    });
  };

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        icon={FileText}
        title="Kurumsal sayfalar"
        description="Hakkımızda, KVKK, sözleşmeler gibi /sayfa/… adresindeki metinler. ## ile başlık, - ile madde işareti kullanın."
        actions={
          <Button size="sm" onClick={() => select("__new")}>
            <Plus className="size-4" /> Yeni sayfa
          </Button>
        }
      />
      {q.error && !q.data ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : q.isLoading ? (
        <Card className="flex items-center justify-center gap-2 py-20 text-sm text-muted">
          <Spinner /> Yükleniyor…
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          <Card className="h-fit overflow-hidden">
            <ul className="divide-y divide-border">
              {pages.map((p) => (
                <li key={p.slug}>
                  <button
                    type="button"
                    onClick={() => select(p.slug)}
                    className={cn("flex w-full items-center gap-2 px-3 py-2.5 text-left", selected?.slug === p.slug && !isNew ? "bg-primary/8" : "hover:bg-elevated/60")}
                  >
                    <FileText className="size-4 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-sm", selected?.slug === p.slug && !isNew ? "font-semibold text-primary" : "font-medium")}>{p.title}</span>
                      <span className="block truncate text-[11px] text-muted">
                        /sayfa/{p.slug} · {n(p.length)} karakter
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {isNew ? (
            <Editor key="__new" page={null} dirtyRef={dirtyRef} onSaved={(slug) => select(slug)} />
          ) : selected ? (
            <Editor
              key={selected.slug}
              page={selected}
              dirtyRef={dirtyRef}
              onSaved={(slug) => select(slug)}
              onDeleted={() => {
                dirtyRef.current = false;
                void navigate({ search: { slug: undefined }, replace: true });
              }}
            />
          ) : (
            <Card>
              <EmptyState icon={FileText} title="Sayfa seçin" />
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

function Editor({ page, dirtyRef, onSaved, onDeleted }: { page: { slug: string; title: string; body: string } | null; dirtyRef: { current: boolean }; onSaved: (slug: string) => void; onDeleted?: () => void }) {
  const {v2}=useWorkspace();
  const [title, setTitle] = useState(page?.title ?? "");
  const [slug, setSlug] = useState(page?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(page));
  const [body, setBody] = useState(page?.body ?? "");
  const [preview, setPreview] = useState(false);
  const [previewRev, setPreviewRev] = useState<{ title: string; body: string; replacedAt: string; replacedBy: string | null } | null>(null);
  const { run, busy } = useRunner();
  const { confirm } = useConfirm();
  const revisions = useQuery({
    queryKey: ["admin", "page-revisions", page?.slug ?? ""],
    queryFn: () => adminLegalRevisions({ data: { slug: page!.slug } }),
    enabled: Boolean(page),
  });
  // The server trims what it saves, so spaces at the ends are not a change.
  const dirty = page
    ? title.trim() !== page.title || slugify(slug) !== page.slug || body.trim() !== page.body
    : Boolean(title.trim() || slug.trim() || body.trim());
  const linked = page && LINKED.has(page.slug);
  dirtyRef.current = dirty;

  async function loadRevision(rev: { title: string; body: string }) {
    if (dirty) {
      const ok = await confirm({
        title: "Kaydedilmemiş değişiklikler silinsin mi?",
        body: "Seçilen eski sürüm başlık ve metin alanlarına yüklenecek. Kaydedilene kadar yayındaki sayfa değişmez.",
        confirmLabel: "Yükle",
        danger: true,
      });
      if (!ok) return;
    }
    setTitle(rev.title);
    setBody(rev.body);
  }

  useLeaveGuard(dirty);

  return (
    <div className="min-w-0 space-y-4">
      <Card className="flex min-w-0 flex-col">
        <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-2">
          <Field label="Başlık">
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (!page && !slugTouched) setSlug(slugify(e.target.value));
              }}
              className={inputClass}
            />
          </Field>
          <Field label="Adres" hint={linked ? undefined : "geldesat.com/sayfa/…"} error={linked && slug !== page?.slug ? "Bu sayfa site altbilgisinden bağlı; adresini değiştirmeyin." : null}>
            <input
              disabled={Boolean(linked)}
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
              className={cn(inputClass, "font-mono")}
            />
          </Field>
        </div>
        <div className="flex items-center gap-1 border-b border-border px-4 py-2">
          <button type="button" onClick={() => setPreview(false)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold", !preview ? "bg-fg text-bg" : "text-muted hover:bg-elevated")}>
            <Pencil className="size-3.5" /> Düzenle
          </button>
          <button type="button" onClick={() => setPreview(true)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold", preview ? "bg-fg text-bg" : "text-muted hover:bg-elevated")}>
            <Eye className="size-3.5" /> Önizle
          </button>
          {linked ? <Pill tone="primary">Altbilgide bağlı</Pill> : null}
          <span className="ml-auto text-xs text-muted">{n(body.length)} karakter</span>
        </div>
        <div className={v2?"grid min-h-[420px] flex-1 gap-5 p-4 2xl:grid-cols-2":"min-h-[420px] flex-1 p-4"}>
          {v2&&preview&&<textarea aria-label="Sayfayı düzenle" value={body} onChange={e=>setBody(e.target.value)} className={cn(textareaClass,"hidden h-[60vh] font-mono text-sm 2xl:block")}/>}
          {preview ? (
            <article className={v2?"max-h-[60vh] overflow-y-auto rounded-xl bg-bg p-6 text-sm leading-relaxed":"prose-sm max-w-none text-sm leading-relaxed"}>
              <h1 className="mb-4 text-2xl font-bold">{title}</h1>
              <LegalPreview body={body} />
            </article>
          ) : (
            <textarea value={body} onChange={(e) => setBody(e.target.value)} className={cn(textareaClass, "h-[60vh] min-h-[400px] font-mono text-[13px] leading-relaxed")} spellCheck />
          )}
          {v2&&!preview&&<article className="hidden max-h-[60vh] overflow-y-auto rounded-xl bg-bg p-6 text-sm leading-relaxed 2xl:block"><h2 className="mb-4 font-bold">{title}</h2><LegalPreview body={body}/></article>}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-elevated/30 px-4 py-3">
          {page && !linked ? (
            <Button
              size="sm"
              variant="ghost"
              className="text-danger"
              disabled={busy}
              onClick={() =>
                void confirm({ title: `"${page.title}" silinsin mi?`, body: `/sayfa/${page.slug} adresi 404 verecek.`, confirmLabel: "Sil", danger: true }).then((ok) => {
                  if (ok)
                    void run(() => adminDeletePage({ data: { slug: page.slug } }), "Sayfa silindi.").then((r) => {
                      if (r) {
                        dirtyRef.current = false;
                        onDeleted?.();
                      }
                    });
                })
              }
            >
              <Trash2 className="size-4" /> Sil
            </Button>
          ) : null}
          {page ? (
            <a href={`/sayfa/${page.slug}`} target="_blank" rel="noreferrer" className="text-xs font-medium text-muted hover:text-fg">
              Sitede gör ↗
            </a>
          ) : null}
          <Button
            size="sm"
            className="ml-auto"
            disabled={!dirty || busy || title.trim().length < 2 || body.trim().length < 10}
            onClick={() =>
              void run(() => adminSavePage({ data: { originalSlug: page?.slug, slug: slug || slugify(title), title: title.trim(), body } }), "Sayfa kaydedildi.").then((r) => {
                if (r) {
                  dirtyRef.current = false;
                  onSaved(r.slug);
                }
              })
            }
          >
            {busy ? <Spinner /> : <Save className="size-4" />} Kaydet
          </Button>
        </div>
      </Card>

      {page ? (
        <Card>
          <CardHead
            title={
              <span className="inline-flex items-center gap-1.5">
                <History className="size-4 text-muted" /> Sürüm geçmişi
              </span>
            }
            description="Önceki sürümleri düzenleyiciye yükleyip gözden geçirebilirsiniz; kaydetmeden yayındaki metin değişmez."
          />
          {revisions.error && !revisions.data ? (
            <ErrorState error={revisions.error} onRetry={() => void revisions.refetch()} />
          ) : revisions.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted">
              <Spinner /> Sürüm geçmişi yükleniyor…
            </div>
          ) : !revisions.data?.length ? (
            <p className="px-4 py-6 text-center text-xs text-muted">Henüz kaydedilmiş eski sürüm yok.</p>
          ) : (
            <ul className="divide-y divide-border">
              {revisions.data.map((rev) => (
                <li key={rev.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{rev.title}</p>
                    <p className="text-xs text-muted" title={dateTime(rev.replacedAt)}>
                      {dateTime(rev.replacedAt)} ({relative(rev.replacedAt)})
                      {rev.replacedBy ? ` · ${rev.replacedBy}` : ""} · {n(rev.body.length)} karakter
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="ghost" onClick={() => setPreviewRev(rev)}>
                      <Eye className="size-3.5" /> Önizle
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void loadRevision(rev)}>
                      <RotateCcw className="size-3.5" /> Forma yükle
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
      {previewRev ? (
        <Modal
          open
          onOpenChange={(o) => !o && setPreviewRev(null)}
          title={previewRev.title}
          description={`${dateTime(previewRev.replacedAt)}${previewRev.replacedBy ? ` · ${previewRev.replacedBy}` : ""}`}
          size="xl"
          footer={
            <>
              <Button size="sm" variant="outline" onClick={() => setPreviewRev(null)}>
                Kapat
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const target = previewRev;
                  setPreviewRev(null);
                  void loadRevision(target);
                }}
              >
                <RotateCcw className="size-3.5" /> Forma yükle
              </Button>
            </>
          }
        >
          <article className="prose-sm max-w-none text-sm leading-relaxed">
            <LegalPreview body={previewRev.body} />
          </article>
        </Modal>
      ) : null}
    </div>
  );
}

/** The page as visitors will see it: same section split and same text rules. */
function LegalPreview({ body }: { body: string }) {
  const [intro, ...sections] = body.split(/^## /m);
  return (
    <>
      <LegalBlocks text={intro} />
      {sections.map((section, i) => {
        const end = section.indexOf("\n");
        return (
          <div key={i}>
            <h2 className="mb-2 mt-6 text-lg font-semibold">{(end === -1 ? section : section.slice(0, end)).trim()}</h2>
            <LegalBlocks text={end === -1 ? "" : section.slice(end + 1)} />
          </div>
        );
      })}
    </>
  );
}
