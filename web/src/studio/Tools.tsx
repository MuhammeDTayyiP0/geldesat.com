import { useState, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  adminGetSettings,
  adminRunMaintenance,
  adminSaveSiteSettings,
  adminSaveAppConfig,
  adminSystemInfo,
  adminBroadcast,
} from "@/lib/server/admin/content";
import { adminListOtaUpdates, adminSetOtaRollout, adminRepublishOta } from "@/lib/server/admin/ota";
import { runs, measures } from "@/lib/server/studio";
import { CODE_FLAGS, FLAG_PLATFORMS, type FlagRules } from "@/lib/flags";
import { Grid, Split, Session, useAction, State, date, go, fmt } from "./core";
export default function Tools({ id }: { id: string }) {
  if (id === "insights") return <Analytics />;
  if (id === "runs") return <Alerts />;
  if (id === "broadcast") return <Send />;
  if (id === "system") return <Health />;
  if (id === "ota") return <Updates />;
  return <Settings id={id} />;
}
function Analytics() {
  const q = useQuery({ queryKey: ["studio", "insights"], queryFn: () => measures() });
  const [tab, set] = useState("traffic");
  if (!q.data) return <State query={q} />;
  const d = JSON.parse(q.data);
  return (
    <>
      <section className="st-box">
        <h2>Aktif üyeler</h2>
        <Grid items={[d.people]} />
      </section>
      <div className="st-row st-tools">
        {Object.entries({
          traffic: "Arama ve reklam · 30 gün",
          cities: "Şehir dağılımı",
          devices: "Mobil bildirim cihazları",
          funnel: "Son 30 günün ilanları",
          listings: "En çok görüntülenenler",
        }).map(([k, v]) => (
          <button key={k} aria-pressed={tab === k} onClick={() => set(k)}>
            {v}
          </button>
        ))}
      </div>
      <div className="st-box">
        <Grid items={d[tab]} />
      </div>
    </>
  );
}
function Alerts() {
  const q = useQuery({ queryKey: ["studio", "alerts"], queryFn: () => runs({ data: false }) });
  const { act, busy } = useAction();
  return (
    <section className="st-box">
      <div className="st-line">
        <button onClick={() => go("automatic")}>Kuralları düzenle</button>
        <button
          className="st-primary"
          disabled={busy}
          onClick={() => act(() => runs({ data: true }))}
        >
          Şimdi kontrol et
        </button>
      </div>
      {!q.data ? (
        <State query={q} />
      ) : (
        q.data.map((r) => (
          <div className="st-log" key={r.subject + r.date}>
            {r.subject} · {r.detail}
            <small>{date(r.date)}</small>
          </div>
        ))
      )}
      {!q.data?.length && <p>Henüz uyarı üretilmedi.</p>}
    </section>
  );
}
function Health() {
  const { scope } = useContext(Session),
    { act, busy } = useAction();
  const q = useQuery({ queryKey: ["studio", "system"], queryFn: () => adminSystemInfo() });
  if (!q.data) return <State query={q} />;
  const { checks, runtime: r, database: db, lastCronRun } = q.data;
  const mb = (n: number) => fmt(Math.round(n / 1048576)) + " MB";
  return (
    <div className="st-board">
      <div className="st-box">
        <h2>Bağlantı ve yapılandırma</h2>
        {checks.map((c) => (
          <div className="st-line st-log" key={c.key}>
            {c.label}
            <em>{c.ok ? "Hazır" : "Kontrol et"}</em>
          </div>
        ))}
      </div>
      <div className="st-box st-form">
        <h2>Çalışma ortamı</h2>
        <p>
          {db.version} · {db.sessions} oturum
        </p>
        <p>
          Veritabanı {mb(Number(db.size))} · Görseller {mb(db.imageBytes)}
        </p>
        <p>
          Node {r.node} · {Math.floor(r.uptime / 60)} dk.
        </p>
        <p>
          {r.processors} işlemci · 1 dk. sistem yükü {r.load.toFixed(2)}
        </p>
        {r.total != null && r.free != null && (
          <p>
            Disk · {mb(r.free)} boş / {mb(r.total)}
          </p>
        )}
        <p>
          Bellek {mb(r.rss)} · Yığın {mb(r.heapUsed)}
        </p>
        <p>Son bakım · {lastCronRun ? date(lastCronRun) : "Kayıt yok"}</p>
        {scope === "owner" &&
          (["expiry", "retention", "digest"] as const).map((task) => (
            <button
              key={task}
              disabled={busy}
              onClick={() =>
                act(
                  () => adminRunMaintenance({ data: { task } }),
                  task === "retention"
                    ? "Saklama süresini aşan veriler kalıcı olarak silinsin mi?"
                    : "Görev şimdi çalıştırılsın mı?",
                )
              }
            >
              {
                {
                  expiry: "Bitiş hatırlatmaları",
                  retention: "Süresi dolan verileri temizle",
                  digest: "Mesaj özetleri",
                }[task]
              }
            </button>
          ))}
      </div>
    </div>
  );
}
function Updates() {
  const q = useQuery({ queryKey: ["studio", "updates"], queryFn: () => adminListOtaUpdates() });
  const { act, busy } = useAction();
  if (!q.data) return <State query={q} />;
  return (
    <div className="st-form">
      <h2>Dağıtımlar</h2>
      {!q.data.updates.length && <p>Kayıtlı güncelleme yok.</p>}
      {q.data.updates.map((u) => (
        <form
          className="st-box st-form"
          key={u.groupId + u.rollout}
          onSubmit={(e) => {
            e.preventDefault();
            const rollout = Number(new FormData(e.currentTarget).get("rollout"));
            act(
              () => adminSetOtaRollout({ data: { groupId: u.groupId, rollout } }),
              "Dağıtım %" + rollout + " olarak değiştirilsin mi?",
            );
          }}
        >
          <small>
            {u.platforms.join(" + ")} · {u.runtimeVersion} · {u.channel} · {u.errors} hata
          </small>
          <h2>{u.message || u.groupId}</h2>
          {u.kind === "update" && (
            <div className="st-row">
              <label>
                Dağıtım (%)
                <input
                  type="number"
                  required
                  name="rollout"
                  min={0}
                  max={100}
                  defaultValue={u.rollout}
                />
              </label>
              <button disabled={busy}>Kaydet</button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  act(
                    () => adminRepublishOta({ data: { groupId: u.groupId } }),
                    "Bu sürüm yeniden yayınlansın mı?",
                  )
                }
              >
                Yeniden yayınla
              </button>
            </div>
          )}
        </form>
      ))}
      <section className="st-box">
        <h2>Son istemci hataları</h2>
        <Grid
          items={q.data.recentErrors.map((r) => ({
            Tarih: date(r.createdAt),
            Platform: r.platform,
            Sürüm: r.appVersion,
            Hata: r.message,
          }))}
        />
      </section>
    </div>
  );
}
function Send() {
  const { act, busy } = useAction();
  return (
    <form
      className="st-form st-box"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget,
          f = new FormData(form),
          v = (k: string) => String(f.get(k) ?? "");
        act(async () => {
          await adminBroadcast({
            data: {
              title: v("title"),
              body: v("body"),
              audience: v("audience") as "admins",
              link: v("link"),
              push: f.has("push"),
            },
          });
          form.reset();
        }, "Seçilen kitleye bildirim gönderilsin mi?");
      }}
    >
      <label>
        Alıcılar
        <select name="audience">
          {Object.entries({
            admins: "Yöneticiler",
            stores: "Mağazalar",
            sellers: "Satıcılar",
            active_30d: "Son 30 günde aktif üyeler",
            all: "Tüm üyeler",
          }).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Başlık
        <input name="title" required />
      </label>
      <label>
        Mesaj
        <textarea rows={6} name="body" required />
      </label>
      <label>
        Site içi bağlantı
        <input name="link" />
      </label>
      <label>
        <input type="checkbox" name="push" /> Mobil bildirim de gönder
      </label>
      <button disabled={busy} className="st-primary">
        Gönder
      </button>
    </form>
  );
}
function Settings({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["studio", "settings"], queryFn: () => adminGetSettings() });
  const { act, busy } = useAction();
  if (!q.data) return <State query={q} />;
  if (id === "flags") return <Flags flags={q.data.features} />;
  const site = id === "site",
    mobile = id === "mobile";
  const values: Record<string, string | null | undefined> = site ? q.data.site : q.data.mobileApp;
  const labels = site
    ? {
        company_name: "Şirket",
        support_phone: "Telefon",
        support_email: "E-posta",
        bank_name: "Banka",
        account_holder: "Hesap sahibi",
        iban: "IBAN",
      }
    : {
        min_ios_version: "En düşük iOS sürümü",
        min_android_version: "En düşük Android sürümü",
        announcement: "Duyuru",
        ios_store_url: "App Store adresi",
        android_store_url: "Google Play adresi",
      };
  return (
    <form
      className="st-form st-box"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget),
          data = Object.fromEntries(f) as Record<string, string>;
        act(async () => {
          if (site)
            return adminSaveSiteSettings({ data: data as NonNullable<typeof q.data>["site"] });
          if (mobile)
            return adminSaveAppConfig({
              data: {
                key: "mobile_app",
                value: {
                  ...data,
                  min_ios_version: data.min_ios_version,
                  min_android_version: data.min_android_version,
                  announcement: data.announcement,
                },
              },
            });
          return adminSaveAppConfig({
            data: { key: "moderation", value: { mode: data.mode as "all" } },
          });
        }, "Ayarlar güncellensin mi?");
      }}
    >
      {id === "moderation" ? (
        <label>
          İlan onayı
          <select name="mode" defaultValue={q.data.moderation.mode}>
            <option value="first_free">İlk ilan doğrudan yayınlansın</option>
            <option value="all">Her ilan incelemeye gelsin</option>
            <option value="none">İlanlar doğrudan yayınlansın</option>
          </select>
        </label>
      ) : (
        <div className="st-fields">
          {Object.entries(labels).map(([k, v]) => (
            <label key={k}>
              {v}
              <input name={k} defaultValue={values[k] ?? ""} />
            </label>
          ))}
        </div>
      )}
      <button className="st-primary" disabled={busy}>
        Değişiklikleri kaydet
      </button>
    </form>
  );
}
function Flags({ flags }: { flags: FlagRules }) {
  const keys = Array.from(new Set([...Object.keys(CODE_FLAGS), ...Object.keys(flags)]));
  const [selected, pick] = useState(""),
    [q, search] = useState("");
  const { act, busy } = useAction();
  const key = selected || keys[0],
    r = flags[key] ?? {
      enabled: false,
      admins: true,
      rollout: 0,
      platforms: [],
      description: CODE_FLAGS[key],
      minAppVersion: null,
    };
  return (
    <Split
      selected={!!selected}
      back={() => pick("")}
      list={
        <>
          <input
            type="search"
            placeholder="Anahtar ara"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          {keys
            .filter((k) => k.includes(q))
            .map((k) => (
              <button className="st-entry" key={k} onClick={() => pick(k)} aria-pressed={key === k}>
                <div>
                  <strong>{k}</strong>
                  <small>
                    {flags[k]?.enabled
                      ? "Açık · %" + flags[k].rollout
                      : flags[k]
                        ? "Kapalı"
                        : "Eklenmedi"}
                  </small>
                </div>
              </button>
            ))}
        </>
      }
    >
      <form
        className="st-form"
        key={key + JSON.stringify(r)}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget),
            rollout = Number(data.get("rollout"));
          const rule = {
            ...r,
            rollout,
            enabled: data.has("enabled"),
            admins: data.has("admins"),
            platforms: FLAG_PLATFORMS.filter((p) => data.has(p)),
            minAppVersion: String(data.get("min") || "") || null,
          };
          act(
            () =>
              adminSaveAppConfig({ data: { key: "features", value: { ...flags, [key]: rule } } }),
            key + " ayarı kaydedilsin mi?",
          );
        }}
      >
        <h2>{key}</h2>
        <p>{CODE_FLAGS[key] || r.description}</p>
        <label>
          <input name="enabled" type="checkbox" defaultChecked={r.enabled} /> Etkin
        </label>
        <label>
          <input name="admins" type="checkbox" defaultChecked={r.admins} /> Yöneticilere her zaman
          açık
        </label>
        <label>
          Kullanıcı yüzdesi
          <input type="number" min={0} max={100} name="rollout" required defaultValue={r.rollout} />
        </label>
        <h3>Platformlar</h3>
        <small>Seçilmezse tüm platformlar</small>
        <div className="st-row">
          {FLAG_PLATFORMS.map((p) => (
            <label key={p}>
              <input name={p} type="checkbox" defaultChecked={r.platforms.includes(p)} /> {p}
            </label>
          ))}
        </div>
        <label>
          En düşük uygulama sürümü
          <input name="min" defaultValue={r.minAppVersion ?? ""} placeholder="1.0.0" />
        </label>
        <button disabled={busy} className="st-primary">
          {flags[key] ? "Kaydet" : "Ekle ve kaydet"}
        </button>
      </form>
    </Split>
  );
}
