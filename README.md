# TeslOS

Černobílé rozhraní pro Stremio, YouTube a vlastní video. Next.js App Router, TypeScript, Better Auth a Convex. V autě používejte jen při parkování.

## Spuštění

Použijte Node.js 22.13+ a npm. Vývojový backend TeslOS je [kindhearted-rat-757](https://dashboard.convex.dev/t/honzaport/teslos/kindhearted-rat-757). Soubor `.env.example` obsahuje jeho veřejné adresy. V čistém klonu spusťte následující příkazy.

```sh
npm ci
cp -n .env.example .env.local
npm run dev
```

Otevřete [localhost:3000](http://localhost:3000). Změny funkcí ve složce `convex/` přenese do vybraného vývojového prostředí příkaz `npm run dev:convex -- --once`. Před spuštěním zkontrolujte `CONVEX_DEPLOYMENT=dev:kindhearted-rat-757`. Pro samotný frontend stačí běžící backend. Žádný deploy klíč nepatří do klienta nebo do Gitu.

## Účty a připojení telefonu

Vlevo dole zvolte **Přihlásit se**. Naskenujte QR kód, přihlaste se e-mailem a heslem, porovnejte šest znaků s obrazovkou a povolte přístup. Nový účet vytvoříte tlačítkem **Založit účet**. Přihlášení funguje i přímo na obrazovce. Adresu e-mailu aplikace neověřuje a účty se stejnou adresou automaticky nespojuje.

QR odkaz je platný pět minut. Kód a tajná cookie původního prohlížeče se na serveru porovnávají podle hashů. Convex převezme schválení v jedné transakci a Better Auth vydá obrazovce samostatnou relaci. Nový QR kód ruší předchozí žádost stejného prohlížeče. Odhlášení zařízení ponechá druhou relaci aktivní.

Na localhostu lze párování vyzkoušet zkopírováním adresy z QR do samostatného profilu prohlížeče na stejném počítači. Pro fyzický telefon musí obě zařízení otevřít stejnou dostupnou HTTPS adresu frontendu. Nastavte v Convexu `BETTER_AUTH_URL` na tuto adresu bez cesty. Změna přepne původ přihlašování pro celé nasazení. Cloud URL Convexu není adresa frontendu.

| Umístění | Proměnná                                   | Význam                                                                                                                                                                                                                 |
| -------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Convex   | `BETTER_AUTH_URL`                          | Výchozí vývojová hodnota `http://localhost:3000`                                                                                                                                                                       |
| Convex   | `BETTER_AUTH_SECRET`                       | Stálé náhodné tajemství, pro nový backend vygenerujte jednou přes `openssl rand -hex 32`. Změnou přijdete o přístup k šifrovaným odkazům doplňků.                                                                      |
| Convex   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Volitelné údaje [Google OAuth pro web](https://better-auth.com/docs/authentication/google). Mezi povolená přesměrování přidejte `http://localhost:3000/api/auth/callback/google` nebo stejnou cestu pod HTTPS doménou. |
| Next.js  | `GOOGLE_ENABLED=true`                      | Zobrazí Google po nastavení obou údajů v Convexu. Pak restartujte Next.js.                                                                                                                                             |
| Next.js  | `YOUTUBE_API_KEY`                          | Volitelný serverový API klíč omezený na YouTube Data API v3 pro [hledání](https://developers.google.com/youtube/v3/docs/search/list) po přihlášení.                                                                    |

## Média

- **Stremio** používá [protokol doplňků](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md) a [Cinemetu](https://v3-cinemeta.strem.io/manifest.json). Katalog, hledání, řady a epizody fungují bez účtu. V **Doplňcích** lze připojit až 12 důvěryhodných odkazů HTTPS nebo stremio:// končících na `/manifest.json` s podporou `stream`. Prohlížeč se dotazuje přímo na ID filmu nebo epizody. Podporuje [streamy](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/stream.md) s HTTPS URL nebo `ytId`. Import účtu Stremio, torrenty, DRM, zdroje vyžadující vlastní hlavičky a transkódování nejsou součástí. Přihlášeným se odkazy ukládají šifrovaně do účtu TeslOS, hostům v místním úložišti prohlížeče. Knihovna titulů zůstává lokální podle účtu.
- **Volně k přehrání** nabízí [Big Buck Bunny](https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_alt.webm) a [Elephants Dream](<https://commons.wikimedia.org/wiki/File:Elephants_Dream_(2006).webm>) od Blender Foundation pod [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Dostupnost médií a plakátů závisí na jejich poskytovatelích.
- **Vlastní video** načte soubor z disku nebo povolený přímý HTTPS zdroj s [CORS](https://developer.mozilla.org/en-US/docs/Web/HTML/How_to/CORS_enabled_image). Formát a kodeky musí podporovat prohlížeč. Skrytý ztlumený video element poskytuje snímky canvasu. Samostatný audio element přehrává zvuk ze stejného souboru nebo zadanou stopu a určuje čas. Přenos může spotřebovat více dat. Pro posun musí být oba zdroje vyhledávatelné, obvykle s HTTP Range.
- **YouTube** přijímá odkaz nebo ID i bez klíče. [API YouTube](https://developers.google.com/youtube/iframe_api_reference) neposkytuje dekódované snímky. V TeslOS se vše přehrává v canvasu se samostatným zvukem. U šesti filmů Blender Foundation identifikátor vybere samostatnou verzi z Wikimedia Commons. Zdroj a licence jsou dostupné v přehrávači. U ostatních videí a trailerů lze vybrat vlastní soubor, vložit přímou adresu nebo přejít na YouTube.
- Návrh vychází z průchodu [EVstream](https://evstream.app/dashboard/stremio) a mobilního přihlášení [FSDFlix](https://fsdflix.com/cast). Součástí projektu je [Inter](https://rsms.me/inter/) pod SIL OFL. S vlastní webovou licencí pro [Universal Sans](https://www.universalsans.com/) přidejte soubory WOFF2 a pravidla `@font-face` do `src/app/globals.css`, poté nastavte proměnné `--text` na Text a `--display` na Display.

## Kontroly

```sh
npm run lint
npm run typecheck
npm run build
npx playwright install chromium
npm test
```

Testy vyžadují sestavenou aplikaci, volné porty 3100, 3550 a 3551 a lokální binárku [Convex backendu](https://github.com/get-convex/convex-backend/releases) s podporou `keygen admin-key`. Skript ji hledá v `~/.cache/convex/binaries`, případně nastavte `CONVEX_LOCAL_BINARY` na absolutní cestu. Spustí samostatný backend na loopbacku v dočasném adresáři a po testech ho odstraní. Testovací účty, doplněk a soubor se používají pouze lokálně. Testy kontrolují snímky na canvasu, samostatný zvuk i absenci iframe. Živé přehrávání se ověřuje zvlášť.
