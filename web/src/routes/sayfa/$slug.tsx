import { LegalBlocks } from "@/components/common/LegalBlocks";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { getLegal } from "@/lib/server/catalog";
import { slugify } from "@/lib/utils";
import { NotFound } from "@/components/common/NotFound";
import { DEFAULT_OG_IMAGE, jsonLd } from "@/lib/seo";

export const Route = createFileRoute("/sayfa/$slug")({
  loader: async ({ params }) => {
    const page = await getLegal({ data: { slug: params.slug } });
    if (!page) {
      throw notFound();
    }
    return page;
  },
  notFoundComponent: () => (
    <NotFound
      type="page"
      title="Kurumsal Sayfa Bulunamadı"
      message="Ulaşmaya çalıştığınız kurumsal bilgi veya yasal metin sayfası bulunamadı."
    />
  ),
  head: ({ loaderData }) => {
    if (!loaderData) {
      return {
        meta: [
          { title: "Sayfa Bulunamadı | GeldeSat" },
          { name: "robots", content: "noindex,nofollow" },
        ],
      };
    }
    const BASE = "https://www.geldesat.com";
    const pageUrl = `${BASE}/sayfa/${loaderData.slug}`;
    const title = `${loaderData.title} | GeldeSat`;
    const desc = loaderData.body
      ? loaderData.body.replace(/#+\s/g, "").replace(/\n/g, " ").slice(0, 160)
      : `${loaderData.title} — GeldeSat kurumsal sayfası.`;
    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { name: "robots", content: "index,follow" },
        { property: "og:site_name", content: "GeldeSat" },
        { property: "og:locale", content: "tr_TR" },
        { property: "og:type", content: "website" },
        { property: "og:url", content: pageUrl },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:image", content: DEFAULT_OG_IMAGE },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: desc },
        { name: "twitter:image", content: DEFAULT_OG_IMAGE },
      ],
      links: [{ rel: "canonical", href: pageUrl }],
      scripts: [
        {
          type: "application/ld+json",
          children: jsonLd({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Anasayfa", item: BASE },
              { "@type": "ListItem", position: 2, name: loaderData.title, item: pageUrl },
            ],
          }),
        },
      ],
    };
  },
  component: LegalPage,
});

export const LEGAL_NAV = [
  { slug: "hakkimizda", label: "Hakkımızda" },
  { slug: "iletisim", label: "İletişim" },
  { slug: "kvkk", label: "KVKK aydınlatma" },
  { slug: "gizlilik", label: "Gizlilik politikası" },
  { slug: "cerez", label: "Çerez politikası" },
  { slug: "kullanim", label: "Kullanım koşulları" },
  { slug: "uyelik", label: "Üyelik sözleşmesi" },
] as const;

function parseLegal(body: string) {
  const parts = body.split(/^## /m);
  const intro = parts[0]?.trim() ?? "";
  const seen = new Map<string, number>();
  const sections = parts.slice(1).map((block, idx) => {
    const i = block.indexOf("\n");
    const title = (i === -1 ? block : block.slice(0, i)).trim();
    const content = (i === -1 ? "" : block.slice(i + 1)).trim();
    const base = slugify(title) || `bolum-${idx + 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { title, content, id: count === 1 ? base : `${base}-${count}` };
  });
  return { intro, sections };
}

const LEGAL_SLUGS = new Set(["kvkk", "gizlilik", "cerez", "kullanim", "uyelik"]);

const formatDateLong = (value: string) => new Date(value).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });

function LegalPage() {
  const page = Route.useLoaderData();
  const isLegal = LEGAL_SLUGS.has(page.slug);
  const { slug } = Route.useParams();
  if (!page) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-muted">Bu sayfa bulunamadı.</p>
        <Link to="/" className="mt-3 inline-block text-sm font-medium text-primary hover:underline">
          Anasayfaya dön
        </Link>
      </div>
    );
  }
  const { intro, sections } = parseLegal(page.body);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <nav className="mb-6 text-sm text-muted">
        <Link to="/" className="hover:text-fg">
          Anasayfa
        </Link>
        <span className="px-1.5">/</span>
        <span className="text-fg">{page.title}</span>
      </nav>
      <div className="grid gap-8 lg:grid-cols-[220px_1fr]">
        <aside className="order-2 lg:order-1 lg:sticky lg:top-28 lg:self-start">
          <p className="text-xs font-semibold uppercase tracking-wide text-subtle">Kurumsal</p>
          <ul className="mt-3 flex flex-wrap gap-1 lg:flex-col lg:gap-0.5">
            {LEGAL_NAV.map((item) => (
              <li key={item.slug}>
                <Link
                  to="/sayfa/$slug"
                  params={{ slug: item.slug }}
                  className={`block rounded-md px-3 py-2 text-sm ${
                    slug === item.slug ? "bg-elevated font-medium text-fg" : "text-muted hover:bg-elevated hover:text-fg"
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </aside>
        <article className="order-1 rounded-lg border border-border bg-surface p-5 shadow-card md:p-10 lg:order-2">
          {isLegal ? <p className="text-xs font-medium uppercase tracking-wide text-primary">Yasal belge</p> : null}
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{page.title}</h1>
          <p className="mt-2 text-sm text-muted">Son güncelleme: {formatDateLong(page.updated_at)} · GeldeSat · Adana</p>
          {intro ? (
            <div className="mt-6 text-sm leading-relaxed text-fg">
              <LegalBlocks text={intro} />
            </div>
          ) : null}
          {sections.length > 1 ? (
            <nav className="mt-6 rounded-md bg-elevated p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">İçindekiler</p>
              <ol className="mt-2 space-y-1 text-sm">
                {sections.map((s, i) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`} className="text-primary hover:underline">
                      {i + 1}. {s.title}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}
          <div className="mt-2 text-sm leading-relaxed text-fg">
            {sections.map((s) => (
              <section key={s.id} id={s.id} className="scroll-mt-28 border-t border-border py-6 first:border-t-0">
                <h2 className="text-lg font-semibold tracking-tight">{s.title}</h2>
                <LegalBlocks text={s.content} />
              </section>
            ))}
          </div>
          <p className="mt-6 border-t border-border pt-4 text-xs text-subtle">
            {isLegal ? "Bu metin genel bilgilendirme amaçlıdır. Uyuşmazlıklarda Türk hukuku ve Adana mahkemeleri yetkilidir. " : ""}Başvuru:{" "}
            <Link to="/sayfa/$slug" params={{ slug: "iletisim" }} className="text-primary hover:underline">
              iletişim
            </Link>
            .
          </p>
        </article>
      </div>
    </div>
  );
}
