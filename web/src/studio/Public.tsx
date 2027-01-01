import { Children, useContext, useState, useRef, useEffect, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useFlag } from "@/lib/use-flag";
import { publicView, buy, getShop } from "@/lib/server/studio-public";
import { cancelCreditOrder } from "@/lib/server/account";
import { tickets } from "@/lib/server/studio";
import { sections } from "@/lib/studio-schema";
import { toast } from "sonner";
import { type View, Site, event } from "./view";
export function HomeOrder({ children }: { children: ReactNode }) {
  const layout = useContext(Site).find((r) => r.kind === "layout");
  if (!layout) return <>{children}</>;
  const items: ReactNode[] = [];
  Children.forEach(children, (c) => items.push(c));
  const indices = [[0], [1], [2, 5], [3, 7], [4], [6], [8], [9]];
  return (
    <>
      {layout.fields.order.split("|").map((k) => (
        <div key={k} className="contents">
          {indices[sections.indexOf(k)]?.map((i) => (
            <div key={i} className="contents">
              {items[i]}
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
function Promo({ item }: { item: View[number] }) {
  const { fields: f, id, label } = item;
  const popup = f.mode === "Açılır pencere";
  const [hidden, hide] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    if (popup) {
      try {
        if (sessionStorage.getItem(id + item.revision)) {
          hide(true);
          return;
        }
      } catch {
        /* optional */
      }
      dialog.current?.showModal();
    }
    const obs = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        event("Gösterim", id);
        obs.disconnect();
      }
    });
    obs.observe(ref.current);
    return () => obs.disconnect();
  }, [id, item.revision, popup]);
  if (hidden) return null;
  const body = (
    <div
      ref={ref}
      className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 rounded-xl bg-surface p-4"
    >
      {f.image && (
        <img src={f.image} alt="" className="max-h-40 max-w-full rounded-lg object-contain" />
      )}
      <div>
        {item.kind === "ad" && <small>Reklam</small>}
        <strong className="block">{label}</strong>
        <p>{f.body}</p>
      </div>
      {f.url && (
        <a
          href={f.url}
          className="ml-auto font-semibold text-primary"
          onClick={() => event("Tıklama", id)}
        >
          İncele ↗
        </a>
      )}
    </div>
  );
  return popup ? (
    <dialog
      ref={dialog}
      className="m-auto max-w-[90vw] rounded-2xl bg-surface p-4 text-foreground backdrop:bg-black/50"
      onClose={() => {
        hide(true);
        try {
          sessionStorage.setItem(id + item.revision, "1");
        } catch {
          /* optional */
        }
      }}
    >
      <button onClick={() => dialog.current?.close()}>Kapat ×</button>
      {body}
    </dialog>
  ) : (
    body
  );
}
export function StudioPublic({ children }: { children: ReactNode }) {
  const site = useFlag("studio_site"),
    support = useFlag("studio_destek"),
    { user } = useCurrentUserState();
  const [items, set] = useState<View>([]);
  const home = useRouterState({ select: (s) => s.location.pathname === "/" });
  useEffect(() => {
    if (!site) return;
    let cancelled = false;
    const refresh = () =>
      publicView()
        .then((r) => {
          if (!cancelled) set(r);
        })
        .catch(() => {});
    void refresh();
    const t = setInterval(refresh, 300000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [site, user?.id]);
  const value = site ? items : [],
    brand = value.find((r) => r.kind === "brand"),
    seo = value.find((r) => r.kind === "seo"),
    maintenance = value.find((r) => r.kind === "maintenance");
  useEffect(() => {
    const added: HTMLElement[] = [],
      changes: (() => void)[] = [];
    function meta(
      selector: string,
      tag: string,
      key: string,
      val: string,
      attr: string,
      content: string,
    ) {
      if (!content) return;
      let el = document.head.querySelector<HTMLElement>(selector);
      if (!el) {
        el = document.createElement(tag);
        added.push(el);
        el.setAttribute(key, val);
        document.head.append(el);
      }
      const old = el.getAttribute(attr);
      el.setAttribute(attr, content);
      changes.push(() => {
        if (old !== null) el.setAttribute(attr, old);
        else el.removeAttribute(attr);
      });
    }
    if (brand) meta("link[rel=icon]", "link", "rel", "icon", "href", brand.fields.favicon);
    if (home && seo) {
      const prev = document.title;
      document.title = seo.label;
      changes.push(() => {
        if (document.title === seo.label) document.title = prev;
      });
      meta("meta[name=description]", "meta", "name", "description", "content", seo.fields.body);
      meta(
        'meta[property="og:image"]',
        "meta",
        "property",
        "og:image",
        "content",
        seo.fields.share,
      );
    }
    return () => {
      changes.forEach((f) => f());
      added.forEach((el) => el.remove());
    };
  }, [home, brand, seo]);
  if (maintenance)
    return (
      <main className="m-auto max-w-xl p-8">
        <h1 className="text-3xl font-semibold">{maintenance.label}</h1>
        <p>{maintenance.fields.body}</p>
      </main>
    );
  return (
    <Site.Provider value={value}>
      {brand && (
        <div
          style={{ borderColor: brand.fields.color }}
          className="flex flex-wrap items-center justify-center gap-4 border-b-4 p-3"
        >
          {brand.fields.logo && <img className="h-9" alt={brand.label} src={brand.fields.logo} />}
          {brand.label}
          {brand.fields.social && <a href={brand.fields.social}>Sosyal medya</a>}
          {brand.fields.whatsapp && <a href={brand.fields.whatsapp}>WhatsApp</a>}
        </div>
      )}
      {home &&
        value
          .filter((r) => ["banner", "campaign", "ad"].includes(r.kind))
          .map((item) => <Promo key={item.id} item={item} />)}
      {children}
      {user && support && <Support key={user.id} />}
    </Site.Provider>
  );
}
const input = "w-full rounded-xl border border-border bg-surface p-3";
const button = "rounded-xl bg-primary px-4 py-2 font-semibold text-white disabled:opacity-50";
function Support() {
  const ref = useRef<HTMLDialogElement>(null);
  const [rows, set] = useState<Awaited<ReturnType<typeof tickets>>>([]),
    [key, pick] = useState(""),
    [busy, lock] = useState(false),
    [error, show] = useState("");
  const item = rows.find((r) => r.id === key);
  async function refresh(form?: HTMLFormElement) {
    lock(true);
    show("");
    try {
      const f = new FormData(form);
      const rows = await tickets({
        data: form
          ? {
              id: item?.id,
              category: item?.category || String(f.get("category")),
              subject: item?.subject || String(f.get("subject")),
              text: String(f.get("body")),
            }
          : null,
      });
      set(rows);
      if (form) {
        form.reset();
        pick(rows[0].id);
      }
    } catch (e) {
      show((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <button
        className="fixed right-4 bottom-24 z-30 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white shadow-lg"
        onClick={() => {
          ref.current?.showModal();
          void refresh();
        }}
      >
        Destek
      </button>
      <dialog
        ref={ref}
        className="m-auto max-h-[85dvh] w-[min(94vw,480px)] rounded-2xl bg-surface p-6 text-foreground backdrop:bg-black/40"
      >
        <div className="mb-4 flex justify-between">
          <strong>Destek ve itirazlar</strong>
          <button onClick={() => ref.current?.close()}>Kapat ×</button>
        </div>
        <select
          className={input}
          value={key}
          onChange={(e) => pick(e.target.value)}
          aria-label="Destek talebi"
        >
          <option value="">Yeni talep</option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.status} · {r.subject}
            </option>
          ))}
        </select>
        {item?.thread.map((m, i) => (
          <div key={i} className="my-3 rounded-xl bg-elevated p-3">
            <small>
              {m.who} · {new Date(m.time).toLocaleString("tr-TR")}
            </small>
            <p className="break-words">{m.text}</p>
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
        {item?.status !== "Kapalı" && (
          <form
            key={key}
            className="mt-4 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void refresh(e.currentTarget);
            }}
          >
            {!item && (
              <>
                <select className={input} name="category" aria-label="Konu">
                  <option>İlan itirazı</option>
                  <option>Hesap</option>
                  <option>Ödeme</option>
                  <option>Diğer</option>
                </select>
                <input
                  name="subject"
                  className={input}
                  placeholder="Başlık"
                  minLength={3}
                  required
                />
              </>
            )}
            <textarea
              name="body"
              required
              minLength={2}
              className={input}
              placeholder="Mesajınız"
            />
            <button disabled={busy} className={button}>
              Gönder
            </button>
          </form>
        )}
      </dialog>
    </>
  );
}
export function Shop() {
  const { user, isPending } = useCurrentUserState();
  if (!user)
    return (
      <p className="p-10 text-center">
        {isPending ? "Yükleniyor…" : "Paketleri görmek için giriş yapın."}
      </p>
    );
  return <AccountShop key={user.id} />;
}
function AccountShop() {
  const [data, set] = useState<Awaited<ReturnType<typeof getShop>>>(),
    [busy, lock] = useState(false),
    [error, show] = useState("");
  useEffect(() => {
    getShop()
      .then(set)
      .catch((e) => show(e.message));
  }, []);
  async function submit(form: HTMLFormElement, product: string, revision: number, spend: boolean) {
    const f = new FormData(form),
      listing = String(f.get("listing") || ""),
      coupon = String(f.get("coupon") || "");
    if (spend && !listing) {
      toast.error("Öne çıkarılacak ilanı seçin.");
      return;
    }
    lock(true);
    try {
      const request = {
        product,
        revision,
        coupon,
        period: f.has("period") ? (f.get("period") as "monthly" | "annual") : undefined,
      };
      if (spend) {
        if (!confirm("Seçilen ilanda paket tutarı kadar kredi kullanılsın mı?")) return;
        toast.success((await buy({ data: { ...request, listing } })).message);
      } else {
        const { price } = await buy({ data: request });
        if (!confirm(price + " TL havale siparişi oluşturulsun mu?")) return;
        toast.success((await buy({ data: { ...request, quote: price } })).message);
      }
      set(await getShop());
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      lock(false);
    }
  }
  if (!data) return <p className="p-10 text-center">{error || "Yükleniyor…"}</p>;
  return (
    <section className="mx-auto max-w-5xl space-y-5 px-5 py-10">
      <h1 className="text-3xl font-bold">İlanını öne çıkar</h1>
      <p>{data.credits} kredi · Havale kontrolünden sonra kredileriniz yüklenir.</p>
      {data.iban && (
        <p className="rounded-2xl bg-elevated p-5">
          {data.bank_name} · {data.account_holder} · {data.iban}
        </p>
      )}
      {data.store && (
        <p>
          Mağaza planınız · {data.store.plan}{" "}
          {data.store.ending &&
            " · " + new Date(data.store.ending).toLocaleDateString("tr-TR") + " tarihine kadar"}
        </p>
      )}
      {data.orders.map((o) => (
        <p key={o.id}>
          {o.sku} · {o.price} ₺ · {o.invoice && " Fatura no · " + o.invoice + " "}{" "}
          {o.status === "PENDING"
            ? "Havale açıklamasına yazın " + o.id
            : o.status === "PAID"
              ? "Onaylandı"
              : "Kapandı"}{" "}
          {o.status === "PENDING" && (
            <button
              className="underline"
              disabled={busy}
              onClick={async () => {
                if (!confirm("Havale talebi iptal edilsin mi?")) return;
                lock(true);
                try {
                  await cancelCreditOrder({ data: { id: o.id } });
                  set(await getShop());
                } catch (e) {
                  toast.error((e as Error).message);
                } finally {
                  lock(false);
                }
              }}
            >
              İptal et
            </button>
          )}
        </p>
      ))}
      <div className="grid gap-5 md:grid-cols-2">
        {data.items.map(({ id, revision, kind, label, fields: f }) => (
          <form
            key={id}
            className="grid gap-4 rounded-2xl border border-border bg-surface p-6"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(
                e.currentTarget,
                id,
                revision,
                (e.nativeEvent as SubmitEvent).submitter?.getAttribute("name") === "spend",
              );
            }}
          >
            <h2 className="text-xl font-bold">{label}</h2>
            {kind === "plan" ? (
              <>
                <p>
                  Aylık {f.monthly} ₺ · Yıllık {f.annual} ₺
                </p>
                <p>{f.body}</p>
                {data.store?.plan === "BASIC" && !data.store.ending ? (
                  <>
                    <select className={input} name="period" aria-label="Dönem">
                      <option value="monthly">1 ay</option>
                      <option value="annual">12 ay</option>
                    </select>
                    <input className={input} name="coupon" placeholder="Kupon kodu" />
                    <button className={button} disabled={busy || !data.iban}>
                      Havale ile abonelik al
                    </button>
                  </>
                ) : (
                  f.url && <a href={f.url}>Başvur ↗</a>
                )}
              </>
            ) : (
              <>
                <p>
                  {f.days} gün · {f.type === "ACIL" ? "Acil" : "Vitrin"} · {f.credits} kredi
                </p>
                <input className={input} name="coupon" placeholder="Kupon kodu" />
                <button className={button} disabled={busy || !data.iban}>
                  Kredi satın al · {f.price} ₺
                </button>
                <select name="listing" className={input} aria-label="İlan">
                  <option value="">İlan seçin</option>
                  {data.listings
                    .filter((l) => !f.category || l.category_id === f.category)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                </select>
                <button
                  className={button}
                  name="spend"
                  disabled={busy || data.credits < +f.credits}
                >
                  {f.credits} kredi kullan
                </button>
              </>
            )}
          </form>
        ))}
      </div>
      {!data.items.length && <p>Şu an etkin paket bulunmuyor.</p>}
    </section>
  );
}
