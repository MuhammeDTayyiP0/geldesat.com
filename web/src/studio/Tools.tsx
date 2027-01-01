import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowUpRight,
  Bell,
  Check,
  Search,
  Radio,
  Server,
  Send,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
} from "lucide-react";
import * as api from "@/lib/server/admin/content";
import * as ota from "@/lib/server/admin/ota";
import { measures, runs } from "@/lib/server/studio";
import { CODE_FLAGS, FLAG_PLATFORMS, fullRule, type FlagRules } from "@/lib/flags";
import { refreshWebFlags } from "@/lib/use-flag";
import { rootKey, date, number, fold } from "./core";
import { useSpace, useTask } from "./session";
import { Wait, Empty, Select, Tag, Table, Modal } from "./widgets";
import { Facts, Save, Field, Details, Tick, type Row } from "./forms";
export default function Tools({ page }: { page: string }) {
  if (page === "insights") return <Insights />;
  if (page === "runs") return <Runs />;
  if (page === "system") return <System />;
  if (page === "broadcast") return <Broadcast />;
  if (page === "ota") return <Releases />;
  return <Settings page={page} />;
}
function Insights() {
  const { scope } = useSpace();
  const query = useQuery({
    queryKey: [rootKey, "insights", scope],
    queryFn: async () => JSON.parse(await measures()) as { people: Row } & Record<string, Row[]>,
  });
  const [view, choose] = useState("traffic"),
    [filter, search] = useState("");
  const titles: Record<string, string> = {
    traffic: "Trafik",
    listings: "En çok bakılanlar",
    cities: "Şehirler",
    devices: "Cihazlar",
    funnel: "İlan dönüşümü",
  };
  const d = query.data;
  if (!d) return <Wait query={query} />;
  return (
    <div className="sky-stack">
      <section className="sky-sheet">
        <div className="sky-caption">
          <h2>Üye hareketleri</h2>
          <Activity />
        </div>
        <div className="sky-metrics">
          {Object.entries(d.people).map(([key, n]) => (
            <div key={key}>
              <small>{key}</small>
              <h1>{number(Number(n))}</h1>
            </div>
          ))}
        </div>
      </section>
      <section className="sky-sheet sky-stack">
        <div className="sky-tabs">
          {Object.keys(titles).map((k) => (
            <button
              key={k}
              aria-pressed={k === view}
              onClick={() => {
                choose(k);
                search("");
              }}
            >
              {titles[k]}
            </button>
          ))}
        </div>
        <label className="sky-filter">
          <Search />
          <input
            type="search"
            aria-label="Verilerde ara"
            placeholder="Tabloda ara"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <Table
          rows={d[view].filter((r) => fold(Object.values(r).join(" ")).includes(fold(filter)))}
        />
      </section>
    </div>
  );
}
function Runs() {
  const { scope } = useSpace(),
    { run, busy } = useTask();
  const q = useQuery({ queryKey: [rootKey, "runs", scope], queryFn: () => runs({ data: false }) });
  if (!q.data) return <Wait query={q} />;
  return (
    <section className="sky-sheet">
      <div className="sky-caption">
        <h2>Uyarılar</h2>
        <button
          className="sky-btn fill"
          disabled={busy}
          onClick={() =>
            run(
              () => runs({ data: true }),
              "Otomasyon kuralları şimdi çalıştırılsın mı?",
              "Kurallar çalıştırıldı.",
            )
          }
        >
          <Radio />
          Şimdi çalıştır
        </button>
      </div>
      {q.data.map((r, i) => (
        <div className="sky-feed" key={i}>
          <Bell />
          <div>
            <strong>{r.subject}</strong>
            <p>{r.detail}</p>
          </div>
          <small>{date(r.date)}</small>
        </div>
      ))}
      {!q.data.length && <Empty>Henüz bir uyarı oluşmadı.</Empty>}
    </section>
  );
}
const mb = (n: number | null) => (n === null ? "—" : number(n / 1048576) + " MB");
function System() {
  const { scope } = useSpace();
  const q = useQuery({
    queryKey: [rootKey, "system", scope],
    queryFn: () => api.adminSystemInfo(),
    refetchInterval: 60000,
  });
  if (!q.data) return <Wait query={q} />;
  const { runtime: r, checks, database: d, lastCronRun } = q.data,
    ok = checks.filter((c) => c.ok).length;
  return (
    <div className="sky-columns">
      <section className="sky-sheet">
        <div className="sky-caption">
          <h2>Servis kontrolleri</h2>
          <Tag value={ok + " / " + checks.length + " hazır"} />
        </div>
        <div className="sky-meter">
          <i style={{ width: (ok / checks.length) * 100 + "%" }} />
        </div>
        {checks.map((c) => (
          <div className="sky-check" key={c.key}>
            {c.ok ? <Check /> : <TriangleAlert />}
            <span>{c.label}</span>
            <Tag value={c.ok ? "Hazır" : "Sorun"} />
          </div>
        ))}
      </section>
      <aside className="sky-stack">
        <section className="sky-sheet sky-stack">
          <h2 className="sky-actions">
            <Server />
            Sunucu
          </h2>
          <Facts
            data={{
              Node: r.node,
              "Çalışma süresi": number(r.uptime / 3600) + " saat",
              İşlemci: r.processors,
              Yük: number(r.load),
              Bellek: mb(r.rss),
              "Kullanılan yığın": mb(r.heapUsed),
              "Boş disk": mb(r.free),
              "Toplam disk": mb(r.total),
            }}
          />
        </section>
        <section className="sky-sheet sky-stack">
          <h2>Veritabanı</h2>
          <Facts
            data={{
              Sürüm: d.version,
              Boyut: mb(d.size),
              Görseller: mb(d.imageBytes),
              Oturum: d.sessions,
              "Son bakım": lastCronRun ? date(lastCronRun) : "—",
            }}
          />
        </section>
        {scope === "owner" && (
          <section className="sky-sheet">
            <Save
              title="Çalıştır"
              submit={(f) =>
                api.adminRunMaintenance({
                  data: { task: f.task as "expiry" | "retention" | "digest" },
                })
              }
              question="Seçili bakım görevi şimdi çalıştırılsın mı?"
            >
              <Field
                name="task"
                label="Bakım görevi"
                options={{
                  expiry: "Süresi dolan ilanlar",
                  retention: "Eski verileri temizle",
                  digest: "Özet gönderimi",
                }}
              />
            </Save>
          </section>
        )}
      </aside>
    </div>
  );
}
function Broadcast() {
  const { scope } = useSpace(),
    { busy, run } = useTask();
  const q = useQuery({
    queryKey: [rootKey, "audience", scope],
    queryFn: () => api.adminAudienceSizes(),
  });
  const [audience, choose] = useState("admins"),
    [title, name] = useState(""),
    [body, write] = useState(""),
    [push, publish] = useState(false),
    [link, url] = useState("");
  if (!q.data) return <Wait query={q} />;
  const group = q.data[audience];
  return (
    <div className="sky-split">
      <section className="sky-sheet sky-stack">
        <h2>Yeni bildirim</h2>
        <Select
          value={audience}
          change={choose}
          choices={Object.fromEntries(Object.entries(q.data).map(([k, v]) => [k, v.label]))}
          label="Hedef kitle"
        />
        <label className="sky-field">
          Başlık
          <input value={title} maxLength={120} onChange={(e) => name(e.target.value)} />
        </label>
        <label className="sky-field">
          Mesaj · {body.length}/1000
          <textarea
            rows={6}
            value={body}
            maxLength={1000}
            onChange={(e) => write(e.target.value)}
          />
        </label>
        <label className="sky-field">
          Site içi bağlantı
          <input placeholder="/bildirimler" value={link} onChange={(e) => url(e.target.value)} />
        </label>
        <label className="sky-tick">
          <input type="checkbox" checked={push} onChange={(e) => publish(e.target.checked)} />
          Telefona da gönder
        </label>
        <button
          className="sky-btn fill"
          disabled={busy || title.trim().length < 2 || body.trim().length < 2}
          onClick={() =>
            run(
              () =>
                api.adminBroadcast({
                  data: {
                    title,
                    body,
                    push,
                    link,
                    audience: audience as "admins" | "all" | "active_30d" | "sellers" | "stores",
                  },
                }),
              group.label +
                " grubuna bildirim gönderilsin mi? " +
                number(group.count) +
                " uygulama içi alıcı" +
                (push ? " ve " + number(group.devices) + " cihaz" : "") +
                ".",
              "Bildirim gönderildi.",
              () => {
                name("");
                write("");
                url("");
                publish(false);
              },
            )
          }
        >
          <Send />
          Gönder
        </button>
      </section>
      <aside className="sky-stack sky-sticky">
        <div className="sky-phone">
          <small>GeldeSat · Şimdi</small>
          <h2>{title || "Bildirim başlığı"}</h2>
          <p className="sky-body">{body || "Mesajınız burada görünecek."}</p>
        </div>
        <section className="sky-sheet sky-stack">
          <h3>Gönderim özeti</h3>
          <Facts
            data={{
              Kitle: group.label,
              "Uygulama içi": number(group.count),
              "Mobil cihaz": push ? number(group.devices) : "Kapalı",
            }}
          />
        </section>
      </aside>
    </div>
  );
}
function Releases() {
  const { scope } = useSpace();
  const q = useQuery({
    queryKey: [rootKey, "ota", scope],
    queryFn: () => ota.adminListOtaUpdates(),
  });
  if (!q.data) return <Wait query={q} />;
  return (
    <div className="sky-columns">
      <div className="sky-stack">
        {q.data.updates.map((u) => (
          <section className="sky-sheet sky-stack" key={u.groupId}>
            <div className="sky-caption">
              <Tag value={u.channel} />
              <small>
                {u.platforms.join(" · ")} · {u.runtimeVersion}
              </small>
            </div>
            <h2>{u.message || u.kind}</h2>
            <small>
              {date(u.createdAt)} · {mb(u.bytes)} · {u.groupId}
            </small>
            <div className="sky-meter">
              <i style={{ width: u.rollout + "%" }} />
            </div>
            <div className="sky-caption">
              <strong>%{u.rollout} dağıtım</strong>
              <small>{u.errors} hata</small>
            </div>
            {u.kind === "update" && (
              <Details title="Sürüm işlemleri">
                <Save
                  title="Dağıtımı ayarla"
                  question="Bu sürümün dağıtım yüzdesi güncellensin mi?"
                  submit={(f) =>
                    ota.adminSetOtaRollout({ data: { groupId: u.groupId, rollout: +f.rollout } })
                  }
                >
                  <Field
                    name="rollout"
                    type="number"
                    label="Dağıtım yüzdesi (0–100)"
                    value={u.rollout}
                    required
                  />
                </Save>
                <Save
                  title="Yeniden yayınla"
                  danger
                  question="Bu sürüm tekrar yayınlansın mı?"
                  submit={() => ota.adminRepublishOta({ data: { groupId: u.groupId } })}
                />
              </Details>
            )}
          </section>
        ))}
        {!q.data.updates.length && <Empty>Henüz bir sürüm yok.</Empty>}
      </div>
      <aside className="sky-sheet sky-stack">
        <h2>Son cihaz hataları</h2>
        {q.data.recentErrors.map((e, i) => (
          <div className="sky-note" key={i}>
            <small>
              {date(e.createdAt)} · {e.platform} {e.appVersion}
            </small>
            <p>{e.message}</p>
          </div>
        ))}
        {!q.data.recentErrors.length && <Empty>Hata kaydı yok.</Empty>}
      </aside>
    </div>
  );
}
function Settings({ page }: { page: string }) {
  const { scope } = useSpace();
  const q = useQuery({
    queryKey: [rootKey, "settings", scope],
    queryFn: () => api.adminGetSettings(),
  });
  if (!q.data) return <Wait query={q} />;
  const { features, site, mobileApp, moderation } = q.data;
  if (page === "flags") return <Flags rules={features} />;
  const siteNames = {
    company_name: "Şirket adı",
    support_email: "Destek e-postası",
    support_phone: "Destek telefonu",
    bank_name: "Banka",
    account_holder: "Hesap sahibi",
    iban: "IBAN",
  };
  return (
    <section
      className="sky-sheet sky-stack sky-settings"
      key={JSON.stringify([site, mobileApp, moderation])}
    >
      {page === "site" ? (
        <Save
          question="Şirket ve ödeme bilgileri güncellensin mi?"
          submit={(f) => api.adminSaveSiteSettings({ data: f as typeof siteNames })}
        >
          <h2>İletişim bilgileri</h2>
          {Object.entries(siteNames).map(([k, v]) => (
            <div key={k} className="sky-stack">
              {k === "bank_name" && <h2>Havale hesabı</h2>}
              <Field name={k} label={v} value={site[k as keyof typeof siteNames]} />
            </div>
          ))}
        </Save>
      ) : page === "mobile" ? (
        <Save
          question="Mobil uygulama ayarları uygulansın mı?"
          submit={(f) =>
            api.adminSaveAppConfig({
              data: {
                key: "mobile_app",
                value: {
                  min_ios_version: f.ios,
                  min_android_version: f.android,
                  announcement: f.text || null,
                  ios_store_url: f.apple,
                  android_store_url: f.google,
                },
              },
            })
          }
        >
          <h2 className="sky-actions">
            <Smartphone />
            Minimum sürümler
          </h2>
          <div className="sky-fields">
            <Field label="iOS" value={mobileApp.min_ios_version} name="ios" />
            <Field label="Android" value={mobileApp.min_android_version} name="android" />
          </div>
          <Field name="apple" label="App Store adresi" value={mobileApp.ios_store_url} />
          <Field name="google" label="Google Play adresi" value={mobileApp.android_store_url} />
          <Field name="text" type="area" label="Duyuru" value={mobileApp.announcement} />
        </Save>
      ) : (
        <Save
          submit={(f) =>
            api.adminSaveAppConfig({
              data: { key: "moderation", value: { mode: f.mode as "first_free" | "all" | "none" } },
            })
          }
          question="Yeni ilanların yayın kuralı değiştirilsin mi?"
        >
          <h2 className="sky-actions">
            <ShieldCheck />
            Hangi ilanlar incelemeye girsin?
          </h2>
          {Object.entries({
            first_free: "İlk ilan doğrudan yayınlansın, sonrakiler incelensin",
            all: "Tüm ilanlar incelensin",
            none: "İlanlar doğrudan yayınlansın",
          }).map(([k, v]) => (
            <label className="sky-choice" key={k}>
              <input name="mode" type="radio" value={k} defaultChecked={moderation.mode === k} />
              {v}
            </label>
          ))}
        </Save>
      )}
    </section>
  );
}
function Flags({ rules }: { rules: FlagRules }) {
  const [key, select] = useState(""),
    [q, search] = useState("");
  const keys = Object.keys({ ...CODE_FLAGS, ...rules }).filter((k) =>
    fold(k + " " + CODE_FLAGS[k] + " " + (rules[k]?.description || "")).includes(fold(q)),
  );
  const active = rules[key] ?? fullRule(false, CODE_FLAGS[key]),
    close = () => select("");
  return (
    <div className="sky-stack">
      <label className="sky-filter">
        <Search />
        <input
          type="search"
          placeholder="Özellik ara"
          aria-label="Özellik ara"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="sky-gallery">
        {keys.map((k) => {
          const rule = rules[k];
          return (
            <button className="sky-card sky-sheet" key={k} onClick={() => select(k)}>
              <div className="sky-caption">
                <Tag value={rule?.enabled ? "Etkin" : "Kapalı"} />
                <ArrowUpRight />
              </div>
              <h3>{k}</h3>
              <p>{rule?.description || CODE_FLAGS[k]}</p>
              <small>
                {rule?.platforms.join(", ") || "Tüm platformlar"} · %{rule?.rollout ?? 0}
              </small>
            </button>
          );
        })}
      </div>
      {!keys.length && <Empty>Eşleşen özellik yok.</Empty>}
      {key && (
        <Modal side name={key} close={close}>
          <div className="sky-pad">
            <Save
              question="Özelliğin dağıtım ayarları değiştirilsin mi?"
              after={close}
              submit={async (f) => {
                await api.adminSaveAppConfig({
                  data: {
                    key: "features",
                    value: {
                      ...rules,
                      [key]: {
                        enabled: !!f.on,
                        admins: !!f.admins,
                        rollout: +f.rollout,
                        platforms: FLAG_PLATFORMS.filter((p) => !!f[p]),
                        minAppVersion: f.version || null,
                        description: f.description,
                      },
                    },
                  },
                });
                await refreshWebFlags();
              }}
            >
              <Tick name="on" label="Özellik etkin" on={active.enabled} />
              <Tick name="admins" label="Yöneticilere açık" on={active.admins} />
              <Field
                name="rollout"
                type="number"
                label="Dağıtım yüzdesi (0–100)"
                value={active.rollout}
                required
              />
              <Field
                name="version"
                label="Minimum sürüm"
                value={active.minAppVersion}
                hint="1.0.0"
              />
              <small>Platform · seçim yapılmazsa tümü</small>
              <div className="sky-actions">
                {FLAG_PLATFORMS.map((p) => (
                  <Tick key={p} name={p} label={p} on={active.platforms.includes(p)} />
                ))}
              </div>
              <Field name="description" type="area" label="Açıklama" value={active.description} />
            </Save>
          </div>
        </Modal>
      )}
    </div>
  );
}
