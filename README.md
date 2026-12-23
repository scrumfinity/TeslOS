# TeslOS

Tmavé rozhraní s barevnými náhledy pro Stremio, YouTube a vlastní video. Next.js App Router, TypeScript, Better Auth a Convex. V autě používejte jen při parkování.

## Spuštění

Použijte Node.js 22.13+ a npm. Vývojový backend TeslOS je [kindhearted-rat-757](https://dashboard.convex.dev/t/honzaport/teslos/kindhearted-rat-757). Soubor `.env.example` obsahuje jeho veřejné adresy. V čistém klonu spusťte následující příkazy.

```sh
npm ci
cp -n .env.example .env.local
npm run dev
```

Otevřete [localhost:3000](http://localhost:3000). Změny funkcí ve složce `convex/` přenese do vybraného vývojového prostředí příkaz `npm run dev:convex -- --once`. Před spuštěním zkontrolujte `CONVEX_DEPLOYMENT=dev:kindhearted-rat-757`. Pro samotný frontend stačí běžící backend. Žádný deploy klíč nepatří do klienta nebo do Gitu.

## Účty a připojení telefonu

Vlevo dole zvolte **Přihlásit se**. Naskenujte QR kód, přihlaste se přes Google nebo e-mailem a heslem, porovnejte šest znaků s obrazovkou a povolte přístup. Nový účet vytvoříte tlačítkem **Založit účet**. Přihlášení funguje i přímo na obrazovce. Adresu e-mailu aplikace neověřuje a účty se stejnou adresou automaticky nespojuje.

QR odkaz je platný pět minut. Kód a tajná cookie původního prohlížeče se na serveru porovnávají podle hashů. Convex převezme schválení v jedné transakci a Better Auth vydá obrazovce samostatnou relaci. Nový QR kód ruší předchozí žádost stejného prohlížeče. Odhlášení zařízení ponechá druhou relaci aktivní.

Na localhostu lze párování vyzkoušet zkopírováním adresy z QR do samostatného profilu prohlížeče na stejném počítači. Pro fyzický telefon musí obě zařízení otevřít stejnou dostupnou HTTPS adresu frontendu. Nastavte v Convexu `BETTER_AUTH_URL` na tuto adresu bez cesty. Změna přepne původ přihlašování pro celé nasazení. Cloud URL Convexu není adresa frontendu.

| Umístění | Proměnná                                   | Význam                                                                                                                                                                                                                 |
| -------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Convex   | `BETTER_AUTH_URL`                          | Výchozí vývojová hodnota `http://localhost:3000`                                                                                                                                                                       |
| Convex   | `BETTER_AUTH_SECRET`                       | Stálé náhodné tajemství, pro nový backend vygenerujte jednou přes `openssl rand -hex 32`. Změnou přijdete o přístup k šifrovaným odkazům doplňků.                                                                      |
| Convex   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Volitelné údaje [Google OAuth pro web](https://better-auth.com/docs/authentication/google). Mezi povolená přesměrování přidejte `http://localhost:3000/api/auth/callback/google` nebo stejnou cestu pod HTTPS doménou. |
| Next.js  | `GOOGLE_ENABLED=true`                      | Zobrazí Google po nastavení obou údajů v Convexu. Pak restartujte Next.js.                                                                                                                                             |
| Next.js  | `YOUTUBE_API_KEY`                          | Serverový klíč pro veřejné kanály a hledání. Povolte YouTube Data API v3 a omezte klíč jen na tuto službu. Nepoužívejte prefix NEXT_PUBLIC_.                                                                           |
| Convex   | `TESLOS_MEDIA_URL`                         | HTTPS adresa samostatné služby `mediasvc/` pro přípravu YouTube videa a přenos segmentů.                                                                                                                                 |
| Convex   | `TESLOS_MEDIA_SECRET`                      | Dlouhé sdílené tajemství mezi Convexem a `mediasvc/`; v `.env.example` patří jen prázdná hodnota.                                                                                                                        |

V projektu Google Cloud `teslos-518313` je webový klient **TeslOS Web** pro localhost. Ve vývojovém Convexu jsou obě hodnoty Google nastavené. Pro nový klon nastavte v `.env.local` hodnotu `GOOGLE_ENABLED=true` a doplňte vlastní `YOUTUBE_API_KEY`. OAuth žádá jen základní profil a e-mail. Přihlášení TeslOS nezískává přístup k odběrům ani historii YouTube.

## Stremio

- **Volně k přehrání** nabízí šest filmů Blender Foundation bez účtu a doplňků. Na první obrazovce spustíte **Big Buck Bunny** tlačítkem **Přehrát film**. Výchozí MP4 v 720p pochází z [Blender Open Movies](https://video.blender.org/c/blender_open_movies). V detailu je i alternativa WebM z Wikimedia Commons. Obě verze se přehrávají v canvasu se zvukem ze stejného souboru.
- Katalog, vyhledávání, řady a epizody načítá prohlížeč přes [Cinemetu](https://v3-cinemeta.strem.io/manifest.json). Dostupnost titulu v katalogu sama o sobě nezaručuje dostupnost streamu.
- **Připojit Stremio** vytvoří QR a odkaz přes [párování Stremio Core](https://github.com/Stremio/stremio-core/blob/development/src/unit_tests/link.rs). Potvrďte jej přímo u Stremia během tří minut. Heslo zadáváte jen u Stremia. Server TeslOS ověří klíč relace a ukládá ho šifrovaně. U přihlášených uživatelů se připojení váže na účet TeslOS v Convexu. Host má připojení na 30 dní v HttpOnly cookie, proto na sdílené obrazovce použijte **Odpojit na této obrazovce**. Po přihlášení lze místní připojení výslovně převést k účtu, pokud dosud vlastní připojení nemá.
- **Účet Stremio** umožňuje [knihovnu a doplňky](https://github.com/Stremio/stremio-core/blob/development/src/unit_tests/ctx/authenticate.rs) obnovit ručně nebo připojení odstranit. Připojení uložené u účtu se obnoví i na dalším přihlášeném zařízení. Synchronizace běží při načtení stránky, návratu na kartu a každé dvě minuty na aktivní stránce. Importují se filmy a seriály s IMDb ID a doplňky s platným HTTPS manifestem. Katalogy se zobrazují pro informaci. V přehrávači můžete vyžádat titulky od připojených titulkových doplňků. Správa importovaných doplňků zůstává ve Stremiu. Plus u titulu mění jen místní knihovnu TeslOS. [Symbol Stremia](https://github.com/Stremio/stremio-web/blob/development/assets/images/stremio_symbol.png) pochází z projektu Stremio Web.
- V **Doplňcích** lze ručně připojit až 12 důvěryhodných [manifestů](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md) přes HTTPS nebo stremio:// končících na `/manifest.json` s podporou `stream`. Hosté je mají v místním úložišti, přihlášení je mají šifrovaně u účtu TeslOS. Po přihlášení lze jednotlivé místní doplňky přidat k účtu. Doplňky se streamy dostanou ID daného filmu nebo epizody. Podporované [odpovědi](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/api/responses/stream.md) obsahují HTTPS URL, `infoHash` nebo `ytId`. Přehrávání ve Stremiu vždy používá canvas. Trailer nebo položka s YouTube ID bez nezávislého souboru nabídne výběr vlastního zdroje. DRM, vlastní HTTP hlavičky a transkódování v TeslOS nejsou podporované.
- **Torrenty** se zobrazí u konkrétního filmu nebo epizody. Před výběrem se načtou jen metadata. Zvolenou položku zpracuje sdílená [Stremio Service](https://stremio.zendesk.com/hc/en-us/articles/360000281532-Can-I-run-Stremio-in-my-browser) na `https://media.teslos.app/stremio` (samostatný Node proces na stejném VPS jako `mediasvc`, vystavený přes Caddy HTTPS). Díky tomu neběží žádná lokální instance v prohlížeči a neplatí omezení Local Network Access — důležité pro Tesla prohlížeč. Účet Stremio, doplňky, knihovna a historie zůstávají per-user v Convexu; streaming engine drží jen sdílenou P2P cache a přechodné HLS session (náhodné ID pro každé přehrávání), takže jedna instance obsluhuje více uživatelů současně. V rozbalovacím nastavení ve výsledcích lze zadat i vlastní důvěryhodný HTTPS server s CORS. Přenos P2P může odhalit IP adresu serveru ostatním účastníkům. Používejte pouze oprávněné zdroje. Přehrání závisí na dostupnosti zdroje a podpoře kontejneru a kodeků v prohlížeči.
- **Pokračovat ve sledování** zobrazuje rozkoukané filmy a seriály ze Stremia včetně dočasných položek. Pozice z přehrávání v TeslOS se ukládá místně podle účtu a zařízení, do Stremia se nezapisuje. Použije se novější z obou hodnot. Po přehrání do konce položka z řady zmizí. U obsahu z doplňků se po návratu vybere správná epizoda a znovu nabídnou zdroje. Uložena je pozice, nikoli odkaz na stream.
- **Přehrávač** vykresluje obraz výhradně do canvasu. Nativní dekodér používá video prvek mimo DOM se zakázaným obrazem v obraze a vzdáleným přehráváním. Obraz i zvuk mají společný čas a jednu sadu požadavků na stream. Jen pro odlišný zvukový soubor vzniká druhý přehrávač zvuku. Snímky se kreslí přes `requestVideoFrameCallback`, případně `requestAnimationFrame`. Hardwarové dekódování vybírá prohlížeč. U více variant HLS přehrávač zohledňuje rozměry canvasu, plynulost a energetickou účinnost podle Media Capabilities. V dalších možnostech zobrazuje rozlišení zdroje, snímkovou frekvenci, vynechané snímky a délku zásoby. U torrentů kontroluje formát přes Stremio Service. Pro vícekanálové nebo nekompatibilní stopy žádá službu o HLS se stereofonním AAC. Přes nabídku zvuku lze převod vyžádat ručně i u přímé HTTPS adresy. V takovém případě bude tato adresa předána místní službě. Přepnutí stop a vložené titulky vyžadují podporu HLS v přehrávači. V nabídce titulků lze zvolit stopu, načíst soubor SRT či VTT v UTF-8, upravit velikost a posun. Titulky ze sítě musejí povolit CORS.
- **Vlastní serverové zdroje** přidáte do `TESLOS_PUBLIC_MEDIA` podle IMDb ID filmu (např. `tt1160419`) nebo ID epizody (např. `tt0903747:1:1`). Hodnota je objekt s HTTPS adresou `video` a volitelnou adresou `audio`. Serverový endpoint `/api/media/[id]/[track]` přenáší jednotlivé soubory a podporuje HTTP Range. Přijímá pouze nakonfigurované položky a šest filmů Blenderu. Server nepředává cookies ani nepřijímá cílovou URL z prohlížeče. Používejte jen vlastní nebo licencované veřejné zdroje bez přesměrování. Playlisty HLS a URL z doplňků načítá prohlížeč přímo přes CORS.

## YouTube a přehrávač

- **YouTube** zobrazí nejnovější videa šesti vybraných kanálů přes [playlistItems.list](https://developers.google.com/youtube/v3/docs/playlistItems/list). Zadejte název, @handle, odkaz na kanál nebo video. [Hledání](https://developers.google.com/youtube/v3/docs/search/list) funguje i pro hosty, podporuje filtry **Vše**, **Videa**, **Kanály** a stránkování. Výsledky jsou veřejné, bez personalizace. Server drží výsledky deset minut v paměti. Pro ochranu kvóty má každý proces limit 10 nových hledání a 60 dotazů na každý z dalších tří typů zdrojů za minutu.
- ID YouTube slouží k dohledání titulu. Karty **Canvas** spouštějí nezávislé soubory. Bez takového zdroje aplikace nabídne výběr vlastního souboru nebo přímé adresy. Vložený přehrávač i přesměrování na video jsou vypnuté.
- Pro další vlastní nebo licencované tituly lze nastavit v Next.js `TESLOS_PUBLIC_MEDIA='{"demo123film":{"video":"https://media.example/movie.m3u8","audio":"https://media.example/audio.m4a"}}'`. Nahraďte ukázkové ID a URL, zvuk je volitelný. Po restartu se při výběru příslušné karty nebo zadání odkazu automaticky spustí canvas. Obsah je veřejně přístupný. Nepoužívejte neveřejné odkazy ani tokeny.
- **Vlastní video** načte soubor nebo povolený přímý HTTPS zdroj s [CORS](https://developer.mozilla.org/en-US/docs/Web/HTML/How_to/CORS_enabled_image). HLS playlisty s příponou `.m3u8` používají nativní podporu nebo [hls.js](https://github.com/video-dev/hls.js). Prohlížeč musí podporovat kodeky. Pro posun musí oba zdroje podporovat vyhledávání v čase, obvykle pomocí HTTP Range.

## Služba pro YouTube

YouTube karty, které nemají vlastní nezávislý soubor, přehrávají nový WebCodecs engine (`src/lib/raster-player.ts`). Ten stahuje oddělené H.264 video a AAC zvuk po blocích přes Range, demuxuje je pomocí `mp4box` ve Web Workeru, dekóduje ve `VideoDecoder`/`AudioDecoder` a snímky vykresluje do stejného canvasu jako ostatní přehrávač. Zvuk běží přes `AudioWorklet` a slouží jako hlavní hodiny. V DOM tedy není žádné `<video>`, `<iframe>` ani MSE. Odkaz na video nejprve vyřeší akce `ytSource.resolve` v Convexu, která výsledek uloží do tabulky `ytSource`, takže druhé přehrání stejného videa už službu nevolá.

Samotná služba `mediasvc/` se nasazuje na **samostatný server s pevnou veřejnou IP** (např. malý Hetzner VPS), ne na stejný host jako Next.js. googlevideo URL jsou svázané s IP adresou stroje, který je vytvořil, a prohlížeč by je proto z TeslOS serveru nepřehrál. Služba ověří `x-teslos-secret`, zjistí formáty přes `yt-dlp` s klientem `TVHTML5`, vrátí HMAC-podepsané odkazy na `/seg` a přes ně přeposílá bajty z googlevideo. Použijte `mediasvc/.env.example`, `mediasvc/Caddyfile` a `mediasvc/mediasvc.service`; v Convexu nastavte `TESLOS_MEDIA_URL` na veřejnou HTTPS adresu služby a `TESLOS_MEDIA_SECRET` na stejné tajemství jako v `/etc/teslos/mediasvc.env`. YouTube dnes blokuje nové datacentrové IP adresy výzvou „Sign in to confirm you're not a bot“, proto služba potřebuje aktuální cookies z přihlášeného prohlížeče v `YTDLP_COOKIES` (soubor ve formátu Netscape, mimo Git, ideálně z odděleného účtu Google). Bez cookies `yt-dlp` formáty nevydá.

## Vzhled

- Návrh vychází z průchodu [EVstream](https://evstream.app/dashboard/stremio) a mobilního přihlášení [FSDFlix](https://fsdflix.com/cast). Součástí projektu je [Inter](https://rsms.me/inter/) pod SIL OFL. S vlastní webovou licencí pro [Universal Sans](https://www.universalsans.com/) přidejte soubory WOFF2 a pravidla `@font-face` do `src/app/globals.css`, poté nastavte proměnné `--text` na Text a `--display` na Display.

## Kontroly

```sh
npm run lint
npm run typecheck
npm run build
npx playwright install chromium
npm test
```

Testy vyžadují sestavenou aplikaci, volné porty 3100, 3550 a 3551 a lokální binárku [Convex backendu](https://github.com/get-convex/convex-backend/releases) s podporou `keygen admin-key`. Skript ji hledá v `~/.cache/convex/binaries`, případně nastavte `CONVEX_LOCAL_BINARY` na absolutní cestu. Spustí samostatný backend na loopbacku v dočasném adresáři a po testech ho odstraní. Testovací účty, doplněk a soubor se používají pouze lokálně. Testy porovnávají snímky canvasu, měří signál přes Web Audio a kontrolují synchronizaci, posun, oddělenou zvukovou stopu i absenci iframe při přehrávání přímých zdrojů. U ostatních videí kontrolují nabídku vlastního zdroje. Vkládání videa nebo iframe do dokumentu sleduje MutationObserver. Katalog, úspěšná odpověď na připojení Stremia a seznamy YouTube používají testovací odpovědi. Živé přehrávání a přihlášení u poskytovatelů se ověřují zvlášť.

Živou kontrolu Stremia spustíte při běžícím vývojovém serveru příkazem `node scripts/test-stremio.mjs`. Vyžaduje Chrome, internet a volně dostupný film u vydavatele. Po posunu o deset sekund kontroluje pohyb pixelů, signál z audia, odchylku stop a přenos přes server.

Pro zátěžový test spusťte `node scripts/test-hls.mjs` s dostupným Chrome a FFmpeg. Vytvoří dočasná média H.264/AAC v 1080p a simuluje Stremio Service včetně přepnutí jazyků, zpožděného segmentu a sdíleného připojení 7 Mb/s. Kontroluje počty požadavků, pohyb obrazu, počet dekodérů a události přehrávání. S `REQUIRE_PLATFORM_DECODER=1` vyžaduje potvrzení platformního dekodéru v Chrome. Oba skripty používají `TESLOS_BASE_URL` (výchozí `http://localhost:3000`).
