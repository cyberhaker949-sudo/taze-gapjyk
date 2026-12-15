# Gapjyk — Android Studio-da APK ýygnamak

## 1. Gerekli zatlar
- Kompýuter (Windows, macOS ýa-da Linux).
- Android Studio (Koala ýa-da has täze): https://developer.android.com/studio
- Ilkinji açylanda internet gerek (Gradle we kitaphanalar ýüklenýär, ~1 GB). Soňra programma internetsiz işleýär.

## 2. Taslamany açmak
1. ZIP faýly açyň (mysal: `C:\Gapjyk`).
2. Android Studio → **File → Open** → `Gapjyk` papkasyny saýlaň.
3. "Trust project" diýen sowal çyksa → **Trust**.
4. Aşakda "Gradle sync" gutarýança garaşyň (5–15 minut).
   - "SDK not found" diýse: **Tools → SDK Manager** → **Android 14 (API 34)** belläň → Apply.
   - "Gradle JDK" ýalňyşlygy bolsa: **Settings → Build Tools → Gradle → Gradle JDK** → **jbr-17** saýlaň.

## 3. APK ýygnamak
**Build → Build App Bundle(s) / APK(s) → Build APK(s)**.
Gutaranda "locate" basyň. Faýl: `app/build/outputs/apk/debug/app-debug.apk`.

## 4. Telefonlara gurnamak
1. APK-ny iki telefona hem geçiriň (USB, Bluetooth, Telegram...).
2. Telefonda açyň → "Näbelli çeşmelerden gurnamak" rugsadyny beriň → **Gurna**.

## 5. Ilkinji ulanyş
**A telefon (serwer):**
1. Gapjyk-y açyň → **A: Serwer** saýlaň → adyňyzy we maşgala adyny ýazyň → Başlamak.
2. **Sazlama** bölüminde salgy (mysal `192.168.1.20:8765`) we 6 sanly **jübütleme kody** görkeziler.
3. Batareýa: Telefon sazlamalary → Programmalar → Gapjyk → Batareýa → **Çäklendirilmedik**.

**B telefon:**
1. Şol bir Wi-Fi-a birikiň.
2. Gapjyk → **B: Birikýän** → adyňyz, A telefondaky salgy we kod → Başlamak.

Şondan soň amallar iki telefonda her 15 sekuntda we her amaldan soň deňleşýär.
B telefon serwere birigip bilmese, ýazgylar "sinhronlanmadyk" bellik bilen ýerde saklanýar we birikme dikelende iberilýär.

## 6. Fonda sinhronlaşma (programma ýapyk wagty)
- **B telefon:** programma ýapyk wagty hem her 15 minutda awtomat sinhronlaşmaga synanyşar.
- **A telefon:** serwer fonda işleýär; telefon öçüp-yndan soň serwer awtomat dikeldilýär.
- Munuň işlemegi üçin **batareýa rugsadyny beriň**: Sazlama → "Batareýa rugsady" → **Batareýa rugsadyny ber** → "Çäklendirilmedik".
- Programa doly ýapyk wagty sinhron bolmasa hem, ony açan badyna derrew deňleşýär.

## 7. Salgyny hemişelik etmek (maslahat)
A telefonyň salgysy routeryň berýän wagtlaýyn belgisi. Router öçse ýa-da telefon Wi-Fi-a täzeden birikse ol üýtgäp biler we B telefon A-ny tapman galar. Munuň öňüni routerdan alyp bolýar:

1. **A telefonyň MAC adresini tapyň:** Sazlamalar → Wi-Fi → öýiňiz ulgamynyň ýanyna basyň → "MAC adresi" (mysal `A4:C1:38:9F:2B:7C`).
   - Eger şol ýerde "Tötänleýin MAC" (randomized) diýilen saýlaw bolsa, **"Telefon MAC"** saýlaň. Tötänleýin MAC üýtgese, aşakdaky belgi bozulýar.
2. **Routera giriň:** telefonyňyzyň brauzerinde `192.168.1.1`, `192.168.0.1` ýa-da `192.168.100.1` ýazyň. Parol/adyňy köplenç routeryň aşagyndaky ýapyşga ýazylýar (mysal `admin` / `admin`).
3. **DHCP → Address Reservation** (käte "Static DHCP", "MAC bonding", "Salgy berilişi" diýilýär) bölümine giriň.
4. **Add / Goşmak** basyň → MAC adresi ýazyň → A telefonyň häzirki salgysyny (mysal `192.168.1.5`) ýazyň → saklaň.
5. Routery öçürip ýakyň. Soň A telefondaky Gapjyk → Sazlama bölüminde salgyň şol bir duranyny barlaň.

Şondan soň salgy üýtgemeýär we B telefon hemişe birigip bilýär.

## Bilmeli zatlar
- APK bu ýerde ýygnaldy we barlagdan geçdi, ýöne hakyky telefonlarda synalmady. Bir zat işlemese, ekrandaky ýazgyny iberiň.
- Iki telefonyň arasyndaky aragatnaşyk şifrlenmedik HTTP arkaly geçýär. Rugsatsyz telefonlar jübütleme kodsuz maglumatlary okap ýa-da üýtgedip bilmeýär, ýöne şol Wi-Fi-a birikdirilen biri aragatnaşygy diňläp biler. Öýüňiziň Wi-Fi parolyny berk saklaň.
- Ätiýaçlyk faýly (JSON) şifrlenmedik. Ony ygtybarly ýerde saklaň.
- Release APK synag üçin debug açary bilen gol çekilýär. Google Play-e çykarmak üçin öz açaryňyz gerek.

## 8. Üç sinhron usuly (Sazlama → "Sinhron usullary")
- **1.3 täzelenmesi:** iki telefona hem täze APK-ny gurnaň. A telefonda hotspot we Gapjyk → Sazlama → A: Serwer → Hotspot açyk bolsun. Ýerli serwer «Işleýär» diýmeli. B telefon hotspota birigip, B: Birikýän saýlasyn; A-nyň görkezýän salgysyny we 6 sanly koduny girizip «Ýatda sakla we sinhronla» bassyn. Salgy boş bolsa hakyky hotspot şlýuzy gözlenýär; mobil internet ýerli birikmäni başga ýola sowmaýar.
- **Bulut 1.3:** iki telefonda şol bir Gapjyk hasabyna giriň we Bulut açyň. Maşgala ýok bolsa programmanyň özi döredýär. Diňe bulut ulanýan bolsaňyz Router Wi-Fi we Hotspot-y öçüriň. «Häzir sinhronla» basyň; ýalňyşlyk bolsa onuň ýazgysy Sazlama bölüminde görkezilýär. Bulut üçin iki telefonda hem internet gerek.
- **☁ Bulut:** açyň, web Gapjyk-daky e-poçta/parol bilen giriň. Internet bar wagty awtomat sinhronlaşýar (web bilen hem).
- **📶 Router Wi-Fi:** A telefon serwer, B telefon A-nyň IP salgysyny girizýär.
- **📱 Hotspot:** A telefonda hotspot açyň we "Ýerli serwer"-i açyň. B telefon hotspota birigýär — salgy boş bolsa-da 192.168.43.1 we hotspot telefony awtomat gözlenýär.
Birnäçesini birden açyp bolýar. Ýazgylar ilki telefonda saklanýar we ID + üýtgedilen wagt boýunça (iň täzesi ýeňýär) birleşdirilýär.

## 9. Kategoriýalary pozmak
**Sazlama → Kategoriýalar** bölüminde **Çykdajy** ýa-da **Girdeji** saýlaň. Gerekmeýän kategoriýanyň ýanyndaky hapa gutusyna basyň we **Poz** bilen tassyklaň.
Standart we öz goşan kategoriýalaryňyzy pozup bolýar. Köne amallar we pul hasaby saklanýar; kategoriýa diňe täze amal saýlawyndan aýrylýar. Täzeden şol ady goşsaňyz, dikeldilýär.
Kategoriýa sanawy bulut, Wi-Fi/hotspot hem-de faýl arkaly birleşdirilende geçirilýär. Ähli telefonlara täze wersiýany gurnaň.

1.2 wersiýadan başlap APK hemişelik `keystore/gapjyk.jks` açary bilen gol çekilýär, şonuň üçin indiki täzelenmeler öňkiniň üstünden gurnalýar. Bu açary pozmaň ýa-da çalyşmaň. 1.2-den öňki wersiýalar başga açar bilen gol çekilipdi: olardan geçmek üçin diňe bir gezek **Eksport: telefona sakla** → könesini aýyr → täzesini gurna → **Import: faýly birleşdir**.
