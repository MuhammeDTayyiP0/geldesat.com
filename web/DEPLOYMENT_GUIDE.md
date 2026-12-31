# Coolify ile yayına alma

GeldeSat, Coolify'da tek bir Node konteyneri ve bir Postgres veritabanı olarak
çalışır. Uygulama tek süreçtir: anlık mesajlaşma, hız sınırlama ve önbellekler
süreç belleğinde tutulur, bu yüzden **tek replika** çalıştırın.

## 1. Veritabanı

Coolify'da **New Resource → Database → PostgreSQL 16** oluşturun ve iç
bağlantı adresini (`postgres://...`) kopyalayın.

## 2. Uygulama

1. **New Resource → Application**, bu depoyu seçin.
2. **Base Directory:** `/web` (uygulama artık `web/` klasöründe).
3. **Build Pack:** `Dockerfile` (önerilen) ya da `Nixpacks`. İkisi de
   `npm run build` ile derler ve açılışta migration'ları uygular.
4. **Port:** `3000`.
5. Alan adını (`https://www.geldesat.com`) ekleyin; Coolify HTTPS sertifikasını
   kendisi alır. `geldesat.com` adresine gelenler otomatik olarak `www`'ya
   yönlendirilir.

## 3. Ortam değişkenleri

`.env.example` dosyasındakileri Coolify'da **Environment Variables**'a girin.
En az şunlar gerekli:

| Değişken | Açıklama |
|---|---|
| `DATABASE_URL` | 1. adımdaki Postgres adresi. Yoksa uygulama başlamaz. |
| `BETTER_AUTH_URL` | `https://www.geldesat.com` (sonunda `/` yok) |
| `BETTER_AUTH_SECRET` | `openssl rand -hex 32` çıktısı (`AUTH_SECRET` da desteklenir). Yoksa uygulama başlamaz. |
| `ADMIN_EMAILS` | Yönetici e-postası (doğrulanmış hesap olmalı) |
| `CRON_SECRET` | Zamanlanmış görev (`/api/cron/sweep` ve `scripts/cron.mjs`) gizli anahtarı |
| `TRUSTED_IP_HEADER` / `TRUSTED_PROXY_HOPS` | Ters vekil arkasında gerçek istemci IP'sini okumak için |
| `DB_POOL_MAX` | Postgres bağlantı havuzu üst sınırı (varsayılan `10`) |
| `APPLE_TEAM_ID` / `ANDROID_SHA256_FINGERPRINTS` | iOS Universal Links & Android App Links doğrulama dosyaları için |
| `OTA_PUBLISH_TOKEN` / `OTA_CODE_SIGNING_PRIVATE_KEY` | Mobil OTA güncelleme yayını ve imzalama anahtarı |

`VITE_GOOGLE_AUTH_ENABLED` derleme sırasında okunur: Coolify'da **Build
Variable** olarak işaretleyin. Zamanlanmış görevleri harici olarak çalıştırmak
için `CRON_SECRET` tanımlayıp `node scripts/cron.mjs` komutunu periyodik
olarak (örn. saatlik) tetikleyin.

## 4. Yönetici hesabı

Yöneticilik kayıt sırasına göre verilmez. İki yol var:

- `ADMIN_EMAILS` değişkenine e-postanızı yazın ve o adresle **Google ile** giriş
  yapın (ya da SMTP ayarlıysa e-postanızı doğrulayın).
- Ya da veritabanında: `update profiles set role='ADMIN' where user_id='...';`

## 5. Güncelleme

Depoya push sonrası Coolify'da **Redeploy**. Yeni migration dosyaları
konteyner açılırken otomatik uygulanır.

## Sorun giderme

- **Uygulama hemen kapanıyor:** Logda `DATABASE_URL` ya da
  `BETTER_AUTH_SECRET` uyarısı varsa değişkeni ekleyin.
- **Girişten sonra oturum düşüyor:** `BETTER_AUTH_URL` sitenin gerçek HTTPS
  adresi olmalı.
- **Şifre sıfırlama "etkin değil" diyor:** `SMTP_HOST` ve `SMTP_FROM`
  tanımlanmamış.

## Veri bütünlüğü ve geri yükleme

- 0050 geçişinden önce PostgreSQL yedeği ve aynı ana ait bağımsız bir R2 nesne kopyası alın. Medya taşıma ve temizlik işlerini yedek süresince durdurun. Önce geçişi uygulayın, sonra web uygulamasını ve son olarak uyumlu mobil paketi yayınlayın. Birimi bilinmeyen eski fiyatlar dışa aktarımda kalır. Fiyat grafiği geçiş anındaki bilinen fiyatla başlar.
- R2 taşıma betiğini önce `--dry-run` ile çalıştırın. Yazdığı nesneyi tekrar indirip içeriğini karşılaştırır. Kayıt bu sırada değiştiyse eski kopyayı kayda bağlamaz. Veritabanına bağlanamayan yüklemeler 24 saat sonra, silinen kayıtların nesneleri ilk temizlikte işlenir. Hatalı silmeler en erken 15 dakika sonra tekrar denenir. Zamanlanmış görevleri etkin tutun.
- Geri yükleme sırasında yazma trafiğini ve zamanlanmış işleri durdurun. R2 kopyasını boş bir kovaya özgün nesne anahtarlarıyla, PostgreSQL yedeğini ayrı bir veritabanına geri yükleyin. İkisini aynı yedekleme anından seçin. Dört medya tablosundaki dolu r2_key değerlerinin kovada bulunduğunu doğrulayın. Avatar, sohbet, ilan ve OTA indirmelerini denedikten sonra trafiği ve temizliği yeniden açın. Mevcut kovayı doğrulama tamamlanana kadar koruyun.
- Yönetim sistem ekranı bir R2 nesnesini HEAD ile kontrol eder. Kontrol 1,5 saniyeyi aşarsa veya bu süreçteki son 100 okumada en az 10 örnek üzerinden hata oranı %5'e ulaşırsa uyarı verir. Boş depoda yalnızca erişim kontrol edilir. Kuyruk ve son bakım sonucu aynı ekrandadır.

## Çoklu süreçte sohbet denemesi

Tek süreç varsayılandır. Deneme ortamında tüm web süreçlerinde `CHAT_CLUSTER=1` ile PostgreSQL bildirimlerini etkinleştirebilirsiniz. Her süreç LISTEN için bir ek kalıcı PostgreSQL bağlantısı açar. Oturum bazlı bağlantı gerekir. Mesaj metni taşınmaz. İstemci değişiklikleri kendi oturumuyla getirir. Bağlantısı kesilen bir sürecin çevrimiçi kayıtları en geç 65 saniyede geçersizleşir.

Ayrı süreçlere bağlı iki kullanıcıyla mesaj, yazıyor bilgisi, görüldü, sekme kapatma ve bağlantıyı yeniden kurma akışlarını sınayın. İkinci süreç kapatıldığında çevrimiçi durumun düştüğünü, geri geldiğinde eksik mesajların tamamlandığını doğrulayın. Hız sınırlama ve önbellekler hâlâ süreç bazlıdır. Bu kontroller tamamlanana kadar canlıda tek replika kullanın.
