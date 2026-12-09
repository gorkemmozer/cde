# Pilot kurulumu ve işletim kılavuzu

Dilim 1.8b. Mimari kararlar: `docs/adr/0012-pilot-dagitimi.md`. Bu belge sunucuyu kuran ve
işleten kişi içindir; komutlar depo kökünden çalıştırılır.

## 1. Gereksinimler

- Linux sunucu, Docker Engine + Compose eklentisi (`docker compose version`)
- Donanım (başlangıç): 16 çekirdek, 64 GB RAM, 4 TB SSD + **ayrı yedek diski**
- Üç DNS adı aynı sunucuyu göstermeli (A/AAAA kaydı):
  - `cde.<alan>` – uygulama
  - `auth.<alan>` – giriş (Keycloak)
  - `dosya.<alan>` – dosya deposu (S3)
- Güvenlik duvarı: yalnızca **80 ve 443** internete açık (Let's Encrypt 80'i kullanır).
  Diğer servisler (PostgreSQL, Redis, SeaweedFS, Keycloak) port yayımlamaz.
- Şirket SMTP sunucusu (e-posta doğrulama, parola sıfırlama)

## 2. İlk kurulum

```bash
git clone https://github.com/gorkemmozer/cde.git && cd cde
scripts/prod-init.sh cde.firma.com.tr it@firma.com.tr   # .env.prod: adresler + rastgele sırlar
```

`.env.prod` dosyasını düzenleyin:

- `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` (gerekirse `SMTP_PORT`, `SMTP_SSL`)
- `TRUSTED_PROXIES`: Caddy'nin önünde kurumun başka bir ters vekili/yük dengeleyicisi varsa onun adresi
  ya da ağı (ör. `10.0.5.10/32`); yoksa boş bırakın. İç ağın tamamı güvenilir sayılmaz: istemcinin
  gönderdiği `X-Forwarded-For` yok sayılır (hız sınırı ve günlükteki IP gerçek bağlantı adresidir).
- `ADMIN_ALLOW_CIDRS`: Keycloak yönetim konsoluna erişebilecek ağlar (varsayılan özel ağlar;
  ör. `10.0.0.0/8 192.168.1.0/24`)
- `BACKUP_DIR`: yedek diskindeki klasör

> `.env.prod` **gizlidir** (veritabanı, S3, Keycloak parolaları). Git'e girmez; bir kopyası
> parola kasasında saklanır. Sırlar değişirse mevcut veriye erişim kaybolur.

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build --wait
node scripts/prod-smoke.mjs .env.prod        # 10 kontrol de ✓ olmalı
```

İlk açılışta Caddy Let's Encrypt sertifikalarını alır (DNS ve 80/443 hazır olmalı). Migration'lar
`migrate` servisiyle otomatik uygulanır.

## 3. Kullanıcılar

Yönetim konsolu internete kapalıdır; kullanıcılar sunucudan açılır. E-posta doğrulanmış açılır
(kişiyi açan tanır), geçici parola ilk girişte değiştirilir:

```bash
# İlk proje yöneticisi (proje açabilir)
scripts/kc-user.sh ayse.yilmaz ayse.yilmaz@firma.com.tr Ayşe Yılmaz --project-creator
# Diğer kullanıcılar
scripts/kc-user.sh mehmet.kaya mehmet.kaya@taseron.com.tr Mehmet Kaya
```

- Parola politikası: en az 12 karakter, kullanıcı adı/e-posta olamaz, son 3 parola tekrar edilemez.
  5 hatalı denemede hesap kademeli olarak kilitlenir.
- Kişi **bir kez giriş yaptıktan sonra** proje yöneticisi onu uygulamada e-postasıyla projeye ekler
  (yalnızca doğrulanmış e-posta eşleşir).
- Keycloak'un kendi yönetici hesabı (`KEYCLOAK_ADMIN`) **geçicidir**: izinli ağdan
  `https://auth.<alan>/admin` ile girip kalıcı bir yönetici açın ve geçici olanı silin.

## 4. Yedekleme ve geri yükleme

Gecelik yedek (cron örneği, root):

```cron
30 2 * * * cd /srv/cde && scripts/backup.sh .env.prod >> /var/log/cde-yedek.log 2>&1
```

- `BACKUP_DIR/<zaman>/`: `cde.dump`, `keycloak.dump`, `manifest.txt` (sürüm sayısı, boyutlar)
- `BACKUP_DIR/s3/`: dosyaların aynası (artımlı; nesneler değişmez)
- `BACKUP_KEEP_DAYS` günden eski dökümler silinir
- **`.env.prod` yedeğe girmez**; ayrıca saklanır

Geri yükleme (veritabanlarının üzerine yazar, onay ister):

```bash
scripts/restore.sh /srv/cde-yedek/20261201-023000 .env.prod
```

**Ayda bir geri yükleme tatbikatı** önerilir: yedeği ayrı bir makinede
`scripts/prod-test-up.sh` ile kurulan test yığınına geri yükleyip giriş ve indirme denenir.
(1.8b'de yapıldı: tüm volume'lar silindi, geri yüklendi; kayıt sayıları ve 22 S3 nesnesi bayt bayt
aynı, e2e 41/41.)

## 5. Güncelleme

```bash
scripts/backup.sh .env.prod                  # önce yedek
git pull
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build --wait
node scripts/prod-smoke.mjs .env.prod
```

Migration'lar `migrate` servisiyle uygulanır; API ve worker ancak migration başarılıysa başlar.

**Giriş teması (U4) sonrası ilk güncelleme:** Keycloak realm dosyası yalnızca realm yokken içe
aktarılır; mevcut kurulumda tema ve dil kendiliğinden değişmez. Yönetim konsolunda (izinli ağdan)
`cde` realm'i → **Realm settings → Themes → Login theme: `apc`**, **Localization**: uluslararasılaştırma
kapalı, varsayılan dil `en`; **General → Display name**: `Ahen Project Center`. Tema dosyaları
`infra/keycloak-theme/apc`'den bağlanır (`docker-compose.prod.yml`); güncellemeden sonra duman testi
giriş sayfasının APC temasıyla açıldığını denetler.

## 6. Canlıya almadan önce kontrol listesi

- [ ] Üç DNS adı sunucuyu gösteriyor; 80/443 dışında port açık değil (dışarıdan `nmap`)
- [ ] `node scripts/prod-smoke.mjs .env.prod` 10/10 ✓ (gerçek sertifikayla)
- [ ] `.env.prod` parola kasasında; sunucuda yalnızca root okuyabiliyor (`chmod 600`)
- [ ] SMTP: kullanıcıya "parolamı unuttum" e-postası geliyor
- [ ] Keycloak geçici yöneticisi silindi, kalıcı yönetici açıldı; `/admin` dışarıdan 403
- [ ] İlk proje yöneticisi açıldı, proje oluşturup dosya yükleyip indirebiliyor
- [ ] Gecelik yedek cron'da; ilk yedek alındı ve bir kez geri yükleme tatbikatı yapıldı
- [ ] Sunucu saati NTP ile eşzamanlı (token süreleri)
- [ ] Docker ve işletim sistemi güncellemeleri için sorumlu belli (risk tablosu: bakım)

## 7. Sorun giderme

| Belirti                        | Bakılacak yer                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| Sertifika alınamıyor           | `docker compose -p cde-prod logs caddy`; DNS ve 80 portu dışarıdan erişilebilir mi   |
| Girişte "Invalid redirect uri" | `.env.prod` `APP_HOST` ile tarayıcıdaki adres aynı mı                                |
| API 503 / sağlık kırmızı       | `curl https://cde.<alan>/api/health` hangi kontrol `error`                           |
| Yükleme %0'da kalıyor          | `dosya.<alan>` erişilebilir mi; S3 CORS (`s3-init` logu)                             |
| E-posta gitmiyor               | `docker compose -p cde-prod logs keycloak \| grep -i smtp`                           |
| IFC "işleniyor"da kalıyor      | `docker compose -p cde-prod logs worker`; takılan iş 1 saatte yeniden kuyruğa alınır |
| Çok fazla istek (429)          | `RATE_LIMIT_PER_MINUTE` (kişi başına, varsayılan 1200/dk)                            |
